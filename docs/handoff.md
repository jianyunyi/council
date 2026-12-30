# Council 当前交接

更新于 2026-12-29。`release/v0.3.7` 基于 `origin/main` 的 `b168193`。0.3.7 使用主线的可选 token 上限，兼容 0.3.6 的不限额工作区。发布标签与 PR 使用同一提交，主线合并由维护者决定。

## 当前交付

- 工具接力已分开计算单次输出限制与会话 Token 预算。保留工作区原有限额，0 仍表示不限额。达到上限后可在顶部调整预算并继续当前阶段。无新增产品决策，下一次发布需复验安装包升级。见[预算回归记录](verification.md#工具接力与会话-token-预算)。

- 本地工作区已接入按任务授权的 GitHub 推送、建 PR、远端合并与来源核验，增加 Skill 来源和内容审阅，修复空建议及缺失 token 用量的误报。发布版 0.3.7 仍保留原行为。新流程见[权限说明](permissions.md#github-交付和审计)和[验收记录](verification.md#远端交付来源审阅和用量)。

- [Council 0.3.7 Windows x64 安装包](https://github.com/jianyunyi/council/releases/tag/v0.3.7)采用 NSIS，文件名为 `Council_0.3.7_x64-setup.exe`。校验值见同一版本的 `SHA256SUMS.txt`。安装包未签名，Windows 可能显示 SmartScreen 提示。
- 变更包括计轮和重试、测试与审查快照、审计导出恢复、跨会话任务索引、真实评审状态、本地个人资料、浏览器接管、外部网关与本机反代。固定权限只读，尚未接入的设置标明状态。见[决策 11～15](decisions.md)和[验证记录](verification.md)。
- 暂无待确认产品分歧。下一项验证为恢复 Docker Desktop 后复跑桌面检查，确认断网容器可以运行任务脚本。真实计费模型和应用内 GitHub 远端写入未验证。

## 2026-12-29 发布前本地验证

- 本地便携包 `work/audit-1229/Council-0.3.5-local-win-x64.zip`，SHA-256 为 `AD07E74648299210C4E48E45FCB452D210C6AC55480FEFB5B548DE28459AE5EA`。已逐项读取压缩包并与原文件比对。完整解压后启动，包内有 `SHA256SUMS.txt`。
- 直接运行 `work/audit-1229/Council/council.exe`，保留同目录的引擎、Node、LICENSE 和 adapter。验证使用隔离的应用数据目录。未替换系统安装，未签名或发布。程序 SHA-256 为 `BCA1B6691F97BB9D8BC92E146843F6008E36867A8AE2489979F55AEA3E90DE59`，引擎为 `4CC3C152B41C6E9568B3365855DDDCDF02AA306CD0B49CB162F97799AF1B53EF`。

## 2026-12-28 历史交付

分支 `fix/desktop-github-and-gateway` 基于 `main` 的 `f281177`，0.3.2 是当时的 PR 验证包。

- Windows x64 安装包位于 `work/pr-0.3.2/Council_0.3.2_x64-setup.exe`，SHA-256 为 `0A800DB3F28A036E50E5F3029C83F0695F343829AECE1DA6505BF440944A16CF`。未签名，Windows 可能显示 SmartScreen 提示。
- 0.3.2 使用解包程序验证。先前同号修复版 0.3.1 的本机安装与备份记录保留在 `work/desktop-1228/`。两个版本的测试记录分开列出。
- 已验证真实 GitHub 账号只读同步、设备码展示、旧版测试数据恢复、无控制台启动和本地模拟网关报错。见[本轮验收](verification.md#席位错误github-与启动)。无新增产品决策待确认。下一项可由用户在浏览器完成新账号授权，再验证账号切换，或接入已授权的真实模型服务确认实际错误格式。

## 上一轮交付

- Windows x64 安装包位于 `work/pr-desktop/Council_0.3.1_x64-pr-desktop-setup.exe`。SHA-256 为 `56C179EC5B49DCAEDD6FA7E162C49CD705F3415D45F771903DE1657059142531`。未签名，Windows 仍可能出现 SmartScreen 警告。
- 同目录 payload/council.exe 是本次解包验证入口。保留同目录引擎、Node 和 adapter。内置网页按主界面的物理像素定位，切换设备预览或折叠侧栏时同步调整。下一项可在不同 DPI 的两块显示器间拖动实测。
- 生产设置没有手动重播，保留正常启动动画及其开关。聊天链接可打开内置网页，离开浏览器后已打开的标签页保留。方案只列 AI 实际写入的设计文档及路径。操作错误使用可展开、可逐条关闭的通知。历史任务没有逐文件标记，依赖文件名识别，可能存在漏判或误判。
- [本次验收](verification.md#本地修复包)列出每一步的证据。历史记录中的版本和结果只适用于当时的包。

## 下一步与阻塞项

1. 当前 Docker Linux 引擎不可连接。具备[运行条件](permissions.md#运行条件)后，复跑桌面检查，核对容器成功返回、网络隔离及模型查询测试结果。已验证不可用时的提示和重试路径。
2. 使用已授权的真实模型网关验证工具调用。当前以本机测试服务覆盖协议往返。安装向导、升级覆盖和具体外网站点的登录兼容性尚未验收。
3. 本轮没有待裁决的界面设计问题。对外发布前单独确认版本、签名安排和发布动作。

[工作区索引](README.md) · [决策记录](decisions.md) · [权限和敏感信息](permissions.md)
