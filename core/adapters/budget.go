package adapters

// PermissionLevel mirrors §6.1 permission levels.
type PermissionLevel string

const (
	PermTalkOnly    PermissionLevel = "talk_only"
	PermReadFiles   PermissionLevel = "read_files"
	PermEditFiles   PermissionLevel = "edit_files"
	PermRunCommands PermissionLevel = "run_commands"
	PermFullAuto    PermissionLevel = "full_auto"
)

// EstimateTokensFromText estimates token count conservatively from UTF-8 rune count
// when an upstream engine does not report exact token usage (§7.4).
func EstimateTokensFromText(text string) (tokens int, estimated bool) {
	runes := len([]rune(text))
	if runes == 0 {
		return 0, true
	}
	// ~1.5 chars per token on mixed Chinese/English text
	est := (runes*2 + 2) / 3
	if est < 1 {
		est = 1
	}
	return est, true
}

type AgentBudget struct {
	DailyLimitTokens   int `json:"daily_limit_tokens"`
	MonthlyLimitTokens int `json:"monthly_limit_tokens"`
	DailyUsedTokens    int `json:"daily_used_tokens"`
	MonthlyUsedTokens  int `json:"monthly_used_tokens"`
	UsedEstimated      bool `json:"used_estimated,omitempty"`
}

type BudgetAlert struct {
	Paused      bool   `json:"paused"`
	Warn80      bool   `json:"warn_80"`
	Reason      string `json:"reason,omitempty"`
}

func (b *AgentBudget) Consume(tokens int, estimated bool) BudgetAlert {
	if tokens > 0 {
		b.DailyUsedTokens += tokens
		b.MonthlyUsedTokens += tokens
	}
	if estimated {
		b.UsedEstimated = true
	}
	return b.Status()
}

func (b *AgentBudget) Status() BudgetAlert {
	if b.DailyLimitTokens > 0 && b.DailyUsedTokens >= b.DailyLimitTokens {
		return BudgetAlert{Paused: true, Warn80: true, Reason: "已达 Agent 每日 Token 上限 (100%)，已自动暂停"}
	}
	if b.MonthlyLimitTokens > 0 && b.MonthlyUsedTokens >= b.MonthlyLimitTokens {
		return BudgetAlert{Paused: true, Warn80: true, Reason: "已达 Agent 每月 Token 上限 (100%)，已自动暂停"}
	}
	if (b.DailyLimitTokens > 0 && float64(b.DailyUsedTokens)/float64(b.DailyLimitTokens) >= 0.8) ||
		(b.MonthlyLimitTokens > 0 && float64(b.MonthlyUsedTokens)/float64(b.MonthlyLimitTokens) >= 0.8) {
		return BudgetAlert{Warn80: true, Reason: "Agent Token 消耗已达到 80% 预警线"}
	}
	return BudgetAlert{}
}
