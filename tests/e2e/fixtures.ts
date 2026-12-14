import { test as base, chromium, expect, type BrowserContext, type Frame, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const PROBE_ADDRESS = '0x' + '7e5d3c1b9a'.repeat(4);
const readyTargets = new WeakSet<Page | Frame>();
const DIST = realpathSync(resolve(process.cwd(), 'dist'));
export const TEST_ORIGIN = 'http://lookgo.test';

/** Unpacked extension IDs derive from the absolute path: first 16 bytes of sha256, hex digits mapped 0-f -> a-p. */
function extensionIdFromPath(p: string): string {
  const hex = createHash('sha256').update(p).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode('a'.charCodeAt(0) + parseInt(c, 16))).join('');
}

interface Fixtures {
  context: BrowserContext;
  extensionId: string;
  /** Opens a page at http://lookgo.test/ serving `html` (the extension content scripts run there). */
  openTestPage(html: string): Promise<Page>;
  /** Reads chrome.storage.local[key] through an extension page (no content script runs there). */
  readStorage(key: string): Promise<unknown>;
  /** Writes chrome.storage.local[key] through an extension page. */
  writeStorage(key: string, value: unknown): Promise<void>;
  /**
   * Puts `text` on the system clipboard as if it came from outside the page. Done from an extension page,
   * where no content script / MAIN-world hook is active, so the extension never sees it as a page copy.
   */
  setClipboard(text: string): Promise<void>;
}


export const test = base.extend<Fixtures>({
  context: async ({}, use) => {
    const userDataDir = mkdtempSync(resolve(tmpdir(), 'lookgo-e2e-'));
    const context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      args: [
        `--disable-extensions-except=${DIST}`,
        `--load-extension=${DIST}`,
        // navigator.clipboard needs a secure context; the fake test origin is plain http.
        `--unsafely-treat-insecure-origin-as-secure=${TEST_ORIGIN}`,
      ],
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    await use(context);
    await context.close();
    rmSync(userDataDir, { recursive: true, force: true });
  },

  extensionId: async ({}, use) => {
    await use(extensionIdFromPath(DIST));
  },

  openTestPage: async ({ context }, use) => {
    await use(async (html: string) => {
      const page = await context.newPage();
      await page.route(`${TEST_ORIGIN}/**`, (route) =>
        route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }),
      );
      await page.goto(`${TEST_ORIGIN}/`);
      return page;
    });
  },

  readStorage: async ({ context, extensionId }, use) => {
    await use(async (key: string) => {
      const page = await context.newPage();
      try {
        await page.goto(`chrome-extension://${extensionId}/popup.html`);
        return await page.evaluate(
          async (k) => (await chrome.storage.local.get(k))[k],
          key,
        );
      } finally {
        await page.close();
      }
    });
  },

  writeStorage: async ({ context, extensionId }, use) => {
    await use(async (key: string, value: unknown) => {
      const page = await context.newPage();
      try {
        await page.goto(`chrome-extension://${extensionId}/popup.html`);
        await page.evaluate(async ([k, v]) => chrome.storage.local.set({ [k as string]: v }), [key, value] as const);
      } finally {
        await page.close();
      }
    });
  },

  setClipboard: async ({ context, extensionId }, use) => {
    await use(async (text: string) => {
      const page = await context.newPage();
      try {
        await page.goto(`chrome-extension://${extensionId}/popup.html`);
        await page.bringToFront();
        await page.evaluate((s) => navigator.clipboard.writeText(s), text);
      } finally {
        await page.close();
      }
    });
  },
});

/**
 * Resolves once the content script in `target` has loaded its storage state (before that it ignores copies and
 * pastes). Observes real behaviour instead of waiting a fixed time: a trusted copy-shortcut keydown (no copy event,
 * so lastCopy and the clipboard are untouched) on a throwaway address is only merged into storage `trustedCopy`
 * once the content script is ready. The probe is repeated until it shows up, then trustedCopy is put back as it
 * was. Done once per page/frame.
 */
export async function awaitReady(target: Page | Frame): Promise<void> {
  if (readyTargets.has(target)) return;
  const page = 'mainFrame' in target ? target : target.page();
  const ext = await page.context().newPage();
  try {
    await ext.goto(`chrome-extension://${extensionIdFromPath(DIST)}/popup.html`);
    const readTrusted = () =>
      ext.evaluate(async () => (await chrome.storage.local.get('trustedCopy'))['trustedCopy'] as unknown);
    const before = await readTrusted();
    await page.bringToFront();
    await expect(async () => {
      await target.evaluate((addr) => {
        const el = document.createElement('textarea');
        el.id = '__lookgo_probe__';
        el.value = addr;
        document.body.appendChild(el);
        el.focus();
        el.select();
      }, PROBE_ADDRESS);
      try {
        await page.keyboard.press('ControlOrMeta+Shift+C');
      } finally {
        await target.evaluate(() => document.getElementById('__lookgo_probe__')?.remove());
      }
      const got = (await readTrusted()) as { value: string }[] | undefined;
      expect(got?.some((e) => e.value === PROBE_ADDRESS)).toBe(true);
    }).toPass({ intervals: [100, 200, 300, 500] });
    await ext.evaluate(async (v) => {
      if (v === undefined) await chrome.storage.local.remove('trustedCopy');
      else await chrome.storage.local.set({ trustedCopy: v });
    }, before);
    readyTargets.add(target);
  } finally {
    await ext.close();
  }
}

export { expect } from '@playwright/test';
