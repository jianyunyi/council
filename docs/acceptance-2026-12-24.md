# Council 组件事件验收记录

日期 2026-12-24 UTC

## 验收范围

- React 主导航 `Deliberation`、`PR Review`、`AI Sandbox`、`Agent Gantt`、`Design Spec`
- 左侧 AI 角色、Magpie、角色详情、模型网关和议题召集弹窗
- 首次 `@角色` 议题启动事件到 Go 引擎的请求形状
- Go 引擎的参会读取权限和本地提交权限边界
- Node 模型桥接、Vite 构建和 Tauri NSIS 打包

## 结果

| 组件或事件 | 结果 | 证据 |
| --- | --- | --- |
| 主导航五个视图 | VERIFIED | `work/ui-smoke.mjs` 浏览器冒烟通过 |
| Magpie 弹窗 | VERIFIED | 能打开并关闭，浏览器冒烟通过 |
| AI 角色详情 | VERIFIED | 能打开并关闭，浏览器冒烟通过 |
| 模型网关弹窗 | VERIFIED | 能从 Magpie 打开并关闭，浏览器冒烟通过 |
| 首次 `@GPT` 议题 | VERIFIED | 单次 `start`，`Seats: [1]`，页面错误 0 |
| 流式议事视图 | VERIFIED | `engine-delta` 输出接入 `isStreaming` |
| 表情回应 | VERIFIED | 组件事件写入本地 UI 状态并支持取消 |
| 议题参会 Read 权限 | VERIFIED | `TestStartRejectsParticipantsWithoutReadPermission` |
| 本地提交 Commit 权限 | VERIFIED | `TestCommitRequiresRoleCommitPermission` |
| Node 适配器 | VERIFIED | 2 个测试通过 |
| Go 引擎 | VERIFIED | `go test ./...` 通过 |
| Web 构建 | VERIFIED | `npm run build` 通过 |
| Tauri 桌面打包 | VERIFIED | `npm run desktop:build` 产出 NSIS 安装包 |

## 未完成的真实服务项

- 当前回归使用离线演练和本地浏览器替身注入验证 UI 事件形状。真实 Tauri IPC、真实模型网关、Docker 隔离容器和远端 GitHub 操作仍需按环境单独验收。
- 构建日志保留 lucide-react 的 `use client` module-level directive 警告。它不阻止构建，但应在升级依赖时复查。

## 桌面与在线服务初验

日期 2026-12-26 UTC

| 范围 | 结果 | 证据 |
| --- | --- | --- |
| Tauri WebView 五个导航标签 | VERIFIED | `work/tauri-live-smoke.mjs` |
| 空评审页的 GitHub 连接入口 | VERIFIED | 桌面回归可见仓库输入框 |
| GitHub PR、文件和检查读取 | VERIFIED | `microsoft/vscode` 返回 10 个 HTTP 200 响应，页面显示 8 个 PR |
| GitHub CSP 请求许可 | VERIFIED | 在线请求成功且 `cspBlocked` 为 false |
| 模型列表请求 | VERIFIED | 真实 `GET https://api.deepseek.com/models` 返回 2 个模型 |
| 模型生成请求 | BLOCKED | `deepseek-flash` 生成请求返回 HTTP 402，未验证成功生成 |
| 页面运行错误 | VERIFIED | Tauri 回归记录 0 个 page error |
| 装饰纹理 CSP | 初验告警 | 早期构建曾拦截 CSS 中的 SVG 数据 URI。最终结果见下文。 |

真实桌面回归发现空评审页没有 GitHub 连接表单。界面现已在无 PR 时保留连接入口。Tauri CSP 也已允许 GitHub API 请求。NSIS 安装包已重建。

GitHub 回归用本机 `gh` 登录态，只在 Playwright 进程的内存中给只读 API 请求添加授权头。令牌未写入文件或应用设置。证据目录为 `work/tauri-live-smoke/`，其中包含脚本输出、请求结果和截图。

以上模型结果来自初验。列表接口返回成功仅验证模型发现。生成请求收到 HTTP 402，尚未取得完整回复。待服务账户可用后，需重新验证生成与流式议事。桌面复验未重复调用模型服务。

## 2026-12-26 Windows 安装包复验

在 `work/acceptance-20261226/` 下保留各次构建和 WebView2 证据。使用 7-Zip 提取 NSIS 文件，在独立 WebView2 配置目录中启动包内 `council.exe`。未运行安装向导或覆盖现有安装。

1. 首次重建后，头像 SVG 可解码。WebView2 报告 `http://[::1]` 是无效的 `connect-src` 来源并忽略它。仅从 Tauri 配置移除该项，Node 网关的本机地址规则保持不变。见 `public-1798271710885/result.json`。
2. 再次打包后，脚本把轮次筛选计入主导航。将检查限定到主导航后，五个标签均通过。同步栏显示 `8 PRs`，正文却仍显示空状态。见 `final/public-1798273319973/review-after-sync.png`。
3. `src/DesktopV2.jsx` 保留已选 PR 和当前本地任务的优先级。当两者均不匹配时，评审页显示首个 GitHub PR。复验增加了对正文标题、PR 编号和断开后空状态的检查。

### 最终包结果

`npm run desktop:build` 生成 `src-tauri/target/release/bundle/nsis/Council_0.1.0_x64-setup.exe`，共 34,069,226 字节。SHA-256 为 `edca45ef8715442cf037d6cd2767e3d6ad05c2fd1c664975de4df328f9579b18`。

| 检查 | 实测结果 |
| --- | --- |
| 包内文件 | Go 引擎、Node 与 `adapter/bridge.mjs` 逐字节一致。主程序仅有 Tauri 的包类型标记从 `UNK` 变为 `NSS`。 |
| 运行时 CSP | 配置的四条指令与 WebView2 响应一致，Tauri 另加带哈希的 `script-src`。`img-src 'self' data:` 生效，页面头像的 SVG 数据 URI 解码为 120 × 120。 |
| 真实桌面交互 | 议事工作台、PR 评审、AI 沙盒、执行甘特图、内置浏览器均可选中。页面异常、控制台错误和 CSP 违规均为 0。 |
| GitHub 只读同步 | 空页连接 `microsoft/vscode`，本次使用应用默认匿名请求。列表、详情、文件与检查共 10 次请求均返回 HTTP 200。列表返回 8 项，首项 `#354888` 的编号和标题与正文一致。断开后恢复空状态。未访问私有仓库或执行远端写操作。 |
| 本地自动化测试 | `npm test` 通过。Node 适配器 2 项通过。Go 首轮实际运行通过，最终重跑命中缓存。构建仍提示模块级 `use client` 指令及分块大小。 |

最终证据目录为 `work/acceptance-20261226/review/`。`desktop-build.log`、`tests.log` 和 `hashes.json` 记录构建、测试及包内文件校验。`public-1798273743944/` 内有 `result.json`、`home.png`、`review-before-sync.png` 和 `review-after-sync.png`。保留解包目录时，可从项目根运行 `node work/acceptance-20261226/review/check-package.mjs` 和 `node work/acceptance-20261226/review/verify.mjs`。后者实时读取公开仓库，PR 编号和标题随仓库变化。

本轮仅验收桌面导航、CSP 和公开 PR 读取。模型生成仍受 HTTP 402 阻塞。下一项在线验证为取得一次成功生成并确认议事页收到完整流式回复。
