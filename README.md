# Council

接手项目先看[当前交接](docs/handoff.md)，再按[工作区索引](docs/README.md)找代码和文档。方向性选择见[决策记录](docs/decisions.md)，授权和敏感数据单独列在[权限说明](docs/permissions.md)。

Council 是一个 Windows 优先的本地桌面 AI 协作工作台。它把多角色议事、代码任务、Git worktree、Pull Request 评审、模型网关和本地审计放在同一个工作区中，帮助个人开发者在使用 AI 编程时保留清晰的权限边界、可追溯的操作记录和可检查的代码变更。

项目定位是个人优先，同时为后续团队协作预留扩展空间。Council 负责协调角色、权限、工作区和任务状态。模型只接收经过选择和授权的上下文。代码修改需要进入独立 Git worktree，经过评审后才能提交或合入。

## 主要能力

- 创建或导入本地工作区，并在每个工作区下保存多个可切换、可恢复的持久化议事会话。
- 会话分别保存议题、参会角色、消息、议事阶段、裁决、任务关联和模型用量。角色配置与轮次、请求数及 token 预算上限由工作区共享。
- 支持与单个角色进行只读私聊。私聊按工作区和角色独立保存，支持引用当前会话中的消息、重启恢复和返回原议题。
- 将审计事件保存在工作区级单一哈希链中，并通过会话 ID 关联议题。旧版工作区状态会在加载时迁移到会话列表，无法确认的历史用量会显示为未知。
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

桌面程序由以下部分组成。

| 部分 | 作用 |
| --- | --- |
| Tauri | 提供 Windows 桌面窗口、资源打包和前端到引擎的 IPC。 |
| React、Vite | 提供议事工作台、PR 评审、AI 沙盒、执行甘特图和内置浏览器界面。 |
| Go | 维护唯一的工作区、事件、权限、任务和 Git 状态机。负责 SQLite 持久化、审计和 worktree 生命周期。 |
| Node.js | 负责模型网关适配、SSE 流解析和 Magpie 兼容层。 |

桌面壳通过私有 JSONL 标准输入输出通道与 Go 引擎通信。引擎在边界处校验外部请求，内部状态由 Go 单进程串行管理。SQLite 中工作区共享角色与预算上限，独立会话保存议题进度、消息和用量。任务由工作区持有并通过议题 ID 关联所属会话。审计记录维持工作区级 hash chain。任务执行依赖独立工作树和隔离运行环境。运行环境不可用时，任务会保持未运行状态，不会回退到宿主机执行。

## 会话和方案

在左侧展开工作区，点击加号新建共享对话并选择参与角色。“全部轮次”展示完整对话，“方案”展示原始提案、合并稿和任务文档位置。私聊按角色单独保存。沙盒执行条件和操作步骤见[权限说明](docs/permissions.md)。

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

该命令运行 Node 适配器测试和 Go 引擎测试。多会话、持久化切换、旧数据迁移和会话用量隔离有 Go 自动化测试覆盖。前端构建可以单独运行。

```powershell
npm run build
```

当前验证结果及未完成项见[交接记录](docs/handoff.md)。[验证清单](docs/verification.md)保留历次验收范围和证据。目录、入口、归档及生成物详见[工作区索引](docs/README.md)。

## 许可

Council 自有代码与文档采用 [MIT + No Capture License 1.1（MITNC‑1.1）](LICENSE)。SPDX 标识为 `LicenseRef-MITNC-1.1`。这是源码可见许可，未经 OSI 批准。使用、修改和再分发请遵守许可全文。

第三方组件及资源继续适用各自的许可证。
