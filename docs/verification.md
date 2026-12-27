# Council 实施与验收

## 本地修复包

2026-12-27，本次包与散列见[交接记录](handoff.md)。Windows 回归使用同一安装包内解出的程序，隔离 SQLite 数据与 WebView2 用户目录。下列证据路径相对仓库根目录，位于 Git 忽略的本机工作目录。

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
