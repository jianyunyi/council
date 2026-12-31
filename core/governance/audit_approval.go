package governance

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
)

// AuditEvent forms an append-only tamper-evident hash chain (§2.9).
type AuditEvent struct {
	At     string `json:"at"`
	Scope  string `json:"scope"` // workspace_id / conversation_id / agent_id
	Actor  string `json:"actor"`
	Action string `json:"action"`
	Detail string `json:"detail"`
	Prev   string `json:"prev"`
	Hash   string `json:"hash"`
}

func HashText(s string) string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte(s)))
}

func AppendAuditEvent(events []AuditEvent, scope, actor, action, detail string, now time.Time) AuditEvent {
	prev := ""
	if n := len(events); n > 0 {
		prev = events[n-1].Hash
	}
	at := now.UTC().Format(time.RFC3339Nano)
	payload := strings.Join([]string{prev, at, scope, actor, action, detail}, "|")
	return AuditEvent{
		At:     at,
		Scope:  scope,
		Actor:  actor,
		Action: action,
		Detail: detail,
		Prev:   prev,
		Hash:   HashText(payload),
	}
}

func VerifyAuditChain(events []AuditEvent) (valid bool, brokenAt int) {
	for i, ev := range events {
		expectedPrev := ""
		if i > 0 {
			expectedPrev = events[i-1].Hash
		}
		if ev.Prev != expectedPrev {
			return false, i
		}
		payload := strings.Join([]string{ev.Prev, ev.At, ev.Scope, ev.Actor, ev.Action, ev.Detail}, "|")
		if ev.Hash != HashText(payload) {
			return false, i
		}
	}
	return true, -1
}

var (
	authHeaderRe = regexp.MustCompile(`(?i)\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+`)
	kvSecretRe   = regexp.MustCompile(`(?i)(\b(?:api[_ -]?key|authorization|(?:access[_ -]?|refresh[_ -]?)?token|password|secret)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)`)
	skKeyRe      = regexp.MustCompile(`\bsk-[A-Za-z0-9_-]{16,}\b`)
)

func RedactSecret(text, rawKey string) string {
	out := text
	if rawKey != "" {
		out = strings.ReplaceAll(out, rawKey, "[REDACTED]")
	}
	out = authHeaderRe.ReplaceAllString(out, "$1 [REDACTED]")
	out = kvSecretRe.ReplaceAllString(out, "${1}[REDACTED]")
	out = skKeyRe.ReplaceAllString(out, "[REDACTED]")
	return out
}

func ContainsRawCredential(text, rawKey string) bool {
	if rawKey != "" && strings.Contains(text, rawKey) {
		return true
	}
	return skKeyRe.MatchString(text)
}

// Approval logic (§6.2 & §6.3)

type ApprovalMode string

const (
	ModeAuto      ApprovalMode = "auto"
	ModeImportant ApprovalMode = "important"
	ModeEvery     ApprovalMode = "every"
)

type ActionType string

const (
	ActionSendExternal ActionType = "send_external"
	ActionSpend        ActionType = "spend"
	ActionDeleteFile   ActionType = "delete_file"
	ActionPublish      ActionType = "publish"
	ActionJoinGroup    ActionType = "join_group"
	ActionPostMoment   ActionType = "post_moment"
	ActionEditProfile  ActionType = "edit_profile"
	ActionOther        ActionType = "other"
)

// Fixed minimum important-action list (§6.2: can only be expanded, never reduced).
var fixedImportantActions = map[ActionType]bool{
	ActionSendExternal: true,
	ActionSpend:        true,
	ActionDeleteFile:   true,
	ActionPublish:      true,
	ActionJoinGroup:    true,
	ActionPostMoment:   true,
	ActionEditProfile:  true,
}

func IsImportantAction(action ActionType, extra []ActionType) bool {
	if fixedImportantActions[action] {
		return true
	}
	for _, a := range extra {
		if a == action {
			return true
		}
	}
	return false
}

type ApprovalStatus string

const (
	ApprovalPending  ApprovalStatus = "pending"
	ApprovalApproved ApprovalStatus = "approved"
	ApprovalRejected ApprovalStatus = "rejected"
	ApprovalExpired  ApprovalStatus = "expired"
)

type ApprovalRequest struct {
	ID             string         `json:"id"`
	AgentID        string         `json:"agent_id"`
	OwnerHumanID   string         `json:"owner_human_id"`
	ActionType     ActionType     `json:"action_type"`
	TriggeredBy    string         `json:"triggered_by"`
	PayloadSummary string         `json:"payload_summary"`
	EstimatedToken int            `json:"estimated_tokens"`
	Status         ApprovalStatus `json:"status"`
	CreatedAt      time.Time      `json:"created_at"`
	ExpiresAt      time.Time      `json:"expires_at"`
	DecidedAt      *time.Time     `json:"decided_at,omitempty"`
}

func NewApprovalRequest(id, agentID, ownerHumanID, triggeredBy, summary string, action ActionType, estimatedTokens int, now time.Time) ApprovalRequest {
	return ApprovalRequest{
		ID:             id,
		AgentID:        agentID,
		OwnerHumanID:   ownerHumanID,
		ActionType:     action,
		TriggeredBy:    triggeredBy,
		PayloadSummary: summary,
		EstimatedToken: estimatedTokens,
		Status:         ApprovalPending,
		CreatedAt:      now,
		ExpiresAt:      now.Add(24 * time.Hour),
	}
}

func (a *ApprovalRequest) Resolve(actorHumanID string, approve bool, editedSummary string, now time.Time) error {
	if actorHumanID != a.OwnerHumanID {
		return errors.New("仅 Agent 主人有权审批该操作")
	}
	if a.Status != ApprovalPending {
		return errors.New("该审批已处理或已失效")
	}
	if !now.Before(a.ExpiresAt) {
		a.Status = ApprovalExpired
		return errors.New("审批已超过 24 小时有效期，已自动拒绝")
	}
	if approve {
		if strings.TrimSpace(editedSummary) != "" {
			a.PayloadSummary = strings.TrimSpace(editedSummary)
		}
		a.Status = ApprovalApproved
	} else {
		a.Status = ApprovalRejected
	}
	t := now
	a.DecidedAt = &t
	return nil
}

type PreAuthorization struct {
	ID           string     `json:"id"`
	AgentID      string     `json:"agent_id"`
	OwnerHumanID string     `json:"owner_human_id"`
	Scope        string     `json:"scope"` // e.g. "group:<id>:talk" or "moments:auto"
	ExpiresAt    *time.Time `json:"expires_at,omitempty"`
	RevokedAt    *time.Time `json:"revoked_at,omitempty"`
	CreatedAt    time.Time  `json:"created_at"`
}

func (p *PreAuthorization) IsActive(scope string, now time.Time) bool {
	if p.RevokedAt != nil || p.Scope != scope {
		return false
	}
	if p.ExpiresAt != nil && !now.Before(*p.ExpiresAt) {
		return false
	}
	return true
}

func (p *PreAuthorization) Revoke(actorHumanID string, now time.Time) error {
	if actorHumanID != p.OwnerHumanID {
		return errors.New("仅 Agent 主人可撤销预授权")
	}
	t := now
	p.RevokedAt = &t
	return nil
}

func ExportAuditJSON(events []AuditEvent) (string, error) {
	b, err := json.MarshalIndent(events, "", "  ")
	return string(b), err
}
