package deliberation

import (
	"errors"
	"fmt"
	"strings"
	"time"
)

// Phase represents the 6-stage Council deliberation state machine (§5).
type Phase string

const (
	PhaseDraft       Phase = "draft"
	PhaseStating     Phase = "stating"
	PhaseQuestioning Phase = "questioning"
	PhaseProposing   Phase = "proposing"
	PhaseDeciding    Phase = "deciding"
	PhaseClosed      Phase = "closed"
	PhaseAborted     Phase = "aborted"
)

type GoalType string

const (
	GoalDecision GoalType = "decision"
	GoalPlan     GoalType = "plan"
	GoalReview   GoalType = "review"
)

type Participant struct {
	Type         string `json:"type"` // "human" | "agent"
	ID           string `json:"id"`
	DisplayName  string `json:"display_name"`
	OwnerHumanID string `json:"owner_human_id,omitempty"`
	Confirmed    bool   `json:"confirmed"`
	Abstained    bool   `json:"abstained,omitempty"`
}

type Statement struct {
	ParticipantID string    `json:"participant_id"`
	Stance        string    `json:"stance"`
	Basis         string    `json:"basis"`
	Uncertainties string    `json:"uncertainties,omitempty"`
	Abstained     bool      `json:"abstained,omitempty"`
	CreatedAt     time.Time `json:"created_at"`
}

// QuestionKind classifies cross-examination turns (§5 questioning).
type QuestionKind string

const (
	KindChallenge  QuestionKind = "challenge"  // 质疑
	KindSupplement QuestionKind = "supplement" // 补充
	KindAgree      QuestionKind = "agree"      // 附和（必须附新证据）
)

type QuestionTurn struct {
	FromID      string       `json:"from_id"`
	TargetID    string       `json:"target_id"`
	Round       int          `json:"round"`
	Kind        QuestionKind `json:"kind"`
	Body        string       `json:"body"`
	NewEvidence string       `json:"new_evidence,omitempty"`
	CreatedAt   time.Time    `json:"created_at"`
}

type Proposal struct {
	ID            string   `json:"id"`
	Title         string   `json:"title"`
	Summary       string   `json:"summary"`
	CostNote      string   `json:"cost_note,omitempty"`
	RiskNote      string   `json:"risk_note,omitempty"`
	AssigneeHint  string   `json:"assignee_hint,omitempty"`
	AuthorID      string   `json:"author_id"`
	EditedByHuman bool     `json:"edited_by_human,omitempty"`
	AgentVotes    []string `json:"agent_votes,omitempty"` // Reference only; never decides
}

type ActionItem struct {
	ID           string `json:"id"`
	Title        string `json:"title"`
	AssigneeType string `json:"assignee_type"` // "human" | "agent"
	AssigneeID   string `json:"assignee_id"`
	Status       string `json:"status"` // "pending" | "in_progress" | "done"
}

type BudgetLevel string

const (
	BudgetOK       BudgetLevel = "ok"
	BudgetWarn80   BudgetLevel = "warn_80"
	BudgetExceeded BudgetLevel = "exceeded_100"
)

type CouncilSession struct {
	ID                string         `json:"id"`
	ConversationID    string         `json:"conversation_id"`
	Topic             string         `json:"topic"`
	GoalType          GoalType       `json:"goal_type"`
	InitiatorHumanID  string         `json:"initiator_human_id"`
	Participants      []Participant  `json:"participants"`
	Phase             Phase          `json:"phase"`
	BudgetTokens      int            `json:"budget_tokens"`
	BudgetRounds      int            `json:"budget_rounds"`
	UsedTokens        int            `json:"used_tokens"`
	UsedRounds        int            `json:"used_rounds"`
	PausedByBudget    bool           `json:"paused_by_budget,omitempty"`
	PausedReason      string         `json:"paused_reason,omitempty"`
	StatementTimeoutS int            `json:"statement_timeout_s"` // default 120s
	Statements        []Statement    `json:"statements,omitempty"`
	Questions         []QuestionTurn `json:"questions,omitempty"`
	Proposals         []Proposal     `json:"proposals,omitempty"`
	SelectedProposal  string         `json:"selected_proposal_id,omitempty"`
	Decision          string         `json:"decision,omitempty"` // "approve" | "approve_edited" | "reject" | "defer"
	Conclusion        string         `json:"conclusion,omitempty"`
	Dissent           []string       `json:"dissent,omitempty"`
	ActionItems       []ActionItem   `json:"action_items,omitempty"`
	AbortReason       string         `json:"abort_reason,omitempty"`
	CreatedAt         time.Time      `json:"created_at"`
	PhaseStartedAt    time.Time      `json:"phase_started_at"`
	ClosedAt          *time.Time     `json:"closed_at,omitempty"`
}

var (
	ErrAgentCannotDecide    = errors.New("只有真人可以拍板决定，Agent 仅可投参考票")
	ErrAgreementNeedsProof  = errors.New("禁止无新证据的附和，附和发言必须包含新事实或新论据")
	ErrBudgetPaused         = errors.New("议事预算或轮次已超限并自动暂停，请发起人确认追加预算")
	ErrInvalidPhase         = errors.New("当前议事阶段不允许此操作")
	ErrPairRoundsExhausted  = errors.New("该配对质询已达到最多 2 个来回上限")
	ErrProposalCountInvalid = errors.New("提案数量须在 1~3 个之间")
)

func NewSession(id, conversationID, topic, initiatorHumanID string, goal GoalType, participants []Participant, budgetTokens, budgetRounds int, now time.Time) (*CouncilSession, error) {
	if strings.TrimSpace(topic) == "" || strings.TrimSpace(initiatorHumanID) == "" {
		return nil, errors.New("议题与发起人不能为空")
	}
	if goal == "" {
		goal = GoalDecision
	}
	if budgetRounds <= 0 {
		budgetRounds = 6
	}
	for i := range participants {
		// Owner's own agents default to confirmed in draft (§5)
		if participants[i].OwnerHumanID == initiatorHumanID || participants[i].ID == initiatorHumanID {
			participants[i].Confirmed = true
		}
	}
	return &CouncilSession{
		ID:                id,
		ConversationID:    conversationID,
		Topic:             strings.TrimSpace(topic),
		GoalType:          goal,
		InitiatorHumanID:  initiatorHumanID,
		Participants:      participants,
		Phase:             PhaseDraft,
		BudgetTokens:      budgetTokens,
		BudgetRounds:      budgetRounds,
		StatementTimeoutS: 120,
		CreatedAt:         now,
		PhaseStartedAt:    now,
	}, nil
}

func (c *CouncilSession) CheckBudget() BudgetLevel {
	if c.BudgetTokens > 0 && c.UsedTokens >= c.BudgetTokens {
		return BudgetExceeded
	}
	if c.BudgetRounds > 0 && c.UsedRounds >= c.BudgetRounds {
		return BudgetExceeded
	}
	if c.BudgetTokens > 0 && float64(c.UsedTokens)/float64(c.BudgetTokens) >= 0.8 {
		return BudgetWarn80
	}
	if c.BudgetRounds > 0 && float64(c.UsedRounds)/float64(c.BudgetRounds) >= 0.8 {
		return BudgetWarn80
	}
	return BudgetOK
}

func (c *CouncilSession) RecordUsage(tokens, rounds int) BudgetLevel {
	if tokens > 0 {
		c.UsedTokens += tokens
	}
	if rounds > 0 {
		c.UsedRounds += rounds
	}
	lvl := c.CheckBudget()
	if lvl == BudgetExceeded {
		c.PausedByBudget = true
		c.PausedReason = "议事 Token 或轮次已达上限，已自动暂停等待发起人追加预算"
	}
	return lvl
}

func (c *CouncilSession) AddBudget(extraTokens, extraRounds int, actorHumanID string) error {
	if actorHumanID != c.InitiatorHumanID {
		return errors.New("仅议事发起人可追加预算续开")
	}
	if extraTokens > 0 && c.BudgetTokens > 0 {
		c.BudgetTokens += extraTokens
	}
	if extraRounds > 0 && c.BudgetRounds > 0 {
		c.BudgetRounds += extraRounds
	}
	c.PausedByBudget = false
	c.PausedReason = ""
	return nil
}

func (c *CouncilSession) StartStating(now time.Time) error {
	if c.Phase != PhaseDraft {
		return ErrInvalidPhase
	}
	c.Phase = PhaseStating
	c.PhaseStartedAt = now
	return nil
}

func (c *CouncilSession) AddStatement(participantID, stance, basis, uncertainties string, now time.Time) error {
	if c.PausedByBudget {
		return ErrBudgetPaused
	}
	if c.Phase != PhaseStating {
		return ErrInvalidPhase
	}
	for _, s := range c.Statements {
		if s.ParticipantID == participantID {
			return errors.New("每位参与者在该阶段仅发言一次")
		}
	}
	c.Statements = append(c.Statements, Statement{
		ParticipantID: participantID,
		Stance:        strings.TrimSpace(stance),
		Basis:         strings.TrimSpace(basis),
		Uncertainties: strings.TrimSpace(uncertainties),
		CreatedAt:     now,
	})
	return nil
}

// ExpirePendingStatements marks silent agents as abstained after StatementTimeoutS (default 120s) without blocking.
func (c *CouncilSession) ExpirePendingStatements(now time.Time) []string {
	if c.Phase != PhaseStating {
		return nil
	}
	timeout := time.Duration(c.StatementTimeoutS) * time.Second
	if timeout <= 0 {
		timeout = 120 * time.Second
	}
	if now.Sub(c.PhaseStartedAt) < timeout {
		return nil
	}
	spoken := make(map[string]bool, len(c.Statements))
	for _, s := range c.Statements {
		spoken[s.ParticipantID] = true
	}
	var abstained []string
	for i := range c.Participants {
		p := &c.Participants[i]
		if p.Type == "agent" && p.Confirmed && !spoken[p.ID] {
			p.Abstained = true
			c.Statements = append(c.Statements, Statement{
				ParticipantID: p.ID,
				Abstained:     true,
				CreatedAt:     now,
			})
			abstained = append(abstained, p.ID)
		}
	}
	return abstained
}

func (c *CouncilSession) StartQuestioning(now time.Time) error {
	if c.PausedByBudget {
		return ErrBudgetPaused
	}
	if c.Phase != PhaseStating {
		return ErrInvalidPhase
	}
	c.Phase = PhaseQuestioning
	c.PhaseStartedAt = now
	return nil
}

func (c *CouncilSession) AddQuestion(turn QuestionTurn, now time.Time) error {
	if c.PausedByBudget {
		return ErrBudgetPaused
	}
	if c.Phase != PhaseQuestioning {
		return ErrInvalidPhase
	}
	if turn.Kind == KindAgree && strings.TrimSpace(turn.NewEvidence) == "" {
		return ErrAgreementNeedsProof
	}
	pairCount := 0
	for _, q := range c.Questions {
		if (q.FromID == turn.FromID && q.TargetID == turn.TargetID) ||
			(q.FromID == turn.TargetID && q.TargetID == turn.FromID) {
			pairCount++
		}
	}
	// Each pair max 2 back-and-forth exchanges (<= 4 messages total)
	if pairCount >= 4 {
		return ErrPairRoundsExhausted
	}
	turn.Round = (pairCount / 2) + 1
	turn.CreatedAt = now
	c.Questions = append(c.Questions, turn)
	return nil
}

func (c *CouncilSession) StartProposing(proposals []Proposal, now time.Time) error {
	if c.PausedByBudget {
		return ErrBudgetPaused
	}
	if c.Phase != PhaseQuestioning {
		return ErrInvalidPhase
	}
	if len(proposals) < 1 || len(proposals) > 3 {
		return ErrProposalCountInvalid
	}
	c.Proposals = proposals
	c.Phase = PhaseProposing
	c.PhaseStartedAt = now
	return nil
}

func (c *CouncilSession) OpenDecision(now time.Time) error {
	if c.PausedByBudget {
		return ErrBudgetPaused
	}
	if c.Phase != PhaseProposing {
		return ErrInvalidPhase
	}
	c.Phase = PhaseDeciding
	c.PhaseStartedAt = now
	return nil
}

func (c *CouncilSession) CastAgentReferenceVote(agentID, proposalID string) error {
	if c.Phase != PhaseDeciding && c.Phase != PhaseProposing {
		return ErrInvalidPhase
	}
	for i := range c.Proposals {
		if c.Proposals[i].ID == proposalID {
			for _, existing := range c.Proposals[i].AgentVotes {
				if existing == agentID {
					return nil
				}
			}
			c.Proposals[i].AgentVotes = append(c.Proposals[i].AgentVotes, agentID)
			return nil
		}
	}
	return fmt.Errorf("未找到提案 %s", proposalID)
}

func (c *CouncilSession) Decide(actorType, actorID, decision, proposalID, conclusion string, dissent []string, items []ActionItem, now time.Time) error {
	if c.PausedByBudget {
		return ErrBudgetPaused
	}
	if actorType != "human" {
		return ErrAgentCannotDecide
	}
	if c.Phase != PhaseDeciding && c.Phase != PhaseProposing {
		return ErrInvalidPhase
	}
	switch decision {
	case "approve", "approve_edited", "reject", "defer":
	default:
		return errors.New("无效的拍板结论")
	}
	c.SelectedProposal = proposalID
	c.Decision = decision
	c.Conclusion = strings.TrimSpace(conclusion)
	c.Dissent = dissent
	c.ActionItems = items
	c.Phase = PhaseClosed
	t := now
	c.ClosedAt = &t
	return nil
}

func (c *CouncilSession) Abort(actorHumanID, reason string, now time.Time) error {
	if strings.TrimSpace(actorHumanID) == "" {
		return errors.New("中止议事必须指定真人操作者")
	}
	if c.Phase == PhaseClosed || c.Phase == PhaseAborted {
		return ErrInvalidPhase
	}
	c.Phase = PhaseAborted
	c.AbortReason = strings.TrimSpace(reason)
	t := now
	c.ClosedAt = &t
	return nil
}
