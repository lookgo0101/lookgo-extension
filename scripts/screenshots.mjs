// Generates store/ screenshots (1280x800) and the promo tile (440x280) by driving the real built extension
// (dist/) in Playwright's Chromium against a locally authored demo wallet page. Run `npm run build` first.
import { chromium } from '@playwright/test';
import { mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = realpathSync(resolve(root, 'dist'));
const OUT = resolve(root, 'store');
const ORIGIN = 'http://lookgo.test';
const W = 1280;
const H = 800;

const idFor = (p) =>
  [...createHash('sha256').update(p).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');

// EVM lookalike pair: same first 3 and last 6 characters, different middle.
const KNOWN = '0x2da899d0be251e8c8d5e3216e882e26f3bed95c8';
const FAKE = '0x2dae4aaa791b515d05797690f063f56ae4ed95c8';
const OTHER = '0xa39090b8a23b0290833e4f1f4ed617c605d18d1b';
const OTHER2 = '0x93a41108a64d561c3a7e0aa3af6bfd8843104ffa';
const FAKE2 = '0x93aad071160976c1b72f2a8b525f403ff5104ffa'; // lookalike of OTHER2

const I18N = {
  zh: {
    lang: 'zh-CN', chrome: 'zh-CN',
    brand: 'DemoWallet', nav: ['资产', '转账', '兑换', '记录'], title: '转账', sub: '向外部地址转出 USDT',
    network: '网络', networkVal: 'Ethereum（ERC-20）', recipient: '收款地址', placeholder: '粘贴或输入收款地址',
    amount: '金额', balance: '可用余额', fee: '预估手续费', next: '下一步', ref: '对方提供的收款地址',
    label: '财务 USDT', label2: '供应商 A',
  },
  en: {
    lang: 'en', chrome: 'en-US',
    brand: 'DemoWallet', nav: ['Assets', 'Send', 'Swap', 'History'], title: 'Send', sub: 'Withdraw USDT to an external address',
    network: 'Network', networkVal: 'Ethereum (ERC-20)', recipient: 'Recipient address', placeholder: 'Paste or type the recipient address',
    amount: 'Amount', balance: 'Available', fee: 'Estimated fee', next: 'Continue', ref: 'Payee address from the counterparty',
    label: 'Finance USDT', label2: 'Supplier A',
  },
};

function demoHtml(l, { refAddr = OTHER } = {}) {
  const s = I18N[l];
  return `<!doctype html><html lang="${s.lang}"><meta charset="utf-8"><title>${s.brand}</title>
<style>
*{box-sizing:border-box}body{margin:0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:#f3f5f9;color:#0f172a;min-height:800px}
header{height:60px;background:#fff;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;padding:0 32px;gap:36px}
.logo{font-weight:700;font-size:18px;display:flex;align-items:center;gap:10px}.logo i{width:26px;height:26px;border-radius:8px;background:linear-gradient(135deg,#0ea5e9,#6366f1);display:block}
nav{display:flex;gap:26px;color:#64748b}nav .on{color:#0f172a;font-weight:600}
.acct{margin-left:auto;color:#64748b;font-size:13px}
main{max-width:560px;margin:44px auto 0}
h1{margin:0 0 4px;font-size:26px}.sub{color:#64748b;margin:0 0 24px}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:26px;box-shadow:0 1px 3px rgba(15,23,42,.06)}
label{display:block;font-size:13px;font-weight:600;color:#334155;margin:18px 0 6px}label:first-child{margin-top:0}
.field{width:100%;height:44px;border:1px solid #cbd5e1;border-radius:8px;padding:0 12px;font:inherit;background:#fff;display:flex;align-items:center;color:#0f172a}
input.field{outline:none}input.field:focus{border-color:#6366f1;box-shadow:0 0 0 3px rgba(99,102,241,.15)}
.row{display:flex;justify-content:space-between;color:#64748b;font-size:13px;margin-top:8px}
button{margin-top:24px;width:100%;height:46px;border:0;border-radius:8px;background:#4f46e5;color:#fff;font:600 15px inherit;font-family:inherit}
.ref{margin-top:18px;background:#fff;border:1px dashed #cbd5e1;border-radius:10px;padding:12px 16px;color:#475569;font-size:13px}
.ref code{display:block;margin-top:4px;font:13px ui-monospace,Menlo,Consolas,monospace;color:#0f172a;word-break:break-all}
</style>
<header><div class="logo"><i></i>${s.brand}</div><nav><span>${s.nav[0]}</span><span class="on">${s.nav[1]}</span><span>${s.nav[2]}</span><span>${s.nav[3]}</span></nav><div class="acct">0x9b2e…41ac</div></header>
<main><h1>${s.title}</h1><p class="sub">${s.sub}</p>
<div class="card">
<label>${s.network}</label><div class="field">${s.networkVal}</div>
<label for="recipient">${s.recipient}</label><input id="recipient" class="field" placeholder="${s.placeholder}" spellcheck="false" autocomplete="off">
<label for="amount">${s.amount}</label><input id="amount" class="field" value="12,500.00" autocomplete="off">
<div class="row"><span>${s.balance}: 48,210.55 USDT</span><span>${s.fee}: 1.20 USDT</span></div>
<button>${s.next}</button></div>
<div class="ref">${s.ref}<code id="ref">${refAddr}</code></div></main></html>`;
}

async function launch(l) {
  const dir = mkdtempSync(resolve(tmpdir(), 'lookgo-shots-'));
  // The browser UI language decides which _locales chrome.i18n uses, and macOS ignores --lang. Make the language
  // deterministic by loading a copy of dist/ that ships only the wanted locale (the real build is untouched).
  const ext = resolve(dir, 'ext');
  await cp(DIST, ext, { recursive: true });
  await rm(resolve(ext, '_locales', l === 'zh' ? 'en' : 'zh_CN'), { recursive: true, force: true });
  const manifest = JSON.parse(await readFile(resolve(ext, 'manifest.json'), 'utf8'));
  manifest.default_locale = l === 'zh' ? 'zh_CN' : 'en';
  await writeFile(resolve(ext, 'manifest.json'), JSON.stringify(manifest));
  const extPath = realpathSync(ext);
  const extId = idFor(extPath);
  const ctx = await chromium.launchPersistentContext(dir, {
    channel: 'chromium',
    headless: true,
    viewport: { width: W, height: H },
    locale: I18N[l].chrome,
    args: [
      `--lang=${I18N[l].chrome}`,
      `--disable-extensions-except=${extPath}`,
      `--load-extension=${extPath}`,
      `--unsafely-treat-insecure-origin-as-secure=${ORIGIN}`,
    ],
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  return { ctx, extId, cleanup: async () => { await ctx.close(); rmSync(dir, { recursive: true, force: true }); } };
}

async function extPage(ctx, extId) {
  const p = await ctx.newPage();
  await p.goto(`chrome-extension://${extId}/popup.html`);
  return p;
}

async function seed(ctx, extId, l, withIncidents) {
  const s = I18N[l];
  const now = Date.now();
  const known = [
    { chain: 'EVM', value: KNOWN, label: s.label, source: 'manual', addedAt: now - 9 * 864e5, lastUsedAt: now - 9 * 864e5 },
    { chain: 'EVM', value: OTHER2, label: s.label2, source: 'learned', addedAt: now - 3 * 864e5, lastUsedAt: now - 3 * 864e5 },
  ];
  const incidents = withIncidents
    ? [
        { at: now - 20 * 6e4, host: 'app.demowallet.example', kind: 'lookalike-known', pasted: FAKE, other: KNOWN, outcome: 'cancelled' },
        { at: now - 26 * 36e5, host: 'otc.demo-desk.example', kind: 'copy-replaced', pasted: FAKE2, other: OTHER2, outcome: 'cancelled' },
      ]
    : [];
  const p = await extPage(ctx, extId);
  await p.evaluate(([k, i]) => chrome.storage.local.set({ known: k, incidents: i }), [known, incidents]);
  await p.close();
}

async function setClipboard(ctx, extId, text) {
  const p = await extPage(ctx, extId);
  await p.bringToFront();
  await p.evaluate((t) => navigator.clipboard.writeText(t), text);
  await p.close();
}

async function openDemo(ctx, l, opts) {
  const page = await ctx.newPage();
  await page.route(`${ORIGIN}/**`, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: demoHtml(l, opts) }));
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction(() => performance.now() > 1000); // let the guard load its state cache
  await page.bringToFront();
  return page;
}

/** True once the extension's (closed shadow root) dialog exists, found through the DevTools protocol. */
async function dialogShown(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const walk = (n) => (n.nodeName === 'LOOKGO-DIALOG' && n.shadowRoots?.length) || (n.children ?? []).some(walk);
    return walk(root);
  } finally {
    await cdp.detach();
  }
}

async function waitDialog(page) {
  for (let i = 0; i < 50; i++) {
    if (await dialogShown(page)) return;
    await page.waitForTimeout(100);
  }
  throw new Error('dialog did not appear');
}

async function shotDialog(l) {
  const { ctx, extId, cleanup } = await launch(l);
  try {
    await seed(ctx, extId, l, false);
    await setClipboard(ctx, extId, FAKE);
    const page = await openDemo(ctx, l);
    await page.focus('#recipient');
    await page.keyboard.press('ControlOrMeta+V');
    await waitDialog(page);
    await page.waitForTimeout(400);
    return await page.screenshot();
  } finally {
    await cleanup();
  }
}

async function shotNotice(l) {
  const { ctx, extId, cleanup } = await launch(l);
  try {
    await seed(ctx, extId, l, false);
    const page = await openDemo(ctx, l, { refAddr: OTHER });
    // real copy of the counterparty address inside the page ...
    await page.click('body');
    await page.evaluate(() => {
      const r = document.createRange();
      r.selectNodeContents(document.querySelector('#ref'));
      const s = getSelection();
      s.removeAllRanges();
      s.addRange(r);
    });
    await page.keyboard.press('ControlOrMeta+C');
    await page.waitForTimeout(300);
    // ... then a different address ends up on the clipboard (copied somewhere else), and gets pasted.
    await setClipboard(ctx, extId, '0xad25f35c07cab68f450f0efcd41950d6a8097e46');
    await page.bringToFront();
    await page.focus('#recipient');
    await page.keyboard.press('ControlOrMeta+V');
    await page.getByRole('status').waitFor();
    await page.waitForTimeout(300);
    await page.evaluate(() => document.activeElement?.blur());
    return await page.screenshot();
  } finally {
    await cleanup();
  }
}

async function shotPopup(l, browser) {
  const { ctx, extId, cleanup } = await launch(l);
  try {
    await seed(ctx, extId, l, true);
    const p = await ctx.newPage();
    await p.setViewportSize({ width: 384, height: 600 });
    await p.goto(`chrome-extension://${extId}/popup.html`);
    await p.waitForTimeout(500);
    const popup = await p.screenshot({ fullPage: true });
    // compose: demo page with the popup card at the top-right, like a toolbar popup
    const bg = await browser.newPage({ viewport: { width: W, height: H } });
    await bg.setContent(demoHtml(l));
    await bg.evaluate((b64) => {
      const d = document.createElement('div');
      d.style.cssText = 'position:fixed;top:68px;right:56px;border-radius:10px;overflow:hidden;box-shadow:0 18px 48px rgba(15,23,42,.35),0 0 0 1px rgba(15,23,42,.15)';
      const i = document.createElement('img');
      i.src = 'data:image/png;base64,' + b64;
      i.style.cssText = 'display:block;width:384px';
      d.appendChild(i);
      document.body.appendChild(d);
      return i.decode();
    }, popup.toString('base64'));
    const out = await bg.screenshot();
    await bg.close();
    return out;
  } finally {
    await cleanup();
  }
}

async function promo(browser) {
  const logo = await readFile(resolve(root, 'assets/logo.svg'), 'utf8');
  const page = await browser.newPage({ viewport: { width: 440, height: 280 } });
  const hl = (a) => a.slice(0, 5) + '<b>' + a.slice(5, 11) + '</b>…' + a.slice(-6);
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;width:440px;height:280px;background:linear-gradient(135deg,#1e3a8a,#1d4ed8 55%,#3b82f6);color:#fff;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;padding:26px 30px;overflow:hidden}
.top{display:flex;align-items:center;gap:14px}.top svg{width:52px;height:52px;filter:drop-shadow(0 4px 10px rgba(0,0,0,.25))}
h1{margin:0;font-size:25px;line-height:1.15}.en{margin:2px 0 0;font-size:13px;opacity:.85;letter-spacing:.2px}
.card{margin-top:22px;background:rgba(255,255,255,.96);color:#0f172a;border-radius:12px;padding:12px 14px;box-shadow:0 10px 30px rgba(0,0,0,.28)}
.t{color:#b91c1c;font-weight:700;font-size:12.5px;margin-bottom:6px}
.r{font:11.5px/1.6 ui-monospace,Menlo,Consolas,monospace;white-space:nowrap}.r s{all:unset;color:#64748b;font:11px -apple-system,sans-serif;display:inline-block;width:78px}
.r b{background:#fecaca;color:#991b1b;font-weight:700;border-radius:2px}
.foot{margin-top:12px;font-size:12.5px;opacity:.92}
</style><div class="top">${logo}<div><h1>LookGo 地址防替换</h1><p class="en">LookGo Address Guard</p></div></div>
<div class="card"><div class="t">⚠ 疑似仿冒地址，已拦截粘贴 · Lookalike blocked</div>
<div class="r"><s>已知/Known</s>${hl(KNOWN)}</div><div class="r"><s>粘贴/Pasted</s>${hl(FAKE)}</div></div>
<p class="foot">免费 · 开源 · 不联网 &nbsp;|&nbsp; Free · Open source · No network</p>`);
  const out = await page.screenshot();
  await page.close();
  return out;
}

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
const files = [];
for (const l of ['zh', 'en']) {
  files.push([`screenshot-1-block-${l}.png`, await shotDialog(l)]);
  files.push([`screenshot-2-popup-${l}.png`, await shotPopup(l, browser)]);
  files.push([`screenshot-3-notice-${l}.png`, await shotNotice(l)]);
}
files.push(['promo-440x280.png', await promo(browser)]);
await browser.close();
for (const [name, buf] of files) {
  await writeFile(resolve(OUT, name), buf);
  console.log('wrote', name);
}
