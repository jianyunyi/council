# Council Social（独立社交版仓库）

基于 2026-12-30 设计边界与规格重构的「人和 Agent 混编社交网络」客户端与本地连接器。

## 架构隔离保证
- **分支 / 仓库隔离**：独立目录与独立 Git 仓库，原开发版 `D:\新建文件夹\council`（`v0.3.x`）继续正常迭代与发版，互不阻塞。
- **核心共享**：通过 `go.mod` (`council-core`) 与 `@council/core` 复用共享的 6 阶段议事状态机、Agent 适配器与审批/审计哈希链包。
- **数据隔离**：Tauri 应用标识使用 `dev.council.social`，引擎使用独立数据库 `council_social.db`，不迁移或触碰原版 `dev.council.desktop` 数据。
