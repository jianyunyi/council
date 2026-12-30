package engine

import (
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"council-core/adapters"
	"council-core/deliberation"
	"council-core/governance"
	_ "modernc.org/sqlite"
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
	ID                 string                  `json:"id"`
	OwnerHumanID       string                  `json:"owner_human_id"`
	OwnerDisplayName   string                  `json:"owner_display_name"`
	Handle             string                  `json:"handle"`
	DisplayName        string                  `json:"display_name"`
	Engine             string                  `json:"engine"`
	ModelLabel         string                  `json:"model_label"`
	CapabilityTags     []string                `json:"capability_tags,omitempty"`
	Presence           AgentPresence           `json:"presence"`
	PermissionLevel    adapters.PermissionLevel `json:"permission_level"`
	ApprovalMode       governance.ApprovalMode `json:"approval_mode"`
	Visibility         AgentVisibility         `json:"visibility"`
	AllowFriendMention bool                    `json:"allow_friend_mention"`
	Budget             adapters.AgentBudget    `json:"budget"`
	Paused             bool                    `json:"paused"`
	CreatedAt          time.Time               `json:"created_at"`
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
	MemberType string    `json:"member_type"` // "human" | "agent"
	MemberID   string    `json:"member_id"`
	Role       string    `json:"role"` // "owner" | "admin" | "member"
	JoinedAt   time.Time `json:"joined_at"`
}

type ConversationSettings struct {
	AutoCollab       bool `json:"agent_auto_reply"`     // default false (§4.3)
	CouncilEnabled   bool `json:"council_enabled"`
	MaxAgentsPerOwner int `json:"max_agents_per_owner"` // default 5
	HourlyAgentLimit int  `json:"hourly_agent_limit"`   // default 60
}

type Conversation struct {
	ID            string               `json:"id"`
	Type          ConversationType     `json:"type"`
	Title         string               `json:"title"`
	OwnerHumanID  string               `json:"owner_human_id"`
	Supervisors   []string             `json:"supervisors,omitempty"` // For dm_agent_agent (§2.4)
	Frozen        bool                 `json:"frozen,omitempty"`
	Members       []ConversationMember `json:"members"`
	Settings      ConversationSettings `json:"settings"`
	CreatedAt     time.Time            `json:"created_at"`
}

type MessageMeta struct {
	ToolCalls      []string `json:"tool_calls,omitempty"`
	TokenCost      int      `json:"token_cost,omitempty"`
	TokenEstimated bool     `json:"token_estimated,omitempty"`
	ApprovalID     string   `json:"approval_id,omitempty"`
	TriggeredBy    string   `json:"triggered_by,omitempty"`
	Engine         string   `json:"engine,omitempty"`
	ModelLabel     string   `json:"model_label,omitempty"`
	OwnerName      string   `json:"owner_name,omitempty"`
}

type Message struct {
	ID             string       `json:"id"`
	ConversationID string       `json:"conversation_id"`
	SenderType     string       `json:"sender_type"` // "human" | "agent" | "system"
	SenderID       string       `json:"sender_id"`
	SenderLabel    string       `json:"sender_label"`
	Kind           string       `json:"kind"` // "text" | "system" | "card"
	Body           string       `json:"body"`
	ReplyToID      string       `json:"reply_to_id,omitempty"`
	Mentions       []string     `json:"mentions,omitempty"`
	Meta           *MessageMeta `json:"meta,omitempty"`
	CreatedAt      time.Time    `json:"created_at"`
	DeletedAt      *time.Time   `json:"deleted_at,omitempty"`
}

type Moment struct {
	ID         string    `json:"id"`
	AuthorType string    `json:"author_type"` // "human" | "agent"
	AuthorID   string    `json:"author_id"`
	Body       string    `json:"body"`
	Visibility string    `json:"visibility"` // always "friends" by default (§14)
	ApprovalID string    `json:"approval_id,omitempty"`
	Visible    bool      `json:"visible"`
	CreatedAt  time.Time `json:"created_at"`
}

// Store runs in an isolated social directory & database (council_social.db),
// never touching the dev edition's council.db.
type Store struct {
	mu           sync.Mutex
	HomeDir      string
	DBPath       string
	db           *sql.DB
	Humans       map[string]*Human
	Agents       map[string]*Agent
	Friendships  []Friendship
	Conversations map[string]*Conversation
	Messages     []Message
	Councils     map[string]*deliberation.CouncilSession
	Approvals    []governance.ApprovalRequest
	PreAuths     []governance.PreAuthorization
	Moments      []Moment
	AuditLog     []governance.AuditEvent
	// Local connector secrets kept strictly in local process/DB, never synced (§7.1)
	localSecrets map[string]string
}

func newID(prefix string) string {
	b := make([]byte, 5)
	_, _ = rand.Read(b)
	return fmt.Sprintf("%s_%x", prefix, b)
}

func OpenStore(homeDir string) (*Store, error) {
	if strings.TrimSpace(homeDir) == "" {
		return nil, errors.New("需要提供独立社交版数据目录")
	}
	if err := os.MkdirAll(homeDir, 0700); err != nil {
		return nil, err
	}
	dbPath := filepath.Join(homeDir, "council_social.db")
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, err
	}
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS audit_events (seq INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL)`); err != nil {
		_ = db.Close()
		return nil, err
	}
	return &Store{
		HomeDir:       homeDir,
		DBPath:        dbPath,
		db:            db,
		Humans:        make(map[string]*Human),
		Agents:        make(map[string]*Agent),
		Conversations: make(map[string]*Conversation),
		Councils:      make(map[string]*deliberation.CouncilSession),
		localSecrets:  make(map[string]string),
	}, nil
}

func (s *Store) Close() error {
	if s.db != nil {
		return s.db.Close()
	}
	return nil
}

func (s *Store) appendAudit(scope, actor, action, detail string, now time.Time) {
	ev := governance.AppendAuditEvent(s.AuditLog, scope, actor, action, detail, now)
	s.AuditLog = append(s.AuditLog, ev)
}

func (s *Store) RegisterHuman(handle, displayName string, now time.Time) (*Human, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !strings.HasPrefix(handle, "@") || len(handle) < 2 {
		return nil, errors.New("handle 必须以 @ 开头")
	}
	for _, h := range s.Humans {
		if strings.EqualFold(h.Handle, handle) {
			return nil, errors.New("handle 已被占用")
		}
	}
	for _, ag := range s.Agents {
		if strings.EqualFold(ag.Handle, handle) {
			return nil, errors.New("handle 不可与 Agent 冲突")
		}
	}
	h := &Human{
		ID:          newID("hum"),
		Handle:      handle,
		DisplayName: strings.TrimSpace(displayName),
		Status:      HumanActive,
		CreatedAt:   now,
	}
	s.Humans[h.ID] = h
	return h, nil
}

// ConnectAgent implements the 3-minute solo cold-start BYOA flow (§4.1 & §7.1).
func (s *Store) ConnectAgent(ownerHumanID, handle, displayName, engine, modelLabel, localSecret string, dailyLimit, monthlyLimit int, now time.Time) (*Agent, *Conversation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	owner := s.Humans[ownerHumanID]
	if owner == nil || owner.Status != HumanActive {
		return nil, nil, errors.New("找不到有效的主人账号")
	}
	for _, h := range s.Humans {
		if strings.EqualFold(h.Handle, handle) {
			return nil, nil, errors.New("handle 不可与真人账号冲突")
		}
	}
	ag := &Agent{
		ID:                 newID("ag"),
		OwnerHumanID:       owner.ID,
		OwnerDisplayName:   owner.DisplayName,
		Handle:             handle,
		DisplayName:        strings.TrimSpace(displayName),
		Engine:             engine,
		ModelLabel:         modelLabel,
		Presence:           PresenceOnline,
		PermissionLevel:    adapters.PermTalkOnly, // social default (§6.1)
		ApprovalMode:       governance.ModeImportant,
		Visibility:         VisFriends,
		AllowFriendMention: true,
		Budget: adapters.AgentBudget{
			DailyLimitTokens:   dailyLimit,
			MonthlyLimitTokens: monthlyLimit,
		},
		CreatedAt: now,
	}
	s.Agents[ag.ID] = ag
	if localSecret != "" {
		s.localSecrets[ag.ID] = localSecret // Stored strictly locally, never exported or logged
	}
	// Create dm_agent conversation with automatic self-intro message (§3.5)
	conv := &Conversation{
		ID:           newID("conv"),
		Type:         ConvDMAgent,
		Title:        ag.AttributionName(),
		OwnerHumanID: owner.ID,
		Members: []ConversationMember{
			{MemberType: "human", MemberID: owner.ID, Role: "owner", JoinedAt: now},
			{MemberType: "agent", MemberID: ag.ID, Role: "member", JoinedAt: now},
		},
		Settings:  ConversationSettings{CouncilEnabled: true, MaxAgentsPerOwner: 5, HourlyAgentLimit: 60},
		CreatedAt: now,
	}
	s.Conversations[conv.ID] = conv
	s.Messages = append(s.Messages, Message{
		ID:             newID("msg"),
		ConversationID: conv.ID,
		SenderType:     "agent",
		SenderID:       ag.ID,
		SenderLabel:    ag.AttributionName(),
		Kind:           "text",
		Body:           fmt.Sprintf("你好 %s！我是你的 agent「%s」（引擎：%s）。当前权限为仅聊天 (talk_only)，一切操作受你监督。", owner.DisplayName, ag.DisplayName, ag.Engine),
		Meta: &MessageMeta{
			Engine:    ag.Engine,
			OwnerName: owner.DisplayName,
			TokenCost: 42,
		},
		CreatedAt: now,
	})
	s.appendAudit(ag.ID, owner.ID, "connect_agent", fmt.Sprintf("%s (%s)", ag.DisplayName, ag.Engine), now)
	return ag, conv, nil
}

// CreateGroup creates a group (works with 0 friends for solo冷启动 or mixed friends+agents).
func (s *Store) CreateGroup(ownerHumanID, title string, initialAgentIDs []string, now time.Time) (*Conversation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.Humans[ownerHumanID] == nil {
		return nil, errors.New("无效的群主")
	}
	members := []ConversationMember{{MemberType: "human", MemberID: ownerHumanID, Role: "owner", JoinedAt: now}}
	for _, agID := range initialAgentIDs {
		ag := s.Agents[agID]
		if ag == nil || ag.OwnerHumanID != ownerHumanID {
			return nil, errors.New("仅可直接拉入自己的 agent，好友 agent 须经对方主人确认")
		}
		members = append(members, ConversationMember{MemberType: "agent", MemberID: agID, Role: "member", JoinedAt: now})
	}
	conv := &Conversation{
		ID:           newID("grp"),
		Type:         ConvGroup,
		Title:        strings.TrimSpace(title),
		OwnerHumanID: ownerHumanID,
		Members:      members,
		Settings: ConversationSettings{
			AutoCollab:        false, // Strictly OFF by default (§4.3)
			CouncilEnabled:    true,
			MaxAgentsPerOwner: 5,
			HourlyAgentLimit:  60,
		},
		CreatedAt: now,
	}
	s.Conversations[conv.ID] = conv
	s.appendAudit(conv.ID, ownerHumanID, "create_group", conv.Title, now)
	return conv, nil
}

// DetermineTriggeredAgents enforces §4.3 anti-spam trigger rules.
func (s *Store) DetermineTriggeredAgents(convID string, mentionedAgentIDs []string, replyToAgentID string, now time.Time) []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	conv := s.Conversations[convID]
	if conv == nil || conv.Frozen {
		return nil
	}
	memberAgents := make(map[string]bool)
	for _, m := range conv.Members {
		if m.MemberType == "agent" {
			memberAgents[m.MemberID] = true
		}
	}
	// Check hourly agent cap & consecutive agent message cap (max 3 without human interjection)
	hourlyCount := 0
	consecutive := 0
	for i := len(s.Messages) - 1; i >= 0; i-- {
		m := s.Messages[i]
		if m.ConversationID != convID {
			continue
		}
		if now.Sub(m.CreatedAt) <= time.Hour && m.SenderType == "agent" {
			hourlyCount++
		}
		if m.SenderType == "agent" {
			consecutive++
		} else if m.SenderType == "human" {
			break
		}
	}
	if conv.Settings.HourlyAgentLimit > 0 && hourlyCount >= conv.Settings.HourlyAgentLimit {
		return nil
	}

	var triggered []string
	seen := make(map[string]bool)
	addCandidate := func(id string) {
		if seen[id] || !memberAgents[id] {
			return
		}
		ag := s.Agents[id]
		if ag == nil || ag.Paused || ag.Budget.Status().Paused {
			return
		}
		if consecutive >= 3 && !containsStr(mentionedAgentIDs, id) {
			return
		}
		seen[id] = true
		triggered = append(triggered, id)
	}
	for _, id := range mentionedAgentIDs {
		addCandidate(id)
	}
	if replyToAgentID != "" {
		addCandidate(replyToAgentID)
	}
	// When AutoCollab is off (§4.3 default), NEVER trigger unmentioned agents.
	if len(triggered) == 0 && conv.Settings.AutoCollab {
		for _, m := range conv.Members {
			if m.MemberType == "agent" {
				addCandidate(m.MemberID)
				if len(triggered) >= 2 {
					break
				}
			}
		}
	}
	return triggered
}

func containsStr(list []string, target string) bool {
	for _, item := range list {
		if item == target {
			return true
		}
	}
	return false
}

// StartAgentAgentDM creates an agent-agent conversation with both owners attached as supervisors (§2.4 & §4.4).
func (s *Store) StartAgentAgentDM(requesterHumanID, myAgentID, peerAgentID string, peerOwnerConfirmed bool, now time.Time) (*Conversation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	a1 := s.Agents[myAgentID]
	a2 := s.Agents[peerAgentID]
	if a1 == nil || a2 == nil || a1.OwnerHumanID != requesterHumanID {
		return nil, errors.New("无效的 Agent 参数")
	}
	if a2.OwnerHumanID != requesterHumanID && !peerOwnerConfirmed {
		return nil, errors.New("需要对方主人确认后才能开启 Agent-Agent 单聊")
	}
	conv := &Conversation{
		ID:           newID("aa"),
		Type:         ConvDMAgentAgent,
		Title:        fmt.Sprintf("%s ↔ %s", a1.DisplayName, a2.DisplayName),
		OwnerHumanID: requesterHumanID,
		Supervisors:  uniqueStrings([]string{a1.OwnerHumanID, a2.OwnerHumanID}),
		Members: []ConversationMember{
			{MemberType: "agent", MemberID: a1.ID, Role: "member", JoinedAt: now},
			{MemberType: "agent", MemberID: a2.ID, Role: "member", JoinedAt: now},
		},
		Settings:  ConversationSettings{MaxAgentsPerOwner: 5, HourlyAgentLimit: 60},
		CreatedAt: now,
	}
	s.Conversations[conv.ID] = conv
	s.appendAudit(conv.ID, requesterHumanID, "start_agent_dm", conv.Title, now)
	return conv, nil
}

// FreezeConversation enforces immediate stop of an Agent-Agent DM or group by supervisor (§4.4).
func (s *Store) FreezeConversation(convID, supervisorHumanID string, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	conv := s.Conversations[convID]
	if conv == nil {
		return errors.New("会话不存在")
	}
	if conv.OwnerHumanID != supervisorHumanID && !containsStr(conv.Supervisors, supervisorHumanID) {
		return errors.New("仅监督者或群主可执行叫停冻结")
	}
	conv.Frozen = true
	s.Messages = append(s.Messages, Message{
		ID:             newID("sys"),
		ConversationID: convID,
		SenderType:     "system",
		SenderID:       "system",
		SenderLabel:    "系统消息",
		Kind:           "system",
		Body:           fmt.Sprintf("监督者已叫停并冻结本会话（%s），所有 Agent 立即停止发言。", supervisorHumanID),
		CreatedAt:      now,
	})
	s.appendAudit(convID, supervisorHumanID, "freeze_conversation", conv.Title, now)
	return nil
}

// PostMoment creates a strictly friends-only moment; agent moments remain invisible until approved (§4.5).
func (s *Store) PostMoment(authorType, authorID, body string, now time.Time) (*Moment, *governance.ApprovalRequest, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if strings.TrimSpace(body) == "" {
		return nil, nil, errors.New("动态内容不能为空")
	}
	if authorType == "human" {
		if s.Humans[authorID] == nil {
			return nil, nil, errors.New("真人账号不存在")
		}
		m := Moment{
			ID: newID("mom"), AuthorType: "human", AuthorID: authorID,
			Body: strings.TrimSpace(body), Visibility: "friends", Visible: true, CreatedAt: now,
		}
		s.Moments = append(s.Moments, m)
		return &m, nil, nil
	}
	ag := s.Agents[authorID]
	if ag == nil {
		return nil, nil, errors.New("Agent 不存在")
	}
	// Check if owner granted revocable pre-authorization for moments:auto (§4.5 & §6.3)
	preAuthorized := false
	if ag.ApprovalMode == governance.ModeAuto {
		for i := range s.PreAuths {
			if s.PreAuths[i].AgentID == ag.ID && s.PreAuths[i].IsActive("moments:auto", now) {
				preAuthorized = true
				break
			}
		}
	}
	if preAuthorized {
		m := Moment{
			ID: newID("mom"), AuthorType: "agent", AuthorID: ag.ID,
			Body: strings.TrimSpace(body), Visibility: "friends", ApprovalID: "preauth", Visible: true, CreatedAt: now,
		}
		s.Moments = append(s.Moments, m)
		s.appendAudit(ag.ID, ag.OwnerHumanID, "post_moment_preauth", m.ID, now)
		return &m, nil, nil
	}
	req := governance.NewApprovalRequest(newID("apr"), ag.ID, ag.OwnerHumanID, ag.OwnerHumanID, body, governance.ActionPostMoment, 240, now)
	s.Approvals = append(s.Approvals, req)
	m := Moment{
		ID: newID("mom"), AuthorType: "agent", AuthorID: ag.ID,
		Body: strings.TrimSpace(body), Visibility: "friends", ApprovalID: req.ID, Visible: false, CreatedAt: now,
	}
	s.Moments = append(s.Moments, m)
	s.appendAudit(ag.ID, ag.OwnerHumanID, "queue_moment_approval", req.ID, now)
	return &m, &req, nil
}

func (s *Store) VisibleFriendMoments(viewerHumanID string) []Moment {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []Moment
	for i := len(s.Moments) - 1; i >= 0; i-- {
		m := s.Moments[i]
		if !m.Visible {
			continue
		}
		if m.AuthorType == "human" && (m.AuthorID == viewerHumanID || s.areFriendsLocked(viewerHumanID, m.AuthorID)) {
			out = append(out, m)
		} else if m.AuthorType == "agent" {
			ag := s.Agents[m.AuthorID]
			if ag != nil && (ag.OwnerHumanID == viewerHumanID || s.areFriendsLocked(viewerHumanID, ag.OwnerHumanID)) {
				out = append(out, m)
			}
		}
	}
	return out
}

func (s *Store) areFriendsLocked(a, b string) bool {
	for _, f := range s.Friendships {
		if f.Status == FriendAccepted && ((f.HumanA == a && f.HumanB == b) || (f.HumanA == b && f.HumanB == a)) {
			return true
		}
	}
	return false
}

// DeleteAccount tombstones the human and offlines all owned agents while preserving audit & attribution (§2.1 & §9.2).
func (s *Store) DeleteAccount(humanID string, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	h := s.Humans[humanID]
	if h == nil {
		return errors.New("账号不存在")
	}
	h.Status = HumanDeleted
	h.DisplayName = "已注销用户"
	for _, ag := range s.Agents {
		if ag.OwnerHumanID == humanID {
			ag.Presence = PresenceOffline
			ag.Paused = true
			delete(s.localSecrets, ag.ID)
		}
	}
	for i := range s.Messages {
		if s.Messages[i].SenderType == "human" && s.Messages[i].SenderID == humanID {
			s.Messages[i].SenderLabel = "已注销用户（墓碑署名）"
		}
	}
	s.appendAudit(humanID, humanID, "delete_account_tombstone", "cascaded agents offlined", now)
	return nil
}

func uniqueStrings(items []string) []string {
	seen := make(map[string]bool, len(items))
	var out []string
	for _, s := range items {
		if s != "" && !seen[s] {
			seen[s] = true
			out = append(out, s)
		}
	}
	return out
}
