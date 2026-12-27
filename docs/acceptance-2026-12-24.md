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

## 2026-12-26 v3 多会话接入

Go 引擎现以工作区为共享边界，持久化多个议事会话及活动会话 ID。会话分别保存议题、参会席位、消息、议事阶段、裁决和模型用量。角色与轮次、请求数、token 预算上限继续由工作区共享。任务由工作区持有，并通过议题 ID 归属会话。审计事件继续写入工作区级 hash chain，并用议题 ID 关联会话。旧版单议题状态按消息和任务归属迁移。历史用量不能可靠复原时标记为未知。

| 检查 | 结果 |
| --- | --- |
| Go 多会话状态切换与重启持久化 | VERIFIED，`TestSessionsPersistAndSwitchIsolatesState` 和 `TestSessionSwitchPersistsAndRestoresProgress` |
| 旧消息、任务和审计关联迁移 | VERIFIED，旧版消息会话、task-only 会话及创建工作区 bootstrap 由测试覆盖 |
| 工作区共享审计链完整性 | VERIFIED，多会话事件在同一 hash chain 中，并以会话 ID 关联 |
| 会话消息、议事进度和用量隔离 | VERIFIED，Go 引擎测试通过 |
| 新会话及侧栏切换事件 | VERIFIED，浏览器 UI 冒烟检查 `start` 和 `session-switch` IPC 请求及 UI 恢复状态 |
| 模型服务 | 未变更，本轮未重试真实生成。列表接口成功不代表生成已验证，最近一次生成仍为 HTTP 402 |

浏览器会话界面脚本为 `work/session-ui-smoke.mjs`，其 Tauri IPC 使用模拟实现。Go 状态持久化由真实引擎自动化测试覆盖。该脚本不代表原生 WebView 与 Go 进程端到端验收。桌面安装包重建与原生 WebView 会话交互复验须有独立产物与证据时再标为完成。

## 2026-12-27 v3 与 Windows 0.3.0 验收

将 v3 原型的设计与代码接入正式桌面应用。保留 Go 引擎的权限、预算、单次重试和 Git 授权流程。新增按工作区和角色保存的只读私聊，支持会话内引用、重启恢复及返回原议题。接入面板宽度、折叠和主题偏好迁移，快捷提示基于当前角色及工作区生成。

| 检查 | 结果 |
| --- | --- |
| Windows 安装包 | `npm run desktop:build` 通过。安装包为 `src-tauri/target/release/bundle/nsis/Council_0.3.0_x64-setup.exe`，共 34,188,503 字节。包内主程序版本为 0.3.0。Go 引擎、Node 和适配器均与构建输出逐字节一致。 |
| 0.2.0 工作区恢复 | 从两版安装包解包启动真实 Tauri 程序。0.3.0 恢复两个议题各自的消息、进度、用量及活动会话。 |
| v3 桌面交互 | 私聊角色隔离、引用、重启恢复、返回原议题，以及主题、面板偏好和键盘调整均通过。 |
| 本机流式传输 | 内置离线演练和本机 HTTP SSE 测试服务通过。检查首个分块及时显示、会话上下文隔离、HTTP 503 错误反馈、供应商设置恢复和单次重试。 |
| 页面稳定性 | 13 项桌面检查通过。页面异常、控制台错误和 CSP 违规均为 0。 |
| 自动化与 Web 构建 | `npm test`、`npm run build` 和 `git diff --check` 通过。Web 构建仍提示依赖的模块级指令与分块大小。 |

安装包 SHA-256 为 `c27b9460c1a72ca99e4ad7c0cbf6084ae239f5142c83d94dfcf6ad1077b21745`。构建日志和包内校验位于 `work/release-0.3.0/`。13 项桌面结果和截图位于 `work/v3-desktop/run-viThwx/`，含 `result.json`、`03a-direct-reply.png` 和 `05-streaming.png`。保留解包文件后，从项目根目录复跑。

```powershell
node tests/desktop/verify.mjs work/release-0.3.0/payload work/release-0.3.0/previous
```

本轮没有重试外部生成服务，上次外部生成请求返回 HTTP 402。未运行安装向导、覆盖现有安装或执行远端 GitHub 写操作。外部服务账户可用后，下一项验证是确认议事页收到完整的真实模型流式回复。

## 2026-12-27 Windows 0.3.1 面板调节验收

| 检查 | 结果 |
| --- | --- |
| 左右调节 | 左侧工作区栏和宽屏 PR 评审的右侧栏均通过拖动、方向键和双击重置。验证旧面板宽度迁移、左栏折叠恢复、右栏刷新后恢复宽度和窄屏抽屉入口。 |
| 上下调节 | 议事和私聊共享输入区高度，刷新后恢复，双击回到随内容自动增长。沙盒终端通过拖动和方向键调节、折叠后恢复、刷新后恢复及双击重置。 |
| 自动化与桌面 | `npm test` 和 `npm run desktop:build` 通过。17 项真实 Tauri 与 WebView2 桌面检查通过，页面异常、控制台错误和 CSP 违规均为 0。使用内置离线演练和本机 HTTP SSE 测试服务。 |
| 安装包 | `src-tauri/target/release/bundle/nsis/Council_0.3.1_x64-setup.exe`，共 34,182,441 字节。安装包及包内主程序版本均为 0.3.1。包内 Go 引擎、Node 和适配器的 SHA-256 与构建输入一致。 |

安装包 SHA-256 为 `92758c3cd348a368833c3457cafa04ea7acd89581e5e1daca1df8b441b2a0c32`。构建、解包和回归日志在 `work/release-0.3.1/`，结构化结果和截图在 `work/v3-desktop/run-zQNe4b/`。保留解包文件后，从项目根目录复跑。

```powershell
node tests/desktop/verify.mjs work/release-0.3.1/payload work/release-0.3.0/payload
```

布局偏好保存在本地 WebView2 配置中，无权限或引擎接口变更。桌面回归直接启动解包文件，未运行安装向导或覆盖现有安装。在线服务恢复可用后，下一项验证是完整的真实模型流式议事。
