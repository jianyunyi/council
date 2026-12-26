# Council

Council 是一个 Windows 优先的本地桌面 AI 协作工作台。它把多角色议事、代码任务、Git worktree、Pull Request 评审、模型网关和本地审计放在同一个工作区中，帮助个人开发者在使用 AI 编程时保留清晰的权限边界、可追溯的操作记录和可检查的代码变更。

项目定位是个人优先，同时为后续团队协作预留扩展空间。Council 负责协调角色、权限、工作区和任务状态。模型只接收经过选择和授权的上下文。代码修改需要进入独立 Git worktree，经过评审后才能提交或合入。

## 主要能力

- 创建或导入本地工作区，并统一管理文件、议题、任务、讨论和 Git 状态。
- 使用可配置的 AI 角色参与议事。每个角色可以设置名称、模型、职责、Skill 和权限。
- 支持提案、质询、独立评审、合并意见和用户裁决等议事阶段。
- 限制议事轮数、模型请求数和 token 用量。达到任一上限后停止继续调度并展示总结。
- 让讨论保持只读。获得授权后，代码任务在独立 Git worktree 和分支中修改文件。
- 分开控制读取、写入、运行、提交和分享权限。提交、推送、创建 PR 和合并分别需要授权。
- 在评审页读取公开 GitHub Pull Request，展示 PR 信息、文件变化、检查结果和审计相关状态。
- 通过内置 Magpie 或外部 OpenAI 兼容网关获取模型列表和流式回复。
- 使用 SQLite 保存本地事实状态，使用 JSONL 追加导出审计事件，仓库中只保留脱敏摘要。
- 在 Windows 上使用系统凭据保护保存本地网关密钥。

## 技术架构

Council 由三个主要部分组成。

| 部分 | 作用 |
| --- | --- |
| Tauri | 提供 Windows 桌面窗口、资源打包和前端到引擎的 IPC。 |
| React、Vite | 提供议事工作台、PR 评审、AI 沙盒、执行甘特图和内置浏览器界面。 |
| Go | 维护唯一的工作区、事件、权限、任务和 Git 状态机。负责 SQLite 持久化、审计和 worktree 生命周期。 |
| Node.js | 负责模型网关适配、SSE 流解析和 Magpie 兼容层。 |

桌面壳通过私有 JSONL 标准输入输出通道与 Go 引擎通信。引擎在边界处校验外部请求，内部状态由 Go 单进程串行管理。任务执行依赖独立工作树和隔离运行环境。运行环境不可用时，任务会保持未运行状态，不会回退到宿主机执行。

## 安全边界

- 默认排除 `.env`、密钥、凭据、token 和 Git 忽略内容。
- 讨论上下文按任务和授权读取，不把整个工作区自动发送给模型。
- 讨论阶段保持只读。代码写入必须经过任务授权。
- 本地提交、远端推送、创建 PR 和合并是四个独立授权动作。
- 内置 Magpie 默认不自动发现账号。
- 按任务授予限时域名依赖下载权限。
- 模型密钥不会写入仓库文件。

## 开始使用

### 环境要求

- Windows 10 或更新版本
- Node.js 24 或兼容的 LTS 版本
- Go 1.26 或兼容版本
- Rust、Cargo 和 MSVC 构建工具
- WebView2 Runtime
- Git
- `gh` CLI 仅在需要使用 GitHub 登录态时需要

### 安装依赖

```powershell
npm ci
go test ./...
```

### 启动 Web 开发预览

```powershell
npm run dev
```

Web 预览使用同一套 React 界面。缺少 Tauri IPC 时会显示引擎连接提示。

### 启动桌面开发模式

```powershell
npm run desktop
```

`build.ps1` 会先编译 Go 引擎，并把 Node 运行时复制到 `src-tauri/bin`，再启动 Tauri 开发窗口。

### 构建 Windows 安装包

```powershell
npm run desktop:build
```

安装包输出到 `src-tauri/target/release/bundle/nsis/`。构建目录和复制到 `src-tauri/bin` 的运行时文件已加入 Git 忽略规则。

## 测试与验证

运行自动化测试。

```powershell
npm test
```

该命令运行 Node 适配器测试和 Go 引擎测试。前端构建可以单独运行。

```powershell
npm run build
```

桌面验收记录位于 [`docs/acceptance-2026-12-24.md`](docs/acceptance-2026-12-24.md)，项目验证清单位于 [`docs/verification.md`](docs/verification.md)。最新 Windows 桌面回归已验证五个主导航标签、公开 GitHub PR 只读同步、CSP 和评审正文选择逻辑。

## 当前状态

当前版本是 Windows 首发的 MVP。以下能力已经有本地自动化或桌面回归证据。

- Go 权限检查、议事参与者读取权限、任务运行权限和本地提交权限。
- Node 模型桥接与 UTF-8 SSE 流解析。
- Web 构建和 Windows Tauri NSIS 安装包。
- 五个桌面导航视图。
- 空评审页连接公开 GitHub 仓库，并显示 8 个 PR。
- GitHub PR 的只读详情、文件和检查请求。
- 本地 SQLite 状态和 JSONL 审计导出。

以下内容仍需要真实环境验证或后续实现。

- 真实模型网关成功生成和完整流式议事。最近一次生成请求因 HTTP 402 被服务拒绝。
- 独立容器中的断网、权限限制和任务测试。
- GitHub 提交、推送、创建 PR 和合并的真实写操作。
- Tauri 环境中的角色设置持久化、完整审计交互和差异操作流程。

## 项目目录

```text
adapter/       Node 模型网关适配器
engine/        Go 状态机、权限、Git worktree 和审计
src/           React 工作台和界面组件
src-tauri/     Tauri 桌面壳和打包配置
tests/         Node 适配器测试
docs/          设计、实现和验收记录
build.ps1      Windows 开发和打包入口
```

## 许可

当前仓库尚未声明开源许可证。代码使用前请先确认项目维护者的授权范围。
