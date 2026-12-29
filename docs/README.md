# Council 工作区索引

先读[交接记录](handoff.md)。要运行或构建应用，请回到[项目首页](../README.md)。以下清单对应 Council 仓库，用户创建的 Git 项目没有被移动或重写。

## 按问题找原始记录

| 需要确认 | 以此为准 |
| --- | --- |
| 当前包、阻塞项、下一步 | [交接记录](handoff.md) |
| 产品约定与协作流程 | [AGENTS.md](../AGENTS.md) |
| 为什么选这个方向 | [决策记录](decisions.md) |
| 能读什么、何时允许运行、什么不能分享 | [权限和敏感信息](permissions.md) |
| 本轮验证了什么、复测命令 | [验证记录](verification.md)最新章节 |
| 分发条件、版权署名 | 仓库根目录 [LICENSE](../LICENSE) |
| 桌面版本号与资源 | [Tauri 打包配置](../src-tauri/tauri.conf.json)，构建时核对 npm 和 Cargo 清单 |
| 运行中的会话、席位、裁决、任务 | Go 维护的 SQLite 快照。“方案”索引 AI 写入的设计文档，正文以所列工作树或合入目录里的文件为准 |

## 目录与入口

| 路径 | 用途与状态 |
| --- | --- |
| [index.html](../index.html)、[src/main.jsx](../src/main.jsx)、[src/DesktopV2.jsx](../src/DesktopV2.jsx) | 当前桌面入口，按从左到右的顺序加载 |
| src/components、src/types、src/utils、src/index.css、src/assets、public | 当前界面组件、类型、辅助函数、样式和静态资源，实际引用从入口追踪 |
| [engine/main.go](../engine/main.go)、[meeting.go](../engine/meeting.go)、[documents.go](../engine/documents.go) | 状态持久化、工作区切换、议事、文档索引与读取 |
| [engine/worktree.go](../engine/worktree.go)、[sandbox_tools.go](../engine/sandbox_tools.go) | 工作树、容器测试、角色可调用的工具 |
| [adapter/bridge.mjs](../adapter/bridge.mjs) | 模型网关、流式回复、工具协议和离线演练 |
| [engine/proxy.go](../engine/proxy.go) | 本机反代的启停、临时令牌、接口和转发 |
| [src-tauri/src](../src-tauri/src)、src-tauri/capabilities、src-tauri/icons | Windows 壳、原生目录选择、独立网页视图、权限与图标 |
| [tests](../tests)、[tests/desktop](../tests/desktop)、engine/*_test.go | 适配器、桌面和引擎回归 |
| [build.ps1](../build.ps1)、vite.config.mjs、package.json、go.mod、src-tauri/Cargo.toml | Windows 构建与依赖入口。相应锁文件随依赖更新 |
| src/main-v1.jsx、src/Desktop.jsx、src/DesignApp.tsx、src/components-v2 等 | 历史入口及设计参考。文件名中的版本号不能判定正式入口 |
| work、dist、node_modules、src-tauri/bin、src-tauri/gen、src-tauri/target、根目录日志 | 本地证据、依赖和构建产物。复测使用交接记录指向的具体包 |

## 文档状态

- **生效**　上表链接的现行说明各自维护一类事实。其他文档引用它们。验收记录保留当时的版本和日期。
- **草稿**　新提案放在 [drafts](drafts/README.md)。通过后将结论写到对应的现行文档，记录决策编号。
- **归档或废弃**　使用[归档索引](archive/README.md)标明日期、停止使用的原因及替代入口。既有验收路径保留，避免旧链接失效。
