package engine

import (
	"testing"
	"time"
)

func TestIssueDirectAgentTokenAnd1MinCheckin(t *testing.T) {
	store, err := OpenStore(t.TempDir())
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer store.Close()

	now := time.Now().UTC()
	h, err := store.RegisterHuman("@owner", "jianyunyi", "3", "", now)
	if err != nil {
		t.Fatalf("register: %v", err)
	}
	_, _ = store.SwitchCurrentHuman(h.ID, now)

	ag, conn, tokenPlain, err := store.IssueDirectAgentToken(h.ID, "jianyunyi的 Muse", "muse", "", now)
	if err != nil {
		t.Fatalf("IssueDirectAgentToken: %v", err)
	}
	if ag.ConfirmStatus != ConfirmActive || conn.Status != "active" || len(tokenPlain) < 10 {
		t.Fatalf("unexpected direct token state: ag=%+v conn=%+v", ag, conn)
	}
	res, err := store.AgentCheckIn(ag.ID, conn.ID, 1, now)
	if err != nil {
		t.Fatalf("AgentCheckIn(1m): %v", err)
	}
	if res["checkin_interval_min"] != 1 {
		t.Fatalf("expected checkin_interval_min=1, got %v", res["checkin_interval_min"])
	}
}
