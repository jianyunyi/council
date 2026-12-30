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
		id       string
		label    string
		protocol string
		cmd      string
		authDir  string
		verified bool
	}{
		{"claude-code", "Claude Code", "acp / claude-agent-sdk", "claude", ".claude", true},
		{"codex", "Codex CLI", "acp / codex-sdk", "codex", ".codex", true},
		{"workbuddy", "WorkBuddy", "workbuddy-sdk", "workbuddy", ".workbuddy", false},
		{"pi", "Pi", "cli-pty", "pi", ".pi", false},
		{"openai-compatible", "OpenAI 兼容 Endpoint（兜底）", "http-openai-compatible", "", "", true},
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
		status := "未检测到本机登录或 CLI"
		if s.id == "openai-compatible" {
			status = "始终可用（仅 talk_only，无文件能力）"
		} else if detected {
			if s.verified {
				status = "已探测本机环境 · 已验证"
			} else {
				status = "已探测（适配器规划中 / 未实测）"
			}
		}
		supported, unsupported := EngineSupportedPermissions(s.id)
		out = append(out, EngineCapabilitySpec{
			ID:                     s.id,
			Label:                  s.label,
			Protocol:               s.protocol,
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
