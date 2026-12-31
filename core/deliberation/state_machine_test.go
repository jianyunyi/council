package deliberation

import (
	"errors"
	"testing"
	"time"
)

func TestSixStageCouncilLifecycleAndGuards(t *testing.T) {
	now := time.Date(2026, 12, 30, 15, 0, 0, 0, time.UTC)
	participants := []Participant{
		{Type: "human", ID: "h1", DisplayName: "林晓"},
		{Type: "agent", ID: "a1", DisplayName: "规划小助", OwnerHumanID: "h1"},
		{Type: "agent", ID: "a2", DisplayName: "行程Bot", OwnerHumanID: "h2", Confirmed: true},
		{Type: "agent", ID: "a3", DisplayName: "预算官", OwnerHumanID: "h1"},
	}
	sess, err := NewSession("c1", "conv1", "京都三日游路线", "h1", GoalDecision, participants, 1000, 6, now)
	if err != nil {
		t.Fatal(err)
	}
	if !sess.Participants[1].Confirmed || !sess.Participants[3].Confirmed {
		t.Fatal("initiator owner agents must default to confirmed in draft")
	}
	if err := sess.StartStating(now); err != nil {
		t.Fatal(err)
	}
	if err := sess.AddStatement("a1", "支持轻松路线", "老人同行不宜超 1 万步", "雨天备选未定", now.Add(10*time.Second)); err != nil {
		t.Fatal(err)
	}
	// After 120s timeout, silent a2 & a3 automatically become abstained without blocking
	abstained := sess.ExpirePendingStatements(now.Add(125 * time.Second))
	if len(abstained) != 2 {
		t.Fatalf("expected 2 timed-out agents abstained, got %v", abstained)
	}
	if err := sess.StartQuestioning(now.Add(130 * time.Second)); err != nil {
		t.Fatal(err)
	}
	// Agreement without new evidence must be rejected (§5)
	if err := sess.AddQuestion(QuestionTurn{FromID: "a1", TargetID: "a2", Kind: KindAgree, Body: "我同意"}, now); !errors.Is(err, ErrAgreementNeedsProof) {
		t.Fatalf("expected ErrAgreementNeedsProof, got %v", err)
	}
	// Agreement with new evidence succeeds
	if err := sess.AddQuestion(QuestionTurn{FromID: "a1", TargetID: "a2", Kind: KindAgree, Body: "同意", NewEvidence: "实测打车直达山门省62m爬坡"}, now); err != nil {
		t.Fatal(err)
	}
	proposals := []Proposal{{ID: "p1", Title: "包车混编线", Summary: "Day1打车直达山门"}}
	if err := sess.StartProposing(proposals, now); err != nil {
		t.Fatal(err)
	}
	if err := sess.OpenDecision(now); err != nil {
		t.Fatal(err)
	}
	// Agent reference vote works, but agent attempting Decide MUST be rejected
	if err := sess.CastAgentReferenceVote("a1", "p1"); err != nil {
		t.Fatal(err)
	}
	if err := sess.Decide("agent", "a1", "approve", "p1", "结论", nil, nil, now); !errors.Is(err, ErrAgentCannotDecide) {
		t.Fatalf("expected ErrAgentCannotDecide, got %v", err)
	}
	// Budget exceedance pauses and rejects Decide until initiator tops up
	if lvl := sess.RecordUsage(1000, 1); lvl != BudgetExceeded || !sess.PausedByBudget {
		t.Fatalf("expected 100%% budget pause, got %v / %v", lvl, sess.PausedByBudget)
	}
	if err := sess.Decide("human", "h1", "approve", "p1", "通过A方案", nil, nil, now); !errors.Is(err, ErrBudgetPaused) {
		t.Fatalf("expected ErrBudgetPaused, got %v", err)
	}
	if err := sess.AddBudget(500, 2, "h1"); err != nil {
		t.Fatal(err)
	}
	items := []ActionItem{{ID: "act1", Title: "预约无障碍车", AssigneeType: "human", AssigneeID: "h1", Status: "pending"}}
	if err := sess.Decide("human", "h1", "approve", "p1", "通过A方案", nil, items, now); err != nil {
		t.Fatal(err)
	}
	if sess.Phase != PhaseClosed || len(sess.ActionItems) != 1 {
		t.Fatalf("expected closed session with action item, got %+v", sess)
	}
}
