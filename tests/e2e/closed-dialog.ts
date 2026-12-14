import type { CDPSession, Page } from '@playwright/test';

/**
 * Test access to the extension's dialog, whose shadow root is CLOSED in the shipped build (page scripts and
 * Playwright locators cannot reach it). Uses the DevTools protocol: DOM.getDocument({pierce: true}) exposes
 * closed shadow roots and same-process iframe documents; DOM.resolveNode gives a handle we can query.
 * Clicks are real mouse clicks at the element's on-screen position (trusted), never `element.click()`.
 */

const HOST = 'LOOKGO-DIALOG';

interface DomNode {
  nodeName: string;
  backendNodeId: number;
  children?: DomNode[];
  shadowRoots?: (DomNode & { shadowRootType?: string })[];
  contentDocument?: DomNode;
}

export interface DialogRoot {
  objectId: string;
  inFrame: boolean;
  shadowRootType: string | undefined;
}

export class ClosedDialog {
  private constructor(
    private readonly page: Page,
    private readonly cdp: CDPSession,
  ) {}

  static async attach(page: Page): Promise<ClosedDialog> {
    return new ClosedDialog(page, await page.context().newCDPSession(page));
  }

  /** Every dialog shadow root in the page, including same-process iframes. */
  async roots(): Promise<DialogRoot[]> {
    const { root } = (await this.cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as { root: DomNode };
    const found: { backendNodeId: number; inFrame: boolean; type: string | undefined }[] = [];
    const walk = (n: DomNode, inFrame: boolean) => {
      const sr = n.shadowRoots?.[0];
      if (n.nodeName === HOST && sr) found.push({ backendNodeId: sr.backendNodeId, inFrame, type: sr.shadowRootType });
      for (const c of n.children ?? []) walk(c, inFrame);
      for (const c of n.shadowRoots ?? []) walk(c, inFrame);
      if (n.contentDocument) walk(n.contentDocument, true);
    };
    walk(root, false);
    const out: DialogRoot[] = [];
    for (const f of found) {
      const { object } = await this.cdp.send('DOM.resolveNode', { backendNodeId: f.backendNodeId });
      out.push({ objectId: object.objectId!, inFrame: f.inFrame, shadowRootType: f.type });
    }
    return out;
  }

  async count(where: 'main' | 'frame' = 'main'): Promise<number> {
    return (await this.roots()).filter((r) => r.inFrame === (where === 'frame')).length;
  }

  /** The single dialog root of the given document; throws when there is none. */
  async root(where: 'main' | 'frame' = 'main'): Promise<DialogRoot> {
    const r = (await this.roots()).filter((x) => x.inFrame === (where === 'frame'));
    if (r.length !== 1) throw new Error(`expected exactly one ${where} dialog, found ${r.length}`);
    return r[0]!;
  }

  /**
   * Runs `fn` (a function declaration string; `this` = the ShadowRoot) in the page's main world, with JSON args.
   * This is privileged test access, also used to simulate an attacker that could reach the dialog.
   */
  async call<T>(fn: string, ...args: unknown[]): Promise<T> {
    const { objectId } = await this.root();
    const res = await this.cdp.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: fn,
      arguments: args.map((value) => ({ value })),
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? 'callFunctionOn failed');
    return res.result.value as T;
  }

  text(selector: string): Promise<string | null> {
    return this.call('function (s) { const e = this.querySelector(s); return e ? e.textContent : null; }', selector);
  }

  countOf(selector: string): Promise<number> {
    return this.call('function (s) { return this.querySelectorAll(s).length; }', selector);
  }

  checked(selector: string): Promise<boolean> {
    return this.call('function (s) { return !!this.querySelector(s)?.checked; }', selector);
  }

  activeAction(): Promise<string | null> {
    return this.call('function () { return this.activeElement?.dataset?.action ?? null; }');
  }

  /** Real (trusted) mouse click at the centre of the element matched inside the main-document dialog. */
  async click(selector: string): Promise<void> {
    const { objectId } = await this.root();
    const el = await this.cdp.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: 'function (s) { return this.querySelector(s); }',
      arguments: [{ value: selector }],
    });
    if (!el.result.objectId) throw new Error(`no element ${selector} in dialog`);
    const { quads } = await this.cdp.send('DOM.getContentQuads', { objectId: el.result.objectId });
    const q = quads[0];
    if (!q) throw new Error(`element ${selector} has no box`);
    const x = (q[0]! + q[2]! + q[4]! + q[6]!) / 4;
    const y = (q[1]! + q[3]! + q[5]! + q[7]!) / 4;
    await this.page.mouse.click(x, y);
  }
}
