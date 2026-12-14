# Privacy / 隐私说明

## English

LookGo Address Guard collects **no user data** and makes **no network requests**. It has no server, no account, no analytics and no remote code.

- **What is stored:** your on/off setting, the known-address list (addresses, optional labels, dates), addresses you recently copied (used only for 10 minutes, at most 200 kept) and a log of up to 50 recent blocked pastes (website host name, the two addresses, your choice). All of it is kept only in `chrome.storage.local` inside your own browser profile.
- **What is read:** pasted and copied text is examined in the page, in memory, only to find crypto addresses. It is never sent anywhere.
- **Your control:** delete any known address or turn protection off in the toolbar popup. Uninstalling the extension removes all stored data.
- **Permissions:** `storage` (to keep the data above) and a content script on all pages (the only way to see pastes on the sites where you use addresses).
- **Verify:** the source is MIT licensed at https://github.com/lookgo0101/lookgo-extension; `npm run check` fails if the build contains any of the listed network APIs (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `importScripts`, remote `<script src>`).

Contact: open an issue at https://github.com/lookgo0101/lookgo-extension/issues

## 中文

LookGo 地址防替换**不收集任何用户数据**，**不发任何网络请求**。没有服务器、没有账号、没有统计、没有远程代码。

- **保存什么：**开关状态、已知地址列表（地址、可选备注、日期）、你最近复制的地址（只在 10 分钟内使用，最多保留 200 个）、最多 50 条最近拦截记录（网站域名、两个地址、你的选择）。全部只保存在你自己浏览器里的 `chrome.storage.local`。
- **读取什么：**粘贴与复制的文本只在页面内存中被检查，用来找出加密货币地址，不会发送到任何地方。
- **你的控制：**在工具栏弹出页可删除任一已知地址或关闭防护；卸载插件即清除全部数据。
- **权限：**`storage`（保存上述数据）和对所有网页生效的内容脚本（要在你使用地址的网站上看到粘贴，只能这样）。
- **核实：**源码以 MIT 开源，见 https://github.com/lookgo0101/lookgo-extension ；构建产物中只要出现所列的任一网络 API（`fetch`、`XMLHttpRequest`、`WebSocket`、`EventSource`、`sendBeacon`、`importScripts`、远程 `<script src>`），`npm run check` 就会失败。

联系：在 https://github.com/lookgo0101/lookgo-extension/issues 提 issue
