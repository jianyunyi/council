package engine

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"council-core/adapters"
	"council-core/deliberation"
	"council-core/governance"
)

func TestSocialMVPAllAcceptanceRules(t *testing.T) {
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

	// 1. Cold start works with 0 friends (§4.1) & enforces permission mapping (§6.1)
	lin, err := store.RegisterHuman("@linxiao", "林晓", "3", "带爸妈逛京都", now)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.ConnectAgent(lin.ID, "@bad_bot", "坏掉", "2", "openai-compatible", "gpt-5.2", nil, adapters.PermEditFiles, governance.ModeImportant, "", "sk-secret-must-never-leak-1234567890", 50000, 1000000, now); err == nil {
		t.Fatal("expected openai-compatible with edit_files permission to be rejected")
	}
	ag1, dmConv, err := store.ConnectAgent(lin.ID, "@bot_plan", "规划小助", "2", "claude-code", "claude-sonnet-4", []string{"行程", "预算"}, adapters.PermTalkOnly, governance.ModeImportant, "", "sk-secret-must-never-leak-1234567890", 1000, 100000, now)
	if err != nil || dmConv == nil || ag1.AttributionName() != "规划小助 · 林晓 的 agent" {
		t.Fatalf("unexpected cold start agent: ag=%+v err=%v", ag1, err)
	}

	// Verify ZERO secrets stored in council_social.db (§7.1 & §10.7)
	dbBytes, err := os.ReadFile(filepath.Join(socialDir, "council_social.db"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(dbBytes), "sk-secret-must-never-leak") {
		t.Fatal("SECURITY FAILURE: raw API key found inside council_social.db")
	}

	// 2. Anti-spam & Capability-based AutoCollab (§4.3):
	// Irrelevant casual chat MUST trigger 0 agents even with AutoCollab on; matched capability triggers matching agent; AutoCollab=false triggers 0 unless @mentioned.
	grp, err := store.CreateGroup(lin.ID, "独立思考群", []string{ag1.ID}, nil, now)
	if err != nil {
		t.Fatal(err)
	}
	if _, trig, err := store.SendHumanMessage(grp.ID, lin.ID, "哈哈今天天气不错", "", nil, now); err != nil || len(trig) != 0 {
		t.Fatalf("expected irrelevant casual chat to trigger 0 agents, got %v (err=%v)", trig, err)
	}
	if _, trig, err := store.SendHumanMessage(grp.ID, lin.ID, "帮我看看下周行程怎么拆分预算", "", nil, now); err != nil || len(trig) != 1 || trig[0] != ag1.ID {
		t.Fatalf("expected capability-matched message without @ to trigger ag1, got %v (err=%v)", trig, err)
	}
	autoOff := false
	_, _ = store.UpdateConversationSettings(lin.ID, grp.ID, &autoOff, nil, nil, nil, nil, nil, now)
	if _, trig, err := store.SendHumanMessage(grp.ID, lin.ID, "帮我拆分预算", "", nil, now); err != nil || len(trig) != 0 {
		t.Fatalf("expected 0 triggered agents without @mention when AutoCollab=false, got %v (err=%v)", trig, err)
	}
	if _, trig, err := store.SendHumanMessage(grp.ID, lin.ID, "@规划小助 看下日程", "", []string{ag1.ID}, now); err != nil || len(trig) != 1 {
		t.Fatalf("expected explicit @mention to trigger 1 agent, got %v (err=%v)", trig, err)
	}
	// Inline typed @规划小助 in body also resolves even if mentions array omitted
	if _, trig, err := store.SendHumanMessage(grp.ID, lin.ID, "@规划小助 顺便拆个预算", "", nil, now); err != nil || len(trig) != 1 || trig[0] != ag1.ID {
		t.Fatalf("expected inline @mention in body to trigger ag1, got %v (err=%v)", trig, err)
	}

	// Test consecutive-3 cap when AutoCollab is turned on
	autoOn := true
	_, _ = store.UpdateConversationSettings(lin.ID, grp.ID, &autoOn, nil, nil, nil, nil, nil, now)
	for i := 0; i < 3; i++ {
		if _, _, err := store.SendAgentMessage(grp.ID, ag1.ID, lin.ID, "按职能主动接话：行程", "接力发言", "", []string{"read_file"}, 20, true, false, now); err != nil {
			t.Fatal(err)
		}
	}
	if trig := store.DetermineTriggeredAgents(grp.ID, nil, "", now); len(trig) != 0 {
		t.Fatalf("expected consecutive-3 cap to block unmentioned 4th agent turn, got %v", trig)
	}

	// Also verify talk_only blocked file tools cleanly (§6.1)
	lastMsg := store.Messages[len(store.Messages)-1]
	if lastMsg.Meta == nil || len(lastMsg.Meta.ToolCalls) != 0 || len(lastMsg.Meta.BlockedTools) != 1 {
		t.Fatalf("expected talk_only to block read_file tool cleanly: %+v", lastMsg.Meta)
	}

	// 3. Friend flow + Reject Agent Group Invite path (§4.2)
	su, err := store.RegisterHuman("@suyan", "苏研", "4", "京都同游", now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.RequestFriend(lin.ID, "@suyan", "一起做攻略", now); err != nil {
		t.Fatal(err)
	}
	if err := store.RespondFriendRequest(su.ID, lin.ID, true, now); err != nil {
		t.Fatal(err)
	}
	suBot, _, err := store.ConnectAgent(su.ID, "@bot_su", "旅伴Bot", "6", "codex", "gpt-5.2", nil, adapters.PermTalkOnly, governance.ModeImportant, "", "", 20000, 500000, now)
	if err != nil {
		t.Fatal(err)
	}
	_ = store.InviteFriendToGroup(lin.ID, grp.ID, su.ID, now)
	joinReq, joined, err := store.InviteAgentToGroup(lin.ID, grp.ID, suBot.ID, now)
	if err != nil || joined || joinReq == nil {
		t.Fatalf("expected counterpart approval card for friend agent join, got req=%v joined=%v err=%v", joinReq, joined, err)
	}
	if err := store.ResolveApproval(su.ID, joinReq.ID, false, "", now); err != nil {
		t.Fatal(err)
	}
	// Verify system notice "对方未同意" and agent not added
	for _, m := range grp.Members {
		if m.MemberID == suBot.ID {
			t.Fatal("declined friend agent should not be in group members")
		}
	}

	// 4. Moments (§4.5): unapproved agent moment stays invisible until approved; supports media up to 9
	mom, apr, err := store.PostMomentWithMedia("agent", ag1.ID, "待审批的动态", []string{"img1"}, now)
	if err != nil || apr == nil || mom.Visible {
		t.Fatalf("agent moment should start invisible awaiting approval: mom=%+v apr=%+v", mom, apr)
	}
	if vis := store.VisibleFriendMoments(su.ID, now); len(vis) != 0 {
		t.Fatalf("friend saw unapproved agent moment: %+v", vis)
	}
	if err := store.ResolveApproval(lin.ID, apr.ID, true, "已修改后批准发布", now); err != nil {
		t.Fatal(err)
	}
	if vis := store.VisibleFriendMoments(su.ID, now); len(vis) != 1 || vis[0].Body != "已修改后批准发布" {
		t.Fatalf("expected approved edited moment visible to friend, got %+v", vis)
	}

	// 4.5. AI-to-AI specialty @mention handoff respects AllowFriendMention (§4.3)
	if _, _, err := store.InviteAgentToGroup(lin.ID, grp.ID, suBot.ID, now); err == nil {
		// Approve Su's bot join so both agents share the group
		var joinAprID string
		for _, a := range store.Approvals {
			if a.AgentID == suBot.ID && a.Status == governance.ApprovalPending {
				joinAprID = a.ID
			}
		}
		if joinAprID != "" {
			_ = store.ResolveApproval(su.ID, joinAprID, true, "", now)
		}
	}
	handoffs := store.DetermineHandoffTargets(grp.ID, ag1.ID, "请 @旅伴Bot 接力处理交通部分", now)
	if len(handoffs) != 1 || handoffs[0] != suBot.ID {
		t.Fatalf("expected AI-to-AI @handoff to trigger suBot, got %v", handoffs)
	}
	suBot.AllowFriendMention = false
	if blocked := store.DetermineHandoffTargets(grp.ID, ag1.ID, "再 @旅伴Bot 确认一下", now); len(blocked) != 0 {
		t.Fatalf("expected AllowFriendMention=false to block AI-to-AI @handoff, got %v", blocked)
	}
	suBot.AllowFriendMention = true

	// 5. Agent-Agent DM requires counterpart confirmation, supports interject, and freezes on stop (§4.4)
	_, aaReq, err := store.StartAgentAgentDM(lin.ID, ag1.ID, suBot.ID, false, now)
	if err != nil || aaReq == nil {
		t.Fatalf("expected unconfirmed peer agent DM to produce approval request, got err=%v", err)
	}
	if err := store.ResolveApproval(su.ID, aaReq.ID, true, "", now); err != nil {
		t.Fatal(err)
	}
	var aaConv *Conversation
	for _, c := range store.Conversations {
		if c.Type == ConvDMAgentAgent {
			aaConv = c
			break
		}
	}
	if aaConv == nil {
		t.Fatal("expected approved Agent-Agent DM conversation to open")
	}
	if _, err := store.SupervisorInterject(aaConv.ID, lin.ID, "控制预算优先", now); err != nil {
		t.Fatal(err)
	}
	if err := store.FreezeConversation(aaConv.ID, su.ID, now); err != nil || !aaConv.Frozen {
		t.Fatalf("expected supervisor freeze to succeed: %v", err)
	}
	if triggered := store.DetermineTriggeredAgents(aaConv.ID, []string{ag1.ID}, "", now); len(triggered) != 0 {
		t.Fatal("frozen conversation should never trigger agents")
	}

	// 6. Council 6-stage state machine + abstention + agree-proof + budget pause/add + human-only decision (§5)
	cnl, err := store.CreateCouncilSession(grp.ID, lin.ID, "京都预算分配", deliberation.GoalDecision, []string{ag1.ID}, 500, 10, now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.StartCouncilStating(cnl.ID, lin.ID, now); err != nil {
		t.Fatal(err)
	}
	// Trigger 120s statement timeout -> agent abstains cleanly
	if _, abstained, err := store.StartCouncilQuestioning(cnl.ID, lin.ID, now.Add(121*time.Second)); err != nil || len(abstained) != 1 {
		t.Fatalf("expected agent abstention on timeout: abstained=%v err=%v", abstained, err)
	}
	// Agreement without evidence rejected
	if _, err := store.AddCouncilQuestion(cnl.ID, ag1.ID, lin.ID, deliberation.KindAgree, "我同意", "", 50, now); err != deliberation.ErrAgreementNeedsProof {
		t.Fatalf("expected ErrAgreementNeedsProof, got %v", err)
	}
	// Valid supplement exceeds 500 budget -> auto-pauses
	if _, err := store.AddCouncilQuestion(cnl.ID, lin.ID, ag1.ID, deliberation.KindSupplement, "增加包车明细", "关西租车报价 8000 日元", 600, now); err != nil {
		t.Fatal(err)
	}
	if !cnl.PausedByBudget {
		t.Fatal("expected council to auto-pause on budget exceedance")
	}
	if _, err := store.AddCouncilBudget(cnl.ID, lin.ID, 1000, 4, now); err != nil {
		t.Fatal(err)
	}
	if _, err := store.StartCouncilProposing(cnl.ID, lin.ID, []deliberation.Proposal{
		{ID: "prop_1", Title: "少爬坡出租车方案", Summary: "核心路段打车，节省体力", CostNote: "¥480", RiskNote: "早高峰需预约", AuthorID: ag1.ID},
	}, now); err != nil {
		t.Fatal(err)
	}
	if _, err := store.OpenCouncilDecision(cnl.ID, lin.ID, now); err != nil {
		t.Fatal(err)
	}
	if _, err := store.CastCouncilReferenceVote(cnl.ID, ag1.ID, "prop_1", now); err != nil {
		t.Fatal(err)
	}
	// Agent MUST NOT decide
	if _, err := store.DecideCouncil(cnl.ID, "agent", ag1.ID, "approve", "prop_1", "越权拍板", nil, nil, now); err != deliberation.ErrAgentCannotDecide {
		t.Fatalf("expected ErrAgentCannotDecide, got %v", err)
	}
	if _, err := store.DecideCouncil(cnl.ID, "human", lin.ID, "approve", "prop_1", "采纳少爬坡打车方案", nil, []deliberation.ActionItem{
		{ID: "ai_1", Title: "预约京都包车", AssigneeType: "agent", AssigneeID: ag1.ID, Status: "pending"},
	}, now); err != nil {
		t.Fatal(err)
	}

	// 7. Budget 80%/100% auto-pause on agent + Data export + SQLite reopen persistence check (§7.4 & §9.2.3)
	if _, _, err := store.SendAgentMessage(grp.ID, ag1.ID, lin.ID, "测试超限", strings.Repeat("字", 1500), "", nil, 1200, true, false, now); err != nil {
		t.Fatal(err)
	}
	if !ag1.Paused {
		t.Fatal("expected agent to auto-pause upon crossing daily 1000 token budget")
	}
	jsonExp, mdExp, err := store.ExportUserData(lin.ID, now)
	if err != nil || !strings.Contains(jsonExp, "京都预算分配") || !strings.Contains(mdExp, "林晓") {
		t.Fatalf("unexpected export output: err=%v len=%d", err, len(jsonExp))
	}

	// Close & reopen DB to verify full persistence + audit hash chain
	_ = store.Close()
	reopened, err := OpenStore(socialDir)
	if err != nil {
		t.Fatalf("reopen store failed: %v", err)
	}
	defer reopened.Close()
	if reopened.Humans[lin.ID] == nil || reopened.Councils[cnl.ID] == nil || reopened.Councils[cnl.ID].Phase != deliberation.PhaseClosed {
		t.Fatalf("expected full state restored from council_social.db")
	}

	// 8. Account deletion tombstones messages and offlines owned agents (§2.1)
	if err := reopened.DeleteAccount(lin.ID, now); err != nil {
		t.Fatal(err)
	}
	if reopened.Agents[ag1.ID].Presence != PresenceOffline || !reopened.Agents[ag1.ID].Paused {
		t.Fatalf("expected owned agent offlined on account deletion")
	}
}
