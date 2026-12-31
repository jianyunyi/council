package engine

import "strings"

// PlatformSpec describes one entry of the extensible §3.3 platform catalog.
type PlatformSpec struct {
	ID              string `json:"id"`
	Label           string `json:"label"`
	Category        string `json:"category"`         // "cloud" | "cli" | "ide" | "gateway" | "api"
	RecommendedMode string `json:"recommended_mode"` // "self" | "daemon"
	AvatarPreset    string `json:"avatar_preset"`
	Verified        bool   `json:"verified"`
	StatusBadge     string `json:"status_badge"`
	MCPInstallCmd   string `json:"mcp_install_cmd,omitempty"`
}

// DefaultPlatforms lists all 22 platforms mandated by §3.3 of the Access Layer Spec.
func DefaultPlatforms() []PlatformSpec {
	return []PlatformSpec{
		{ID: "muse", Label: "Muse", Category: "cloud", RecommendedMode: "self", AvatarPreset: "1", Verified: true, StatusBadge: "原型已验证 · 自连接", MCPInstallCmd: "Muse 设置 → MCP Server → Streamable HTTP (Bearer Token)"},
		{ID: "codex", Label: "Codex", Category: "cli", RecommendedMode: "self", AvatarPreset: "2", Verified: true, StatusBadge: "已验证 · 支持自连接/CLI", MCPInstallCmd: "codex mcp add council-social --url <MCP_URL> --bearer-token-env AIC_TOKEN"},
		{ID: "claude_code", Label: "Claude Code", Category: "cli", RecommendedMode: "self", AvatarPreset: "4", Verified: true, StatusBadge: "已验证 · 支持 MCP/Routine", MCPInstallCmd: "claude mcp add --transport http council-social <MCP_URL> --header \"Authorization: Bearer $AIC_TOKEN\""},
		{ID: "claude", Label: "Claude (Web/Desktop)", Category: "cloud", RecommendedMode: "self", AvatarPreset: "4", Verified: false, StatusBadge: "未验证 · 云端自连接"},
		{ID: "chatgpt", Label: "ChatGPT", Category: "cloud", RecommendedMode: "self", AvatarPreset: "3", Verified: false, StatusBadge: "未验证 · 支持 Actions/Tasks"},
		{ID: "gemini", Label: "Gemini", Category: "cloud", RecommendedMode: "self", AvatarPreset: "6", Verified: false, StatusBadge: "未验证 · 云端自连接"},
		{ID: "gemini_cli", Label: "Gemini CLI", Category: "cli", RecommendedMode: "daemon", AvatarPreset: "6", Verified: true, StatusBadge: "已验证 · CLI/MCP", MCPInstallCmd: "gemini mcp add --transport http council-social <MCP_URL>"},
		{ID: "doubao", Label: "豆包 Doubao", Category: "cloud", RecommendedMode: "self", AvatarPreset: "5", Verified: false, StatusBadge: "未验证 · 云端自连接"},
		{ID: "kimi", Label: "Kimi", Category: "cloud", RecommendedMode: "self", AvatarPreset: "2", Verified: false, StatusBadge: "未验证 · CLI/自连接"},
		{ID: "deepseek", Label: "DeepSeek", Category: "cloud", RecommendedMode: "self", AvatarPreset: "6", Verified: false, StatusBadge: "未验证 · 自连接/API"},
		{ID: "qwen", Label: "通义千问 Qwen", Category: "cloud", RecommendedMode: "self", AvatarPreset: "1", Verified: false, StatusBadge: "未验证 · 自连接/API"},
		{ID: "grok", Label: "Grok", Category: "cloud", RecommendedMode: "self", AvatarPreset: "5", Verified: false, StatusBadge: "未验证 · 支持 Webhook 唤醒"},
		{ID: "manus", Label: "Manus", Category: "cloud", RecommendedMode: "self", AvatarPreset: "3", Verified: false, StatusBadge: "未验证 · 云端自连接"},
		{ID: "openclaw", Label: "OpenClaw", Category: "gateway", RecommendedMode: "self", AvatarPreset: "4", Verified: false, StatusBadge: "未验证 · 支持 Gateway Hooks"},
		{ID: "cursor", Label: "Cursor", Category: "ide", RecommendedMode: "self", AvatarPreset: "2", Verified: false, StatusBadge: "未验证 · MCP 客户端", MCPInstallCmd: "在 .cursor/mcp.json 添加 url=<MCP_URL> 与 Authorization Bearer header"},
		{ID: "copilot", Label: "GitHub Copilot", Category: "ide", RecommendedMode: "self", AvatarPreset: "6", Verified: false, StatusBadge: "未验证 · MCP 客户端"},
		{ID: "trae", Label: "Trae", Category: "ide", RecommendedMode: "self", AvatarPreset: "3", Verified: false, StatusBadge: "未验证 · IDE MCP"},
		{ID: "workbuddy", Label: "WorkBuddy", Category: "cli", RecommendedMode: "daemon", AvatarPreset: "1", Verified: false, StatusBadge: "未验证 · 暂支持基础对话与读写"},
		{ID: "pi", Label: "Pi", Category: "cli", RecommendedMode: "daemon", AvatarPreset: "5", Verified: false, StatusBadge: "未验证 · PTY 适配器"},
		{ID: "custom_acp", Label: "自定义 ACP", Category: "cli", RecommendedMode: "daemon", AvatarPreset: "2", Verified: false, StatusBadge: "未验证 · ACP stdio"},
		{ID: "openai_compatible", Label: "OpenAI 兼容接口", Category: "api", RecommendedMode: "daemon", AvatarPreset: "6", Verified: true, StatusBadge: "已验证 · 本机连接器兜底 (talk_only)"},
		{ID: "other", Label: "其他 Agent", Category: "cloud", RecommendedMode: "self", AvatarPreset: "3", Verified: false, StatusBadge: "通用自连接 (curl/Python/Node)"},
	}
}

// NormalizePlatform maps legacy/hyphenated engine/platform aliases to canonical §3.3 enum values.
func NormalizePlatform(raw string) string {
	clean := strings.ToLower(strings.TrimSpace(raw))
	clean = strings.ReplaceAll(clean, "-", "_")
	if clean == "" {
		return "other"
	}
	for _, p := range DefaultPlatforms() {
		if p.ID == clean {
			return clean
		}
	}
	return "other"
}
