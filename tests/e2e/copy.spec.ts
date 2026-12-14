import { test, expect, awaitReady } from './fixtures';

const ADDR = '0x' + 'ab12cd34ef'.repeat(4);
const OTHER = '0x' + '1234567890'.repeat(4);

const page1 = `<!doctype html><body>
<p id="a">收款地址 ${ADDR} 请核对</p>
<p id="b">hello world, no address</p>
<input id="inp" value="${OTHER}">
<button id="btn" onclick="navigator.clipboard.writeText('${ADDR}')">copy</button>
</body>`;

async function selectAndCopy(page: import('@playwright/test').Page, selector: string) {
  await awaitReady(page);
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

test('records copied address from selection', async ({ openTestPage, readStorage }) => {
  const page = await openTestPage(page1);
  await selectAndCopy(page, '#a');
  await expect
    .poll(async () => {
      const rec = (await readStorage('lastCopy')) as { addresses: { value: string }[] } | undefined;
      return rec?.addresses.map((a) => a.value);
    })
    .toEqual([ADDR]);
});

test('records address copied from an input selection', async ({ openTestPage, readStorage }) => {
  const page = await openTestPage(page1);
  await awaitReady(page);
  await page.focus('#inp');
  await page.evaluate(() => (document.getElementById('inp') as HTMLInputElement).select());
  await page.keyboard.press('ControlOrMeta+C');
  await expect
    .poll(async () => {
      const rec = (await readStorage('lastCopy')) as { addresses: { value: string }[] } | undefined;
      return rec?.addresses.map((a) => a.value);
    })
    .toEqual([OTHER]);
});

test('records address written by page copy button', async ({ openTestPage, readStorage }) => {
  const page = await openTestPage(page1);
  await awaitReady(page);
  await page.click('#btn');
  await expect
    .poll(async () => {
      const rec = (await readStorage('lastCopy')) as { addresses: { value: string }[] } | undefined;
      return rec?.addresses.map((a) => a.value);
    })
    .toEqual([ADDR]);
});

test('copying non-address clears record', async ({ openTestPage, readStorage }) => {
  const page = await openTestPage(page1);
  await selectAndCopy(page, '#a');
  await expect.poll(async () => await readStorage('lastCopy')).toBeTruthy();
  await selectAndCopy(page, '#b');
  await expect.poll(async () => await readStorage('lastCopy')).toBeUndefined();
});

test('copied address never becomes known', async ({ openTestPage, readStorage }) => {
  const page = await openTestPage(page1);
  await selectAndCopy(page, '#a');
  await page.click('#btn');
  await expect.poll(async () => await readStorage('lastCopy')).toBeTruthy();
  const known = await readStorage('known');
  expect(known === undefined || (Array.isArray(known) && known.length === 0)).toBe(true);
});

test('setClipboard fixture does not register as a page copy', async ({
  openTestPage,
  readStorage,
  setClipboard,
}) => {
  const page = await openTestPage(page1);
  await setClipboard(ADDR);
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toBe(ADDR);
  expect(await readStorage('lastCopy')).toBeUndefined();
});

const lastCopyValues = async (readStorage: (k: string) => Promise<unknown>) =>
  ((await readStorage('lastCopy')) as { addresses: { value: string }[] } | undefined)?.addresses.map((a) => a.value);

test('page copy handler expanding a shortened address is recorded', async ({ openTestPage, readStorage }) => {
  const page = await openTestPage(`<!doctype html><body>
<p id="s">${ADDR.slice(0, 6)}…${ADDR.slice(-4)}</p>
<script>
document.addEventListener('copy', (e) => {
  e.preventDefault();
  e.clipboardData.setData('text/plain', '${ADDR}');
});
</script>
</body>`);
  await selectAndCopy(page, '#s');
  await expect.poll(() => lastCopyValues(readStorage)).toEqual([ADDR]);
});

test('records address cut from an input', async ({ openTestPage, readStorage }) => {
  const page = await openTestPage(page1);
  await awaitReady(page);
  await page.focus('#inp');
  await page.evaluate(() => (document.getElementById('inp') as HTMLInputElement).select());
  await page.keyboard.press('ControlOrMeta+X');
  await expect(page.locator('#inp')).toHaveValue('');
  await expect.poll(() => lastCopyValues(readStorage)).toEqual([OTHER]);
});

test('records address copied from an input inside a shadow root', async ({ openTestPage, readStorage }) => {
  const page = await openTestPage(`<!doctype html><body>
<p id="a">${ADDR}</p>
<x-field id="h"></x-field>
<script>
document.getElementById('h').attachShadow({ mode: 'open' }).innerHTML = '<input id="si" value="${OTHER}">';
</script>
</body>`);
  await selectAndCopy(page, '#a');
  await expect.poll(() => lastCopyValues(readStorage)).toEqual([ADDR]);
  await page.evaluate(() => {
    const inp = document.getElementById('h')!.shadowRoot!.getElementById('si') as HTMLInputElement;
    inp.focus();
    inp.select();
  });
  await page.keyboard.press('ControlOrMeta+C');
  await expect.poll(() => lastCopyValues(readStorage)).toEqual([OTHER]);
});

test('copy record keeps at most 5 addresses', async ({ openTestPage, readStorage }) => {
  const many = Array.from({ length: 7 }, (_, i) => '0x' + String(i + 1).repeat(40));
  const page = await openTestPage(`<!doctype html><body><p id="m">${many.join(' ')}</p></body>`);
  await selectAndCopy(page, '#m');
  await expect.poll(() => lastCopyValues(readStorage)).toEqual(many.slice(0, 5));
});
