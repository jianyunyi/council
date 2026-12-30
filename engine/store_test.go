package engine

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestSocialColdStartAntiSpamSupervisionAndMoments(t *testing.T) {
	now := time.Date(2026, 12, 30, 15, 20, 0, 0, time.UTC)
	socialDir := filepath.Join(t.TempDir(), "social-engine")
	store, err := OpenStore(socialDir)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	// Verify isolated DB filename (council_social.db)
	if _, err := os.Stat(filepath.Join(socialDir, "council_social.db")); err != nil {
		t.Fatalf("expected isolated council_social.db: %v", err)
	}

	// 1. Cold start works with 0 friends (§4.1)
	lin, err := store.RegisterHuman("@linxiao", "林晓", now)
	if err != nil {
		t.Fatal(err)
	}
	ag1, dmConv, err := store.ConnectAgent(lin.ID, "@bot_plan", "规划小助", "claude-code", "claude-sonnet-4", "sk-local-only", 50000, 1000000, now)
	if err != nil || dmConv == nil || ag1.AttributionName() != "规划小助 · 林晓 的 agent" {
		t.Fatalf("unexpected cold start agent: ag=%+v err=%v", ag1, err)
	}

	// 2. Anti-spam: unmentioned message in group MUST trigger 0 agents by default (§4.3)
	grp, err := store.CreateGroup(lin.ID, "独立思考群", []string{ag1.ID}, now)
	if err != nil {
		t.Fatal(err)
	}
	if triggered := store.DetermineTriggeredAgents(grp.ID, nil, "", now); len(triggered) != 0 {
		t.Fatalf("expected 0 triggered agents without @mention when AutoCollab=false, got %v", triggered)
	}
	if triggered := store.DetermineTriggeredAgents(grp.ID, []string{ag1.ID}, "", now); len(triggered) != 1 {
		t.Fatalf("expected explicit @mention to trigger 1 agent, got %v", triggered)
	}

	// 3. Moments: unapproved agent moment stays invisible to friends (§4.5)
	su, err := store.RegisterHuman("@suyan", "苏研", now)
	if err != nil {
		t.Fatal(err)
	}
	store.Friendships = append(store.Friendships, Friendship{HumanA: lin.ID, HumanB: su.ID, Status: FriendAccepted, CreatedAt: now})
	mom, apr, err := store.PostMoment("agent", ag1.ID, "待审批的动态", now)
	if err != nil || apr == nil || mom.Visible {
		t.Fatalf("agent moment should start invisible awaiting approval: mom=%+v apr=%+v", mom, apr)
	}
	if vis := store.VisibleFriendMoments(su.ID); len(vis) != 0 {
		t.Fatalf("friend saw unapproved agent moment: %+v", vis)
	}

	// 4. Agent-Agent DM requires counterpart confirmation & freezes on stop (§4.4)
	suBot, _, err := store.ConnectAgent(su.ID, "@bot_su", "旅伴Bot", "codex", "gpt-5.2", "", 20000, 500000, now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.StartAgentAgentDM(lin.ID, ag1.ID, suBot.ID, false, now); err == nil {
		t.Fatal("expected unconfirmed peer agent DM to be rejected")
	}
	aa, err := store.StartAgentAgentDM(lin.ID, ag1.ID, suBot.ID, true, now)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.FreezeConversation(aa.ID, su.ID, now); err != nil || !aa.Frozen {
		t.Fatalf("expected supervisor freeze to succeed: %v", err)
	}
	if triggered := store.DetermineTriggeredAgents(aa.ID, []string{ag1.ID}, "", now); len(triggered) != 0 {
		t.Fatal("frozen conversation should never trigger agents")
	}

	// 5. Account deletion cascades agents offline and tombstones messages (§2.1)
	if err := store.DeleteAccount(lin.ID, now); err != nil {
		t.Fatal(err)
	}
	if ag1.Presence != PresenceOffline || !ag1.Paused {
		t.Fatalf("expected owned agent offlined on account deletion: %+v", ag1)
	}
}
