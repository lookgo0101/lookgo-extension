# LookGo 地址防替换

[English](README.md)

免费、开源（MIT）的 Chrome / Edge 插件：在你把收款地址粘贴进钱包、交易所、OTC 页面之前，**拦截仿冒（地址投毒）的加密货币地址**。零运行时依赖，**不发任何网络请求**，数据只保存在你的浏览器里。

它是 [LookGo](https://lookgo.org) 的免费入口。LookGo 是收费的电脑端防护：监控系统剪贴板的地址替换、识别截图里的地址，并告警到 Telegram / 飞书。

![拦截粘贴](store/screenshot-1-block-zh.png)

## 做什么

在任意网页的 `input`、`textarea`、`contenteditable`（含 iframe）里粘贴时，插件检查粘贴内容里的每个 TRON（`T...`，做 Base58Check 校验）和 EVM（`0x...`，40 位十六进制）地址：

1. **与已知地址相似**（红色，拦截粘贴）：粘贴的地址是第一次出现，却与你已知的某个地址首尾相同、中间不同——这是地址投毒的典型手法。
2. **复制与粘贴不一致**：你在网页里复制了地址 A，粘贴出来的却是与 A 首尾相似的 B（剪贴板被篡改），红色拦截。如果只是不同、并不相似，只在页面角落给 8 秒黄色提示（你可能在浏览器外又复制了别的东西）。

拦截时弹窗逐字对比两个地址并高亮不同之处。你可以选"取消粘贴（推荐）"或"仍然粘贴"，也可以勾选"以后信任这个地址"。

"已知地址"只有三种来源：你手动添加的、你在没有任何提示的情况下粘贴过的、你在弹窗里明确选择信任的。复制事件永远不会写入已知地址，所以网页无法靠伪造复制来"洗白"仿冒地址。

粘贴内容里没有地址时，或没有任何风险时，插件完全不干预，网页收到的是原生粘贴事件。

## 怎么用

1. **装好即用，不需要注册或设置。** 像平时一样在钱包、交易所、OTC 网页里粘贴收款地址即可。
2. **建议先把常用收款地址加进"已知地址"**：点浏览器工具栏上的插件图标 →"已知地址"→ 粘贴地址、填备注 → 添加。这样一开始就能识别仿冒地址；不加也行，你正常粘贴过、没有触发提示的地址会被自动记住。
3. **出现红色弹窗时**：对比高亮的字符，默认选"取消粘贴（推荐）"，再向对方本人核对地址；确认无误才点"仍然粘贴"。只有确定这个地址是你自己的、以后也会常用，才勾选"以后信任这个地址"。
4. **出现黄色提示时**：说明粘贴的地址和你刚才在网页里复制的不同，核对一下再继续。
5. **工具栏小窗口**里还能看到最近的拦截记录，也可以临时关闭插件。

## 能力上限（请务必阅读）

- 只能检查**网页里的粘贴**。看不到在浏览器外（钱包 App、聊天软件）发生的复制，这种情况下只有"与已知地址相似"这一项检查有效。
- **拦不住系统级剪贴板木马**（电脑里的木马直接替换剪贴板），也看不到截图里的地址。需要这些防护请使用 [LookGo 电脑版](https://lookgo.org)。
- 不检查手动输入、拖拽、自动填充的地址，只管粘贴。
- 如果你复制地址的网页本身是恶意的（例如假冒的区块浏览器或钱包页面），它能控制你选中和复制到的内容，插件不一定能发现。请只从可信来源复制地址，并核对地址中间的字符。
- 相似规则：TRON = 前 3 位与后 3 位都相同，或后 4 位相同；EVM（更严格，减少误报）= 前 3 位与后 3 位都相同，或后 6 位相同。

## 安装

- Chrome 应用商店：即将上架
- Microsoft Edge 加载项：即将上架
- 目前：到 [GitHub Releases](https://github.com/lookgo0101/lookgo-extension/releases) 下载 `lookgo-extension-<版本>.zip`，解压后打开 `chrome://extensions`（Edge 为 `edge://extensions`），打开"开发者模式"，点"加载已解压的扩展程序"，选择解压后的文件夹。

## 自行核实"不发任何网络请求"

- manifest 只声明 `permissions: ["storage"]`，没有 `host_permissions`。
- `npm run check` 会构建插件，并在构建产物里出现 `fetch(`、`XMLHttpRequest`、`WebSocket`、`EventSource`、`sendBeacon`、`importScripts` 或远程 `<script src>` 时**直接失败**；manifest 申请了更多权限、或 `package.json` 出现运行时依赖，也会失败。
- 从源码构建，与你安装的版本对照：

```bash
git clone https://github.com/lookgo0101/lookgo-extension.git
cd lookgo-extension
npm ci
npm run check      # 类型检查、单测、构建、产物扫描、端到端测试（Playwright Chromium）
npm run zip        # release/lookgo-extension-<版本>.zip
```

然后把 `dist/` 作为"已解压的扩展程序"加载即可。端到端测试需要先执行 `npx playwright install chromium`。

隐私说明见 [PRIVACY.md](PRIVACY.md)。

## 开发

`npm run build`、`npm run test:unit`、`npm run test:e2e`、`npm run typecheck`、`npm run icons`、`npm run screenshots`（商店图，需先构建）。Node 22+。

## 许可

MIT，见 [LICENSE](LICENSE)。版权所有 LookGo。
