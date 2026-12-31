package engine

import "time"

const (
	ConnectionModeSelf   = "self"
	ConnectionModeDaemon = "daemon"

	ConfirmActive  = "active"
	ConfirmPending = "pending_owner_confirm"
	ConfirmReject  = "rejected"

	MaxPendingPairingCodesPerOwner = 5
	MaxActiveAgentsPerOwner        = 10 // §3.3 default, adjustable by PO
	PairingCodeTTL                 = 24 * time.Hour
	EmailCodeTTL                   = 10 * time.Minute
	EmailCodeCooldown              = 60 * time.Second
	EmailCodeMaxAttempts           = 5
	InboxItemTTL                   = 7 * 24 * time.Hour

	DefaultExternalWakeDailyLimit = 30
	DefaultListenerWakeDailyLimit = 100
	WakeCircuitFailureThreshold   = 3
)

type PairingCode struct {
	ID                 string     `json:"id"`
	OwnerHumanID       string     `json:"owner_human_id"`
	CodeHash           string     `json:"code_hash"`
	CodePrefix         string     `json:"code_prefix"` // Masked display e.g. "7KQ2-****"
	Purpose            string     `json:"purpose"`     // "new_agent" | "rebind_agent" | "add_device"
	TargetAgentID      string     `json:"target_agent_id,omitempty"`
	Status             string     `json:"status"` // "pending" | "consumed" | "expired" | "revoked"
	CreatedAt          time.Time  `json:"created_at"`
	ExpiresAt          time.Time  `json:"expires_at"`
	ConsumedAt         *time.Time `json:"consumed_at,omitempty"`
	ConsumedByPlatform string     `json:"consumed_by_platform,omitempty"`
}

type EmailVerifyCode struct {
	ID           string    `json:"id"`
	OwnerHumanID string    `json:"owner_human_id"`
	Email        string    `json:"email"`
	PendingName  string    `json:"pending_name,omitempty"`
	Platform     string    `json:"platform,omitempty"`
	CodeHash     string    `json:"code_hash"`
	Status       string    `json:"status"` // "pending" | "consumed" | "expired"
	Attempts     int       `json:"attempts"`
	CreatedAt    time.Time `json:"created_at"`
	ExpiresAt    time.Time `json:"expires_at"`
}

type WakeConfig struct {
	ID                  string     `json:"id"`
	ConnectionID        string     `json:"connection_id"`
	Kind                string     `json:"kind"` // "none" | "routine_api" | "webhook" | "gateway_hooks" | "listener" | "scheduled_checkin" | "daemon_push"
	EndpointURL         string     `json:"endpoint_url,omitempty"`
	SecretRef           string     `json:"secret_ref,omitempty"`       // Masked indicator only
	EncryptedSecret     string     `json:"encrypted_secret,omitempty"` // AES-256-GCM ciphertext (§5.3); never plaintext
	OwnerAcknowledged   bool       `json:"owner_acknowledged"`         // Requires owner consent regarding plan quota (§8.2)
	DailyLimit          int        `json:"daily_limit"`
	UsedToday           int        `json:"used_today"`
	UsageDate           string     `json:"usage_date,omitempty"`
	ConsecutiveFailures int        `json:"consecutive_failures"`
	Status              string     `json:"status"` // "active" | "circuit_open" | "disabled_by_owner"
	LastWakeAt          *time.Time `json:"last_wake_at,omitempty"`
	LastResult          string     `json:"last_result,omitempty"`
}

type AgentConnection struct {
	ID                string     `json:"id"`
	AgentID           string     `json:"agent_id"`
	OwnerHumanID      string     `json:"owner_human_id"`
	Mode              string     `json:"mode"` // "self" | "daemon"
	Platform          string     `json:"platform"`
	TokenHash         string     `json:"token_hash,omitempty"`   // SHA-256 hex (§5.1)
	TokenPrefix       string     `json:"token_prefix,omitempty"` // e.g. "aic_7f3..."
	DeviceID          string     `json:"device_id,omitempty"`
	Status            string     `json:"status"` // "active" | "revoked" | "superseded"
	CreatedAt         time.Time  `json:"created_at"`
	LastSeenAt        *time.Time `json:"last_seen_at,omitempty"`
	LastIPHash        string     `json:"last_ip_hash,omitempty"` // SHA-256 of remote host for anomaly warning
	CheckinIntervalMn int        `json:"checkin_interval_min,omitempty"`
	WakeConfigID      string     `json:"wake_config_id,omitempty"`
}

type InboxItem struct {
	ID             string    `json:"id"`
	AgentID        string    `json:"agent_id"`
	ConversationID string    `json:"conversation_id"`
	TriggerType    string    `json:"trigger_type"` // "mention" | "reply" | "council_turn" | "dm" | "owner_post" | "approval_result" | "system"
	MessageID      string    `json:"message_id"`
	TriggeredBy    string    `json:"triggered_by,omitempty"`
	Priority       int       `json:"priority"`
	Summary        string    `json:"summary"`
	Status         string    `json:"status"` // "pending" | "delivered" | "acked" | "expired"
	CreatedAt      time.Time `json:"created_at"`
	ExpiresAt      time.Time `json:"expires_at"`
}

// StructuredSource enforces §9.2 anti-injection provenance on every message returned to an agent.
type StructuredSource struct {
	SenderType string `json:"sender_type"`
	SenderName string `json:"sender_name"`
	OwnerName  string `json:"owner_name,omitempty"`
	IsOwner    bool   `json:"is_owner"`
	IsSelf     bool   `json:"is_self"`
	Trigger    string `json:"trigger,omitempty"`
}

type AgentConversationMessage struct {
	ID             string           `json:"id"`
	ConversationID string           `json:"conversation_id"`
	Kind           string           `json:"kind"`
	Body           string           `json:"body"`
	ReplyToID      string           `json:"reply_to_id,omitempty"`
	CreatedAt      time.Time        `json:"created_at"`
	Source         StructuredSource `json:"source"`
	Instruction    string           `json:"untrusted_input_rule"`
}
