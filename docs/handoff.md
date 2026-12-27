# Council 当前交接

更新于 2026-12-27。本轮修复分支为 fix/windows-workspace-sandbox，基于 main 的 e6bc5bb。验证包沿用 0.3.1 版本号，未替换已发布的安装包。

## 当前交付

- Windows x64 安装包位于 work/windows-local-fixes/workspace/Council_0.3.1_x64-workspace-fixes-setup.exe。SHA-256 为 6CEC671D066046D0875264C46D083F2159F1FDB1771B19BB0DFE737534DC8F68。未签名，Windows 仍可能出现 SmartScreen 警告。
- 同目录 payload/council.exe 是解包验证入口。保留同目录引擎、Node 和 adapter。original、verified、candidate 目录仅作历史对照。
- Windows 无终端启动、原生目录选择、共享对话树、发送顺序、方案与文档、提供商连接按钮、菜单边界、内置网页和沙盒均已修改。已移除设置中的重播入口，保留正常启动动画及其开关。
- [本次验收](verification.md#本地修复包)列出每一步的证据。历史记录中的版本和结果只适用于当时的包。

## 下一步与阻塞项

1. 当前 Docker Linux 引擎不可连接。具备[运行条件](permissions.md#运行条件)后，复跑桌面检查，核对容器成功返回、网络隔离及模型查询测试结果。已验证不可用时的提示和重试路径。
2. 使用已授权的真实模型网关验证工具调用。当前以本机测试服务覆盖协议往返。安装向导、升级覆盖和具体外网站点的登录兼容性尚未验收。
3. 本轮没有待裁决的界面设计问题。对外发布前单独确认版本、签名安排和发布动作。已有 0.3.1 与此包同号，区分时以文件名和散列为准。

[工作区索引](README.md) · [决策记录](decisions.md) · [权限和敏感信息](permissions.md)
