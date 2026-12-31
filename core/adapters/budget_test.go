package adapters

import "testing"

func TestAgentBudgetAlertsAndEstimation(t *testing.T) {
	tok, est := EstimateTokensFromText("你好Council社交版")
	if !est || tok <= 0 {
		t.Fatalf("expected positive estimated token count, got %d est=%v", tok, est)
	}
	b := AgentBudget{DailyLimitTokens: 1000, MonthlyLimitTokens: 10000}
	if al := b.Consume(800, true); !al.Warn80 || al.Paused || !b.UsedEstimated {
		t.Fatalf("expected 80%% warning without pause, got %+v", al)
	}
	if al := b.Consume(200, false); !al.Paused {
		t.Fatalf("expected 100%% daily cap pause, got %+v", al)
	}
}
