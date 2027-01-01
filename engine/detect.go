package engine

import (
	"os"
	"os/exec"
	"path/filepath"
)

// DetectLocalEngines probes installed/logged-in local engines on the user's machine (§3.5 / §7.2).
func DetectLocalEngines() []EngineCapabilitySpec {
	home, _ := os.UserHomeDir()
	specs := []struct {
		id               string
		label            string
		protocol         string
		category         string
		defaultModel     string
		presetModels     []string
		supportsEndpoint bool
		cmd              string
		authDir          string
		verified         bool
	}{
		{
			id:               "claude-code",
			label:            "Claude Code",
			protocol:         "acp / claude-agent-sdk",
			category:         "cli",
			defaultModel:     "claude-sonnet-4-5",
			presetModels:     []string{"claude-sonnet-4-5", "claude-3-7-sonnet-latest", "claude-3-5-haiku-latest"},
			supportsEndpoint: true,
			cmd:              "claude",
			authDir:          ".claude",
			verified:         true,
		},
		{
			id:               "codex",
			label:            "Codex CLI",
			protocol:         "acp / codex-sdk",
			category:         "cli",
			defaultModel:     "gpt-5.2",
			presetModels:     []string{"gpt-5.2", "gpt-5-codex", "gpt-4.1", "o3"},
			supportsEndpoint: true,
			cmd:              "codex",
			authDir:          ".codex",
			verified:         true,
		},
		{
			id:               "gemini-cli",
			label:            "Gemini CLI",
			protocol:         "acp / gemini-cli",
			category:         "cli",
			defaultModel:     "gemini-2.5-pro",
			presetModels:     []string{"gemini-2.5-pro", "gemini-2.5-flash"},
			supportsEndpoint: true,
			cmd:              "gemini",
			authDir:          ".gemini",
			verified:         true,
		},
		{
			id:               "kimi",
			label:            "Kimi CLI / Moonshot",
			protocol:         "kimi-cli / openai-compatible",
			category:         "cli",
			defaultModel:     "kimi-k2",
			presetModels:     []string{"kimi-k2", "moonshot-v1-128k"},
			supportsEndpoint: true,
			cmd:              "kimi",
			authDir:          ".kimi",
			verified:         false,
		},
		{
			id:               "workbuddy",
			label:            "WorkBuddy",
			protocol:         "workbuddy-sdk",
			category:         "cli",
			defaultModel:     "workbuddy-default",
			presetModels:     []string{"workbuddy-default"},
			supportsEndpoint: false,
			cmd:              "workbuddy",
			authDir:          ".workbuddy",
			verified:         false,
		},
		{
			id:               "pi",
			label:            "Pi",
			protocol:         "cli-pty",
			category:         "cli",
			defaultModel:     "pi-agent",
			presetModels:     []string{"pi-agent"},
			supportsEndpoint: false,
			cmd:              "pi",
			authDir:          ".pi",
			verified:         false,
		},
		{
			id:               "custom-acp",
			label:            "自定义 ACP 引擎",
			protocol:         "acp-stdio",
			category:         "acp",
			defaultModel:     "custom-acp",
			presetModels:     []string{"custom-acp"},
			supportsEndpoint: true,
			cmd:              "acp",
			authDir:          "",
			verified:         false,
		},
		{
			id:               "openai-compatible",
			label:            "云端 / 本机模型 API（兼容全部主流模型）",
			protocol:         "http-openai-compatible / anthropic / ollama",
			category:         "api",
			defaultModel:     "deepseek-chat",
			presetModels:     []string{"deepseek-chat", "deepseek-reasoner", "gpt-4.1", "claude-3-7-sonnet-latest", "gemini-2.5-pro", "kimi-k2", "qwen3-coder-plus", "glm-4.5", "grok-3"},
			supportsEndpoint: true,
			cmd:              "",
			authDir:          "",
			verified:         true,
		},
	}

	out := make([]EngineCapabilitySpec, 0, len(specs))
	for _, s := range specs {
		cliFound := false
		if s.cmd != "" {
			if _, err := exec.LookPath(s.cmd); err == nil {
				cliFound = true
			}
		}
		authFound := false
		if s.authDir != "" && home != "" {
			if _, err := os.Stat(filepath.Join(home, s.authDir)); err == nil {
				authFound = true
			}
		}
		detected := s.id == "openai-compatible" || cliFound || authFound
		status := "未检测到本机登录或 CLI（可改走 API Endpoint 接入）"
		switch s.id {
		case "openai-compatible":
			status = "始终可用（支持 DeepSeek / OpenAI / Claude / Gemini / Kimi / Qwen / GLM / Grok / Ollama，仅 talk_only）"
		case "custom-acp":
			if cliFound {
				status = "已探测 acp 命令（支持自定义本地启动命令）"
			} else {
				status = "标准 ACP stdio（填写自定义 ACP 命令或路径即可挂载）"
			}
		default:
			if detected {
				if s.verified {
					status = "已探测本机环境 · 可直接驱动"
				} else {
					status = "已探测本机环境 · 支持标准驱动（亦可改走 API 接口）"
				}
			}
		}
		supported, unsupported := EngineSupportedPermissions(s.id)
		out = append(out, EngineCapabilitySpec{
			ID:                     s.id,
			Label:                  s.label,
			Protocol:               s.protocol,
			Category:               s.category,
			DefaultModel:           s.defaultModel,
			PresetModels:           s.presetModels,
			SupportsEndpoint:       s.supportsEndpoint,
			Verified:               s.verified,
			Detected:               detected,
			CLIFound:               cliFound,
			AuthFound:              authFound,
			StatusText:             status,
			SupportedPermissions:   supported,
			UnsupportedPermissions: unsupported,
		})
	}
	return out
}
