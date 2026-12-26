# AI Council 桌面端 UI 参考清单（2026-12-23 实查+截图目检）

项目需求对照：共享工作区、@AI 调用、多模型议事（提案→审查→评估）、AI 专属沙盒工作区、流式步骤、PR/工作树来源、Skill。

## 第一梯队：直接对口（真实产品截图，已下载目检）

### 1. Offloop — 多 Agent 频道（最像你的议事台）
- 链接：https://nicelydone.club/examples/screens/18f4bc1a-eb91-443c-99a4-7147044baf96
- 截图：03-offloop.png
- 目检确认：左栏频道列表（#频道 + Agent 名），中栏议事流（Agent 气泡卡 + “Worked for 1 minute/35 seconds”折叠行 + 结构化动作卡 Choose Slack destination/Submitted），右栏 Members 面板写明 “1 person, 6 Agents”，每个 Agent 有身份色头像 + Agent 徽标。
- 借什么：左工作区/频道、右 AI 成员栏、每个 AI 身份色、Worked for 折叠、审批/动作卡。这就是你侧边栏 AI 角色的现成形态。

### 2. Polylane — PR + 线程 + 报告三栏（最像你的审查台）
- 链接：https://nicelydone.club/examples/screens/763bda1c-1f3c-4a1d-a70b-cb42c4e2ba9c
- 截图：04-polylane.png
- 目检确认：左栏 Threads/Issues/Escalations + Pull requests 列表（带 +39 -31、时间、状态图标），中栏 Agent 调查线程（结论、折叠证据行、Report 卡、Worked for 1m 9s），右栏报告详情 + Recommendations。
- 借什么：左栏 PR/工作树列表、中栏议事、右栏审查详情；PR 条目带增删行数和作者/时间——你的 PR 来源图就按这个信息密度做，再加“哪个模型”标。

### 3. Poolside — 沙盒工作区 + Diff + Push（最像 AI 专属工作区）
- 链接：https://nicelydone.club/examples/screens/1687597f-0184-44ea-9fb9-b233793eb7f2
- 截图：01-poolside.png
- 目检确认：左栏 Projects 列表，中栏沙盒欢迎页（Terminal/Preview/Files/Diff/HTTP 入口行、模型选择 Laguna XS/M、composer 带 / 菜单），底部终端日志，右栏 Preview/Files/Diff/HTTP 标签 + Push to GitHub 按钮 + 实时预览。
- 借什么：每个 AI 专属工作区点开就是这个：文件/Diff/终端/预览标签页 + 一键 Push/PR；composer 里选模型。

### 4. Tines — 分支树 + 执行轨迹 + 审批卡
- 链接：https://nicelydone.club/examples/screens/7983c372-4013-43ce-961f-208b39762705
- 截图：02-tines.png
- 目检确认：左栏 Versions and branches 分支树（V1 → 分支节点），中栏执行对话（Worked for 24s、失败原因、底部 “needs you” 审批卡带 Skip/Chat instead/Select 快捷键），右栏 Code/Data/Files 标签 + 文件内容 + 底部流程节点条。
- 借什么：工作树视图的分支树画法；AI 需要人批准时弹审批卡（你的权限审批就长这样）；底部节点条可做议事轮次进度。

### 5. Relume — 流式步骤流
- 链接：https://nicelydone.club/examples/screens/eb95f18c-7b90-4cd7-a41e-2e58b219799c
- 截图：05-relume.png
- 目检确认：对话中穿插 “Carried out 2/3 tasks” 折叠行、产物卡（Brief updated / Sitemap updated 6 pages added）、进行中高亮卡（Updating Home page...）、底部 Queue a follow-up 输入框。
- 借什么：你的隐式流式步骤就按这个：步骤折叠成一行、产物成卡、进行中单独高亮、允许排队追问。

## 第二梯队：概念稿/设计系统（链接已核，截图部分受限）

### 6. Behance · Orbit — AI Agent Ops Desktop App
- 链接：https://www.behance.net/gallery/256689847/Orbit-AI-Agent-Ops-Desktop-App-UI-UX
- 说明：桌面端多 Agent 任务控制（拓扑、运行轨迹、评估、模型花费、事故卡）。页面文本已核；Microlink 截图被 429 限流，未拿到图，不要当已目检。
- 借什么：指挥中心/总览页、Agent 状态与花费、评估卡。概念稿，只看结构。

### 7. Behance · Bloom — AI Agents Workspace SaaS
- 链接：https://www.behance.net/gallery/258137811/AI-Agents-Workspace-SaaS-UXUI-Dashboard-Design
- 说明：多 Agent 后台工作流与交接、密集数据层级。搜索结果文本已核，未逐图目检。
- 借什么：多 AI 交接的信息层级。

### 8. Behance · Runable AI — Agentic AI Workspace App
- 链接：https://www.behance.com/gallery/258212289/Runable-AI-Agentic-AI-Workspace-App
- 说明：Agentic workspace 概念稿。未逐图目检。

### 9. Curated · Krellix 设计系统（多 Agent 工作区，深色）
- 链接：https://curated.design/styles/krellix-279d1c/
- 截图：08-curated-krellix.png（已目检：近黑底、等宽标题、青色协作信号 #00C29F、紫色 Agent #BA88FF、橙色状态 #FF8D28，预览图里是左项目栏+中 Chats+右多参与者对话）
- 借什么：深色版视觉 token 现成可抄结构；@提及用青色、Agent 身份用紫/橙区分。

### 10. Mobbin · Linear Web Home Screen
- 链接：https://mobbin.com/screens/a0193431-e1b3-44c4-b1a2-1d1f4a017ccc?content_type=screens&filter=screenPatterns.Chat%20Bot&sort=trending
- 截图：07-mobbin-linear.png（已目检：左栏 Workspace/Projects/Views/Teams 导航，中栏 Ask Linear composer 带 Skills 下拉）
- 借什么：左栏导航密度、composer 里挂 Skills 入口（你的 /skill 可放这里）。

## 分类入口（继续挖图用）
- Nicelydone AI Agent 全部：https://nicelydone.club/examples/screens/ai-agent （2,638 屏/84 个应用）
- Nicelydone AI Assistant：https://nicelydone.club/examples/screens/ai-assistant
- Behance Agentic AI 搜索：https://www.behance.net/search/projects/Agentic%20AI

## 你给的其余站点为什么没选
before.click（App Store 截图）、landingfolio/lapa.ninja/sitesee/bestwebsite.gallery（落地页画廊）做的是官网/商店图，不是应用内部界面；designeer 是导航索引。它们适合以后做官网时再用，这次不硬凑。

## 组合建议（落到你的应用）
骨架 = Offloop 三栏（左频道/工作区 + 中议事 + 右 AI 成员）；
审查 = Polylane（左 PR 列表 + 右报告/diff）；
AI 专属区 = Poolside（Files/Diff/Terminal/Preview + Push）；
步骤流 = Relume 折叠行 + 产物卡；
审批 = Tines needs-you 卡；
工作树 = Tines 分支树 + Polylane PR 条目（加模型标）；
视觉二选一：浅色走 Offloop/Polylane 的暖灰白，深色走 Krellix token。
