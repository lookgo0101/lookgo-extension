# LookGo Address Guard

[中文](README.zh-CN.md)

A free, open-source (MIT) Chrome / Edge extension that **blocks pastes of lookalike ("address poisoning") crypto addresses** before they reach a wallet, exchange or OTC form. Zero runtime dependencies, **zero network requests**, all data stays in your browser.

It is the free entry point to [LookGo](https://lookgo.org), a desktop product that watches the system clipboard and addresses in screenshots and alerts you on Telegram / Feishu.

![Paste blocked](store/screenshot-1-block-en.png)

## What it does

When you paste into an `input`, `textarea` or `contenteditable` (including iframes) the extension checks every TRON (`T...`, Base58Check validated) and EVM (`0x...`, 40 hex) address in the pasted text:

1. **Lookalike of a known address** (red, paste blocked): the pasted address is new but has the same beginning and end as an address you already know, with a different middle. This is the classic address-poisoning trick.
2. **Copy and paste do not match** (red if lookalike, yellow notice otherwise): you copied address A in the browser, but a lookalike B came out when you pasted (clipboard tampered with). If the pasted address is merely different (not similar), you only get a yellow notice for 8 seconds, because you may have copied something else outside the browser.

A blocked paste shows both addresses character by character with the differences highlighted. You choose "Cancel paste (recommended)" or "Paste anyway"; you can also tick "Trust this address from now on".

"Known addresses" come from only three sources: addresses you add manually, addresses you pasted without any warning, and addresses you explicitly trusted in the dialog. Copy events never create known addresses, so a web page cannot "launder" a fake address by faking a copy.

Pastes without any address are never touched, and neither are pastes with no warning: the page receives the native paste event.

## How to use

1. **Works right after install — no sign-up, no setup.** Paste receiving addresses into wallet, exchange and OTC pages as usual.
2. **Recommended: add your usual addresses as "known addresses"** — click the extension's toolbar icon → Known addresses → paste the address, add a label → Add. Lookalikes are then caught from day one. Optional: addresses you paste without any warning are remembered automatically.
3. **Red dialog**: compare the highlighted characters, keep the default "Cancel paste (recommended)" and confirm the address with the other party. Only choose "Paste anyway" once you are sure, and only tick "Trust this address from now on" for an address you own and will reuse.
4. **Yellow notice**: the pasted address differs from what you just copied on the page — double-check before continuing.
5. The **toolbar popup** also shows recent blocks and lets you switch the extension off temporarily.

## Limits (please read)

- It only checks **pastes inside web pages**. It cannot see copies made outside the browser (a wallet app, a chat app), so only the lookalike-of-known-address check applies to those.
- It **cannot stop system-level clipboard malware** (a trojan on your computer replacing the clipboard content), and it cannot read addresses in screenshots. For that, use [LookGo for desktop](https://lookgo.org).
- It does not check addresses that are typed, dragged or auto-filled, only pasted.
- If the web page you copy an address from is itself malicious (for example a fake block explorer or wallet page), it can control what you select and copy, and the extension may not notice. Copy addresses only from trusted sources and check the characters in the middle of the address.
- Similarity rules: TRON = same first 3 and last 3 characters, or same last 4; EVM (stricter, fewer false alarms) = same first 3 and last 3, or same last 6.

## Install

- Chrome Web Store: coming soon
- Microsoft Edge Add-ons: coming soon
- Meanwhile: download `lookgo-extension-<version>.zip` from [GitHub Releases](https://github.com/lookgo0101/lookgo-extension/releases), unzip it, open `chrome://extensions` (or `edge://extensions`), enable Developer mode, click "Load unpacked" and select the unzipped folder.

## Verify "no network" yourself

- The manifest declares only `permissions: ["storage"]` and no `host_permissions`.
- `npm run check` builds the extension and **fails if the built files contain** `fetch(`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `importScripts` or a remote `<script src>`; it also fails if the manifest asks for more permissions or `package.json` gets runtime dependencies.
- Build from source and compare with what you installed:

```bash
git clone https://github.com/lookgo0101/lookgo-extension.git
cd lookgo-extension
npm ci
npm run check      # typecheck, unit tests, build, dist scan, end-to-end tests (Playwright Chromium)
npm run zip        # release/lookgo-extension-<version>.zip
```

Then load `dist/` as an unpacked extension. The end-to-end tests need Playwright's Chromium: `npx playwright install chromium`.

Privacy details: [PRIVACY.md](PRIVACY.md).

## Development

`npm run build`, `npm run test:unit`, `npm run test:e2e`, `npm run typecheck`, `npm run icons`, `npm run screenshots` (store images, needs a build). Node 22+.

## License

MIT, see [LICENSE](LICENSE). Copyright LookGo.
