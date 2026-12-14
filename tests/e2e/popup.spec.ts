import { test, expect } from './fixtures';

const TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const EVM = '0x' + 'ab12cd34ef'.repeat(4);
const HOSTILE = '<img src=x onerror=alert(1)>';

interface Known { chain: string; value: string; label: string; source: string; addedAt: number; lastUsedAt: number }

const known = (over: Partial<Known> & Pick<Known, 'chain' | 'value'>): Known => ({
  label: '', source: 'manual', addedAt: 1, lastUsedAt: 1, ...over,
});

test('toggle writes settings', async ({ context, extensionId, readStorage }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  const sw = page.locator('#enabled');
  await expect(sw).toBeChecked();
  await sw.uncheck();
  await expect.poll(() => readStorage('settings')).toEqual({ enabled: false });
  await sw.check();
  await expect.poll(() => readStorage('settings')).toEqual({ enabled: true });
});

test('add manual address with label', async ({ context, extensionId, readStorage }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.fill('#add-address', ` ${TRON} `);
  await page.fill('#add-label', '财务 USDT');
  await page.click('#add-btn');
  await expect(page.locator('#known-list li')).toHaveCount(1);
  await expect(page.locator('#known-list li')).toContainText('TR7NHq…Lj6t');
  const list = (await readStorage('known')) as Known[];
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ chain: 'TRON', value: TRON, label: '财务 USDT', source: 'manual' });
  await expect(page.locator('#add-address')).toHaveValue('');
});

test('invalid address rejected', async ({ context, extensionId, readStorage }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.fill('#add-address', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6x'); // bad checksum
  await page.click('#add-btn');
  await expect(page.locator('#add-error')).toHaveText('不是有效的 TRON / EVM 地址');
  await expect(page.locator('#known-list li')).toHaveCount(0);
  expect(await readStorage('known')).toBeUndefined();
});

test('delete known address', async ({ context, extensionId, writeStorage, readStorage }) => {
  await writeStorage('known', [
    known({ chain: 'TRON', value: TRON, label: 'a' }),
    known({ chain: 'EVM', value: EVM, label: 'b', source: 'learned' }),
  ]);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(page.locator('#known-list li')).toHaveCount(2);
  await page.locator('#known-list li', { hasText: '0xab12' }).locator('button.del').click();
  await expect(page.locator('#known-list li')).toHaveCount(1);
  const list = (await readStorage('known')) as Known[];
  expect(list.map((k) => k.value)).toEqual([TRON]);
});

test('editing label of a learned entry keeps its source', async ({ context, extensionId, writeStorage, readStorage }) => {
  await writeStorage('known', [known({ chain: 'EVM', value: EVM, label: '', source: 'learned', lastUsedAt: 5 })]);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  const input = page.locator('#known-list li input.label');
  await input.fill('供应商');
  await input.blur();
  await expect.poll(async () => ((await readStorage('known')) as Known[])[0]?.label).toBe('供应商');
  const [k] = (await readStorage('known')) as Known[];
  expect(k).toMatchObject({ source: 'learned', lastUsedAt: 5, value: EVM });
});

test('hostile label and host render as literal text', async ({ context, extensionId, writeStorage }) => {
  await writeStorage('known', [known({ chain: 'EVM', value: EVM, label: HOSTILE })]);
  await writeStorage('incidents', [
    { at: 1000, host: HOSTILE, kind: 'lookalike-known', pasted: EVM, other: EVM, outcome: 'cancelled' },
  ]);
  const page = await context.newPage();
  let dialogs = 0;
  page.on('dialog', () => dialogs++);
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(page.locator('#known-list li input.label')).toHaveValue(HOSTILE);
  await expect(page.locator('#incident-list li')).toContainText(HOSTILE);
  expect(await page.locator('img').count()).toBe(0);
  expect(dialogs).toBe(0);
});

test('malformed storage does not crash popup', async ({ context, extensionId, writeStorage }) => {
  await writeStorage('known', 'junk');
  await writeStorage('incidents', [null, 5, { at: 'x' }]);
  await writeStorage('settings', 7);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(page.locator('#enabled')).toBeChecked();
  await expect(page.locator('#known-list li')).toHaveCount(0);
  await expect(page.locator('#incident-list li')).toHaveCount(0);
});

test('incidents listed newest first', async ({ context, extensionId, writeStorage }) => {
  await writeStorage('incidents', [
    { at: 2000, host: 'new.example', kind: 'copy-replaced', pasted: EVM, other: '0x' + '1'.repeat(40), outcome: 'cancelled' },
    { at: 1000, host: 'old.example', kind: 'lookalike-known', pasted: EVM, other: '0x' + '2'.repeat(40), outcome: 'pasted' },
  ]);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  const items = page.locator('#incident-list li');
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText('new.example');
  await expect(items.nth(0)).toContainText('已取消');
  await expect(items.nth(1)).toContainText('old.example');
  await expect(items.nth(1)).toContainText('仍然粘贴');
});

test('footer links', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(page.locator('a[href="https://lookgo.org"]')).toHaveCount(1);
  await expect(page.locator('a[href="https://github.com/lookgo0101/lookgo-extension"]')).toHaveCount(1);
});
