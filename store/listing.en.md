# Store listing (English)

## Name
LookGo Address Guard

## Short description (<=132 chars)
Install and paste as usual: blocks lookalikes of addresses you've used and swaps of what you copied. Manage via the toolbar icon.

## Detailed description
When you paste a payee address into a wallet, exchange or OTC form, LookGo Address Guard checks it for you first.

Address-poisoning attackers generate addresses that share the beginning and end of one you use, hoping you copy the wrong one. The extension checks at the moment you paste, blocks risky pastes, and shows both addresses character by character with the differences highlighted.

Two checks
1. Lookalike of a known address: a new pasted address has the same beginning and end as one you already know but a different middle. Blocked with a red dialog.
2. Copy and paste do not match: you copied A in the page but a lookalike B came out when pasting (clipboard tampered with). Blocked; a merely different address only gets an 8-second yellow notice.

How to use
1. Works right after install, no sign-up or setup: paste receiving addresses as usual.
2. Recommended: click the extension's toolbar icon → Known addresses and add the addresses you use (labels optional), so lookalikes are caught from day one. Optional: addresses you paste without any warning are remembered automatically.
3. When the red dialog appears, keep the default "Cancel paste (recommended)" and confirm the address with the other party; choose "Paste anyway" only once you are sure.
4. The toolbar popup shows recent blocks and lets you switch the extension off temporarily.

Supports TRON (TRC-20 USDT) and EVM (Ethereum, BSC, ...) addresses, works in iframes, English and Chinese UI.

Privacy and open source
- No network: the code contains no network requests and the only permission is storage.
- Collects no data. Everything stays in your browser's local storage and you can delete it any time.
- MIT licensed; build it from source and verify: https://github.com/lookgo0101/lookgo-extension

Honest limits
- It only checks pastes inside web pages and cannot see copies made outside the browser.
- It cannot stop system-level clipboard malware or read addresses in screenshots.
- If the web page you copy an address from is itself malicious (for example a fake block explorer or wallet page), it can control what you select and copy, and the extension may not notice. Copy addresses only from trusted sources and check the characters in the middle of the address.
For desktop-level protection (clipboard substitution monitoring, addresses in screenshots, alerts to Telegram / Feishu) use LookGo for desktop: https://lookgo.org

## Single purpose
When the user pastes a crypto address into a web page field, check whether it is a lookalike of a known address or a replaced copy, and block the paste with a warning when it is risky.

## Permission justification
- Content scripts on `<all_urls>` (all frames): users paste payee addresses into arbitrary wallet, exchange and OTC sites, so the sites cannot be known in advance. The script only inspects pasted and copied text locally for crypto addresses; no data leaves the browser and the extension contains no network request code.
- `storage`: keeps locally the on/off setting, the user's known addresses, the addresses the user recently copied (used only for 10 minutes, at most 200 kept) and the incident log.
- No `host_permissions`, `clipboardRead`, `tabs` or other permissions; no remote code.

## Data use disclosure
This extension collects no user data (no personally identifiable information, health, financial, authentication, location, web history, web content or user activity data), does not sell or transfer data, and does not use data for anything unrelated to its single purpose or for creditworthiness. All data stays in the user's local browser storage.
Privacy policy: https://github.com/lookgo0101/lookgo-extension/blob/main/PRIVACY.md
