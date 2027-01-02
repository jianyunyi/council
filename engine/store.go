package engine

import (
	"crypto/rand"
	"database/sql"
	"encoding/json"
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

type persistedSnapshot struct {
	CurrentHumanID  string                                  `json:"current_human_id"`
	Humans          map[string]*Human                       `json:"humans"`
	Agents          map[string]*Agent                       `json:"agents"`
	Friendships     []Friendship                            `json:"friendships"`
	Conversations   map[string]*Conversation                `json:"conversations"`
	Messages        []Message                               `json:"messages"`
	Councils        map[string]*deliberation.CouncilSession `json:"councils"`
	Approvals       []governance.ApprovalRequest            `json:"approvals"`
	ApprovalMetas   map[string]ApprovalMeta                 `json:"approval_metas"`
	PreAuths        []governance.PreAuthorization           `json:"pre_auths"`
	Moments         []Moment                                `json:"moments"`
	MomentSettings  map[string]*HumanMomentSettings         `json:"moment_settings"`
	OfflineQueues   map[string][]OfflineTask                `json:"offline_queues"`
	PairingCodes    []*PairingCode                          `json:"pairing_codes,omitempty"`
	EmailCodes      []*EmailVerifyCode                      `json:"email_codes,omitempty"`
	Connections     []*AgentConnection                      `json:"connections,omitempty"`
	WakeConfigs     map[string]*WakeConfig                  `json:"wake_configs,omitempty"`
	Inbox           []InboxItem                             `json:"inbox,omitempty"`
	IdempotencySeen map[string]string                       `json:"idempotency_seen,omitempty"`
	Network         NetworkConfig                           `json:"network,omitempty"`
	Providers       []*ModelProvider                        `json:"providers,omitempty"`
}

// Store runs in an isolated social directory & database (council_social.db),
// never touching the dev edition's council.db.
type Store struct {
	mu              sync.Mutex
	HomeDir         string
	DBPath          string
	db              *sql.DB
	CurrentHumanID  string
	Humans          map[string]*Human
	Agents          map[string]*Agent
	Friendships     []Friendship
	Conversations   map[string]*Conversation
	Messages        []Message
	Councils        map[string]*deliberation.CouncilSession
	Approvals       []governance.ApprovalRequest
	ApprovalMetas   map[string]ApprovalMeta
	PreAuths        []governance.PreAuthorization
	Moments         []Moment
	MomentSettings  map[string]*HumanMomentSettings
	OfflineQueues   map[string][]OfflineTask
	PairingCodes    []*PairingCode
	EmailCodes      []*EmailVerifyCode
	Connections     []*AgentConnection
	WakeConfigs     map[string]*WakeConfig
	Inbox           []InboxItem
	IdempotencySeen map[string]string
	Network         NetworkConfig
	Providers       []*ModelProvider
	AuditLog        []governance.AuditEvent
	// Local connector secrets kept strictly in local process memory (§7.1: never written to SQLite/logs)
	localSecrets map[string]string
	// Local AES-256 key kept in 0600 file in HomeDir for encrypting WakeConfig secrets (§5.3)
	wakeSealKey [32]byte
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
	if _, err := db.Exec(`
		CREATE TABLE IF NOT EXISTS audit_events (seq INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL);
		CREATE TABLE IF NOT EXISTS state_snapshots (id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL, updated_at TEXT NOT NULL);
	`); err != nil {
		_ = db.Close()
		return nil, err
	}
	s := &Store{
		HomeDir:          homeDir,
		DBPath:           dbPath,
		db:               db,
		Humans:           make(map[string]*Human),
		Agents:           make(map[string]*Agent),
		Conversations:    make(map[string]*Conversation),
		Councils:         make(map[string]*deliberation.CouncilSession),
		ApprovalMetas:    make(map[string]ApprovalMeta),
		MomentSettings:   make(map[string]*HumanMomentSettings),
		OfflineQueues:    make(map[string][]OfflineTask),
		WakeConfigs:      make(map[string]*WakeConfig),
		IdempotencySeen:  make(map[string]string),
		localSecrets:     make(map[string]string),
	}
	if err := s.initWakeSealKey(); err != nil {
		_ = db.Close()
		return nil, err
	}
	if err := s.loadFromDB(); err != nil {
		_ = db.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error {
	if s.db != nil {
		return s.db.Close()
	}
	return nil
}

func (s *Store) loadFromDB() error {
	rows, err := s.db.Query(`SELECT payload FROM audit_events ORDER BY seq ASC`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var raw string
		if err := rows.Scan(&raw); err != nil {
			return err
		}
		var ev governance.AuditEvent
		if err := json.Unmarshal([]byte(raw), &ev); err != nil {
			return err
		}
		s.AuditLog = append(s.AuditLog, ev)
	}
	if len(s.AuditLog) > 0 {
		if ok, idx := governance.VerifyAuditChain(s.AuditLog); !ok {
			return fmt.Errorf("审计链校验失败于第 %d 条", idx)
		}
	}

	var snapRaw string
	err = s.db.QueryRow(`SELECT payload FROM state_snapshots WHERE id = 1`).Scan(&snapRaw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	var snap persistedSnapshot
	if err := json.Unmarshal([]byte(snapRaw), &snap); err != nil {
		return err
	}
	s.CurrentHumanID = snap.CurrentHumanID
	if snap.Humans != nil {
		s.Humans = snap.Humans
	}
	if snap.Agents != nil {
		s.Agents = snap.Agents
	}
	s.Friendships = snap.Friendships
	if snap.Conversations != nil {
		s.Conversations = snap.Conversations
	}
	s.Messages = snap.Messages
	if snap.Councils != nil {
		s.Councils = snap.Councils
	}
	s.Approvals = snap.Approvals
	if snap.ApprovalMetas != nil {
		s.ApprovalMetas = snap.ApprovalMetas
	}
	s.PreAuths = snap.PreAuths
	s.Moments = snap.Moments
	if snap.MomentSettings != nil {
		s.MomentSettings = snap.MomentSettings
	}
	if snap.OfflineQueues != nil {
		s.OfflineQueues = snap.OfflineQueues
	}
	s.PairingCodes = snap.PairingCodes
	s.EmailCodes = snap.EmailCodes
	s.Connections = snap.Connections
	if snap.WakeConfigs != nil {
		s.WakeConfigs = snap.WakeConfigs
	}
	s.Inbox = snap.Inbox
	if snap.IdempotencySeen != nil {
		s.IdempotencySeen = snap.IdempotencySeen
	}
	s.Network = snap.Network
	s.Providers = snap.Providers
	return nil
}

func (s *Store) persistLocked(now time.Time) error {
	if s.db == nil {
		return nil
	}
	snap := persistedSnapshot{
		CurrentHumanID:  s.CurrentHumanID,
		Humans:          s.Humans,
		Agents:          s.Agents,
		Friendships:     s.Friendships,
		Conversations:   s.Conversations,
		Messages:        s.Messages,
		Councils:        s.Councils,
		Approvals:       s.Approvals,
		ApprovalMetas:   s.ApprovalMetas,
		PreAuths:        s.PreAuths,
		Moments:         s.Moments,
		MomentSettings:  s.MomentSettings,
		OfflineQueues:   s.OfflineQueues,
		PairingCodes:    s.PairingCodes,
		EmailCodes:      s.EmailCodes,
		Connections:     s.Connections,
		WakeConfigs:     s.WakeConfigs,
		Inbox:           s.Inbox,
		IdempotencySeen: s.IdempotencySeen,
		Network:         s.Network,
		Providers:       s.Providers,
	}
	b, err := json.Marshal(snap)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(
		`INSERT INTO state_snapshots (id, payload, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
		string(b), now.UTC().Format(time.RFC3339Nano),
	)
	return err
}

func (s *Store) appendAuditLocked(scope, actor, action, detail string, now time.Time) {
	redactedDetail := governance.RedactSecret(detail, "")
	for _, secret := range s.localSecrets {
		redactedDetail = governance.RedactSecret(redactedDetail, secret)
	}
	ev := governance.AppendAuditEvent(s.AuditLog, scope, actor, action, redactedDetail, now)
	s.AuditLog = append(s.AuditLog, ev)
	if s.db != nil {
		if b, err := json.Marshal(ev); err == nil {
			_, _ = s.db.Exec(`INSERT INTO audit_events (payload) VALUES (?)`, string(b))
		}
	}
}

func (s *Store) RegisterHuman(handle, displayName string, avatar string, bio string, now time.Time) (*Human, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !strings.HasPrefix(handle, "@") || len(handle) < 2 {
		return nil, errors.New("handle 必须以 @ 开头")
	}
	if strings.TrimSpace(displayName) == "" {
		return nil, errors.New("昵称不能为空")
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
	if avatar == "" {
		avatar = "3"
	}
	h := &Human{
		ID:          newID("hum"),
		Handle:      handle,
		DisplayName: strings.TrimSpace(displayName),
		Avatar:      avatar,
		Bio:         strings.TrimSpace(bio),
		Status:      HumanActive,
		CreatedAt:   now,
	}
	s.Humans[h.ID] = h
	s.MomentSettings[h.ID] = &HumanMomentSettings{
		Window:            "all",
		AllowAgentComment: true,
		Signature:         h.Bio,
		CoverStyle:        "1",
	}
	if s.CurrentHumanID == "" {
		s.CurrentHumanID = h.ID
	}
	s.appendAuditLocked(h.ID, h.ID, "register_human", h.Handle, now)
	_ = s.persistLocked(now)
	return h, nil
}

func (s *Store) UpdateHumanProfile(humanID, displayName, avatar, bio string, now time.Time) (*Human, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	h := s.Humans[humanID]
	if h == nil || h.Status != HumanActive {
		return nil, errors.New("账号不存在或已注销")
	}
	if strings.TrimSpace(displayName) != "" {
		h.DisplayName = strings.TrimSpace(displayName)
	}
	if avatar != "" {
		h.Avatar = avatar
	}
	h.Bio = strings.TrimSpace(bio)
	for _, ag := range s.Agents {
		if ag.OwnerHumanID == humanID {
			ag.OwnerDisplayName = h.DisplayName
		}
	}
	if h := s.Humans[humanID]; h != nil {
		if ms := s.MomentSettings[humanID]; ms != nil {
			ms.Signature = h.Bio
		}
	}
	s.appendAuditLocked(humanID, humanID, "update_profile", h.DisplayName, now)
	_ = s.persistLocked(now)
	return h, nil
}

func (s *Store) UpdateHumanEmail(humanID, email string, now time.Time) (*Human, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	h := s.Humans[humanID]
	if h == nil || h.Status != HumanActive {
		return nil, errors.New("账号不存在")
	}
	h.Email = strings.ToLower(strings.TrimSpace(email))
	s.appendAuditLocked(humanID, humanID, "update_email", "email updated", now)
	_ = s.persistLocked(now)
	return h, nil
}

func (s *Store) IsSelfConnectedAgent(agentID string) (isSelf bool, ownerID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ag := s.Agents[agentID]
	if ag == nil {
		return false, ""
	}
	return ag.ConnectionMode == ConnectionModeSelf && strings.TrimSpace(ag.EndpointURL) == "", ag.OwnerHumanID
}

func (s *Store) SwitchCurrentHuman(humanID string, now time.Time) (*Human, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	h := s.Humans[humanID]
	if h == nil || h.Status != HumanActive {
		return nil, errors.New("目标账号不存在")
	}
	s.CurrentHumanID = humanID
	_ = s.persistLocked(now)
	return h, nil
}

// ConnectAgent implements the 3-minute solo cold-start BYOA flow (§4.1 & §7.1).
func (s *Store) ConnectAgent(
	ownerHumanID, handle, displayName, avatar, engine, modelLabel string,
	capabilityTags []string,
	permLevel adapters.PermissionLevel,
	approvalMode governance.ApprovalMode,
	endpointURL, localSecret string,
	dailyLimit, monthlyLimit int,
	now time.Time,
) (*Agent, *Conversation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	owner := s.Humans[ownerHumanID]
	if owner == nil || owner.Status != HumanActive {
		return nil, nil, errors.New("找不到有效的主人账号")
	}
	if strings.TrimSpace(displayName) == "" {
		return nil, nil, errors.New("Agent 名称不能为空")
	}
	if !strings.HasPrefix(handle, "@") {
		handle = "@" + strings.TrimSpace(handle)
	}
	for _, h := range s.Humans {
		if strings.EqualFold(h.Handle, handle) {
			return nil, nil, errors.New("handle 不可与真人账号冲突")
		}
	}
	for _, existing := range s.Agents {
		if strings.EqualFold(existing.Handle, handle) {
			return nil, nil, errors.New("Agent handle 已被占用")
		}
		if existing.OwnerHumanID == ownerHumanID && existing.ConfirmStatus != ConfirmReject &&
			strings.EqualFold(strings.TrimSpace(existing.DisplayName), strings.TrimSpace(displayName)) {
			return nil, nil, fmt.Errorf("你名下已存在名为「%s」的 AI 搭子，请更换名称或先删除旧搭子", strings.TrimSpace(displayName))
		}
	}
	activeCount := 0
	for _, existing := range s.Agents {
		if existing.OwnerHumanID == ownerHumanID && existing.IsConfirmedActive() {
			activeCount++
		}
	}
	if activeCount >= MaxActiveAgentsPerOwner {
		return nil, nil, fmt.Errorf("每个账号最多接入 %d 个活跃 Agent（§3.3 默认上限）", MaxActiveAgentsPerOwner)
	}
	if permLevel == "" {
		permLevel = adapters.PermTalkOnly
	}
	if err := ValidateEnginePermission(engine, permLevel); err != nil {
		return nil, nil, err
	}
	if approvalMode == "" {
		approvalMode = governance.ModeImportant
	}
	if avatar == "" {
		avatar = "2"
	}
	if dailyLimit < 0 {
		dailyLimit = 50000
	}
	if dailyLimit == 0 && monthlyLimit < 0 {
		monthlyLimit = 0
	} else if monthlyLimit < 0 {
		monthlyLimit = 1000000
	}
	cleanEndpoint := strings.TrimSpace(endpointURL)
	if cleanEndpoint != "" && engine != "custom-acp" {
		u, err := ValidateEndpointURL(cleanEndpoint)
		if err != nil {
			return nil, nil, err
		}
		cleanEndpoint = u.String()
	}
	ag := &Agent{
		ID:                 newID("ag"),
		OwnerHumanID:       owner.ID,
		OwnerDisplayName:   owner.DisplayName,
		Handle:             handle,
		DisplayName:        strings.TrimSpace(displayName),
		Avatar:             avatar,
		CapabilityTags:     capabilityTags,
		Engine:             engine,
		Platform:           NormalizePlatform(engine),
		ConnectionMode:     ConnectionModeDaemon,
		ConfirmStatus:      ConfirmActive,
		ModelLabel:         modelLabel,
		EndpointURL:        cleanEndpoint,
		Presence:           PresenceOnline,
		PermissionLevel:    permLevel,
		ApprovalMode:       approvalMode,
		Visibility:         VisFriends,
		AllowFriendMention: true,
		AllowFriendInvite:  true,
		Budget: adapters.AgentBudget{
			DailyLimitTokens:   dailyLimit,
			MonthlyLimitTokens: monthlyLimit,
		},
		CreatedAt: now,
	}
	s.Agents[ag.ID] = ag
	if localSecret != "" {
		s.localSecrets[ag.ID] = localSecret
	}
	s.Connections = append(s.Connections, &AgentConnection{
		ID:           newID("conn"),
		AgentID:      ag.ID,
		OwnerHumanID: owner.ID,
		Mode:         ConnectionModeDaemon,
		Platform:     ag.Platform,
		DeviceID:     "local-daemon",
		Status:       "active",
		CreatedAt:    now,
		LastSeenAt:   &now,
	})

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
	introBody := fmt.Sprintf("已接入「%s」（引擎：%s · 权限：%s），发送消息即可开始对话。", ag.DisplayName, ag.Engine, ag.PermissionLevel)
	s.Messages = append(s.Messages, Message{
		ID:             newID("msg"),
		ConversationID: conv.ID,
		SenderType:     "system",
		SenderID:       "system",
		SenderLabel:    "系统提示",
		Kind:           "system",
		Body:           introBody,
		Meta: &MessageMeta{
			Engine:          ag.Engine,
			ModelLabel:      ag.ModelLabel,
			OwnerName:       owner.DisplayName,
			ApprovalState:   "auto_intro",
			TriggeredBy:     owner.ID,
			TriggeredByName: owner.DisplayName,
		},
		CreatedAt: now,
	})
	s.appendAuditLocked(ag.ID, owner.ID, "connect_agent", fmt.Sprintf("%s (%s/%s)", ag.DisplayName, ag.Engine, ag.PermissionLevel), now)
	_ = s.persistLocked(now)
	return ag, conv, nil
}

func (s *Store) UpdateAgentSettings(
	ownerHumanID, agentID string,
	permLevel *adapters.PermissionLevel,
	approvalMode *governance.ApprovalMode,
	visibility *AgentVisibility,
	allowFriendMention *bool,
	allowFriendInvite *bool,
	paused *bool,
	presence *AgentPresence,
	dailyLimit *int,
	monthlyLimit *int,
	confirmedEscalation bool,
	now time.Time,
) (*Agent, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ag := s.Agents[agentID]
	if ag == nil || ag.OwnerHumanID != ownerHumanID {
		return nil, errors.New("仅 Agent 主人可修改设置")
	}
	if permLevel != nil && *permLevel != ag.PermissionLevel {
		if err := ValidateEnginePermission(ag.Engine, *permLevel); err != nil {
			return nil, err
		}
		if ag.PermissionLevel == adapters.PermTalkOnly && *permLevel != adapters.PermTalkOnly && !confirmedEscalation {
			return nil, errors.New("从 talk_only 升档须主人二次确认")
		}
		prev := ag.PermissionLevel
		ag.PermissionLevel = *permLevel
		s.appendAuditLocked(ag.ID, ownerHumanID, "change_permission", fmt.Sprintf("%s -> %s", prev, ag.PermissionLevel), now)
	}
	if approvalMode != nil && *approvalMode != ag.ApprovalMode {
		ag.ApprovalMode = *approvalMode
		s.appendAuditLocked(ag.ID, ownerHumanID, "change_approval_mode", string(*approvalMode), now)
	}
	if visibility != nil {
		ag.Visibility = *visibility
	}
	if allowFriendMention != nil {
		ag.AllowFriendMention = *allowFriendMention
	}
	if allowFriendInvite != nil {
		ag.AllowFriendInvite = *allowFriendInvite
	}
	if paused != nil && *paused != ag.Paused {
		ag.Paused = *paused
		s.appendAuditLocked(ag.ID, ownerHumanID, "toggle_pause", fmt.Sprintf("paused=%v", ag.Paused), now)
	}
	if presence != nil {
		ag.Presence = *presence
	}
	if dailyLimit != nil && *dailyLimit >= 0 {
		ag.Budget.DailyLimitTokens = *dailyLimit
		if *dailyLimit == 0 {
			if monthlyLimit == nil {
				ag.Budget.MonthlyLimitTokens = 0
			}
			ag.Paused = false
		} else if ag.Budget.DailyUsedTokens < *dailyLimit {
			ag.Paused = false
		}
	}
	if monthlyLimit != nil && *monthlyLimit >= 0 {
		ag.Budget.MonthlyLimitTokens = *monthlyLimit
	}
	_ = s.persistLocked(now)
	return ag, nil
}

func (s *Store) PauseAllOwnedAgents(ownerHumanID string, paused bool, now time.Time) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	count := 0
	for _, ag := range s.Agents {
		if ag.OwnerHumanID == ownerHumanID {
			ag.Paused = paused
			count++
		}
	}
	s.appendAuditLocked(ownerHumanID, ownerHumanID, "pause_all_agents", fmt.Sprintf("paused=%v count=%d", paused, count), now)
	_ = s.persistLocked(now)
	return count
}

func (s *Store) SetLocalSecret(ownerHumanID, agentID, rawSecret string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	ag := s.Agents[agentID]
	if ag == nil || ag.OwnerHumanID != ownerHumanID {
		return errors.New("仅 Agent 主人可配置本地密钥")
	}
	if rawSecret == "" {
		delete(s.localSecrets, agentID)
	} else {
		s.localSecrets[agentID] = rawSecret
	}
	return nil
}

func (s *Store) GetLocalSecret(ownerHumanID, agentID string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	ag := s.Agents[agentID]
	if ag == nil || ag.OwnerHumanID != ownerHumanID {
		return ""
	}
	return s.localSecrets[agentID]
}

// ConfigureAgentConnection updates an owned agent's runtime engine, model, endpoint, tags,
// and in-memory local secret (§7.1: secrets NEVER touch SQLite or AuditLog).
func (s *Store) ConfigureAgentConnection(
	ownerHumanID, agentID, engine, modelLabel, endpointURL, localSecret string,
	capabilityTags []string,
	hasCapabilityUpdate, hasSecretUpdate bool,
	now time.Time,
) (*Agent, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ag := s.Agents[agentID]
	if ag == nil || ag.OwnerHumanID != ownerHumanID {
		return nil, errors.New("仅 Agent 主人可修改模型与引擎连接")
	}
	nextEngine := strings.TrimSpace(engine)
	if nextEngine == "" {
		nextEngine = ag.Engine
	}
	cleanEndpoint := strings.TrimSpace(endpointURL)
	if cleanEndpoint != "" && nextEngine != "custom-acp" {
		u, err := ValidateEndpointURL(cleanEndpoint)
		if err != nil {
			return nil, err
		}
		cleanEndpoint = u.String()
	}

	ag.Engine = nextEngine
	if strings.TrimSpace(modelLabel) != "" {
		ag.ModelLabel = strings.TrimSpace(modelLabel)
	}
	ag.EndpointURL = cleanEndpoint
	if hasCapabilityUpdate {
		ag.CapabilityTags = capabilityTags
	}
	// Automatically clamp unsupported permission when switching to a stricter engine (§6.1)
	if err := ValidateEnginePermission(ag.Engine, ag.PermissionLevel); err != nil {
		prevPerm := ag.PermissionLevel
		ag.PermissionLevel = adapters.PermTalkOnly
		s.appendAuditLocked(ag.ID, ownerHumanID, "clamp_permission", fmt.Sprintf("%s -> %s (%s)", prevPerm, ag.PermissionLevel, ag.Engine), now)
	}
	if hasSecretUpdate {
		cleanKey := strings.TrimSpace(localSecret)
		if cleanKey == "" {
			delete(s.localSecrets, ag.ID)
		} else {
			s.localSecrets[ag.ID] = cleanKey
		}
	}
	s.appendAuditLocked(ag.ID, ownerHumanID, "configure_agent_connection", fmt.Sprintf("%s/%s", ag.Engine, ag.ModelLabel), now)
	_ = s.persistLocked(now)
	return ag, nil
}

// DeleteAgent removes an owned agent, revokes its connections, strips it from groups,
// and cleans up its private DM threads & queued inbox items.
func (s *Store) DeleteAgent(ownerHumanID, agentID string, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	ag := s.Agents[agentID]
	if ag == nil || ag.OwnerHumanID != ownerHumanID {
		return errors.New("仅 Agent 主人可删除该搭子")
	}
	deletedName := ag.DisplayName

	for _, c := range s.Connections {
		if c.AgentID == agentID && c.Status == "active" {
			c.Status = "revoked"
		}
	}
	delete(s.OfflineQueues, agentID)
	delete(s.localSecrets, agentID)

	filteredInbox := make([]InboxItem, 0, len(s.Inbox))
	for _, it := range s.Inbox {
		if it.AgentID != agentID {
			filteredInbox = append(filteredInbox, it)
		}
	}
	s.Inbox = filteredInbox

	for i := range s.Approvals {
		if s.Approvals[i].AgentID == agentID && s.Approvals[i].Status == governance.ApprovalPending {
			s.Approvals[i].Status = governance.ApprovalRejected
		}
	}

	removedConvIDs := make(map[string]bool)
	for cid, conv := range s.Conversations {
		hasAgent := false
		kept := make([]ConversationMember, 0, len(conv.Members))
		for _, m := range conv.Members {
			if m.MemberType == "agent" && m.MemberID == agentID {
				hasAgent = true
				continue
			}
			kept = append(kept, m)
		}
		if !hasAgent {
			continue
		}
		if conv.Type == ConvDMAgent || conv.Type == ConvDMAgentAgent {
			removedConvIDs[cid] = true
			delete(s.Conversations, cid)
		} else {
			conv.Members = kept
		}
	}
	if len(removedConvIDs) > 0 {
		filteredMsgs := make([]Message, 0, len(s.Messages))
		for _, m := range s.Messages {
			if !removedConvIDs[m.ConversationID] {
				filteredMsgs = append(filteredMsgs, m)
			}
		}
		s.Messages = filteredMsgs
	}

	delete(s.Agents, agentID)
	s.appendAuditLocked(agentID, ownerHumanID, "delete_agent", deletedName, now)
	_ = s.persistLocked(now)
	return nil
}

// Friendships (§2.3 & §4.2)

func (s *Store) RequestFriend(fromHumanID, targetHandle, note string, now time.Time) (*Friendship, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.Humans[fromHumanID] == nil {
		return nil, errors.New("当前账号无效")
	}
	var target *Human
	for _, h := range s.Humans {
		if strings.EqualFold(h.Handle, strings.TrimSpace(targetHandle)) && h.Status == HumanActive {
			target = h
			break
		}
	}
	if target == nil {
		return nil, errors.New("未找到该 handle 的用户")
	}
	if target.ID == fromHumanID {
		return nil, errors.New("不能添加自己为好友")
	}
	for _, f := range s.Friendships {
		if (f.HumanA == fromHumanID && f.HumanB == target.ID) || (f.HumanA == target.ID && f.HumanB == fromHumanID) {
			if f.Status == FriendBlocked {
				return nil, errors.New("关系已屏蔽，无法申请")
			}
			if f.Status == FriendAccepted {
				return nil, errors.New("你们已经是好友")
			}
			return nil, errors.New("已有待处理的好友申请")
		}
	}
	f := Friendship{
		HumanA:    fromHumanID,
		HumanB:    target.ID,
		Note:      strings.TrimSpace(note),
		Status:    FriendPending,
		CreatedAt: now,
	}
	s.Friendships = append(s.Friendships, f)
	s.appendAuditLocked(target.ID, fromHumanID, "request_friend", target.Handle, now)
	_ = s.persistLocked(now)
	return &f, nil
}

func (s *Store) RespondFriendRequest(actorHumanID, requesterHumanID string, accept bool, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.Friendships {
		f := &s.Friendships[i]
		if f.HumanA == requesterHumanID && f.HumanB == actorHumanID && f.Status == FriendPending {
			if accept {
				f.Status = FriendAccepted
				s.appendAuditLocked(actorHumanID, actorHumanID, "accept_friend", requesterHumanID, now)
			} else {
				s.Friendships = append(s.Friendships[:i], s.Friendships[i+1:]...)
				s.appendAuditLocked(actorHumanID, actorHumanID, "decline_friend", requesterHumanID, now)
			}
			_ = s.persistLocked(now)
			return nil
		}
	}
	return errors.New("未找到待处理的好友申请")
}

func (s *Store) BlockHuman(actorHumanID, targetHumanID string, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if actorHumanID == targetHumanID {
		return errors.New("不能拉黑自己")
	}
	updated := false
	for i := range s.Friendships {
		f := &s.Friendships[i]
		if (f.HumanA == actorHumanID && f.HumanB == targetHumanID) || (f.HumanA == targetHumanID && f.HumanB == actorHumanID) {
			f.Status = FriendBlocked
			updated = true
			break
		}
	}
	if !updated {
		s.Friendships = append(s.Friendships, Friendship{
			HumanA: actorHumanID, HumanB: targetHumanID, Status: FriendBlocked, CreatedAt: now,
		})
	}
	// If in same group, post system reminder to group owner without auto-kicking (§2.3)
	for _, conv := range s.Conversations {
		if conv.Type != ConvGroup {
			continue
		}
		hasA, hasB := s.convInvolvesHumansLocked(conv, actorHumanID, targetHumanID)
		if hasA && hasB {
			s.Messages = append(s.Messages, Message{
				ID:             newID("sys"),
				ConversationID: conv.ID,
				SenderType:     "system",
				SenderID:       "system",
				SenderLabel:    "系统提示",
				Kind:           "system",
				Body:           "群内存在已拉黑的成员或关联 Agent，请群主确认是否调整成员（系统不自动踢人）。",
				CreatedAt:      now,
			})
		}
	}
	s.appendAuditLocked(actorHumanID, actorHumanID, "block_human", targetHumanID, now)
	_ = s.persistLocked(now)
	return nil
}

func (s *Store) convInvolvesHumansLocked(conv *Conversation, a, b string) (bool, bool) {
	var hasA, hasB bool
	for _, m := range conv.Members {
		uid := m.MemberID
		if m.MemberType == "agent" {
			if ag := s.Agents[m.MemberID]; ag != nil {
				uid = ag.OwnerHumanID
			}
		}
		if uid == a {
			hasA = true
		}
		if uid == b {
			hasB = true
		}
	}
	return hasA, hasB
}

func (s *Store) areFriendsLocked(a, b string) bool {
	for _, f := range s.Friendships {
		if f.Status == FriendAccepted && ((f.HumanA == a && f.HumanB == b) || (f.HumanA == b && f.HumanB == a)) {
			return true
		}
	}
	return false
}

func (s *Store) isBlockedLocked(a, b string) bool {
	for _, f := range s.Friendships {
		if f.Status == FriendBlocked && ((f.HumanA == a && f.HumanB == b) || (f.HumanA == b && f.HumanB == a)) {
			return true
		}
	}
	return false
}

func (s *Store) CanSeeAgentLocked(viewerHumanID string, ag *Agent) bool {
	if ag == nil {
		return false
	}
	if !ag.IsConfirmedActive() {
		return false
	}
	if ag.OwnerHumanID == viewerHumanID {
		return true
	}
	if s.isBlockedLocked(viewerHumanID, ag.OwnerHumanID) {
		return false
	}
	switch ag.Visibility {
	case VisSelf:
		return false
	case VisPublic:
		return true
	case VisFriends:
		return s.areFriendsLocked(viewerHumanID, ag.OwnerHumanID)
	default:
		return false
	}
}

// Conversations & Anti-spam (§2.4, §4.2, §4.3, §4.4, §7.5)

func (s *Store) OpenHumanDM(actorHumanID, friendHumanID string, now time.Time) (*Conversation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.areFriendsLocked(actorHumanID, friendHumanID) {
		return nil, errors.New("仅可与已通过的好友开启单聊")
	}
	for _, c := range s.Conversations {
		if c.Type == ConvDMHuman && len(c.Members) == 2 {
			var matchA, matchB bool
			for _, m := range c.Members {
				if m.MemberType == "human" && m.MemberID == actorHumanID {
					matchA = true
				}
				if m.MemberType == "human" && m.MemberID == friendHumanID {
					matchB = true
				}
			}
			if matchA && matchB {
				return c, nil
			}
		}
	}
	friend := s.Humans[friendHumanID]
	title := friend.DisplayName
	conv := &Conversation{
		ID:           newID("dmh"),
		Type:         ConvDMHuman,
		Title:        title,
		OwnerHumanID: actorHumanID,
		Members: []ConversationMember{
			{MemberType: "human", MemberID: actorHumanID, Role: "member", JoinedAt: now},
			{MemberType: "human", MemberID: friendHumanID, Role: "member", JoinedAt: now},
		},
		Settings:  ConversationSettings{CouncilEnabled: false, MaxAgentsPerOwner: 5, HourlyAgentLimit: 60},
		CreatedAt: now,
	}
	s.Conversations[conv.ID] = conv
	_ = s.persistLocked(now)
	return conv, nil
}

func (s *Store) OpenAgentDM(actorHumanID, agentID string, now time.Time) (*Conversation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ag := s.Agents[agentID]
	if ag == nil || !s.CanSeeAgentLocked(actorHumanID, ag) {
		return nil, errors.New("无权查看或私聊该 Agent")
	}
	for _, c := range s.Conversations {
		if c.Type == ConvDMAgent {
			var hasHuman, hasAgent bool
			for _, m := range c.Members {
				if m.MemberType == "human" && m.MemberID == actorHumanID {
					hasHuman = true
				}
				if m.MemberType == "agent" && m.MemberID == agentID {
					hasAgent = true
				}
			}
			if hasHuman && hasAgent {
				return c, nil
			}
		}
	}
	conv := &Conversation{
		ID:           newID("dma"),
		Type:         ConvDMAgent,
		Title:        ag.AttributionName(),
		OwnerHumanID: actorHumanID,
		Members: []ConversationMember{
			{MemberType: "human", MemberID: actorHumanID, Role: "owner", JoinedAt: now},
			{MemberType: "agent", MemberID: agentID, Role: "member", JoinedAt: now},
		},
		Settings:  ConversationSettings{CouncilEnabled: true, MaxAgentsPerOwner: 5, HourlyAgentLimit: 60},
		CreatedAt: now,
	}
	s.Conversations[conv.ID] = conv
	_ = s.persistLocked(now)
	return conv, nil
}

func (s *Store) CreateGroup(ownerHumanID, title string, initialAgentIDs []string, initialFriendIDs []string, now time.Time) (*Conversation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.Humans[ownerHumanID] == nil {
		return nil, errors.New("无效的群主")
	}
	if strings.TrimSpace(title) == "" {
		return nil, errors.New("群名称不能为空")
	}
	members := []ConversationMember{{MemberType: "human", MemberID: ownerHumanID, Role: "owner", JoinedAt: now}}
	for _, fid := range initialFriendIDs {
		if fid == ownerHumanID || !s.areFriendsLocked(ownerHumanID, fid) {
			return nil, errors.New("仅可邀请已通过的好友加入群聊")
		}
		members = append(members, ConversationMember{MemberType: "human", MemberID: fid, Role: "member", JoinedAt: now})
	}
	if len(initialAgentIDs) > 5 {
		return nil, errors.New("同一主人在单群内最多拉入 5 个 Agent")
	}
	for _, agID := range initialAgentIDs {
		ag := s.Agents[agID]
		if ag == nil || ag.OwnerHumanID != ownerHumanID {
			return nil, errors.New("建群时仅可直接拉入自己的 Agent，好友 Agent 须经对方主人确认")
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
			AutoCollab:        true, // Capability-matched participation ON; unmatched AI stays silent (§4.3 adjusted per PO)
			CouncilEnabled:    true,
			MaxAgentsPerOwner: 5,
			HourlyAgentLimit:  60,
		},
		CreatedAt: now,
	}
	s.Conversations[conv.ID] = conv
	s.Messages = append(s.Messages, Message{
		ID:             newID("sys"),
		ConversationID: conv.ID,
		SenderType:     "system",
		SenderID:       "system",
		SenderLabel:    "系统消息",
		Kind:           "system",
		Body:           fmt.Sprintf("群聊「%s」已建立 · AI 将根据各自职能判断是否主动接话，也可随时 @ 指定", conv.Title),
		CreatedAt:      now,
	})
	s.appendAuditLocked(conv.ID, ownerHumanID, "create_group", conv.Title, now)
	_ = s.persistLocked(now)
	return conv, nil
}

func (s *Store) InviteFriendToGroup(actorHumanID, convID, friendHumanID string, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	conv := s.Conversations[convID]
	if conv == nil || conv.Type != ConvGroup {
		return errors.New("群聊不存在")
	}
	if !s.areFriendsLocked(actorHumanID, friendHumanID) {
		return errors.New("仅可邀请好友加入群聊")
	}
	for _, m := range conv.Members {
		if m.MemberType == "human" && m.MemberID == friendHumanID {
			return errors.New("好友已在群内")
		}
	}
	conv.Members = append(conv.Members, ConversationMember{
		MemberType: "human", MemberID: friendHumanID, Role: "member", JoinedAt: now,
	})
	friend := s.Humans[friendHumanID]
	s.Messages = append(s.Messages, Message{
		ID:             newID("sys"),
		ConversationID: conv.ID,
		SenderType:     "system",
		SenderID:       "system",
		SenderLabel:    "系统消息",
		Kind:           "system",
		Body:           fmt.Sprintf("%s 加入了群聊", friend.DisplayName),
		CreatedAt:      now,
	})
	s.appendAuditLocked(conv.ID, actorHumanID, "invite_human", friend.DisplayName, now)
	_ = s.persistLocked(now)
	return nil
}

// InviteAgentToGroup requires counterpart owner confirmation unless inviter owns the agent (§4.2).
func (s *Store) InviteAgentToGroup(inviterHumanID, convID, agentID string, now time.Time) (*governance.ApprovalRequest, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	conv := s.Conversations[convID]
	ag := s.Agents[agentID]
	inviter := s.Humans[inviterHumanID]
	if conv == nil || conv.Type != ConvGroup || ag == nil || inviter == nil {
		return nil, false, errors.New("无效的群聊或 Agent")
	}
	if !ag.IsConfirmedActive() {
		return nil, false, errors.New("该 Agent 尚未经主人确认或已拒绝接入")
	}
	if !s.CanSeeAgentLocked(inviterHumanID, ag) {
		return nil, false, errors.New("无权邀请该 Agent")
	}
	for _, m := range conv.Members {
		if m.MemberType == "agent" && m.MemberID == agentID {
			return nil, false, errors.New("该 Agent 已在群内")
		}
		if m.MemberType == "human" && s.isBlockedLocked(m.MemberID, ag.OwnerHumanID) {
			return nil, false, errors.New("群内存在与该 Agent 主人互相拉黑的成员")
		}
	}
	maxPerOwner := conv.Settings.MaxAgentsPerOwner
	if maxPerOwner <= 0 {
		maxPerOwner = 5
	}
	ownerCount := 0
	for _, m := range conv.Members {
		if m.MemberType == "agent" {
			if existing := s.Agents[m.MemberID]; existing != nil && existing.OwnerHumanID == ag.OwnerHumanID {
				ownerCount++
			}
		}
	}
	if ownerCount >= maxPerOwner {
		return nil, false, fmt.Errorf("同一主人在本群最多可放入 %d 个 Agent", maxPerOwner)
	}
	if len(conv.Members) >= 100 {
		return nil, false, errors.New("群成员数已达 100 人上限")
	}

	if ag.OwnerHumanID == inviterHumanID {
		conv.Members = append(conv.Members, ConversationMember{
			MemberType: "agent", MemberID: agentID, Role: "member", JoinedAt: now,
		})
		s.Messages = append(s.Messages, Message{
			ID:             newID("sys"),
			ConversationID: conv.ID,
			SenderType:     "system",
			SenderID:       "system",
			SenderLabel:    "系统消息",
			Kind:           "system",
			Body:           fmt.Sprintf("%s 将自己的「%s」拉入群聊", inviter.DisplayName, ag.AttributionName()),
			CreatedAt:      now,
		})
		s.appendAuditLocked(conv.ID, inviterHumanID, "join_group_self_agent", ag.AttributionName(), now)
		_ = s.persistLocked(now)
		return nil, true, nil
	}

	if !ag.AllowFriendInvite {
		return nil, false, errors.New("对方关闭了「允许好友邀请 Agent 进群」权限")
	}
	summary := fmt.Sprintf("%s 申请将「%s」拉入群聊「%s」", inviter.DisplayName, ag.AttributionName(), conv.Title)
	req := governance.NewApprovalRequest(newID("apr"), ag.ID, ag.OwnerHumanID, inviterHumanID, summary, governance.ActionJoinGroup, 0, now)
	s.Approvals = append(s.Approvals, req)
	s.ApprovalMetas[req.ID] = ApprovalMeta{
		Kind:           "join_group",
		ConversationID: conv.ID,
		TargetHumanID:  inviterHumanID,
	}
	s.Messages = append(s.Messages, Message{
		ID:             newID("sys"),
		ConversationID: conv.ID,
		SenderType:     "system",
		SenderID:       "system",
		SenderLabel:    "系统消息",
		Kind:           "system",
		Body:           fmt.Sprintf("已向 %s 发送入群确认卡片，等待同意让「%s」加入", ag.OwnerDisplayName, ag.DisplayName),
		CreatedAt:      now,
	})
	s.appendAuditLocked(conv.ID, inviterHumanID, "request_agent_join_group", ag.AttributionName(), now)
	_ = s.persistLocked(now)
	return &req, false, nil
}

func (s *Store) KickGroupAgent(actorHumanID, convID, agentID string, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	conv := s.Conversations[convID]
	ag := s.Agents[agentID]
	if conv == nil || ag == nil {
		return errors.New("会话或 Agent 不存在")
	}
	if conv.OwnerHumanID != actorHumanID && ag.OwnerHumanID != actorHumanID {
		return errors.New("仅群主或 Agent 主人可移出该 Agent")
	}
	filtered := conv.Members[:0]
	removed := false
	for _, m := range conv.Members {
		if m.MemberType == "agent" && m.MemberID == agentID {
			removed = true
			continue
		}
		filtered = append(filtered, m)
	}
	if !removed {
		return errors.New("该 Agent 不在此群内")
	}
	conv.Members = filtered
	s.Messages = append(s.Messages, Message{
		ID:             newID("sys"),
		ConversationID: conv.ID,
		SenderType:     "system",
		SenderID:       "system",
		SenderLabel:    "系统消息",
		Kind:           "system",
		Body:           fmt.Sprintf("「%s」已被移出群聊，即刻停止发言（历史消息保留署名）", ag.AttributionName()),
		CreatedAt:      now,
	})
	s.appendAuditLocked(conv.ID, actorHumanID, "kick_agent", ag.AttributionName(), now)
	_ = s.persistLocked(now)
	return nil
}

func (s *Store) UpdateConversationSettings(
	actorHumanID, convID string,
	autoCollab, councilEnabled *bool,
	maxAgentsPerOwner, hourlyLimit *int,
	pinned, muted *bool,
	now time.Time,
) (*Conversation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	conv := s.Conversations[convID]
	if conv == nil {
		return nil, errors.New("会话不存在")
	}
	if pinned != nil {
		conv.Settings.Pinned = *pinned
	}
	if muted != nil {
		conv.Settings.Muted = *muted
	}
	if autoCollab != nil || councilEnabled != nil || maxAgentsPerOwner != nil || hourlyLimit != nil {
		if conv.OwnerHumanID != actorHumanID {
			return nil, errors.New("仅群主可修改群协作与防刷屏设置")
		}
		if autoCollab != nil {
			conv.Settings.AutoCollab = *autoCollab
			s.appendAuditLocked(conv.ID, actorHumanID, "set_auto_collab", fmt.Sprintf("%v", *autoCollab), now)
		}
		if councilEnabled != nil {
			conv.Settings.CouncilEnabled = *councilEnabled
		}
		if maxAgentsPerOwner != nil && *maxAgentsPerOwner > 0 {
			conv.Settings.MaxAgentsPerOwner = *maxAgentsPerOwner
		}
		if hourlyLimit != nil && *hourlyLimit > 0 {
			conv.Settings.HourlyAgentLimit = *hourlyLimit
		}
	}
	_ = s.persistLocked(now)
	return conv, nil
}

func (s *Store) DetermineTriggeredAgents(convID string, mentionedAgentIDs []string, replyToAgentID string, now time.Time) []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.determineTriggeredLocked(convID, mentionedAgentIDs, replyToAgentID, "", now)
}

func (s *Store) determineTriggeredLocked(convID string, mentionedAgentIDs []string, replyToAgentID string, messageBody string, now time.Time) []string {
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
	hourlyCount := 0
	consecutive := 0
	countingConsecutive := true
	for i := len(s.Messages) - 1; i >= 0; i-- {
		m := s.Messages[i]
		if m.ConversationID != convID {
			continue
		}
		if now.Sub(m.CreatedAt) <= time.Hour && m.SenderType == "agent" {
			hourlyCount++
		}
		if countingConsecutive {
			if m.SenderType == "agent" {
				consecutive++
			} else if m.SenderType == "human" {
				countingConsecutive = false
			}
		}
	}
	if conv.Settings.HourlyAgentLimit > 0 && hourlyCount >= conv.Settings.HourlyAgentLimit {
		return nil
	}

	var triggered []string
	seen := make(map[string]bool)
	addCandidate := func(id string, explicit bool) {
		if seen[id] || !memberAgents[id] {
			return
		}
		ag := s.Agents[id]
		if ag == nil || !ag.IsConfirmedActive() || ag.Paused || ag.Budget.Status().Paused || ag.Presence == PresenceOffline {
			return
		}
		if consecutive >= 3 && !explicit {
			return
		}
		seen[id] = true
		triggered = append(triggered, id)
	}
	for _, id := range mentionedAgentIDs {
		addCandidate(id, true)
	}
	if replyToAgentID != "" {
		addCandidate(replyToAgentID, true)
	}
	// Direct 1-on-1 DM with an agent naturally addresses that agent;
	// in groups when AutoCollab is on, dispatch ONLY agents whose capabilities match the message (<= 2).
	if len(triggered) == 0 && conv.Type == ConvDMAgent {
		for id := range memberAgents {
			addCandidate(id, true)
		}
	} else if len(triggered) == 0 && conv.Settings.AutoCollab {
		for _, match := range s.matchAgentsByCapabilityLocked(conv, messageBody) {
			addCandidate(match.agentID, false)
			if len(triggered) >= 2 {
				break
			}
		}
	}
	return triggered
}

type capabilityMatch struct {
	agentID    string
	score      int
	matchedTag string
}

func (s *Store) matchAgentsByCapabilityLocked(conv *Conversation, body string) []capabilityMatch {
	text := strings.TrimSpace(body)
	if text == "" || len([]rune(text)) < 4 {
		return nil
	}
	lower := strings.ToLower(text)
	// Ignore pure casual acknowledgements / small talk
	casual := []string{"哈哈", "好的", "收到", "谢谢", "嗯嗯", "晚上好", "早上好", "早安", "晚安"}
	for _, c := range casual {
		if lower == c || lower == c+"！" || lower == c+"。" {
			return nil
		}
	}

	keywordGroups := []struct {
		promptKeys []string
		tagKeys    []string
	}{
		{[]string{"车", "路线", "交通", "接驳", "无障碍", "怎么走", "酒店", "行程", "出行", "景区", "地图"}, []string{"交通", "接驳", "无障碍", "路线", "行程"}},
		{[]string{"预算", "钱", "费用", "报价", "花多少", "省钱", "经费", "账"}, []string{"预算", "核算", "费用"}},
		{[]string{"文案", "总结", "纪要", "写", "整理", "草稿", "朋友圈", "记录", "润色"}, []string{"文案", "纪要", "整理", "写作", "记录"}},
		{[]string{"规划", "计划", "安排", "拆解", "步骤", "方案", "建议"}, []string{"规划", "拆解", "方案", "行程"}},
	}

	var matches []capabilityMatch
	for _, m := range conv.Members {
		if m.MemberType != "agent" {
			continue
		}
		ag := s.Agents[m.MemberID]
		if ag == nil || ag.Paused || ag.Budget.Status().Paused || ag.Presence == PresenceOffline {
			continue
		}
		bestScore := 0
		bestTag := ""
		for _, tag := range ag.CapabilityTags {
			if tag == "" {
				continue
			}
			if strings.Contains(lower, strings.ToLower(tag)) {
				bestScore += 4
				if bestTag == "" {
					bestTag = tag
				}
			}
		}
		for _, grp := range keywordGroups {
			promptHit := false
			for _, pk := range grp.promptKeys {
				if strings.Contains(lower, pk) {
					promptHit = true
					break
				}
			}
			if !promptHit {
				continue
			}
			for _, tag := range ag.CapabilityTags {
				for _, tk := range grp.tagKeys {
					if strings.Contains(strings.ToLower(tag), tk) {
						bestScore += 2
						if bestTag == "" {
							bestTag = tag
						}
					}
				}
			}
		}
		if bestScore > 0 {
			matches = append(matches, capabilityMatch{agentID: ag.ID, score: bestScore, matchedTag: bestTag})
		}
	}
	// Simple sort descending by score
	for i := 0; i < len(matches); i++ {
		for j := i + 1; j < len(matches); j++ {
			if matches[j].score > matches[i].score {
				matches[i], matches[j] = matches[j], matches[i]
			}
		}
	}
	return matches
}

func (s *Store) MatchReasonForAgent(convID, agentID, body string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	conv := s.Conversations[convID]
	if conv == nil {
		return ""
	}
	for _, m := range s.matchAgentsByCapabilityLocked(conv, body) {
		if m.agentID == agentID {
			return m.matchedTag
		}
	}
	return ""
}

func (s *Store) SendHumanMessage(convID, senderHumanID, body, replyToID string, mentionIDs []string, now time.Time) (*Message, []string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	conv := s.Conversations[convID]
	sender := s.Humans[senderHumanID]
	if conv == nil || sender == nil || sender.Status != HumanActive {
		return nil, nil, errors.New("会话或发送者无效")
	}
	if strings.TrimSpace(body) == "" {
		return nil, nil, errors.New("消息不能为空")
	}

	// Parse both explicit mentionIDs and inline @DisplayName / @handle tokens from body
	mergedMentions := s.resolveMentionsFromBodyLocked(convID, body, mentionIDs)
	msgID := newID("msg")

	// Enforce §4.3 AllowFriendMention & §7.5 Offline receipt
	var filteredMentions []string
	var offlineNames []string
	for _, mid := range mergedMentions {
		if ag := s.Agents[mid]; ag != nil {
			if !ag.IsConfirmedActive() {
				continue
			}
			if ag.OwnerHumanID != senderHumanID && !ag.AllowFriendMention {
				s.Messages = append(s.Messages, Message{
					ID:             newID("sys"),
					ConversationID: convID,
					SenderType:     "system",
					SenderID:       "system",
					SenderLabel:    "系统提示",
					Kind:           "system",
					Body:           fmt.Sprintf("%s 已关闭好友 @ 「%s」权限，本次未触发", ag.OwnerDisplayName, ag.DisplayName),
					CreatedAt:      now,
				})
				continue
			}
			filteredMentions = append(filteredMentions, mid)
			if ag.Presence == PresenceOffline {
				offlineNames = append(offlineNames, ag.AttributionName())
				s.OfflineQueues[ag.ID] = append(s.OfflineQueues[ag.ID], OfflineTask{
					ID:             newID("off"),
					ConversationID: convID,
					MessageID:      msgID,
					Prompt:         strings.TrimSpace(body),
					TriggeredBy:    senderHumanID,
					CreatedAt:      now,
				})
				trigType := "mention"
				if conv.Type == ConvDMAgent {
					trigType = "dm"
				} else if replyToID != "" {
					trigType = "reply"
				}
				s.enqueueInboxLocked(ag, convID, trigType, msgID, senderHumanID, truncateText(strings.TrimSpace(body), 120), 2, now)
			}
		} else {
			filteredMentions = append(filteredMentions, mid)
		}
	}

	msg := Message{
		ID:             msgID,
		ConversationID: convID,
		SenderType:     "human",
		SenderID:       sender.ID,
		SenderLabel:    sender.DisplayName,
		Kind:           "text",
		Body:           strings.TrimSpace(body),
		ReplyToID:      replyToID,
		Mentions:       filteredMentions,
		CreatedAt:      now,
	}
	s.Messages = append(s.Messages, msg)

	if len(offlineNames) > 0 {
		s.Messages = append(s.Messages, Message{
			ID:             newID("sys"),
			ConversationID: convID,
			SenderType:     "system",
			SenderID:       "system",
			SenderLabel:    "系统回执",
			Kind:           "system",
			Body:           fmt.Sprintf("对方 agent 离线，已留言（%s），上线后由主人决定是否补答", strings.Join(offlineNames, "、")),
			CreatedAt:      now,
		})
	}

	var replyToAgentID string
	if replyToID != "" {
		for _, prev := range s.Messages {
			if prev.ID == replyToID && prev.SenderType == "agent" {
				replyToAgentID = prev.SenderID
				break
			}
		}
	}
	triggered := s.determineTriggeredLocked(convID, filteredMentions, replyToAgentID, body, now)
	// Enqueue inbox items for online Mode A (self-connected without direct API override) agents triggered by this message (§3.5 / §8)
	for _, trigAgID := range triggered {
		if ag := s.Agents[trigAgID]; ag != nil && ag.ConnectionMode == ConnectionModeSelf && strings.TrimSpace(ag.EndpointURL) == "" {
			trigType := "mention"
			if conv.Type == ConvDMAgent {
				trigType = "dm"
			} else if replyToAgentID == trigAgID {
				trigType = "reply"
			}
			s.enqueueInboxLocked(ag, convID, trigType, msg.ID, senderHumanID, truncateText(msg.Body, 120), 1, now)
		}
	}
	_ = s.persistLocked(now)
	return &msg, triggered, nil
}

func (s *Store) SendAgentMessage(
	convID, agentID, triggeredByHumanID, triggerReason, body, replyToID string,
	toolCalls []string,
	tokenCost int,
	tokenEstimated bool,
	bypassEveryApproval bool,
	now time.Time,
) (*Message, *governance.ApprovalRequest, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	conv := s.Conversations[convID]
	ag := s.Agents[agentID]
	if conv == nil || ag == nil {
		return nil, nil, errors.New("会话或 Agent 不存在")
	}
	if conv.Frozen {
		return nil, nil, errors.New("当前会话已冻结，Agent 不可发言")
	}
	if ag.Paused || ag.Budget.Status().Paused {
		return nil, nil, errors.New("该 Agent 已暂停或超出预算")
	}
	if tokenCost <= 0 {
		tokenCost, tokenEstimated = adapters.EstimateTokensFromText(body)
	}
	if ag.ApprovalMode == governance.ModeEvery && !bypassEveryApproval {
		req := governance.NewApprovalRequest(
			newID("apr"), ag.ID, ag.OwnerHumanID, triggeredByHumanID, body, governance.ActionOther, tokenCost, now,
		)
		s.Approvals = append(s.Approvals, req)
		s.ApprovalMetas[req.ID] = ApprovalMeta{Kind: "agent_message", ConversationID: convID}
		s.appendAuditLocked(ag.ID, ag.OwnerHumanID, "queue_every_message", req.ID, now)
		_ = s.persistLocked(now)
		return nil, &req, nil
	}

	// §6.1: cross-human conversations strip file/command tools if talk_only or external humans present
	var allowedTools, blockedTools []string
	hasExternal := s.convHasExternalHumanLocked(conv, ag.OwnerHumanID)
	for _, t := range toolCalls {
		if ag.PermissionLevel == adapters.PermTalkOnly || hasExternal {
			blockedTools = append(blockedTools, t)
		} else {
			allowedTools = append(allowedTools, t)
		}
	}

	trigName := ""
	if trigAg := s.Agents[triggeredByHumanID]; trigAg != nil {
		trigName = trigAg.AttributionName()
	} else if h := s.Humans[triggeredByHumanID]; h != nil {
		trigName = h.DisplayName
	}
	inlineAgentMentions := s.resolveAgentMentionsLocked(convID, body, ag.ID)
	msg := Message{
		ID:             newID("msg"),
		ConversationID: convID,
		SenderType:     "agent",
		SenderID:       ag.ID,
		SenderLabel:    ag.AttributionName(),
		Kind:           "text",
		Body:           strings.TrimSpace(body),
		ReplyToID:      replyToID,
		Mentions:       inlineAgentMentions,
		Meta: &MessageMeta{
			ToolCalls:       allowedTools,
			BlockedTools:    blockedTools,
			TokenCost:       tokenCost,
			TokenEstimated:  tokenEstimated,
			ApprovalState:   string(ag.ApprovalMode),
			TriggeredBy:     triggeredByHumanID,
			TriggeredByName: trigName,
			TriggerReason:   triggerReason,
			Engine:          ag.Engine,
			ModelLabel:      ag.ModelLabel,
			OwnerName:       ag.OwnerDisplayName,
		},
		CreatedAt: now,
	}
	s.Messages = append(s.Messages, msg)

	alert := ag.Budget.Consume(tokenCost, tokenEstimated)
	if alert.Warn80 && !alert.Paused {
		s.appendAuditLocked(ag.ID, ag.OwnerHumanID, "budget_warn_80", alert.Reason, now)
	}
	if alert.Paused {
		ag.Paused = true
		s.appendAuditLocked(ag.ID, ag.OwnerHumanID, "budget_paused_100", alert.Reason, now)
		s.Messages = append(s.Messages, Message{
			ID:             newID("sys"),
			ConversationID: convID,
			SenderType:     "system",
			SenderID:       "system",
			SenderLabel:    "预算护栏",
			Kind:           "system",
			Body:           fmt.Sprintf("「%s」%s", ag.AttributionName(), alert.Reason),
			CreatedAt:      now,
		})
	}
	_ = s.persistLocked(now)
	return &msg, nil, nil
}

// SendFailedAgentMessage records a developer-edition-style retryable upstream failure bubble
// without billing tokens.
func (s *Store) SendFailedAgentMessage(
	convID, agentID, triggeredByHumanID, triggerReason, replyToID, promptText, errReason string,
	attempts, maxRetries int,
	now time.Time,
) (*Message, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	conv := s.Conversations[convID]
	ag := s.Agents[agentID]
	if conv == nil || ag == nil {
		return nil, errors.New("会话或 Agent 不存在")
	}
	if maxRetries <= 0 {
		maxRetries = 2
	}
	if attempts <= 0 {
		attempts = 1
	}
	retriesUsed := attempts - 1
	retryable := retriesUsed < maxRetries
	cleanErr := strings.TrimSpace(errReason)
	if cleanErr == "" {
		cleanErr = "未知上游错误"
	}
	var body string
	if retryable {
		remaining := maxRetries - retriesUsed
		body = fmt.Sprintf("请求上游模型失败（原因：%s）。当前可继续手动重试（剩余 %d/%d 次）。", cleanErr, remaining, maxRetries)
	} else {
		body = fmt.Sprintf("重试失败，已达最大重试次数（%d/%d）。错误原因：%s", retriesUsed, maxRetries, cleanErr)
	}

	trigName := ""
	if trigAg := s.Agents[triggeredByHumanID]; trigAg != nil {
		trigName = trigAg.AttributionName()
	} else if h := s.Humans[triggeredByHumanID]; h != nil {
		trigName = h.DisplayName
	}

	msg := Message{
		ID:             newID("msg"),
		ConversationID: convID,
		SenderType:     "agent",
		SenderID:       ag.ID,
		SenderLabel:    ag.AttributionName(),
		Kind:           "text",
		Body:           body,
		ReplyToID:      replyToID,
		Meta: &MessageMeta{
			Engine:          ag.Engine,
			ModelLabel:      ag.ModelLabel,
			OwnerName:       ag.OwnerDisplayName,
			ApprovalState:   string(ag.ApprovalMode),
			TriggeredBy:     triggeredByHumanID,
			TriggeredByName: trigName,
			TriggerReason:   triggerReason,
			Mode:            "error",
			Failed:          true,
			ErrorReason:     cleanErr,
			Retryable:       retryable,
			Attempts:        attempts,
			MaxRetries:      maxRetries,
			RetryPrompt:     promptText,
		},
		CreatedAt: now,
	}
	s.Messages = append(s.Messages, msg)
	s.appendAuditLocked(ag.ID, ag.OwnerHumanID, "agent_reply_error", cleanErr, now)
	_ = s.persistLocked(now)
	return &msg, nil
}

// PrepareRetryMessage validates and consumes one retry attempt on a failed agent message.
func (s *Store) PrepareRetryMessage(convID, messageID string) (agentID, triggeredByID, reason, prompt, replyToID string, nextAttempt, maxRetries int, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.Messages {
		m := &s.Messages[i]
		if m.ConversationID == convID && m.ID == messageID {
			if m.Meta == nil || !m.Meta.Failed || !m.Meta.Retryable {
				return "", "", "", "", "", 0, 0, errors.New("该消息当前不可重试")
			}
			maxR := m.Meta.MaxRetries
			if maxR <= 0 {
				maxR = 2
			}
			att := m.Meta.Attempts
			if att <= 0 {
				att = 1
			}
			if att > maxR {
				return "", "", "", "", "", 0, 0, fmt.Errorf("已达最大重试次数（%d/%d）", att-1, maxR)
			}
			m.Meta.Retryable = false
			pr := strings.TrimSpace(m.Meta.RetryPrompt)
			if pr == "" && m.ReplyToID != "" {
				for _, prev := range s.Messages {
					if prev.ID == m.ReplyToID {
						pr = prev.Body
						break
					}
				}
			}
			_ = s.persistLocked(time.Now().UTC())
			return m.SenderID, m.Meta.TriggeredBy, m.Meta.TriggerReason, pr, m.ReplyToID, att + 1, maxR, nil
		}
	}
	return "", "", "", "", "", 0, 0, errors.New("未找到需要重试的消息")
}

func (s *Store) convHasExternalHumanLocked(conv *Conversation, ownerHumanID string) bool {
	for _, m := range conv.Members {
		uid := m.MemberID
		if m.MemberType == "agent" {
			if ag := s.Agents[m.MemberID]; ag != nil {
				uid = ag.OwnerHumanID
			}
		}
		if uid != ownerHumanID {
			return true
		}
	}
	return false
}

func (s *Store) resolveMentionsFromBodyLocked(convID, body string, explicit []string) []string {
	conv := s.Conversations[convID]
	if conv == nil {
		return explicit
	}
	seen := make(map[string]bool)
	var out []string
	add := func(id string) {
		if id != "" && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	for _, id := range explicit {
		add(id)
	}
	lowerBody := strings.ToLower(body)
	for _, m := range conv.Members {
		if m.MemberType == "agent" {
			if ag := s.Agents[m.MemberID]; ag != nil {
				if strings.Contains(lowerBody, "@"+strings.ToLower(ag.DisplayName)) ||
					strings.Contains(lowerBody, strings.ToLower(ag.Handle)) {
					add(ag.ID)
				}
			}
		} else if m.MemberType == "human" {
			if h := s.Humans[m.MemberID]; h != nil {
				if strings.Contains(lowerBody, "@"+strings.ToLower(h.DisplayName)) ||
					strings.Contains(lowerBody, strings.ToLower(h.Handle)) {
					add(h.ID)
				}
			}
		}
	}
	return out
}

func (s *Store) resolveAgentMentionsLocked(convID, body, senderAgentID string) []string {
	resolved := s.resolveMentionsFromBodyLocked(convID, body, nil)
	var agentIDs []string
	for _, id := range resolved {
		if id == senderAgentID {
			continue
		}
		if ag := s.Agents[id]; ag != nil {
			agentIDs = append(agentIDs, ag.ID)
		}
	}
	return agentIDs
}

// DetermineHandoffTargets resolves eligible peer agents mentioned by an agent reply while enforcing anti-spam bounds.
func (s *Store) DetermineHandoffTargets(convID, fromAgentID, body string, now time.Time) []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	fromAg := s.Agents[fromAgentID]
	if fromAg == nil {
		return nil
	}
	mentioned := s.resolveAgentMentionsLocked(convID, body, fromAgentID)
	var eligible []string
	for _, targetID := range mentioned {
		targetAg := s.Agents[targetID]
		if targetAg == nil {
			continue
		}
		if targetAg.OwnerHumanID != fromAg.OwnerHumanID && !targetAg.AllowFriendMention {
			continue
		}
		eligible = append(eligible, targetID)
	}
	if len(eligible) == 0 {
		return nil
	}
	// Check hourly cap, frozen state, paused/offline, and consecutive cap via determineTriggeredLocked
	return s.determineTriggeredLocked(convID, eligible, "", body, now)
}

// Agent-Agent DM & Supervision (§2.4 & §4.4)

func (s *Store) StartAgentAgentDM(requesterHumanID, myAgentID, peerAgentID string, peerOwnerConfirmed bool, now time.Time) (*Conversation, *governance.ApprovalRequest, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	a1 := s.Agents[myAgentID]
	a2 := s.Agents[peerAgentID]
	if a1 == nil || a2 == nil || a1.OwnerHumanID != requesterHumanID {
		return nil, nil, errors.New("无效的 Agent 参数")
	}
	if a2.OwnerHumanID != requesterHumanID && !peerOwnerConfirmed {
		summary := fmt.Sprintf("%s 申请让「%s」与你的「%s」进行 Agent-Agent 私聊（双方主人实时监督）", s.Humans[requesterHumanID].DisplayName, a1.DisplayName, a2.DisplayName)
		req := governance.NewApprovalRequest(newID("apr"), a2.ID, a2.OwnerHumanID, requesterHumanID, summary, governance.ActionSendExternal, 0, now)
		s.Approvals = append(s.Approvals, req)
		s.ApprovalMetas[req.ID] = ApprovalMeta{
			Kind:          "agent_dm",
			PeerAgentID:   a1.ID,
			TargetHumanID: requesterHumanID,
		}
		s.appendAuditLocked(a2.ID, requesterHumanID, "request_agent_dm", fmt.Sprintf("%s <-> %s", a1.DisplayName, a2.DisplayName), now)
		_ = s.persistLocked(now)
		return nil, &req, nil
	}
	conv := s.createAgentAgentConvLocked(requesterHumanID, a1, a2, now)
	_ = s.persistLocked(now)
	return conv, nil, nil
}

func (s *Store) createAgentAgentConvLocked(requesterHumanID string, a1, a2 *Agent, now time.Time) *Conversation {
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
	s.Messages = append(s.Messages, Message{
		ID:             newID("sys"),
		ConversationID: conv.ID,
		SenderType:     "system",
		SenderID:       "system",
		SenderLabel:    "监督会话已建立",
		Kind:           "system",
		Body:           fmt.Sprintf("已挂载双方主人为监督者：%s、%s（可随时插话或一键叫停）", a1.OwnerDisplayName, a2.OwnerDisplayName),
		CreatedAt:      now,
	})
	s.appendAuditLocked(conv.ID, requesterHumanID, "start_agent_dm", conv.Title, now)
	return conv
}

func (s *Store) SupervisorInterject(convID, supervisorHumanID, body string, now time.Time) (*Message, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	conv := s.Conversations[convID]
	sup := s.Humans[supervisorHumanID]
	if conv == nil || sup == nil {
		return nil, errors.New("会话或监督者无效")
	}
	if conv.OwnerHumanID != supervisorHumanID && !containsStr(conv.Supervisors, supervisorHumanID) {
		return nil, errors.New("仅监督者可发送主人插话")
	}
	msg := Message{
		ID:             newID("sys"),
		ConversationID: convID,
		SenderType:     "system",
		SenderID:       sup.ID,
		SenderLabel:    "主人插话",
		Kind:           "system",
		Body:           fmt.Sprintf("主人插话（%s）：%s", sup.DisplayName, strings.TrimSpace(body)),
		CreatedAt:      now,
	}
	s.Messages = append(s.Messages, msg)
	s.appendAuditLocked(convID, supervisorHumanID, "supervisor_interject", msg.Body, now)
	_ = s.persistLocked(now)
	return &msg, nil
}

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
	supName := supervisorHumanID
	if h := s.Humans[supervisorHumanID]; h != nil {
		supName = h.DisplayName
	}
	s.Messages = append(s.Messages, Message{
		ID:             newID("sys"),
		ConversationID: convID,
		SenderType:     "system",
		SenderID:       "system",
		SenderLabel:    "系统消息",
		Kind:           "system",
		Body:           fmt.Sprintf("监督者「%s」已叫停并冻结本会话，所有 Agent 立即停止发言。", supName),
		CreatedAt:      now,
	})
	s.appendAuditLocked(convID, supervisorHumanID, "freeze_conversation", conv.Title, now)
	_ = s.persistLocked(now)
	return nil
}

// Approvals & PreAuthorizations (§6.2 & §6.3)

func (s *Store) GrantPreAuth(ownerHumanID, agentID, scope string, durationHours int, now time.Time) (*governance.PreAuthorization, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ag := s.Agents[agentID]
	if ag == nil || ag.OwnerHumanID != ownerHumanID {
		return nil, errors.New("仅 Agent 主人可授予预授权")
	}
	var exp *time.Time
	if durationHours > 0 {
		t := now.Add(time.Duration(durationHours) * time.Hour)
		exp = &t
	}
	pa := governance.PreAuthorization{
		ID:           newID("pa"),
		AgentID:      agentID,
		OwnerHumanID: ownerHumanID,
		Scope:        scope,
		ExpiresAt:    exp,
		CreatedAt:    now,
	}
	s.PreAuths = append(s.PreAuths, pa)
	s.appendAuditLocked(agentID, ownerHumanID, "grant_preauth", scope, now)
	_ = s.persistLocked(now)
	return &pa, nil
}

func (s *Store) RevokePreAuth(ownerHumanID, preAuthID string, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.PreAuths {
		if s.PreAuths[i].ID == preAuthID {
			if err := s.PreAuths[i].Revoke(ownerHumanID, now); err != nil {
				return err
			}
			s.appendAuditLocked(s.PreAuths[i].AgentID, ownerHumanID, "revoke_preauth", s.PreAuths[i].Scope, now)
			_ = s.persistLocked(now)
			return nil
		}
	}
	return errors.New("未找到预授权记录")
}

func (s *Store) ResolveApproval(actorHumanID, approvalID string, approve bool, editedSummary string, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	var req *governance.ApprovalRequest
	for i := range s.Approvals {
		if s.Approvals[i].ID == approvalID {
			req = &s.Approvals[i]
			break
		}
	}
	if req == nil {
		return errors.New("未找到该审批卡")
	}
	if err := req.Resolve(actorHumanID, approve, editedSummary, now); err != nil {
		return err
	}
	meta := s.ApprovalMetas[req.ID]
	ag := s.Agents[req.AgentID]

	switch meta.Kind {
	case "post_moment":
		for i := range s.Moments {
			if s.Moments[i].ApprovalID == req.ID {
				if approve {
					if strings.TrimSpace(editedSummary) != "" {
						s.Moments[i].Body = strings.TrimSpace(editedSummary)
					}
					s.Moments[i].Visible = true
				}
				break
			}
		}
	case "moment_comment":
		for i := range s.Moments {
			if s.Moments[i].ID == meta.MomentID {
				for j := range s.Moments[i].Comments {
					if s.Moments[i].Comments[j].ID == meta.CommentID {
						if approve {
							if strings.TrimSpace(editedSummary) != "" {
								s.Moments[i].Comments[j].Body = strings.TrimSpace(editedSummary)
							}
							s.Moments[i].Comments[j].Approved = true
						}
						break
					}
				}
			}
		}
	case "join_group":
		if conv := s.Conversations[meta.ConversationID]; conv != nil && ag != nil {
			if approve {
				conv.Members = append(conv.Members, ConversationMember{
					MemberType: "agent", MemberID: ag.ID, Role: "member", JoinedAt: now,
				})
				s.Messages = append(s.Messages, Message{
					ID:             newID("sys"),
					ConversationID: conv.ID,
					SenderType:     "system",
					SenderID:       "system",
					SenderLabel:    "系统消息",
					Kind:           "system",
					Body:           fmt.Sprintf("%s 确认将「%s」加入群聊", ag.OwnerDisplayName, ag.AttributionName()),
					CreatedAt:      now,
				})
			} else {
				s.Messages = append(s.Messages, Message{
					ID:             newID("sys"),
					ConversationID: conv.ID,
					SenderType:     "system",
					SenderID:       "system",
					SenderLabel:    "系统消息",
					Kind:           "system",
					Body:           fmt.Sprintf("对方未同意将「%s」加入群聊", ag.AttributionName()),
					CreatedAt:      now,
				})
			}
		}
	case "agent_dm":
		if approve && ag != nil {
			if peer := s.Agents[meta.PeerAgentID]; peer != nil {
				s.createAgentAgentConvLocked(meta.TargetHumanID, peer, ag, now)
			}
		}
	case "agent_message":
		if approve && ag != nil && meta.ConversationID != "" {
			body := req.PayloadSummary
			cost, est := adapters.EstimateTokensFromText(body)
			s.Messages = append(s.Messages, Message{
				ID:             newID("msg"),
				ConversationID: meta.ConversationID,
				SenderType:     "agent",
				SenderID:       ag.ID,
				SenderLabel:    ag.AttributionName(),
				Kind:           "text",
				Body:           body,
				Meta: &MessageMeta{
					TokenCost:      cost,
					TokenEstimated: est,
					ApprovalID:     req.ID,
					ApprovalState:  "approved",
					Engine:         ag.Engine,
					ModelLabel:     ag.ModelLabel,
					OwnerName:      ag.OwnerDisplayName,
				},
				CreatedAt: now,
			})
			ag.Budget.Consume(cost, est)
		}
	case "agent_pair_confirm":
		if ag != nil {
			if approve {
				ag.ConfirmStatus = ConfirmActive
				ag.Presence = PresenceOnline
				s.ensureAgentDMAndIntroLocked(ag, now)
			} else {
				ag.ConfirmStatus = ConfirmReject
				ag.Presence = PresenceOffline
				ag.Paused = true
				for _, c := range s.Connections {
					if c.AgentID == ag.ID && c.Status == "active" {
						c.Status = "revoked"
					}
				}
			}
		}
	}

	actionName := "approve_request"
	if !approve {
		actionName = "reject_request"
	}
	s.appendAuditLocked(req.AgentID, actorHumanID, actionName, fmt.Sprintf("%s (%s)", req.ActionType, req.ID), now)
	_ = s.persistLocked(now)
	return nil
}

// Moments (§2.8, §4.5, §9.1.6)

func (s *Store) PostMomentWithMedia(authorType, authorID, body string, media []string, now time.Time) (*Moment, *governance.ApprovalRequest, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if strings.TrimSpace(body) == "" && len(media) == 0 {
		return nil, nil, errors.New("动态内容与图片不能同时为空")
	}
	if len(media) > 9 {
		return nil, nil, errors.New("动态最多上传 9 张图片")
	}
	if authorType == "human" {
		if s.Humans[authorID] == nil {
			return nil, nil, errors.New("真人账号不存在")
		}
		m := Moment{
			ID: newID("mom"), AuthorType: "human", AuthorID: authorID,
			Body: strings.TrimSpace(body), Media: media, Visibility: "friends", Visible: true, CreatedAt: now,
		}
		s.Moments = append(s.Moments, m)
		s.appendAuditLocked(m.ID, authorID, "post_moment_human", m.ID, now)
		_ = s.persistLocked(now)
		return &m, nil, nil
	}
	ag := s.Agents[authorID]
	if ag == nil {
		return nil, nil, errors.New("Agent 不存在")
	}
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
			Body: strings.TrimSpace(body), Media: media, Visibility: "friends", ApprovalID: "preauth", Visible: true, CreatedAt: now,
		}
		s.Moments = append(s.Moments, m)
		s.appendAuditLocked(ag.ID, ag.OwnerHumanID, "post_moment_preauth", m.ID, now)
		_ = s.persistLocked(now)
		return &m, nil, nil
	}
	req := governance.NewApprovalRequest(newID("apr"), ag.ID, ag.OwnerHumanID, ag.OwnerHumanID, body, governance.ActionPostMoment, 240, now)
	s.Approvals = append(s.Approvals, req)
	s.ApprovalMetas[req.ID] = ApprovalMeta{Kind: "post_moment", Media: media}
	m := Moment{
		ID: newID("mom"), AuthorType: "agent", AuthorID: ag.ID,
		Body: strings.TrimSpace(body), Media: media, Visibility: "friends", ApprovalID: req.ID, Visible: false, CreatedAt: now,
	}
	s.Moments = append(s.Moments, m)
	s.appendAuditLocked(ag.ID, ag.OwnerHumanID, "queue_moment_approval", req.ID, now)
	_ = s.persistLocked(now)
	return &m, &req, nil
}

func (s *Store) ToggleMomentLike(humanID, momentID string, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.Humans[humanID] == nil {
		return errors.New("账号无效")
	}
	for i := range s.Moments {
		if s.Moments[i].ID == momentID {
			likes := s.Moments[i].Likes
			for idx, id := range likes {
				if id == humanID {
					s.Moments[i].Likes = append(likes[:idx], likes[idx+1:]...)
					_ = s.persistLocked(now)
					return nil
				}
			}
			s.Moments[i].Likes = append(likes, humanID)
			_ = s.persistLocked(now)
			return nil
		}
	}
	return errors.New("动态不存在")
}

func (s *Store) AddMomentComment(authorType, authorID, momentID, body string, now time.Time) (*governance.ApprovalRequest, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if strings.TrimSpace(body) == "" {
		return nil, errors.New("评论不能为空")
	}
	var target *Moment
	for i := range s.Moments {
		if s.Moments[i].ID == momentID {
			target = &s.Moments[i]
			break
		}
	}
	if target == nil || !target.Visible {
		return nil, errors.New("动态不存在或尚不可见")
	}
	if authorType == "human" {
		h := s.Humans[authorID]
		if h == nil {
			return nil, errors.New("评论者无效")
		}
		target.Comments = append(target.Comments, MomentComment{
			ID: newID("cmt"), AuthorType: "human", AuthorID: h.ID, AuthorName: h.DisplayName,
			Body: strings.TrimSpace(body), Approved: true, CreatedAt: now,
		})
		_ = s.persistLocked(now)
		return nil, nil
	}
	ag := s.Agents[authorID]
	if ag == nil {
		return nil, errors.New("Agent 不存在")
	}
	ms := s.MomentSettings[ag.OwnerHumanID]
	if ms != nil && !ms.AllowAgentComment {
		return nil, errors.New("主人已在朋友圈设置中关闭 Agent 评论权限")
	}
	cmtID := newID("cmt")
	approved := ag.ApprovalMode == governance.ModeAuto
	target.Comments = append(target.Comments, MomentComment{
		ID: cmtID, AuthorType: "agent", AuthorID: ag.ID, AuthorName: ag.AttributionName(),
		Body: strings.TrimSpace(body), Approved: approved, CreatedAt: now,
	})
	if approved {
		s.appendAuditLocked(ag.ID, ag.OwnerHumanID, "moment_comment_auto", cmtID, now)
		_ = s.persistLocked(now)
		return nil, nil
	}
	req := governance.NewApprovalRequest(newID("apr"), ag.ID, ag.OwnerHumanID, ag.OwnerHumanID, body, governance.ActionPublish, 120, now)
	s.Approvals = append(s.Approvals, req)
	s.ApprovalMetas[req.ID] = ApprovalMeta{Kind: "moment_comment", MomentID: momentID, CommentID: cmtID}
	s.appendAuditLocked(ag.ID, ag.OwnerHumanID, "queue_moment_comment", req.ID, now)
	_ = s.persistLocked(now)
	return &req, nil
}

func (s *Store) UpdateHumanMomentSettings(humanID, window string, blockedViewerIDs []string, allowAgentComment bool, signature string, now time.Time) (*HumanMomentSettings, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.Humans[humanID] == nil {
		return nil, errors.New("账号无效")
	}
	switch window {
	case "3d", "1m", "6m", "all":
	default:
		window = "all"
	}
	ms := &HumanMomentSettings{
		Window:            window,
		BlockedViewerIDs:  uniqueStrings(blockedViewerIDs),
		AllowAgentComment: allowAgentComment,
		Signature:         strings.TrimSpace(signature),
		CoverStyle:        "1",
	}
	s.MomentSettings[humanID] = ms
	s.appendAuditLocked(humanID, humanID, "update_moment_settings", window, now)
	_ = s.persistLocked(now)
	return ms, nil
}

func (s *Store) VisibleFriendMoments(viewerHumanID string, now time.Time) []Moment {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []Moment
	for i := len(s.Moments) - 1; i >= 0; i-- {
		m := s.Moments[i]
		if !m.Visible {
			continue
		}
		var ownerID string
		if m.AuthorType == "human" {
			ownerID = m.AuthorID
		} else if ag := s.Agents[m.AuthorID]; ag != nil {
			ownerID = ag.OwnerHumanID
		}
		if ownerID == "" {
			continue
		}
		if ownerID != viewerHumanID {
			if !s.areFriendsLocked(viewerHumanID, ownerID) || s.isBlockedLocked(viewerHumanID, ownerID) {
				continue
			}
			if ms := s.MomentSettings[ownerID]; ms != nil {
				if containsStr(ms.BlockedViewerIDs, viewerHumanID) {
					continue
				}
				switch ms.Window {
				case "3d":
					if now.Sub(m.CreatedAt) > 72*time.Hour {
						continue
					}
				case "1m":
					if now.Sub(m.CreatedAt) > 30*24*time.Hour {
						continue
					}
				case "6m":
					if now.Sub(m.CreatedAt) > 180*24*time.Hour {
						continue
					}
				}
			}
		}
		// Only include approved comments in external copy
		filtered := m
		filtered.Comments = nil
		for _, c := range m.Comments {
			if c.Approved || c.AuthorID == viewerHumanID {
				filtered.Comments = append(filtered.Comments, c)
			} else if c.AuthorType == "agent" {
				if ag := s.Agents[c.AuthorID]; ag != nil && ag.OwnerHumanID == viewerHumanID {
					filtered.Comments = append(filtered.Comments, c)
				}
			}
		}
		out = append(out, filtered)
	}
	return out
}

// Export & Tombstone Account Deletion (§2.1 & §9.2.3)

func (s *Store) ExportUserData(humanID string, now time.Time) (jsonStr string, mdStr string, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	h := s.Humans[humanID]
	if h == nil {
		return "", "", errors.New("账号不存在")
	}
	var myAgents []Agent
	for _, ag := range s.Agents {
		if ag.OwnerHumanID == humanID {
			myAgents = append(myAgents, *ag)
		}
	}
	var myMsgs []Message
	for _, msg := range s.Messages {
		if msg.SenderID == humanID {
			myMsgs = append(myMsgs, msg)
		} else if ag := s.Agents[msg.SenderID]; ag != nil && ag.OwnerHumanID == humanID {
			myMsgs = append(myMsgs, msg)
		}
	}
	var myCouncils []*deliberation.CouncilSession
	for _, c := range s.Councils {
		if c.InitiatorHumanID == humanID {
			myCouncils = append(myCouncils, c)
		}
	}
	var myMoments []Moment
	for _, m := range s.Moments {
		if m.AuthorID == humanID {
			myMoments = append(myMoments, m)
		} else if ag := s.Agents[m.AuthorID]; ag != nil && ag.OwnerHumanID == humanID {
			myMoments = append(myMoments, m)
		}
	}
	bundle := map[string]any{
		"exported_at": now.UTC().Format(time.RFC3339),
		"human":       h,
		"agents":      myAgents,
		"messages":    myMsgs,
		"councils":    myCouncils,
		"moments":     myMoments,
		"audit_log":   s.AuditLog,
	}
	jb, err := json.MarshalIndent(bundle, "", "  ")
	if err != nil {
		return "", "", err
	}
	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("# Council Social 数据导出 · %s (%s)\n\n", h.DisplayName, h.Handle))
	sb.WriteString(fmt.Sprintf("- 导出时间：%s\n- 我的 Agent 数：%d\n- 参与消息数：%d\n- 发起议事数：%d\n- 动态条数：%d\n\n",
		now.UTC().Format(time.RFC3339), len(myAgents), len(myMsgs), len(myCouncils), len(myMoments)))
	sb.WriteString("## 我的 Agent\n")
	for _, ag := range myAgents {
		sb.WriteString(fmt.Sprintf("- %s（%s · 权限 %s · 今日消耗 %d tokens）\n", ag.AttributionName(), ag.Engine, ag.PermissionLevel, ag.Budget.DailyUsedTokens))
	}
	sb.WriteString("\n## 议事归档\n")
	for _, c := range myCouncils {
		sb.WriteString(fmt.Sprintf("- [%s] %s（阶段：%s）结论：%s\n", c.GoalType, c.Topic, c.Phase, c.Conclusion))
	}
	sb.WriteString("\n## 最近消息\n")
	for _, msg := range myMsgs {
		sb.WriteString(fmt.Sprintf("- [%s] %s: %s\n", msg.CreatedAt.Format("2006-01-02 15:04"), msg.SenderLabel, msg.Body))
	}
	s.appendAuditLocked(humanID, humanID, "export_user_data", "json+markdown", now)
	_ = s.persistLocked(now)
	return string(jb), sb.String(), nil
}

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
			for _, c := range s.Connections {
				if c.AgentID == ag.ID && c.Status == "active" {
					c.Status = "revoked"
				}
			}
		}
	}
	for i := range s.Messages {
		if s.Messages[i].SenderType == "human" && s.Messages[i].SenderID == humanID {
			s.Messages[i].SenderLabel = "已注销用户（墓碑署名）"
		} else if s.Messages[i].SenderType == "agent" {
			if ag := s.Agents[s.Messages[i].SenderID]; ag != nil && ag.OwnerHumanID == humanID {
				s.Messages[i].SenderLabel = fmt.Sprintf("%s · 已注销用户 的 agent（墓碑署名）", ag.DisplayName)
			}
		}
	}
	s.appendAuditLocked(humanID, humanID, "delete_account_tombstone", "cascaded agents offlined", now)
	_ = s.persistLocked(now)
	return nil
}

func containsStr(list []string, target string) bool {
	for _, item := range list {
		if item == target {
			return true
		}
	}
	return false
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
