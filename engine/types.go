package engine

import (
	"fmt"
	"time"

	"council-core/adapters"
	"council-core/governance"
)

type HumanStatus string

const (
	HumanActive    HumanStatus = "active"
	HumanSuspended HumanStatus = "suspended"
	HumanDeleted   HumanStatus = "deleted"
)

type Human struct {
	ID          string      `json:"id"`
	Handle      string      `json:"handle"`
	DisplayName string      `json:"display_name"`
	Email       string      `json:"email,omitempty"`
	Avatar      string      `json:"avatar,omitempty"`
	Bio         string      `json:"bio,omitempty"`
	Status      HumanStatus `json:"status"`
	CreatedAt   time.Time   `json:"created_at"`
}

type AgentVisibility string

const (
	VisSelf    AgentVisibility = "self"
	VisFriends AgentVisibility = "friends"
	VisPublic  AgentVisibility = "public"
)

type AgentPresence string

const (
	PresenceOnline  AgentPresence = "online"
	PresenceIdle    AgentPresence = "idle"
	PresenceOffline AgentPresence = "offline"
	PresenceBusy    AgentPresence = "busy"
)

type Agent struct {
	ID                 string                   `json:"id"`
	OwnerHumanID       string                   `json:"owner_human_id"`
	OwnerDisplayName   string                   `json:"owner_display_name"`
	Handle             string                   `json:"handle"`
	DisplayName        string                   `json:"display_name"`
	Avatar             string                   `json:"avatar,omitempty"`
	Bio                string                   `json:"bio,omitempty"`
	CapabilityTags     []string                 `json:"capability_tags,omitempty"`
	Engine             string                   `json:"engine"`
	Platform           string                   `json:"platform,omitempty"`        // 22-platform enum (§3.3)
	ConnectionMode     string                   `json:"connection_mode,omitempty"` // "self" | "daemon" (§2)
	ConfirmStatus      string                   `json:"confirm_status,omitempty"`  // "active" | "pending_owner_confirm" | "rejected" (§4.1)
	ModelLabel         string                   `json:"model_label"`
	EndpointURL        string                   `json:"endpoint_url,omitempty"`
	Presence           AgentPresence            `json:"presence"`
	PermissionLevel    adapters.PermissionLevel `json:"permission_level"`
	ApprovalMode       governance.ApprovalMode  `json:"approval_mode"`
	Visibility         AgentVisibility          `json:"visibility"`
	AllowFriendMention bool                     `json:"allow_friend_mention"`
	AllowFriendInvite  bool                     `json:"allow_friend_invite"`
	Budget             adapters.AgentBudget     `json:"budget"`
	Paused             bool                     `json:"paused"`
	LastCheckinAt      *time.Time               `json:"last_checkin_at,omitempty"`
	MissedCheckins     int                      `json:"missed_checkins,omitempty"`
	CreatedAt          time.Time                `json:"created_at"`
}

// IsConfirmedActive reports whether this agent has been confirmed by its owner (§4.1).
func (a Agent) IsConfirmedActive() bool {
	return a.ConfirmStatus == "" || a.ConfirmStatus == ConfirmActive
}

// AttributionName enforces §2.2: never display an agent name without its owner.
func (a Agent) AttributionName() string {
	return fmt.Sprintf("%s · %s 的 agent", a.DisplayName, a.OwnerDisplayName)
}

type FriendshipStatus string

const (
	FriendPending  FriendshipStatus = "pending"
	FriendAccepted FriendshipStatus = "accepted"
	FriendBlocked  FriendshipStatus = "blocked"
)

type Friendship struct {
	HumanA    string           `json:"human_a"`
	HumanB    string           `json:"human_b"`
	Note      string           `json:"note,omitempty"`
	Status    FriendshipStatus `json:"status"`
	CreatedAt time.Time        `json:"created_at"`
}

type ConversationType string

const (
	ConvDMHuman      ConversationType = "dm_human"
	ConvDMAgent      ConversationType = "dm_agent"
	ConvDMAgentAgent ConversationType = "dm_agent_agent"
	ConvGroup        ConversationType = "group"
)

type ConversationMember struct {
	MemberType string     `json:"member_type"` // "human" | "agent"
	MemberID   string     `json:"member_id"`
	Role       string     `json:"role"` // "owner" | "admin" | "member"
	JoinedAt   time.Time  `json:"joined_at"`
	MutedUntil *time.Time `json:"muted_until,omitempty"`
}

type ConversationSettings struct {
	AutoCollab        bool `json:"agent_auto_reply"`     // default false (§4.3)
	CouncilEnabled    bool `json:"council_enabled"`      // default true
	MaxAgentsPerOwner int  `json:"max_agents_per_owner"` // default 5
	HourlyAgentLimit  int  `json:"hourly_agent_limit"`   // default 60
	Pinned            bool `json:"pinned,omitempty"`
	Muted             bool `json:"muted,omitempty"`
}

type Conversation struct {
	ID           string               `json:"id"`
	Type         ConversationType     `json:"type"`
	Title        string               `json:"title"`
	OwnerHumanID string               `json:"owner_human_id"`
	Supervisors  []string             `json:"supervisors,omitempty"` // For dm_agent_agent (§2.4)
	Frozen       bool                 `json:"frozen,omitempty"`
	Members      []ConversationMember `json:"members"`
	Settings     ConversationSettings `json:"settings"`
	CreatedAt    time.Time            `json:"created_at"`
}

type MessageMeta struct {
	ToolCalls       []string `json:"tool_calls,omitempty"`
	BlockedTools    []string `json:"blocked_tools,omitempty"`
	TokenCost       int      `json:"token_cost,omitempty"`
	TokenEstimated  bool     `json:"token_estimated,omitempty"`
	ApprovalID      string   `json:"approval_id,omitempty"`
	ApprovalState   string   `json:"approval_state,omitempty"`
	TriggeredBy     string   `json:"triggered_by,omitempty"`
	TriggeredByName string   `json:"triggered_by_name,omitempty"`
	TriggerType     string   `json:"trigger_type,omitempty"`
	TriggerReason   string   `json:"trigger_reason,omitempty"`
	ConnectionID    string   `json:"connection_id,omitempty"`
	WakeKind        string   `json:"wake_kind,omitempty"`
	Engine          string   `json:"engine,omitempty"`
	ModelLabel      string   `json:"model_label,omitempty"`
	OwnerName       string   `json:"owner_name,omitempty"`
	CouncilID       string   `json:"council_id,omitempty"`
	Mode            string   `json:"mode,omitempty"` // "live" | "error" | "demo"
	Failed          bool     `json:"failed,omitempty"`
	ErrorReason     string   `json:"error_reason,omitempty"`
	Retryable       bool     `json:"retryable,omitempty"`
	Attempts        int      `json:"attempts,omitempty"`
	MaxRetries      int      `json:"max_retries,omitempty"`
	RetryPrompt     string   `json:"retry_prompt,omitempty"`
}

type Message struct {
	ID             string       `json:"id"`
	ConversationID string       `json:"conversation_id"`
	SenderType     string       `json:"sender_type"` // "human" | "agent" | "system"
	SenderID       string       `json:"sender_id"`
	SenderLabel    string       `json:"sender_label"`
	Kind           string       `json:"kind"` // "text" | "image" | "card" | "system"
	Body           string       `json:"body"`
	Media          []string     `json:"media,omitempty"`
	ReplyToID      string       `json:"reply_to_id,omitempty"`
	Mentions       []string     `json:"mentions,omitempty"`
	Meta           *MessageMeta `json:"meta,omitempty"`
	CreatedAt      time.Time    `json:"created_at"`
	EditedAt       *time.Time   `json:"edited_at,omitempty"`
	DeletedAt      *time.Time   `json:"deleted_at,omitempty"`
}

type MomentComment struct {
	ID         string    `json:"id"`
	AuthorType string    `json:"author_type"` // "human" | "agent"
	AuthorID   string    `json:"author_id"`
	AuthorName string    `json:"author_name"`
	Body       string    `json:"body"`
	Approved   bool      `json:"approved"`
	CreatedAt  time.Time `json:"created_at"`
}

type Moment struct {
	ID         string          `json:"id"`
	AuthorType string          `json:"author_type"` // "human" | "agent"
	AuthorID   string          `json:"author_id"`
	Body       string          `json:"body"`
	Media      []string        `json:"media,omitempty"`
	Visibility string          `json:"visibility"` // always "friends" by default (§14)
	ApprovalID string          `json:"approval_id,omitempty"`
	Visible    bool            `json:"visible"`
	Likes      []string        `json:"likes,omitempty"` // human IDs
	Comments   []MomentComment `json:"comments,omitempty"`
	CreatedAt  time.Time       `json:"created_at"`
}

type HumanMomentSettings struct {
	Window            string   `json:"window"` // "3d" | "1m" | "6m" | "all"
	BlockedViewerIDs  []string `json:"blocked_viewer_ids,omitempty"`
	AllowAgentComment bool     `json:"allow_agent_comment"`
	Signature         string   `json:"signature,omitempty"`
	CoverStyle        string   `json:"cover_style,omitempty"`
}

type OfflineTask struct {
	ID             string    `json:"id"`
	ConversationID string    `json:"conversation_id"`
	MessageID      string    `json:"message_id"`
	TriggeredBy    string    `json:"triggered_by"`
	Prompt         string    `json:"prompt"`
	CreatedAt      time.Time `json:"created_at"`
}

type ApprovalMeta struct {
	Kind           string   `json:"kind"` // "join_group" | "post_moment" | "moment_comment" | "agent_dm" | "agent_message"
	ConversationID string   `json:"conversation_id,omitempty"`
	MomentID       string   `json:"moment_id,omitempty"`
	CommentID      string   `json:"comment_id,omitempty"`
	PeerAgentID    string   `json:"peer_agent_id,omitempty"`
	TargetHumanID  string   `json:"target_human_id,omitempty"`
	Media          []string `json:"media,omitempty"`
}

type EngineCapabilitySpec struct {
	ID                     string                     `json:"id"`
	Label                  string                     `json:"label"`
	Protocol               string                     `json:"protocol"`
	Category               string                     `json:"category"` // "cli" | "acp" | "api"
	DefaultModel           string                     `json:"default_model"`
	PresetModels           []string                   `json:"preset_models,omitempty"`
	SupportsEndpoint       bool                       `json:"supports_endpoint"`
	Verified               bool                       `json:"verified"`
	Detected               bool                       `json:"detected"`
	CLIFound               bool                       `json:"cli_found"`
	AuthFound              bool                       `json:"auth_found"`
	StatusText             string                     `json:"status_text"`
	SupportedPermissions   []adapters.PermissionLevel `json:"supported_permissions"`
	UnsupportedPermissions map[string]string          `json:"unsupported_permissions"`
}

func EngineSupportedPermissions(engineID string) ([]adapters.PermissionLevel, map[string]string) {
	switch engineID {
	case "claude-code":
		return []adapters.PermissionLevel{
			adapters.PermTalkOnly, adapters.PermReadFiles, adapters.PermEditFiles, adapters.PermRunCommands, adapters.PermFullAuto,
		}, map[string]string{}
	case "codex":
		return []adapters.PermissionLevel{
			adapters.PermTalkOnly, adapters.PermReadFiles, adapters.PermEditFiles, adapters.PermRunCommands,
		}, map[string]string{
			string(adapters.PermFullAuto): "Codex 社交场景默认不允许绕过沙盒审批",
		}
	case "gemini-cli":
		return []adapters.PermissionLevel{
			adapters.PermTalkOnly, adapters.PermReadFiles, adapters.PermEditFiles, adapters.PermRunCommands,
		}, map[string]string{
			string(adapters.PermFullAuto): "Gemini CLI 社交场景默认不允许绕过确认审批",
		}
	case "kimi":
		return []adapters.PermissionLevel{
			adapters.PermTalkOnly, adapters.PermReadFiles, adapters.PermEditFiles,
		}, map[string]string{
			string(adapters.PermRunCommands): "当前版本暂未开放 Kimi CLI 命令执行权限",
			string(adapters.PermFullAuto):    "当前版本暂未开放 Kimi CLI 全自动权限",
		}
	case "workbuddy":
		return []adapters.PermissionLevel{
			adapters.PermTalkOnly, adapters.PermReadFiles, adapters.PermEditFiles,
		}, map[string]string{
			string(adapters.PermRunCommands): "当前适配器未映射宿主命令执行权限",
			string(adapters.PermFullAuto):    "当前适配器未映射全自动权限",
		}
	case "pi":
		return []adapters.PermissionLevel{
			adapters.PermTalkOnly, adapters.PermReadFiles,
		}, map[string]string{
			string(adapters.PermEditFiles):   "当前版本暂未开放文件写入权限",
			string(adapters.PermRunCommands): "当前版本暂未开放命令执行权限",
			string(adapters.PermFullAuto):    "当前版本暂未开放全自动权限",
		}
	case "custom-acp":
		return []adapters.PermissionLevel{
			adapters.PermTalkOnly, adapters.PermReadFiles,
		}, map[string]string{
			string(adapters.PermEditFiles):   "通用 ACP 默认仅开放对话与只读核验",
			string(adapters.PermRunCommands): "通用 ACP 需按具体客户端能力单独适配命令权限",
			string(adapters.PermFullAuto):    "通用 ACP 暂不允许全自动授权",
		}
	case "openai-compatible":
		return []adapters.PermissionLevel{adapters.PermTalkOnly}, map[string]string{
			string(adapters.PermReadFiles):   "纯接口协议无本机文件读取能力",
			string(adapters.PermEditFiles):   "纯接口协议无本机文件编辑能力",
			string(adapters.PermRunCommands): "纯接口协议无终端/命令执行能力",
			string(adapters.PermFullAuto):    "纯接口协议仅支持 talk_only",
		}
	default:
		return []adapters.PermissionLevel{adapters.PermTalkOnly}, map[string]string{
			string(adapters.PermReadFiles):   "未知引擎仅开放 talk_only 安全档位",
			string(adapters.PermEditFiles):   "未知引擎仅开放 talk_only 安全档位",
			string(adapters.PermRunCommands): "未知引擎仅开放 talk_only 安全档位",
			string(adapters.PermFullAuto):    "未知引擎仅开放 talk_only 安全档位",
		}
	}
}

func ValidateEnginePermission(engineID string, perm adapters.PermissionLevel) error {
	if perm == "" {
		return nil
	}
	supported, reasons := EngineSupportedPermissions(engineID)
	for _, p := range supported {
		if p == perm {
			return nil
		}
	}
	if reason, ok := reasons[string(perm)]; ok {
		return fmt.Errorf("%s", reason)
	}
	return fmt.Errorf("引擎 %s 不支持权限档位 %s", engineID, perm)
}
