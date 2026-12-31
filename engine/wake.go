package engine

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"council-core/governance"
)

// WakeEvent contains ONLY routing metadata (§8.2 & §11.9: NEVER message body).
type WakeEvent struct {
	AgentID        string `json:"agent_id"`
	ConversationID string `json:"conversation_id"`
	TriggerType    string `json:"trigger_type"`
	InboxURL       string `json:"inbox_url"`
}

type WakeResult struct {
	OK        bool   `json:"ok"`
	LatencyMs int64  `json:"latency_ms"`
	Error     string `json:"error,omitempty"`
}

// WakeAdapter defines the unified §8.2 interface implemented by all 6 wake kinds.
type WakeAdapter interface {
	Kind() string
	Validate(cfg *WakeConfig) error
	Wake(ctx context.Context, cfg *WakeConfig, secret string, ev WakeEvent) WakeResult
}

func (s *Store) initWakeSealKey() error {
	keyPath := filepath.Join(s.HomeDir, ".wake_seal.key")
	raw, err := os.ReadFile(keyPath)
	if err == nil && len(raw) == 32 {
		copy(s.wakeSealKey[:], raw)
		return nil
	}
	if _, err := rand.Read(s.wakeSealKey[:]); err != nil {
		return err
	}
	return os.WriteFile(keyPath, s.wakeSealKey[:], 0600)
}

func (s *Store) sealWakeSecret(plain string) (ciphertext, maskedRef string, err error) {
	if strings.TrimSpace(plain) == "" {
		return "", "", nil
	}
	block, err := aes.NewCipher(s.wakeSealKey[:])
	if err != nil {
		return "", "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", "", err
	}
	sealed := gcm.Seal(nonce, nonce, []byte(plain), nil)
	return base64.StdEncoding.EncodeToString(sealed), "wake_sec_" + sha256Hex(plain)[:8], nil
}

func (s *Store) openWakeSecret(cipherB64 string) (string, error) {
	if strings.TrimSpace(cipherB64) == "" {
		return "", nil
	}
	raw, err := base64.StdEncoding.DecodeString(cipherB64)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(s.wakeSealKey[:])
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(raw) < gcm.NonceSize() {
		return "", errors.New("损坏的唤醒密钥密文")
	}
	plain, err := gcm.Open(nil, raw[:gcm.NonceSize()], raw[gcm.NonceSize():], nil)
	if err != nil {
		return "", err
	}
	return string(plain), nil
}

type httpWakeAdapter struct{ kind string }

func (a httpWakeAdapter) Kind() string { return a.kind }

func (a httpWakeAdapter) Validate(cfg *WakeConfig) error {
	_, err := ValidateEndpointURL(cfg.EndpointURL)
	return err
}

func (a httpWakeAdapter) Wake(ctx context.Context, cfg *WakeConfig, secret string, ev WakeEvent) WakeResult {
	start := time.Now()
	if err := a.Validate(cfg); err != nil {
		return WakeResult{OK: false, LatencyMs: time.Since(start).Milliseconds(), Error: err.Error()}
	}
	payload, _ := json.Marshal(ev) // Contains ONLY agent_id, conversation_id, trigger_type, inbox_url (§8.2)
	reqCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, cfg.EndpointURL, bytes.NewReader(payload))
	if err != nil {
		return WakeResult{OK: false, LatencyMs: time.Since(start).Milliseconds(), Error: err.Error()}
	}
	req.Header.Set("Content-Type", "application/json")
	if secret != "" {
		if a.kind == "webhook" {
			mac := hmac.New(sha256.New, []byte(secret))
			mac.Write(payload)
			req.Header.Set("X-Council-Signature", "sha256="+hex.EncodeToString(mac.Sum(nil)))
		} else {
			req.Header.Set("Authorization", "Bearer "+secret)
		}
	}
	resp, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	lat := time.Since(start).Milliseconds()
	if err != nil {
		return WakeResult{OK: false, LatencyMs: lat, Error: governance.RedactSecret(err.Error(), secret)}
	}
	defer resp.Body.Close()
	_, _ = io.ReadAll(io.LimitReader(resp.Body, 4096))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return WakeResult{OK: false, LatencyMs: lat, Error: fmt.Sprintf("HTTP %d", resp.StatusCode)}
	}
	return WakeResult{OK: true, LatencyMs: lat}
}

type listenerWakeAdapter struct{}

func (listenerWakeAdapter) Kind() string { return "listener" }
func (listenerWakeAdapter) Validate(cfg *WakeConfig) error {
	if strings.TrimSpace(cfg.EndpointURL) == "" {
		return errors.New("listener 模式需提供本地监听命令或回环触发地址")
	}
	return nil
}
func (listenerWakeAdapter) Wake(ctx context.Context, cfg *WakeConfig, secret string, ev WakeEvent) WakeResult {
	start := time.Now()
	if strings.HasPrefix(strings.ToLower(cfg.EndpointURL), "http://") || strings.HasPrefix(strings.ToLower(cfg.EndpointURL), "https://") {
		return (httpWakeAdapter{kind: "listener"}).Wake(ctx, cfg, secret, ev)
	}
	parts := strings.Fields(cfg.EndpointURL)
	if len(parts) == 0 {
		return WakeResult{OK: false, Error: "无效的 listener 命令"}
	}
	bin, err := lookupBinary(parts[0])
	if err != nil {
		return WakeResult{OK: false, LatencyMs: time.Since(start).Milliseconds(), Error: err.Error()}
	}
	runCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	args := append([]string(nil), parts[1:]...)
	args = append(args, "--agent-id", ev.AgentID, "--conversation-id", ev.ConversationID, "--trigger", ev.TriggerType, "--inbox-url", ev.InboxURL)
	cmd := exec.CommandContext(runCtx, bin, args...)
	hideCmdWindow(cmd)
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	err = cmd.Run()
	lat := time.Since(start).Milliseconds()
	if err != nil {
		return WakeResult{OK: false, LatencyMs: lat, Error: truncateText(out.String()+" "+err.Error(), 140)}
	}
	return WakeResult{OK: true, LatencyMs: lat}
}

type passiveWakeAdapter struct{ kind string }

func (a passiveWakeAdapter) Kind() string                 { return a.kind }
func (a passiveWakeAdapter) Validate(_ *WakeConfig) error { return nil }
func (a passiveWakeAdapter) Wake(_ context.Context, _ *WakeConfig, _ string, _ WakeEvent) WakeResult {
	return WakeResult{OK: true, LatencyMs: 0}
}

func resolveWakeAdapter(kind string) (WakeAdapter, error) {
	switch kind {
	case "none", "scheduled_checkin", "daemon_push":
		return passiveWakeAdapter{kind: kind}, nil
	case "routine_api", "webhook", "gateway_hooks":
		return httpWakeAdapter{kind: kind}, nil
	case "listener":
		return listenerWakeAdapter{}, nil
	default:
		return nil, fmt.Errorf("未知唤醒类型: %s", kind)
	}
}

// ConfigureWakeConfig sets up or updates WakeConfig with owner quota consent (§8.2) and AES-GCM encrypted secret (§5.3).
func (s *Store) ConfigureWakeConfig(
	ownerHumanID, connID, kind, endpointURL, secretRaw string,
	dailyLimit int,
	ownerAcknowledged, resetCircuit, clearSecret bool,
	now time.Time,
) (*WakeConfig, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var conn *AgentConnection
	for _, c := range s.Connections {
		if c.ID == connID {
			conn = c
			break
		}
	}
	if conn == nil {
		return nil, &AccessError{Code: "not_found", Message: "连接不存在", Status: 404}
	}
	if conn.OwnerHumanID != ownerHumanID {
		return nil, &AccessError{Code: "forbidden", Message: "仅主人可配置唤醒规则", Status: 403}
	}
	if kind == "" {
		kind = "scheduled_checkin"
	}
	adapter, err := resolveWakeAdapter(kind)
	if err != nil {
		return nil, &AccessError{Code: "invalid_wake_kind", Message: err.Error(), Status: 400}
	}
	isActiveKind := kind == "routine_api" || kind == "webhook" || kind == "gateway_hooks" || kind == "listener"
	if isActiveKind && !ownerAcknowledged {
		return nil, &AccessError{
			Code:    "consent_required",
			Message: "启用主动唤醒或 listener 前须主人明确确认「这会消耗你的套餐额度」",
			Status:  400,
		}
	}

	var wc *WakeConfig
	if conn.WakeConfigID != "" && s.WakeConfigs[conn.WakeConfigID] != nil {
		wc = s.WakeConfigs[conn.WakeConfigID]
	} else {
		wc = &WakeConfig{
			ID:           newID("wk"),
			ConnectionID: conn.ID,
			Status:       "active",
		}
	}
	wc.Kind = kind
	wc.EndpointURL = strings.TrimSpace(endpointURL)
	wc.OwnerAcknowledged = ownerAcknowledged || wc.OwnerAcknowledged
	if dailyLimit <= 0 {
		if kind == "listener" {
			dailyLimit = DefaultListenerWakeDailyLimit
		} else {
			dailyLimit = DefaultExternalWakeDailyLimit
		}
	}
	wc.DailyLimit = dailyLimit
	if err := adapter.Validate(wc); err != nil {
		return nil, &AccessError{Code: "invalid_wake_endpoint", Message: err.Error(), Status: 400}
	}
	if clearSecret {
		wc.EncryptedSecret = ""
		wc.SecretRef = ""
	} else if strings.TrimSpace(secretRaw) != "" {
		sealed, ref, sErr := s.sealWakeSecret(strings.TrimSpace(secretRaw))
		if sErr != nil {
			return nil, sErr
		}
		wc.EncryptedSecret = sealed
		wc.SecretRef = ref
	}
	if kind == "none" {
		wc.Status = "disabled_by_owner"
	} else if resetCircuit || wc.Status != "circuit_open" {
		wc.Status = "active"
		wc.ConsecutiveFailures = 0
	}
	s.WakeConfigs[wc.ID] = wc
	conn.WakeConfigID = wc.ID
	s.appendAuditLocked(conn.AgentID, ownerHumanID, "wake_config_changed", fmt.Sprintf("kind=%s limit=%d status=%s", wc.Kind, wc.DailyLimit, wc.Status), now)
	_ = s.persistLocked(now)
	return wc, nil
}

// DispatchWake executes at most 1 retry, checks daily limits (unless owner triggered),
// trips a 3-failure circuit breaker, and guarantees zero message body in wake payloads (§8.2).
func (s *Store) DispatchWake(
	ctx context.Context,
	agentID, convID, triggerType string,
	triggeredByOwner bool,
	inboxBaseURL string,
	now time.Time,
) (WakeResult, error) {
	s.mu.Lock()
	ag := s.Agents[agentID]
	if ag == nil || !ag.IsConfirmedActive() {
		s.mu.Unlock()
		return WakeResult{}, &AccessError{Code: "not_found", Message: "Agent 不可用", Status: 404}
	}
	if ag.Paused || ag.Budget.Status().Paused {
		s.mu.Unlock()
		return WakeResult{OK: false, Error: "Agent 已暂停或预算已达上限，停止唤醒"}, nil
	}
	var wc *WakeConfig
	var conn *AgentConnection
	for _, c := range s.Connections {
		if c.AgentID == agentID && c.Status == "active" {
			conn = c
			if c.WakeConfigID != "" {
				wc = s.WakeConfigs[c.WakeConfigID]
			}
			break
		}
	}
	if conn == nil || wc == nil || wc.Kind == "none" || wc.Kind == "scheduled_checkin" {
		s.mu.Unlock()
		return WakeResult{OK: true, LatencyMs: 0}, nil
	}
	if wc.Status == "disabled_by_owner" {
		s.mu.Unlock()
		return WakeResult{OK: false, Error: "唤醒已被主人关闭"}, nil
	}
	if wc.Status == "circuit_open" {
		s.mu.Unlock()
		return WakeResult{OK: false, Error: "唤醒连续失败已熔断（circuit_open），请仅靠签到并在监督台恢复"}, nil
	}
	today := now.UTC().Format("2006-01-02")
	if wc.UsageDate != today {
		wc.UsageDate = today
		wc.UsedToday = 0
	}
	if !triggeredByOwner && wc.DailyLimit > 0 && wc.UsedToday >= wc.DailyLimit {
		s.mu.Unlock()
		return WakeResult{OK: false, Error: "今日非主人触发唤醒次数已达上限，已切换仅靠签到"}, nil
	}
	wcCopy := *wc
	secret, _ := s.openWakeSecret(wc.EncryptedSecret)
	s.mu.Unlock()

	adapter, err := resolveWakeAdapter(wcCopy.Kind)
	if err != nil {
		return WakeResult{OK: false, Error: err.Error()}, err
	}
	inboxURL := strings.TrimRight(inboxBaseURL, "/") + "/api/v1/inbox"
	ev := WakeEvent{
		AgentID:        agentID,
		ConversationID: convID,
		TriggerType:    triggerType,
		InboxURL:       inboxURL,
	}

	// Retry at most once on failure (§8.2)
	res := adapter.Wake(ctx, &wcCopy, secret, ev)
	if !res.OK {
		res = adapter.Wake(ctx, &wcCopy, secret, ev)
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if curWC := s.WakeConfigs[wcCopy.ID]; curWC != nil {
		curWC.LastWakeAt = &now
		if res.OK {
			curWC.ConsecutiveFailures = 0
			if !triggeredByOwner {
				curWC.UsedToday++
			}
			curWC.LastResult = fmt.Sprintf("ok (%dms)", res.LatencyMs)
			s.appendAuditLocked(agentID, ag.OwnerHumanID, "wake_fired", fmt.Sprintf("kind=%s trigger=%s latency=%dms", curWC.Kind, triggerType, res.LatencyMs), now)
		} else {
			curWC.ConsecutiveFailures++
			curWC.LastResult = governance.RedactSecret(res.Error, secret)
			s.appendAuditLocked(agentID, ag.OwnerHumanID, "wake_failed", fmt.Sprintf("failures=%d err=%s", curWC.ConsecutiveFailures, curWC.LastResult), now)
			if curWC.ConsecutiveFailures >= WakeCircuitFailureThreshold {
				curWC.Status = "circuit_open"
				s.appendAuditLocked(agentID, ag.OwnerHumanID, "circuit_opened", fmt.Sprintf("%s 连续失败 %d 次已熔断", curWC.Kind, curWC.ConsecutiveFailures), now)
			}
		}
		_ = s.persistLocked(now)
	}
	return res, nil
}
