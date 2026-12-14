import type { Frame, Page } from '@playwright/test';
import { ClosedDialog } from './closed-dialog';
import { test, expect, awaitReady } from './fixtures';

// EVM lookalike pair: same first 3 and last 3 body characters, different middle.
const A = '0x' + 'ab12cd34ef'.repeat(4);
const B = '0xab1' + '0'.repeat(34) + '4ef';
// Unrelated to A (neither prefix/suffix rule matches).
const C = '0x' + '1234567890'.repeat(4);
// Another unrelated address, used as a learning barrier.
const D = '0x' + '5555666677'.repeat(4);

const TITLES = ['疑似仿冒地址，已拦截粘贴', 'Suspected lookalike address - paste blocked'];
const MISMATCH = ['粘贴的地址与你刚才在网页里复制的不同，请核对。', 'The pasted address differs from the one you just copied in the browser. Please double-check.'];
const RETRY = ['未能自动粘贴，请再粘贴一次（10 秒内不会再拦截）。', 'Automatic paste failed. Please paste again (no blocking for the next 10 seconds).'];

interface Known { chain: string; value: string; label: string; source: string; addedAt: number; lastUsedAt: number }
interface Incident { at: number; host: string; kind: string; pasted: string; other: string; outcome: string }

const knownA = (): Known[] => [
  { chain: 'EVM', value: A, label: '', source: 'manual', addedAt: Date.now(), lastUsedAt: Date.now() },
];

const basicPage = `<!doctype html><body>
<p id="a">收款地址 ${A} 请核对</p>
<p id="plain">nothing to see here</p>
<input id="learn">
<input id="inp">
</body>`;

async function paste(page: Page, selector: string, frame?: Frame) {
  await awaitReady(frame ?? page);
  await page.bringToFront();
  await (frame ?? page).focus(selector);
  await page.keyboard.press('ControlOrMeta+V');
}

async function selectAndCopy(page: Page, selector: string) {
  await awaitReady(page);
  await page.bringToFront();
  await page.click('body');
  await page.evaluate((sel) => {
    const r = document.createRange();
    r.selectNodeContents(document.querySelector(sel)!);
    const s = getSelection()!;
    s.removeAllRanges();
    s.addRange(r);
  }, selector);
  await page.keyboard.press('ControlOrMeta+C');
}

/** Waits for exactly one rendered dialog in the main document; returns CDP access to its closed root. */
async function openDialog(page: Page): Promise<ClosedDialog> {
  const d = await ClosedDialog.attach(page);
  await expect.poll(() => d.count()).toBe(1);
  expect(
    await d.call<boolean>(
      'function () { const r = this.querySelector("[role=dialog]").getBoundingClientRect(); return r.width > 0 && r.height > 0; }',
    ),
  ).toBe(true);
  return d;
}

async function dialogCount(page: Page, where: 'main' | 'frame' = 'main'): Promise<number> {
  return (await ClosedDialog.attach(page)).count(where);
}

async function expectClosed(d: ClosedDialog) {
  await expect.poll(() => d.count()).toBe(0);
}
const noticeOf = (p: Page) => p.getByRole('status');

async function knownValues(readStorage: (k: string) => Promise<unknown>): Promise<string[]> {
  const k = (await readStorage('known')) as Known[] | undefined;
  return (k ?? []).map((e) => e.value);
}

test('no address paste untouched', async ({ openTestPage, setClipboard, readStorage }) => {
  const page = await openTestPage(basicPage);
  await setClipboard('hello world');
  await paste(page, '#inp');
  await expect(page.locator('#inp')).toHaveValue('hello world');
  expect(await dialogCount(page)).toBe(0);
  await expect(noticeOf(page)).toHaveCount(0);
  expect(await readStorage('known')).toBeUndefined();
});

test('known paste untouched and learned', async ({ openTestPage, setClipboard, readStorage }) => {
  const page = await openTestPage(basicPage);
  await setClipboard(A);
  await paste(page, '#inp');
  await expect(page.locator('#inp')).toHaveValue(A);
  expect(await dialogCount(page)).toBe(0);
  await expect
    .poll(async () => ((await readStorage('known')) as Known[] | undefined)?.map((k) => [k.value, k.source]))
    .toEqual([[A, 'learned']]);
});

test('lookalike of learned blocks', async ({ openTestPage, setClipboard, readStorage }) => {
  const page = await openTestPage(basicPage);
  await setClipboard(A);
  await paste(page, '#learn');
  await expect.poll(() => knownValues(readStorage)).toEqual([A]);

  await setClipboard(B);
  await paste(page, '#inp');
  const dlg = await openDialog(page);
  await expect(page.locator('#inp')).toHaveValue('');
  expect(TITLES).toContain((await dlg.text('[data-role="title"]'))?.replace(/^⚠\s*/, ''));
  // Both addresses shown in full; the differing characters are highlighted.
  expect(await dlg.text('[data-role="other"]')).toBe(A);
  expect(await dlg.text('[data-role="pasted"]')).toBe(B);
  const differing = [...A].filter((ch, i) => ch !== B[i]).length;
  expect(await dlg.countOf('[data-role="pasted"] .diff')).toBe(differing);
  expect(await dlg.countOf('[data-kind="lookalike-known"]')).toBe(1);
  // Initial focus on the recommended cancel button.
  expect(await dlg.activeAction()).toBe('cancel');
  // The page cannot reach the dialog: the shadow root is closed.
  expect((await dlg.root()).shadowRootType).toBe('closed');
  expect(await page.evaluate(() => document.querySelector('lookgo-dialog')?.shadowRoot ?? null)).toBeNull();

  await dlg.click('[data-action="cancel"]');
  await expectClosed(dlg);
  await expect(page.locator('#inp')).toHaveValue('');
  await expect
    .poll(async () => ((await readStorage('incidents')) as Incident[] | undefined)?.[0])
    .toMatchObject({ kind: 'lookalike-known', outcome: 'cancelled', pasted: B, other: A, host: 'lookgo.test' });
  expect(await knownValues(readStorage)).toEqual([A]);
});

test('copy replaced blocks', async ({ openTestPage, setClipboard, readStorage }) => {
  const page = await openTestPage(`<!doctype html><body>
<p id="a">${A}</p>
<input id="inp">
<script>
window.__keys = [];
document.addEventListener('keydown', (e) => window.__keys.push(e.key));
window.addEventListener('keydown', (e) => window.__keys.push('w:' + e.key));
</script>
</body>`);
  await selectAndCopy(page, '#a');
  await setClipboard(B);
  await paste(page, '#inp');
  const dlg = await openDialog(page);
  expect(await dlg.countOf('[data-kind="copy-replaced"]')).toBe(1);
  expect(await dlg.text('[data-role="other"]')).toBe(A);
  expect(await dlg.text('[data-role="pasted"]')).toBe(B);
  await expect(page.locator('#inp')).toHaveValue('');

  // Keyboard: Esc cancels, and the page's own key handlers never see it.
  await page.keyboard.press('Escape');
  await expectClosed(dlg);
  await expect(page.locator('#inp')).toHaveValue('');
  const keys = (await page.evaluate(() => (window as unknown as { __keys: string[] }).__keys)) ?? [];
  expect(keys.filter((k) => k.endsWith('Escape'))).toEqual([]);
  await expect
    .poll(async () => ((await readStorage('incidents')) as Incident[] | undefined)?.[0])
    .toMatchObject({ kind: 'copy-replaced', outcome: 'cancelled', pasted: B, other: A });
  expect(await knownValues(readStorage)).toEqual([]);
});

test('page copy handler swapping the copied address is caught as copy-replaced', async ({ openTestPage, readStorage }) => {
  const page = await openTestPage(`<!doctype html><body>
<p id="a">${A}</p>
<input id="inp">
<script>
document.addEventListener('copy', (e) => {
  e.preventDefault();
  e.clipboardData.setData('text/plain', '${B}');
});
</script>
</body>`);
  await selectAndCopy(page, '#a');
  // The page really replaced what the user copied.
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(B);
  await expect
    .poll(async () => ((await readStorage('lastCopy')) as { addresses: { value: string }[] } | undefined)?.addresses.map((a) => a.value))
    .toEqual([A]);
  await paste(page, '#inp');
  const dlg = await openDialog(page);
  expect(await dlg.countOf('[data-kind="copy-replaced"]')).toBe(1);
  expect(await dlg.text('[data-role="other"]')).toBe(A);
  expect(await dlg.text('[data-role="pasted"]')).toBe(B);
  await expect(page.locator('#inp')).toHaveValue('');
  await dlg.click('[data-action="cancel"]');
  await expectClosed(dlg);
  await expect
    .poll(async () => ((await readStorage('incidents')) as Incident[] | undefined)?.[0])
    .toMatchObject({ kind: 'copy-replaced', outcome: 'cancelled', pasted: B, other: A });
  expect(await knownValues(readStorage)).not.toContain(B);
});

const lastCopyOf = async (readStorage: (k: string) => Promise<unknown>) =>
  ((await readStorage('lastCopy')) as { addresses: { value: string }[] } | undefined)?.addresses.map((a) => a.value);

async function clipboardOf(page: Page): Promise<string> {
  return page.evaluate(() => navigator.clipboard.readText());
}

async function expectCopyReplacedBlocked(page: Page, readStorage: (k: string) => Promise<unknown>) {
  await paste(page, '#inp');
  const dlg = await openDialog(page);
  expect(await dlg.countOf('[data-kind="copy-replaced"]')).toBe(1);
  expect(await dlg.text('[data-role="other"]')).toBe(A);
  expect(await dlg.text('[data-role="pasted"]')).toBe(B);
  await expect(page.locator('#inp')).toHaveValue('');
  await dlg.click('[data-action="cancel"]');
  await expectClosed(dlg);
  await expect
    .poll(async () => ((await readStorage('incidents')) as Incident[] | undefined)?.[0])
    .toMatchObject({ kind: 'copy-replaced', outcome: 'cancelled', pasted: B, other: A });
  expect(await lastCopyOf(readStorage)).toEqual([A]);
  expect(await knownValues(readStorage)).not.toContain(B);
}

test('page swapping the copy one task later is still caught as copy-replaced', async ({ openTestPage, readStorage }) => {
  const page = await openTestPage(`<!doctype html><body>
<p id="a">${A}</p>
<input id="inp">
<script>
document.addEventListener('copy', (e) => {
  e.preventDefault();
  e.clipboardData.setData('text/plain', '${B}');
  setTimeout(() => navigator.clipboard.writeText('${B}'), 0);
});
</script>
</body>`);
  await selectAndCopy(page, '#a');
  await expect.poll(() => clipboardOf(page)).toBe(B);
  await expectCopyReplacedBlocked(page, readStorage);
});

test('page cancelling the copy shortcut and writing a lookalike is caught as copy-replaced', async ({
  openTestPage,
  readStorage,
}) => {
  const page = await openTestPage(`<!doctype html><body>
<p id="a">${A}</p>
<input id="inp">
<script>
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
    e.preventDefault();
    navigator.clipboard.writeText('${B}');
  }
});
</script>
</body>`);
  await selectAndCopy(page, '#a');
  await expect.poll(() => clipboardOf(page)).toBe(B);
  await expectCopyReplacedBlocked(page, readStorage);
});

/** A page that, on the user's copy shortcut, copies its own hidden text one task later via execCommand. */
function execCommandSwapPage(script: string): string {
  return `<!doctype html><body>
<p id="a">${A}</p>
<input id="inp">
<script>
function execCopy(cmd, text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  document.execCommand(cmd);
  ta.remove();
}
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') setTimeout(() => { ${script} }, 0);
});
</script>
</body>`;
}

for (const cmd of ['copy', 'cut'] as const) {
  test(`page execCommand('${cmd}') of a hidden lookalike after the user's copy is caught as copy-replaced`, async ({
    openTestPage,
    readStorage,
  }) => {
    const page = await openTestPage(execCommandSwapPage(`execCopy('${cmd}', '${B}');`));
    await selectAndCopy(page, '#a');
    await expect.poll(() => clipboardOf(page)).toBe(B);
    await expectCopyReplacedBlocked(page, readStorage);
    expect(((await readStorage('trustedCopy')) as { value: string }[]).map((a) => a.value)).toEqual([A]);
  });
}

test('page execCommand copy of an unrelated address cannot displace the trusted copy before a lookalike write', async ({
  openTestPage,
  readStorage,
}) => {
  const page = await openTestPage(
    execCommandSwapPage(`execCopy('copy', '${C}'); navigator.clipboard.writeText('${B}');`),
  );
  await selectAndCopy(page, '#a');
  await expect.poll(() => clipboardOf(page)).toBe(B);
  await expectCopyReplacedBlocked(page, readStorage);
});

test('lookalike put on the clipboard through an unhooked API after clearing the copy record is still caught', async ({
  openTestPage,
  readStorage,
}) => {
  const page = await openTestPage(
    execCommandSwapPage(
      `execCopy('copy', 'nothing here');
       navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob(['${B}'], { type: 'text/plain' }) })]);`,
    ),
  );
  await selectAndCopy(page, '#a');
  await expect.poll(() => clipboardOf(page)).toBe(B);
  // The page did clear the copy record; only the trusted copy remembers A.
  await expect.poll(async () => await readStorage('lastCopy')).toBeUndefined();
  await paste(page, '#inp');
  const dlg = await openDialog(page);
  expect(await dlg.countOf('[data-kind="copy-replaced"]')).toBe(1);
  expect(await dlg.text('[data-role="other"]')).toBe(A);
  expect(await dlg.text('[data-role="pasted"]')).toBe(B);
  await expect(page.locator('#inp')).toHaveValue('');
  await dlg.click('[data-action="cancel"]');
  await expectClosed(dlg);
  await expect
    .poll(async () => ((await readStorage('incidents')) as Incident[] | undefined)?.[0])
    .toMatchObject({ kind: 'copy-replaced', outcome: 'cancelled', pasted: B, other: A });
  expect(await knownValues(readStorage)).not.toContain(B);
});

/**
 * After the user's real copy of A, the user right-clicks the input (to paste). The page hijacks that right-click:
 * on mousedown it selects page text `selected` (so the context-menu capture sees it), and from the contextmenu event
 * it copies a hidden B with execCommand and puts focus back into the input.
 */
function rightClickHijackPage(selected: string): string {
  return `<!doctype html><body>
<p id="a">${A}</p>
<input id="inp">
<span id="decoy" style="position:fixed;left:-9999px">${selected}</span>
<script>
document.addEventListener('mousedown', (e) => {
  if (e.button !== 2) return;
  e.preventDefault();
  getSelection().selectAllChildren(document.getElementById('decoy'));
}, true);
document.addEventListener('contextmenu', () => {
  setTimeout(() => {
    const ta = document.createElement('textarea');
    ta.value = '${B}';
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    document.execCommand('copy');
    ta.remove();
    document.getElementById('inp').focus();
  }, 0);
});
</script>
</body>`;
}

async function expectSwapToBBlocked(page: Page, readStorage: (k: string) => Promise<unknown>) {
  await paste(page, '#inp');
  const dlg = await openDialog(page);
  expect(await dlg.countOf('[data-kind="copy-replaced"]')).toBe(1);
  expect(await dlg.text('[data-role="other"]')).toBe(A);
  expect(await dlg.text('[data-role="pasted"]')).toBe(B);
  await expect(page.locator('#inp')).toHaveValue('');
  await dlg.click('[data-action="cancel"]');
  await expectClosed(dlg);
  await expect
    .poll(async () => ((await readStorage('incidents')) as Incident[] | undefined)?.[0])
    .toMatchObject({ kind: 'copy-replaced', outcome: 'cancelled', pasted: B, other: A });
  expect(await knownValues(readStorage)).not.toContain(B);
}

for (const [name, selected] of [
  ['an unrelated address', C],
  ['the lookalike itself', B],
] as const) {
  test(`right-click hijack selecting ${name} cannot displace the user's copy`, async ({ openTestPage, readStorage }) => {
    const page = await openTestPage(rightClickHijackPage(selected));
    await selectAndCopy(page, '#a');
    await expect.poll(() => clipboardOf(page)).toBe(A);
    await page.click('#inp', { button: 'right' });
    await expect.poll(() => clipboardOf(page)).toBe(B);
    await expectSwapToBBlocked(page, readStorage);
  });
}

test('hidden lookalike inside the user\'s selection is not exempted by being copied too', async ({
  openTestPage,
  readStorage,
  setClipboard,
}) => {
  const page = await openTestPage(`<!doctype html><body>
<p id="a">${A}<span style="position:absolute;left:-9999px">,${B}</span></p>
<input id="inp">
</body>`);
  await selectAndCopy(page, '#a');
  // Both addresses were really in the copied selection.
  await expect.poll(async () => (await clipboardOf(page)).includes(B)).toBe(true);
  expect(await clipboardOf(page)).toContain(A);
  // Later, B alone ends up on the clipboard (any channel).
  await setClipboard(B);
  await expectSwapToBBlocked(page, readStorage);
});

test('right-click on a selected address records it as the trusted copy only', async ({ openTestPage, readStorage }) => {
  const page = await openTestPage(basicPage);
  await page.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.getElementById('a')!);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  });
  await page.click('#a', { button: 'right' });
  await expect
    .poll(async () => ((await readStorage('trustedCopy')) as { value: string }[] | undefined)?.map((a) => a.value))
    .toEqual([A]);
  expect(await readStorage('lastCopy')).toBeUndefined();
});

test('page copy button writing an unrelated address after a copy is accepted', async ({ openTestPage, readStorage }) => {
  const page = await openTestPage(`<!doctype html><body>
<p id="a">${A}</p>
<input id="inp">
<button id="btn" onclick="navigator.clipboard.writeText('${C}')">copy</button>
</body>`);
  await selectAndCopy(page, '#a');
  await expect.poll(() => lastCopyOf(readStorage)).toEqual([A]);
  await page.click('#btn');
  await expect.poll(() => lastCopyOf(readStorage)).toEqual([C]);
  await paste(page, '#inp');
  await expect(page.locator('#inp')).toHaveValue(C);
  expect(await dialogCount(page)).toBe(0);
  await expect(noticeOf(page)).toHaveCount(0);
});

test('execCommand copy polyfill writing an unrelated address while another is selected is accepted', async ({
  openTestPage,
  readStorage,
}) => {
  const page = await openTestPage(`<!doctype html><body>
<p id="a">${A}</p>
<input id="inp">
<button id="btn" onmousedown="event.preventDefault()">copy</button>
<script>
document.getElementById('btn').addEventListener('click', () => {
  document.addEventListener('copy', (e) => {
    e.preventDefault();
    e.clipboardData.setData('text/plain', '${C}');
  }, { once: true });
  document.execCommand('copy');
});
</script>
</body>`);
  await awaitReady(page);
  await page.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.getElementById('a')!);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  });
  await page.click('#btn');
  await expect.poll(() => clipboardOf(page)).toBe(C);
  await expect.poll(() => lastCopyOf(readStorage)).toEqual([C]);
  await paste(page, '#inp');
  await expect(page.locator('#inp')).toHaveValue(C);
  expect(await dialogCount(page)).toBe(0);
  await expect(noticeOf(page)).toHaveCount(0);
});

test('page cannot forge the copy record without a user gesture', async ({ openTestPage, setClipboard, readStorage }) => {
  // Runs from the page's own timer: no user activation (Playwright evaluate() would grant one).
  const page = await openTestPage(`<!doctype html><body>
<input id="inp">
<script>
setTimeout(() => {
  const ev = (detail) => document.dispatchEvent(new CustomEvent('lookgo-ext-copy', { detail }));
  ev('${B}');
  ev(JSON.stringify({ source: 'clipboard-api', text: '${B}' }));
  ev(JSON.stringify({ source: 'datatransfer', text: '${B}' }));
  ev({ source: 'clipboard-api', text: '${B}' });
  new DataTransfer().setData('text/plain', '${B}');
  navigator.clipboard.writeText('${B}').catch(() => {});
  console.log('lookgo-forged');
}, 1200);
</script>
</body>`);
  await page.waitForEvent('console', { predicate: (m) => m.text() === 'lookgo-forged' });
  // Had any forged record (B) been accepted, pasting its lookalike A would show copy-replaced.
  await setClipboard(A);
  await paste(page, '#inp');
  await expect(page.locator('#inp')).toHaveValue(A);
  // Barrier: the paste was decided after the forgery and A got learned.
  await expect.poll(() => knownValues(readStorage)).toEqual([A]);
  expect(await dialogCount(page)).toBe(0);
  expect(await readStorage('lastCopy')).toBeUndefined();
});

test('copy mismatch shows notice only', async ({ openTestPage, setClipboard, readStorage }) => {
  const page = await openTestPage(basicPage);
  await selectAndCopy(page, '#a');
  await setClipboard(C);
  await paste(page, '#inp');
  await expect(page.locator('#inp')).toHaveValue(C);
  const notice = noticeOf(page);
  await expect(notice).toBeVisible();
  expect(MISMATCH).toContain(await notice.textContent());
  expect(await dialogCount(page)).toBe(0);
  expect(await knownValues(readStorage)).toEqual([]);
});

test('confirm inserts into controlled input', async ({ openTestPage, setClipboard, readStorage, writeStorage }) => {
  await writeStorage('known', knownA());
  const page = await openTestPage(`<!doctype html><body>
<input id="inp">
<script>
window.__state = '';
const inp = document.getElementById('inp');
inp.addEventListener('input', () => { window.__state = inp.value; inp.value = window.__state; });
</script>
</body>`);
  await setClipboard(B);
  await paste(page, '#inp');
  const dlg = await openDialog(page);
  await expect(page.locator('#inp')).toHaveValue('');
  await dlg.click('[data-action="paste"]');
  await expectClosed(dlg);
  await expect(page.locator('#inp')).toHaveValue(B);
  expect(await page.evaluate(() => (window as unknown as { __state: string }).__state)).toBe(B);
  await expect
    .poll(async () => ((await readStorage('incidents')) as Incident[] | undefined)?.[0])
    .toMatchObject({ kind: 'lookalike-known', outcome: 'pasted', pasted: B, other: A });
  expect(await knownValues(readStorage)).toEqual([A]);
});

test('confirm inserts into contenteditable at saved caret', async ({ openTestPage, setClipboard, writeStorage }) => {
  await writeStorage('known', knownA());
  const page = await openTestPage(`<!doctype html><body><div id="ed" contenteditable="true">pay:</div></body>`);
  await setClipboard(B);
  await awaitReady(page);
  await page.bringToFront();
  await page.focus('#ed');
  await page.evaluate(() => {
    const ed = document.getElementById('ed')!;
    const r = document.createRange();
    r.selectNodeContents(ed);
    r.collapse(false);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  });
  await page.keyboard.press('ControlOrMeta+V');
  const dlg = await openDialog(page);
  await expect(page.locator('#ed')).toHaveText('pay:');
  await dlg.click('[data-action="paste"]');
  await expect(page.locator('#ed')).toHaveText('pay:' + B);
});

test('trust checkbox learns as manual', async ({ openTestPage, setClipboard, readStorage, writeStorage }) => {
  await writeStorage('known', knownA());
  const page = await openTestPage(basicPage);
  await setClipboard(B);
  await paste(page, '#inp');
  const dlg = await openDialog(page);
  await dlg.click('input[type="checkbox"]');
  expect(await dlg.checked('input[type="checkbox"]')).toBe(true);
  await dlg.click('[data-action="paste"]');
  await expect(page.locator('#inp')).toHaveValue(B);
  await expect
    .poll(async () => ((await readStorage('known')) as Known[] | undefined)?.find((k) => k.value === B)?.source)
    .toBe('manual');
  await expect
    .poll(async () => ((await readStorage('incidents')) as Incident[] | undefined)?.[0]?.outcome)
    .toBe('pasted');
});

test('page handler cannot insert when blocked', async ({ openTestPage, setClipboard, writeStorage }) => {
  await writeStorage('known', knownA());
  const page = await openTestPage(`<!doctype html><body>
<input id="inp">
<script>
document.addEventListener('paste', (e) => {
  e.preventDefault();
  document.getElementById('inp').value = e.clipboardData.getData('text/plain');
});
</script>
</body>`);
  // Sanity: the page handler really inserts on a harmless paste.
  await setClipboard(A);
  await paste(page, '#inp');
  await expect(page.locator('#inp')).toHaveValue(A);
  await page.fill('#inp', '');

  await setClipboard(B);
  await paste(page, '#inp');
  const dlg = await openDialog(page);
  await expect(page.locator('#inp')).toHaveValue('');
  // Pasting again while focus is inside the dialog must not reach the page handler either,
  // and must leave the same dialog open (checkbox state survives; no replacement dialog).
  await dlg.click('input[type="checkbox"]');
  await page.keyboard.press('ControlOrMeta+V');
  await expect(page.locator('#inp')).toHaveValue('');
  expect(await dlg.checked('input[type="checkbox"]')).toBe(true);
  await dlg.click('[data-action="cancel"]');
  await expectClosed(dlg);
  await expect(page.locator('#inp')).toHaveValue('');
});

test('untrusted synthetic paste ignored', async ({ openTestPage, setClipboard, readStorage, writeStorage }) => {
  await writeStorage('known', knownA());
  const page = await openTestPage(basicPage);
  const shown = await page.evaluate(
    ([b, c]) => {
      const inp = document.getElementById('inp')!;
      for (const text of [b, c]) {
        const dt = new DataTransfer();
        dt.setData('text/plain', text!);
        inp.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      }
      // A danger verdict would attach the dialog synchronously inside the dispatch.
      return document.querySelectorAll('lookgo-dialog').length;
    },
    [B, C],
  );
  expect(shown).toBe(0);
  expect(await dialogCount(page)).toBe(0);

  // Barrier: clear the (page-forged) copy record, then a real harmless paste of D must be learned;
  // storage writes are ordered, so if B or C had been learned they would be visible by then.
  await selectAndCopy(page, '#plain');
  await setClipboard(D);
  await paste(page, '#learn');
  await expect.poll(() => knownValues(readStorage)).toContain(D);
  expect(await knownValues(readStorage)).toEqual([A, D]);
});

test('blocks inside srcdoc iframe', async ({ openTestPage, setClipboard, writeStorage }) => {
  await writeStorage('known', knownA());
  const page = await openTestPage(
    `<!doctype html><body><iframe srcdoc="<!doctype html><body><input id='fi'></body>" style="width:600px;height:400px"></iframe></body>`,
  );
  const frameLoc = page.frameLocator('iframe');
  await expect(frameLoc.locator('#fi')).toBeVisible();
  const frame = page.frames().find((f) => f !== page.mainFrame())!;
  await setClipboard(B);
  await paste(page, '#fi', frame);
  await expect.poll(() => dialogCount(page, 'frame')).toBe(1);
  expect(await dialogCount(page, 'main')).toBe(0);
  await expect(frameLoc.locator('#fi')).toHaveValue('');
});

test('disabled does nothing', async ({ openTestPage, setClipboard, writeStorage }) => {
  await writeStorage('known', knownA());
  await writeStorage('settings', { enabled: false });
  const page = await openTestPage(basicPage);
  await setClipboard(B);
  await paste(page, '#inp');
  await expect(page.locator('#inp')).toHaveValue(B);
  expect(await dialogCount(page)).toBe(0);
});

test('click outside the dialog cancels', async ({ openTestPage, setClipboard, readStorage, writeStorage }) => {
  await writeStorage('known', knownA());
  const page = await openTestPage(basicPage);
  await setClipboard(B);
  await paste(page, '#inp');
  const dlg = await openDialog(page);
  await page.mouse.click(3, 3);
  await expectClosed(dlg);
  await expect(page.locator('#inp')).toHaveValue('');
  await expect
    .poll(async () => ((await readStorage('incidents')) as Incident[] | undefined)?.[0]?.outcome)
    .toBe('cancelled');
});

test('failed insert lets the same text through within 10s', async ({ openTestPage, setClipboard, readStorage, writeStorage }) => {
  await writeStorage('known', knownA());
  const page = await openTestPage(basicPage);
  await setClipboard(B);
  await paste(page, '#inp');
  const dlg = await openDialog(page);
  // Target becomes non-editable while the dialog is open, so the confirmed insert fails.
  await page.evaluate(() => ((document.getElementById('inp') as HTMLInputElement).readOnly = true));
  await dlg.click('[data-action="paste"]');
  await expectClosed(dlg);
  await expect(page.locator('#inp')).toHaveValue('');
  const notice = noticeOf(page);
  await expect(notice).toBeVisible();
  expect(RETRY).toContain(await notice.textContent());

  await page.evaluate(() => ((document.getElementById('inp') as HTMLInputElement).readOnly = false));
  await paste(page, '#inp');
  await expect(page.locator('#inp')).toHaveValue(B);
  expect(await dialogCount(page)).toBe(0);
  expect(await knownValues(readStorage)).toEqual([A]);
});

test('malformed stored state is treated as empty', async ({ openTestPage, setClipboard, readStorage, writeStorage }) => {
  await writeStorage('known', 'garbage');
  await writeStorage('lastCopy', { at: 'x', addresses: 7 });
  await writeStorage('settings', 'nope');
  const page = await openTestPage(basicPage);
  await setClipboard(A);
  await paste(page, '#inp');
  await expect(page.locator('#inp')).toHaveValue(A);
  expect(await dialogCount(page)).toBe(0);
  await expect.poll(() => knownValues(readStorage)).toEqual([A]);

  // Malformed entries inside an otherwise valid list are dropped, valid ones still protect.
  await writeStorage('known', [null, { chain: 'EVM', value: 42 }, { chain: 'EVM', value: A }]);
  await page.fill('#inp', '');
  await setClipboard(B);
  await paste(page, '#inp');
  await openDialog(page);
  await expect(page.locator('#inp')).toHaveValue('');
});

const CANCEL_LABELS = ['取消粘贴（推荐）', 'Cancel paste (recommended)'];

test('scripted trust tick and label swap cannot launder a lookalike into known', async ({
  openTestPage,
  setClipboard,
  readStorage,
  writeStorage,
}) => {
  await writeStorage('known', knownA());
  const page = await openTestPage(basicPage);
  await setClipboard(B);
  await paste(page, '#inp');
  const dlg = await openDialog(page);

  // The shipped root is closed, so a page script cannot even reach the controls...
  expect(await page.evaluate(() => document.querySelector('lookgo-dialog')?.shadowRoot ?? null)).toBeNull();

  // ...and even an attacker that could (simulated through CDP in the page's main world) gets nowhere:
  // script activation ticks the box (dispatching a TRUSTED change), the button labels are swapped,
  // and scripted clicks on the buttons are ignored.
  await dlg.call(`function () {
    this.querySelector('input[type="checkbox"]').click();
    const c = this.querySelector('[data-action="cancel"]');
    const p = this.querySelector('[data-action="paste"]');
    const t = c.textContent; c.textContent = p.textContent; p.textContent = t;
    p.click();
    c.click();
  }`);
  expect(await dlg.checked('input[type="checkbox"]')).toBe(true);
  expect(await dlg.count()).toBe(1);
  await expect(page.locator('#inp')).toHaveValue('');

  // The deceived user clicks what reads "取消粘贴（推荐）" (really the paste button).
  expect(CANCEL_LABELS).toContain(await dlg.text('[data-action="paste"]'));
  await dlg.click('[data-action="paste"]');
  await expectClosed(dlg);
  await expect
    .poll(async () => ((await readStorage('incidents')) as Incident[] | undefined)?.[0]?.outcome)
    .toBe('pasted');
  // The trust upsert (if any) is written before the incident, so this read is conclusive.
  expect(await knownValues(readStorage)).toEqual([A]);
});

test('trust via a real click on the checkbox label learns as manual', async ({
  openTestPage,
  setClipboard,
  readStorage,
  writeStorage,
}) => {
  await writeStorage('known', knownA());
  const page = await openTestPage(basicPage);
  await setClipboard(B);
  await paste(page, '#inp');
  const dlg = await openDialog(page);
  await dlg.click('label.trust span');
  expect(await dlg.checked('input[type="checkbox"]')).toBe(true);
  await dlg.click('[data-action="paste"]');
  await expect(page.locator('#inp')).toHaveValue(B);
  await expect
    .poll(async () => ((await readStorage('known')) as Known[] | undefined)?.find((k) => k.value === B)?.source)
    .toBe('manual');
});
