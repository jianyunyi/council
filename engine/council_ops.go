package engine

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"council-core/deliberation"
)

func (s *Store) CreateCouncilSession(
	convID, initiatorHumanID, topic string,
	goalType deliberation.GoalType,
	participantAgentIDs []string,
	budgetTokens, budgetRounds int,
	now time.Time,
) (*deliberation.CouncilSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	conv := s.Conversations[convID]
	initiator := s.Humans[initiatorHumanID]
	if conv == nil || initiator == nil {
		return nil, errors.New("会话或发起人无效")
	}
	if !conv.Settings.CouncilEnabled {
		return nil, errors.New("当前群聊已关闭议事功能")
	}
	participants := []deliberation.Participant{
		{Type: "human", ID: initiator.ID, DisplayName: initiator.DisplayName, Confirmed: true},
	}
	for _, m := range conv.Members {
		if m.MemberType == "human" && m.MemberID != initiator.ID {
			if h := s.Humans[m.MemberID]; h != nil && h.Status == HumanActive {
				participants = append(participants, deliberation.Participant{
					Type: "human", ID: h.ID, DisplayName: h.DisplayName, Confirmed: true,
				})
			}
		}
	}
	if len(participantAgentIDs) == 0 {
		for _, m := range conv.Members {
			if m.MemberType == "agent" {
				participantAgentIDs = append(participantAgentIDs, m.MemberID)
			}
		}
	}
	for _, agID := range participantAgentIDs {
		ag := s.Agents[agID]
		if ag == nil {
			continue
		}
		participants = append(participants, deliberation.Participant{
			Type:         "agent",
			ID:           ag.ID,
			DisplayName:  ag.AttributionName(),
			OwnerHumanID: ag.OwnerHumanID,
			Confirmed:    ag.OwnerHumanID == initiatorHumanID,
		})
	}
	sess, err := deliberation.NewSession(newID("cnl"), convID, topic, initiatorHumanID, goalType, participants, budgetTokens, budgetRounds, now)
	if err != nil {
		return nil, err
	}
	s.Councils[sess.ID] = sess
	s.Messages = append(s.Messages, Message{
		ID:             newID("sys"),
		ConversationID: convID,
		SenderType:     "system",
		SenderID:       "system",
		SenderLabel:    "议事发起",
		Kind:           "system",
		Body:           fmt.Sprintf("%s 发起了议事「%s」（状态：draft）", initiator.DisplayName, sess.Topic),
		Meta:           &MessageMeta{CouncilID: sess.ID},
		CreatedAt:      now,
	})
	s.appendAuditLocked(sess.ID, initiatorHumanID, "create_council", sess.Topic, now)
	_ = s.persistLocked(now)
	return sess, nil
}

func (s *Store) ConfirmCouncilParticipant(councilID, ownerHumanID, agentID string, confirmed bool, now time.Time) (*deliberation.CouncilSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	if sess == nil {
		return nil, errors.New("议事不存在")
	}
	found := false
	for i := range sess.Participants {
		p := &sess.Participants[i]
		if p.Type == "agent" && p.ID == agentID {
			if p.OwnerHumanID != ownerHumanID {
				return nil, errors.New("仅 Agent 主人可确认参会")
			}
			p.Confirmed = confirmed
			found = true
			break
		}
	}
	if !found {
		return nil, errors.New("未找到该参会 Agent")
	}
	_ = s.persistLocked(now)
	return sess, nil
}

func (s *Store) StartCouncilStating(councilID, actorHumanID string, now time.Time) (*deliberation.CouncilSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	if sess == nil || sess.InitiatorHumanID != actorHumanID {
		return nil, errors.New("仅发起人可推进议事至陈述阶段")
	}
	if err := sess.StartStating(now); err != nil {
		return nil, err
	}
	s.appendAuditLocked(sess.ID, actorHumanID, "council_stating", sess.Topic, now)
	_ = s.persistLocked(now)
	return sess, nil
}

func (s *Store) SubmitCouncilStatement(councilID, actorID, stance, basis, uncertainties string, tokensUsed int, now time.Time) (*deliberation.CouncilSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	if sess == nil {
		return nil, errors.New("议事不存在")
	}
	if err := sess.AddStatement(actorID, stance, basis, uncertainties, now); err != nil {
		return nil, err
	}
	if tokensUsed > 0 {
		if lvl := sess.RecordUsage(tokensUsed, 1); lvl == deliberation.BudgetExceeded {
			s.appendAuditLocked(sess.ID, actorID, "council_budget_paused", sess.PausedReason, now)
		}
		if ag := s.Agents[actorID]; ag != nil {
			ag.Budget.Consume(tokensUsed, false)
		}
	}
	_ = s.persistLocked(now)
	return sess, nil
}

func (s *Store) AutoSubmitAgentStatements(councilID string, now time.Time) (*deliberation.CouncilSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	if sess == nil {
		return nil, errors.New("议事不存在")
	}
	for _, p := range sess.Participants {
		if p.Type != "agent" || !p.Confirmed {
			continue
		}
		already := false
		for _, st := range sess.Statements {
			if st.ParticipantID == p.ID {
				already = true
				break
			}
		}
		if already {
			continue
		}
		stance := fmt.Sprintf("[%s] 围绕「%s」优先保障可执行与预算安全", p.DisplayName, sess.Topic)
		basis := "基于群聊上下文约束与成员能力边界评估"
		unc := "若外部条件变化需保留回退余量"
		if err := sess.AddStatement(p.ID, stance, basis, unc, now); err == nil {
			if lvl := sess.RecordUsage(160, 1); lvl == deliberation.BudgetExceeded {
				s.appendAuditLocked(sess.ID, p.ID, "council_budget_paused", sess.PausedReason, now)
				break
			}
			if ag := s.Agents[p.ID]; ag != nil {
				ag.Budget.Consume(160, true)
			}
		}
	}
	_ = s.persistLocked(now)
	return sess, nil
}

func (s *Store) StartCouncilQuestioning(councilID, actorHumanID string, now time.Time) (*deliberation.CouncilSession, []string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	if sess == nil || sess.InitiatorHumanID != actorHumanID {
		return nil, nil, errors.New("仅发起人可推进议事至质询阶段")
	}
	abstained := sess.ExpirePendingStatements(now)
	if err := sess.StartQuestioning(now); err != nil {
		return nil, abstained, err
	}
	s.appendAuditLocked(sess.ID, actorHumanID, "council_questioning", fmt.Sprintf("abstained=%d", len(abstained)), now)
	_ = s.persistLocked(now)
	return sess, abstained, nil
}

func (s *Store) AddCouncilQuestion(councilID, fromID, targetID string, kind deliberation.QuestionKind, body, newEvidence string, tokensUsed int, now time.Time) (*deliberation.CouncilSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	if sess == nil {
		return nil, errors.New("议事不存在")
	}
	turn := deliberation.QuestionTurn{
		FromID:      fromID,
		TargetID:    targetID,
		Kind:        kind,
		Body:        strings.TrimSpace(body),
		NewEvidence: strings.TrimSpace(newEvidence),
	}
	if err := sess.AddQuestion(turn, now); err != nil {
		return nil, err
	}
	if tokensUsed > 0 {
		if lvl := sess.RecordUsage(tokensUsed, 1); lvl == deliberation.BudgetExceeded {
			s.appendAuditLocked(sess.ID, fromID, "council_budget_paused", sess.PausedReason, now)
		}
		if ag := s.Agents[fromID]; ag != nil {
			ag.Budget.Consume(tokensUsed, false)
		}
	}
	_ = s.persistLocked(now)
	return sess, nil
}

func (s *Store) StartCouncilProposing(councilID, actorHumanID string, proposals []deliberation.Proposal, now time.Time) (*deliberation.CouncilSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	if sess == nil {
		return nil, errors.New("议事不存在")
	}
	if err := sess.StartProposing(proposals, now); err != nil {
		return nil, err
	}
	s.appendAuditLocked(sess.ID, actorHumanID, "council_proposing", fmt.Sprintf("proposals=%d", len(proposals)), now)
	_ = s.persistLocked(now)
	return sess, nil
}

func (s *Store) OpenCouncilDecision(councilID, actorHumanID string, now time.Time) (*deliberation.CouncilSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	if sess == nil {
		return nil, errors.New("议事不存在")
	}
	if err := sess.OpenDecision(now); err != nil {
		return nil, err
	}
	_ = s.persistLocked(now)
	return sess, nil
}

func (s *Store) CastCouncilReferenceVote(councilID, agentID, proposalID string, now time.Time) (*deliberation.CouncilSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	if sess == nil {
		return nil, errors.New("议事不存在")
	}
	if err := sess.CastAgentReferenceVote(agentID, proposalID); err != nil {
		return nil, err
	}
	_ = s.persistLocked(now)
	return sess, nil
}

func (s *Store) AddCouncilBudget(councilID, actorHumanID string, extraTokens, extraRounds int, now time.Time) (*deliberation.CouncilSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	if sess == nil {
		return nil, errors.New("议事不存在")
	}
	if err := sess.AddBudget(extraTokens, extraRounds, actorHumanID); err != nil {
		return nil, err
	}
	s.appendAuditLocked(sess.ID, actorHumanID, "council_add_budget", fmt.Sprintf("+%d tokens / +%d rounds", extraTokens, extraRounds), now)
	_ = s.persistLocked(now)
	return sess, nil
}

func (s *Store) DecideCouncil(
	councilID, actorType, actorID, decision, proposalID, conclusion string,
	dissent []string,
	items []deliberation.ActionItem,
	now time.Time,
) (*deliberation.CouncilSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	if sess == nil {
		return nil, errors.New("议事不存在")
	}
	if err := sess.Decide(actorType, actorID, decision, proposalID, conclusion, dissent, items, now); err != nil {
		return nil, err
	}
	deciderName := actorID
	if h := s.Humans[actorID]; h != nil {
		deciderName = h.DisplayName
	}
	s.Messages = append(s.Messages, Message{
		ID:             newID("card"),
		ConversationID: sess.ConversationID,
		SenderType:     "system",
		SenderID:       actorID,
		SenderLabel:    fmt.Sprintf("议事落档 · %s 拍板", deciderName),
		Kind:           "card",
		Body:           fmt.Sprintf("议题「%s」已拍板：%s", sess.Topic, sess.Conclusion),
		Meta:           &MessageMeta{CouncilID: sess.ID},
		CreatedAt:      now,
	})
	s.appendAuditLocked(sess.ID, actorID, "decide_council", fmt.Sprintf("%s -> %s", decision, sess.Conclusion), now)
	_ = s.persistLocked(now)
	return sess, nil
}

func (s *Store) ForwardCouncilCard(councilID, actorHumanID, targetConvID string, now time.Time) (*Message, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	conv := s.Conversations[targetConvID]
	actor := s.Humans[actorHumanID]
	if sess == nil || conv == nil || actor == nil {
		return nil, errors.New("议事、目标会话或操作人无效")
	}
	msg := Message{
		ID:             newID("card"),
		ConversationID: targetConvID,
		SenderType:     "system",
		SenderID:       actor.ID,
		SenderLabel:    fmt.Sprintf("%s 转发议事结论", actor.DisplayName),
		Kind:           "card",
		Body:           fmt.Sprintf("【议事卡】%s · 结论：%s", sess.Topic, sess.Conclusion),
		Meta:           &MessageMeta{CouncilID: sess.ID},
		CreatedAt:      now,
	}
	s.Messages = append(s.Messages, msg)
	s.appendAuditLocked(sess.ID, actorHumanID, "forward_council_card", targetConvID, now)
	_ = s.persistLocked(now)
	return &msg, nil
}

func (s *Store) UpdateCouncilActionItem(councilID, itemID, status string, now time.Time) (*deliberation.CouncilSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	if sess == nil {
		return nil, errors.New("议事不存在")
	}
	updated := false
	for i := range sess.ActionItems {
		if sess.ActionItems[i].ID == itemID {
			sess.ActionItems[i].Status = status
			updated = true
			break
		}
	}
	if !updated {
		return nil, errors.New("未找到对应派单事项")
	}
	_ = s.persistLocked(now)
	return sess, nil
}

func (s *Store) AbortCouncil(councilID, actorHumanID, reason string, now time.Time) (*deliberation.CouncilSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess := s.Councils[councilID]
	if sess == nil {
		return nil, errors.New("议事不存在")
	}
	if err := sess.Abort(actorHumanID, reason, now); err != nil {
		return nil, err
	}
	s.Messages = append(s.Messages, Message{
		ID:             newID("sys"),
		ConversationID: sess.ConversationID,
		SenderType:     "system",
		SenderID:       actorHumanID,
		SenderLabel:    "议事中止",
		Kind:           "system",
		Body:           fmt.Sprintf("议事「%s」已中止：%s", sess.Topic, sess.AbortReason),
		Meta:           &MessageMeta{CouncilID: sess.ID},
		CreatedAt:      now,
	})
	s.appendAuditLocked(sess.ID, actorHumanID, "abort_council", reason, now)
	_ = s.persistLocked(now)
	return sess, nil
}
