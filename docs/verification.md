# Council 实施与验收

## 工具接力与会话 Token 预算

基于 `f16d217` 验证。修复前，`tests/sandbox-tools.mjs` 在不限额时复现「已达到议事 token 预算上限」，`TestBudgetPauseDuringDirectRetry` 复现预算暂停被当作上游失败。修复后 `npm test`（22 项 Node 测试和 Go 套件）、`go vet ./...`、Windows Tauri 构建均通过。

运行 `node tests/desktop/recovery.mjs src-tauri/target/release`，使用真实 WebView2、隔离数据和本机模拟网关。上限为 0、50000、10500 时两次请求共计 10451 tokens，均完成接力。上限为 10000 时首个响应报告 10400 tokens，保留已有文本并停止调用。界面设为 0 后同一会话从原阶段继续。无页面错误。未调用付费模型。

本地证据在 `work/token-budget/pr-suite.log` 和 `work/token-budget/pr-desktop-check.log`，桌面运行目录含 `result.json` 和 `budget-stop.png`。

## 远端交付、来源审阅和用量

本地 Windows 构建在 `src-tauri/target/release/council.exe`，保留同目录引擎、Node 与 adapter。以 `npm run tauri -- build --no-bundle` 构建，主程序 SHA-256 为 `666972777C1E859A889AB9045845DCC1D198428799DE6180FEFB6F2958EA3AD4`。测试记录位于 `work/council-delivery/`。

| 范围 | 实际结果 | 证据 |
| --- | --- | --- |
| 自动测试和构建 | `npm test` 的 21 项 Node 测试与 Go 套件通过。`go vet ./...`、Rust 2 项测试、前端与 Tauri 构建、`git diff --check` 通过 | `tests-final.log`、`vet.log`、`rust.log`、`build.log` |
| 真实桌面和本机模型模拟 | WebView2 隔离数据回归 35 项通过。包含 Skill 审阅与重载、独立角色权限、评审空态、未知用量和审计小计。无页面错误、控制台错误或 CSP 违规 | `work/v3-desktop/run-8Plf27/result.json` |
| 真实 GitHub 只读 | 已登录 gh 的桌面回归 36 项通过。覆盖账号、仓库选择、PR、差异、刷新和断开。更新的 GraphQL 查询返回最近 8 条 PR，检查数据均为空 | `work/v3-desktop/run-2OeDTq/result.json`、`gh-read.log` |
| GitHub 写入模拟 | 真实临时 Git 仓库、任务工作树、提交和 SQLite。容器通过结果与远端接口使用测试替身。核对越权、账号和目标变化、提交和来源篡改、跨仓库 PR、重复操作、重启与缺失 SQLite 记录。Edge 用模拟桌面接口验证取消、逐步确认、只读核验和合并 | [引擎测试](../engine/delivery_test.go)、[界面测试](../tests/desktop/github-delivery.mjs)、`github-ui.log`、`github-confirmation.png` |
| Skill 与计量 | 本地文件预览绑定角色和内容快照，拒绝伪造回执与重复使用。OpenAI、Anthropic 和 Ollama 的本机响应覆盖缺失、部分和明确零用量。SSE 测试验证后续有计量的请求不会覆盖历史未知状态 | [引擎测试](../engine/delivery_test.go)、[适配器测试](../tests/providers.mjs) |

首次专项测试遇到本机 Git 对 SSH 远端的 443 端口改写，已补目标识别。首次桌面回归在重新打开角色后无法按标签定位 Skill 字段，补充可访问名称后复跑通过。Docker Desktop Linux 引擎管道不可用，实测保留待重试状态，未在宿主机执行生成脚本。未对真实 GitHub 写入，未验证真实容器成功、真实付费模型和原生 Skill 文件选择对话框，未安装或发布新版本。

## 0.3.7 Windows x64 发布验证

2026-12-29 使用 `npm run desktop:build` 生成 `Council_0.3.7_x64-setup.exe`。安装包 SHA-256 为 `57aacb61b7f0d4decc6f5517987cb501255e65aae470f43fb91abb8e062fffc4`。安装器和解包程序均为 0.3.7。引擎、Node、适配器和许可证与构建目录一致。主程序仅有 Tauri 写入的 NSIS 类型标记不同。以下桌面检查运行的是从安装包解出的程序，未运行安装向导或覆盖用户安装。

| 检查 | 结果 | 本地证据 |
| --- | --- | --- |
| 构建和单元测试 | Node 20 项、Go 引擎、Rust 2 项通过 | `work/audit-1229/releasebuild.log`、`releasetest.log`、`releaserust.log`，解包见 `work/release-0.3.7/extract.log` |
| 原生窗口 | 6 项通过 | `work/windows-local-fixes/native-Hnq007/report.json` |
| 新工作区与离线错误 | 37 项通过 | `work/v3-desktop/run-Qvj3di/result.json` |
| 0.3.6 数据恢复与真实 gh 只读同步 | 38 项通过 | `work/v3-desktop/run-wuDZwQ/result.json` |

从 GitHub 下载 0.3.6 并核对发布散列后，用旧版创建隔离测试数据。首次测试因假定旧版始终显示 10000 token 上限而失败。更新测试后确认，0.3.6 的无上限工作区在 0.3.7 中显示 ∞，预算设置保留 0。新建工作区仍默认 10000。模型调用使用本机测试服务。Docker 未启动，验证了拒绝执行和重试路径。

## 主线功能核查

2026-12-29，`b168193` 加本地修改。以下日志位于 `work/audit-1229/`，桌面数据、测试仓库和 WebView2 配置均隔离。生产入口为 `src/main.jsx` 和 `src/DesktopV2.jsx`。用 Vite 构建产物的模块表核对了 50 个 src 模块，其中 38 个组件文件。清单为 `production.json`，可用同目录的 `inventory.mjs` 重新生成。另有 30 个未进入该构建的组件文件，含旧原型。历史设计和样例中的 Magpie 文案保留，生产资源检索无匹配。

| 范围 | 结果和证据 |
| --- | --- |
| 引擎与适配器 | `coverage3.log` 记录 Go 48 项通过、语句覆盖 80.0%，函数明细见 `functions.txt`。`vet4.exit` 为 0。`nodefinal.log` 记录 Node 20 项通过，`rust3.log` 记录 Rust 2 项通过。`finalbuild.log` 为桌面发行构建，随后重新编译并替换了交付目录的独立 Go 引擎 |
| GitHub 与旧版恢复 | 初次 36 项通过，扩展后 38 项通过。沿用本机已登录 gh 只读查询账号、仓库、PR、轮询和文件差异，加载 0.3.2 创建的测试会话。页面错误、控制台错误和 CSP 违规均为零。见 `expandedonline.log` 和 `work/v3-desktop/run-xkDSRs/result.json` |
| 离线与异常 | 初次 35 项通过，扩展后 37 项通过。验证未登录、缺少 gh、代理不可达、网关 503、重试额度耗尽后的缺席、Docker 不可用后的重试、甘特图打开对应沙盒、命令面板新增角色并重载核对权限。见 `expanded.log` 和 `work/v3-desktop/run-z4q3nj/result.json` |
| 原生窗口 | 6 项通过。无可见终端、目录选择与取消、新建目录、Git 初始化和已有分支导入。见 `nativefinal.log` 和 `work/windows-local-fixes/native-aP291n/report.json` |
| Edge 组件 | 5 项通过。小视口菜单、连接成功和失败、键盘和拖动、外观设置、复制失败与重试、减少动效。见 `interactionfinal.log` 和 `work/windows-local-fixes/interaction-hEdmRP/result.json` |

### 组件与验证方式

以下按源文件列出生产组件。桌面流程覆盖了主要交互，辅助图标、动效和各语言组合只核对接线与构建，未逐个像素或逐分支验收。

| 组件 | 核对内容 |
| --- | --- |
| TopBar、LeftSidebar、PaneSeparator、CreateUserWorkspaceModal、NewSessionModal、CommandPaletteModal、GooQuickMenu、BouncingDotTabs | 创建、导入、导航、会话切换、布局拖动与键盘、重载恢复，核对命令入口 |
| AccountDock、ProfileModal、UserAvatar、SettingsModal、MorphSelect、PlugConnectButton、ToastStack | 个人资料增改清除、只读规则、未接入标识、供应商连接和报错通知 |
| RoleManagerModal、AgentDetailModal、ModelIcons、SkillTagInputBar、MentionPickerComposer | 角色配置与授权路径、选择席位、委派、私聊和引用。Skill 说明不会授予执行权限 |
| DeliberationView、StreamingReply、CompletedTaskChecklist、CopyStreamButton、ToolCallStrip | 首段 SSE、重试、工具事件、消息顺序、代码预览与复制保真。工具协议和计量使用本机模拟上游 |
| ReviewView、DiffViewer、PrProgressMorphCard、RightPanel、AuditSummaryPanel | GitHub 只读差异、本地任务来源及实际状态、跨会话审计。未以模拟检查数或计时作为验收结果 |
| SandboxView、WorktreeView、BrowserView、NativeBrowserPage | 隔离工作树、任务和文档关联、沙盒失败保留任务、WebView2 窗口边界、接管后拒绝 AI 请求及手动恢复 |
| EyeTracker、OpeningSplash、ScrambleText、Signature | 核对启动和外观入口，未单独测量动效时序 |

### 复现与边界

- `failed.log` 复现请求预算为 1 时发出 4 次请求、接力跳阶段、追问丢失和设置部分生效。`reviewfailed.log` 复现中文文件无法审查、JSONL 受损后未恢复。修复回归见 `limits.log`、`review2.log`、`treecheck.log` 和 `coverage3.log`。
- 临时真实 Git 仓库覆盖任务快照、测试过程中修改、提交失败重试、其他暂存文件、提交和本地合并。通过回调模拟容器成功，不在宿主机执行任务生成的脚本。`proxy.log` 使用本机 HTTP 上游核对鉴权、流式转发、返回码和停止。
- `finaloffline.log` 通知悬停超时，`onlinefinal.log` 右栏拖动未达到目标。改用前排通知定位并等待拖动后的画面更新，保留展开间距与栏宽断言。后续在线及离线检查均通过。组件测试首次并行加载超时，单跑通过。
- `docker.log` 记录 Docker Desktop 启动超时，后端日志显示 Secrets Engine 无法将 `engine.sock` 重命名为 `.stale`，Windows 错误 1920。未删除该文件或重置 Docker。尚未验证真实容器成功、真实计费模型、GitHub 远端写入、安装向导和跨屏 DPI 切换。独立代理复核因服务返回 403 未执行。

### 本机复测

在仓库根目录依次运行，在线检查需要可用的 gh 登录和旧版测试包。各桌面检查应串行执行。

```powershell
npm test
go vet ./...
cargo test --manifest-path src-tauri/Cargo.toml
node tests/desktop/interaction-components.mjs
$app = 'work/audit-1229/Council'
node tests/desktop/native-probe.mjs "$app/council.exe"
$env:COUNCIL_TEST_GITHUB_ERRORS = '1'
node tests/desktop/verify.mjs $app
Remove-Item Env:COUNCIL_TEST_GITHUB_ERRORS
$env:COUNCIL_TEST_GITHUB_REPO = 'jianyunyi/council'
$env:COUNCIL_TEST_GITHUB_POLL = '1'
node tests/desktop/verify.mjs $app work/pr-0.3.2/payload
```

## 席位错误、GitHub 与启动

2026-12-28。安装包信息见[交接记录](handoff.md)。桌面测试使用隔离的应用数据和 WebView2 目录。

### 0.3.2 PR 验证包

构建、解包和校验记录在 `work/pr-0.3.2/`。安装器和解包主程序均显示版本 0.3.2。17 项 Node 测试、Go 测试和 2 项 Rust 测试通过。未运行安装向导。

- `offline.log` 记录 30 项桌面检查。覆盖模拟网关 503 详情、一次手动重试、未登录、代理断网和缺少 gh。详见 `work/v3-desktop/run-q9mWHT/result.json`。
- `online.log` 记录 31 项检查。覆盖 0.3.1 测试会话恢复、真实 GitHub 账号、PR 轮询和文件差异。详见 `work/v3-desktop/run-xMMd3Y/result.json`。
- `native.log` 记录 6 项原生窗口检查，启动时未发现可见终端。详见 `work/windows-local-fixes/native-YX8wao/report.json`。

三份报告的主程序散列均与解包文件一致。未使用真实计费模型。Docker 不可用，验证了失败提示和重试。

### 0.3.1 本机修复版

以下日志位于 `work/desktop-1228/`。

| 范围 | 实测结果 | 证据 |
| --- | --- | --- |
| 构建及单元测试 | `npm test` 通过 17 项 Node 测试和 Go 测试。Rust 2 项通过。Windows x64 NSIS 构建、解包、安装目录文件散列校验通过 | tests.log、rust.log、build.log、extract.log、hashes.txt、updated-hashes.txt |
| 已安装程序 | 30 项桌面检查通过。隔离 gh 配置展示登录入口。模拟代理拒绝连接、移除测试进程 PATH 中的 gh 后，分别显示网络错误和安装提示。模型使用本机 HTTP、SSE 和离线适配器。503 原因可读，重试一次后保留原因并记录缺席 | installed.log、work/v3-desktop/run-de27fJ/result.json 及 07-api-error.png |
| 真实 GitHub | 31 项桌面检查通过。旧程序创建测试会话，新程序恢复。通过本机已登录的 gh 只读访问 jianyunyi/council，检查账号、最近仓库、PR、文件差异、自动轮询、刷新和断开。模拟其他账号的仓库偏好验证清理行为 | online-final.log、work/v3-desktop/run-WBvwUP/result.json |
| 设备授权 | 真实 gh 在独立配置下生成设备码，主视图显示验证码及授权页按钮，localStorage 未记录验证码。中断本次测试的登录子进程后按钮恢复。没有为新账号完成浏览器授权 | device-check.log、work/v3-desktop/run-4tdR5B/result.json |
| Windows 启动 | 原安装版为控制台子系统，Win32 能连接控制台。更新后为 GUI 子系统，未创建控制台。原生窗口和目录选择器 6 项通过 | startup-comparison.json、native.log、work/windows-local-fixes/native-mNBRDk/report.json |

最初两次迁移检查在旧版上查找新版的方案页和折叠按钮而超时。对应日志为 online.log 和 online-upgrade.log。改为旧版创建数据、新版验证界面后全部通过。两轮完整回归的页面错误、控制台错误和 CSP 违规均为零。未使用真实计费模型，未执行 GitHub 写操作，未运行安装向导。Docker 不可用，验证了失败提示和重试。

复跑桌面用例时，给 `node tests/desktop/verify.mjs` 传入解包目录。隔离检查设置 `COUNCIL_TEST_GITHUB_ERRORS=1`。在线检查另开进程设置 `COUNCIL_TEST_GITHUB_REPO=jianyunyi/council` 和 `COUNCIL_TEST_GITHUB_POLL=1`，第二个目录参数传入备份目录以测试升级。

## 本地修复包

上一轮包与散列见[交接记录](handoff.md#上一轮交付)。证据路径相对仓库根目录，位于 Git 忽略的本机工作目录。

- `npm test` 通过 13 项 Node 测试和 Go 测试。`npm run desktop:build` 生成 Windows x64 NSIS 安装包。日志位于 `work/pr-desktop/`。
- `node tests/desktop/verify.mjs work/pr-desktop/payload` 通过 27 项桌面检查。WebView2 加载本机禁止 iframe 嵌入的测试页面。桌面、手机、收起侧栏、平板和恢复桌面时，原生窗口四边与容器的偏差均小于一个物理像素。
- 桌面证据见 `work/v3-desktop/run-8BQRCF/result.json`，页面错误、控制台错误与 CSP 违规均为零。模型用本机测试服务和离线适配器。本轮未验证跨显示器切换、真实模型网关或 Docker 成功执行。

## 上一份浏览器边界修复包

下列证据来自合入 `main` 改动之前的 `work/browser-fit/` 安装包。

旧包在 Windows 125% 缩放、主 WebView 像素比 1.70 时复现网页遮挡侧栏和书签，见 work/browser-fit/before.log 和 before.png。修复后用 Wikipedia 实测，见同目录 after.log、desktop.png、mobile.png 和 collapsed.png。构建及解包记录见 build.log 和 extract.log。

运行 node tests/desktop/verify.mjs work/browser-fit/payload，27 项通过。tests/desktop/browser-bounds.ps1 直接读取原生子窗口，桌面、手机、收起侧栏、平板、恢复桌面五种状态的四条边与容器相差均小于一个物理像素。见 work/v3-desktop/run-iEQD9q/result.json。未验证跨显示器切换。

## 上一份界面修复包

| 范围 | 结果和证据 |
| --- | --- |
| 方案 | 最初 README 和日志也被收录，见 work/desktop-polish/before-documents.log。现已通过设计分类、真实 Git 新增与修改、排除忽略项及未变化文件、跨会话访问与合入路径测试。13 项 Node 测试与 Go 套件通过，见 work/desktop-polish/tests-final.log |
| 生产构建 | Windows x64 NSIS 构建及解包成功。见 work/desktop-polish/build-final.log、extract-final.log、hash.txt |
| 桌面程序 | 26 项通过，页面、控制台和 CSP 错误均为零。核对重播入口、引用回跳、AI 链接、堆叠通知、方案空态、正文与绝对路径。见 work/v3-desktop/run-btAkqt/result.json 及同目录 04b-toasts.png、09-document-preview.png。中间一轮在侧栏拖拽断言停止，见 work/desktop-polish/before-unchanged.log，最终完整重跑通过 |
| 真实站点 | 在解包程序中点击 GitHub Docs、Tauri Docs、Wikipedia，地址与标题正确，GitHub Docs 跳转到中文页。见 work/v3-desktop/run-fPPSwI/result.json。未检查登录 |
| 模拟与限制 | Edge 组件 4 项通过，见 work/windows-local-fixes/interaction-DcJaGG/result.json。模型使用本机 HTTP 服务和离线演练，Git 工作树及 WebView2 为真实运行。Docker 不可用，验证了错误日志和重试状态 |

复验运行 npm test、npm run desktop:build，解包后执行 node tests/desktop/verify.mjs work/desktop-polish/final。真实外站使用本机脚本 work/desktop-polish/sites.mjs 和同一解包目录。

## 上一份工作区修复包

下列记录仅适用于 work/windows-local-fixes/workspace 下的旧包。

| 范围 | 结果和证据 |
| --- | --- |
| 适配器与引擎 | 12 项 Node 测试和 Go 套件通过。包括模型工具往返、空命令拒绝、会话和文档隔离。work/windows-local-fixes/integration-tests2.log |
| Windows 构建 | NSIS x64 构建通过，解出的 LICENSE 与仓库一致。work/windows-local-fixes/workspace-build.log |
| 原生系统交互 | 6 项通过。检查无可见终端、取消保留原值、选择或新建目录、Git 初始化和导入分支。work/windows-local-fixes/native-jlRKQJ/report.json |
| 真实桌面程序 | 22 项通过，页面错误、控制台错误、CSP 违规均为零。覆盖跨工作区对话、私聊、发送顺序、面板尺寸、提案与工作树文档、WebView2 及运行失败可重试。work/v3-desktop/run-GkrzdX/result.json |
| Edge 组件 | 4 项通过。连接、断开、失败、重试、键盘和拖拽均用模拟回调验证，含小窗口菜单和重播入口移除。work/windows-local-fixes/interaction-PGwSPS/result.json |
| 沙盒交互 | 组件回调用例见 work/windows-local-fixes/sandbox-component/result.json。桌面程序使用本机网关返回的测试文档和脚本，在临时 Git 仓库创建真实独立工作树。点击运行后 Docker 引擎不可用，任务保持已写入状态。没有在宿主机运行脚本 |

本机网页同时设置 X-Frame-Options DENY 和 CSP frame-ancestors 'none'。标题回传、前后页面切换、手机宽度及标签切换均在桌面程序中检查。网关使用离线演练和回环 HTTP 服务，没有以外部模型生成或真实容器通过计入结果。

初次原生导入回归仍查找旧菜单，改为检查新侧栏和导入后的实际分支再通过。组件回归曾在加载测试页时超时，改为等待 DOM 就绪并等待实际控件。安装向导和外部服务未在本轮验证。

在项目根目录复测时，先构建并将待测包解到独立目录。下列桌面命令以本次解包目录为例。测试只在临时工作区内创建 Git 初始提交。

~~~powershell
npm test
npm run desktop:build
node tests/desktop/interaction-components.mjs
node tests/desktop/native-probe.mjs work/windows-local-fixes/workspace/payload/council.exe
node tests/desktop/verify.mjs work/windows-local-fixes/workspace/payload
~~~

## 历史验证计划与记录

1. 使用本地模拟角色，验证议事顺序、缺席、预算和裁决。使用临时仓库验证并行任务、拒绝越权、来源记录与合并前检查。
2. Go 单进程拥有工作区、事件和权限。Node 只接收选定上下文，负责协议转换。SQLite 事务持久化，JSONL 可重建，Git 携带脱敏摘要。用本机流式服务测试真实传输。
3. React 管理工作台视图。Tauri 通过私有标准输入输出与 Go 通信。对照原生窗口检查角色、议事、授权、差异与审计。
4. 用独立容器验证断网与测试，验证内置 Magpie 和外部网关。记录未覆盖项，不用模拟结果替代真实验证。

## 桌面 UI 第一版设计

用户提供的设计源为 `D:\新建文件夹\ai-council-2026-12-23-22-44-18.zip`。压缩包包含 React 原型。页面布局、交互和视觉资源作为接入参考。原型的模拟数据、权限状态和进度提示不代表真实运行结果。

| 设计页面 | 接入与验收 |
| --- | --- |
| 议事与侧栏 | 接入 Go 的工作区、议事阶段、角色与 `@` 委派。验证切换议题后显示正确的会话，并接收实际流式回复。 |
| 评审 | 显示实际 Git 差异、任务归属和审计事件。验证本地提交、远端分享和合入分别授权。 |
| 沙盒与工作树 | 使用真实任务状态、工作树、分支和文件。验证容器不可用时，界面提示原因并保持任务未运行。 |
| Magpie 与角色设置 | 使用已配置网关取得模型列表，由 Go 持久化角色与权限。内置 Magpie 实际服务仍需单独验收。 |

设计包中的组件和视觉资源已接入正式桌面入口。正式界面使用 Go 引擎返回的工作区、议事、任务、差异和审计状态，不使用原型模拟数据。Web 预览也进入同一套桌面界面，缺少 Tauri IPC 时显示引擎连接提示。

2026-12-26 通过 `npm run desktop:build` 重建 Windows x64 安装包。已从包内启动 Tauri 程序，核对 WebView2 的 CSP 与工作区配置，确认头像 SVG 数据 URI 正常解码。五个主导航标签均可切换。空评审页匿名读取 `microsoft/vscode` 的 8 个 PR，正文显示首项编号与标题，断开后恢复空状态。此前使用 `gh` 登录态的回归单独记录。

DeepSeek 模型列表在线返回 2 项。生成请求收到 HTTP 402，尚未验证成功生成。本轮重建未重试模型服务。

以下运行路径尚未完成真实服务验收。

- 议事流程使用已配置的真实模型网关并接收完整流式回复。
- 用独立容器验证断网、权限限制和任务测试。
- GitHub 提交、推送、建 PR 和合并的独立授权流程。在线回归只读 GitHub 数据，没有执行写操作。
- 真实 Tauri 下的角色设置持久化、审计与差异交互全流程。

详见[桌面验收记录](acceptance-2026-12-24.md)。初验保存在 `work/tauri-live-smoke/`，最终安装包证据保存在 `work/acceptance-20261226/review/`。

## 2026-12-27 v3 与 Windows 0.3.0 验收

v3 接入了只读角色私聊、会话内引用、面板调整和主题设置。Go 继续管理工作区、权限、预算与重试。Windows x64 安装包从 `npm run desktop:build` 产出。

已从解包后的 0.2.0 和 0.3.0 启动真实 Tauri 程序，用独立的数据目录和 WebView2 配置验证旧工作区恢复。13 项检查通过，覆盖多会话隔离、私聊及偏好迁移、桌面导航、本机 SSE、供应商配置和失败重试。页面异常、控制台错误和 CSP 违规均为 0。

在线生成仍待验证。此次仅使用内置离线演练和本机 HTTP SSE 测试服务。未运行安装向导，未执行 GitHub 写操作。复跑方式和安装包校验见 [0.3.0 验收记录](acceptance-2026-12-24.md#2026-12-27-v3-与-windows-030-验收)。

## 2026-12-27 Windows 0.3.1 面板调节验收

`npm test` 和 `npm run desktop:build` 通过。使用 0.3.0 和 0.3.1 安装包解包后的真实 Tauri 程序，在隔离的 SQLite 和 WebView2 配置中通过 17 项回归。验证左右侧栏和输入区、终端的拖动、键盘调节、重置和尺寸恢复，并检查窄屏仍显示评审抽屉入口。

最初的回归受到侧栏过渡动画和 Windows 显示缩放影响。脚本现会等待实际宽度稳定，并为评审布局指定宽窄视口。外部模型生成和安装向导未在本轮验证。复跑命令、散列和证据见 [0.3.1 验收记录](acceptance-2026-12-24.md#2026-12-27-windows-031-面板调节验收)。

## 2026-12-27 MITNC‑1.1 许可验收

Council 自有代码与文档采用 [MITNC‑1.1](../LICENSE)，版权署名为 jianyunyi。仓库的许可正文与上游 v1.1 模板一致，只有版权行不同。第三方组件及资源继续适用各自的许可证。

`npm test` 和 `npm run desktop:build` 通过。使用 7-Zip 从 Windows x64 NSIS 验证包中提取 `LICENSE`，其 SHA-256 与仓库文件一致。原始 v0.3.1 安装包的 SHA-256 保持不变。结果保存在 `work/license-mitnc-1.1/c32bb26d253e4b339838601a83a8b918/result.json`。

本轮未运行安装向导，未完成第三方许可审计，也未修改 GitHub Release。MITNC‑1.1 未经 OSI 批准，无法满足 SignPath Foundation 的开源许可证要求。
