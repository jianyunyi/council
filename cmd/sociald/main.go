package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"council-core/adapters"
	"council-core/deliberation"
	"council-core/governance"
	"council-social/engine"
)

type Server struct {
	store     *engine.Store
	net       *networkRuntime
	staticDir string
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeErr(w http.ResponseWriter, status int, err error) {
	writeJSON(w, status, map[string]any{"error": err.Error()})
}

func decodeBody(r *http.Request, dst any) error {
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 4<<20))
	return dec.Decode(dst)
}

func (srv *Server) handleState(w http.ResponseWriter, r *http.Request) {
	now := time.Now().UTC()
	st := srv.buildClientState(now)
	writeJSON(w, http.StatusOK, st)
}

func (srv *Server) buildClientState(now time.Time) map[string]any {
	st := srv.store.ClientStateSnapshot(now)
	st["network"] = srv.networkStatus()
	return st
}

func (srv *Server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":      true,
			"app":     "council-social",
			"db_path": srv.store.DBPath,
			"network": srv.networkStatus(),
		})
	})
	mux.HandleFunc("/api/network/config", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			writeJSON(w, http.StatusOK, srv.networkStatus())
			return
		}
		if r.Method != http.MethodPut && r.Method != http.MethodPost {
			writeErr(w, http.StatusMethodNotAllowed, fmt.Errorf("仅支持 GET/PUT/POST"))
			return
		}
		var body struct {
			PublicBaseURL string `json:"public_base_url"`
			LANEnabled    bool   `json:"lan_enabled"`
			LANPort       int    `json:"lan_port"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		cfg, err := srv.store.UpdateNetworkConfig(engine.NetworkConfig{
			PublicBaseURL: body.PublicBaseURL,
			LANEnabled:    body.LANEnabled,
			LANPort:       body.LANPort,
		}, time.Now().UTC())
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.applyLANListener(srv.routes(), cfg)
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/network/tunnel/start", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeErr(w, http.StatusMethodNotAllowed, fmt.Errorf("仅支持 POST"))
			return
		}
		var body struct {
			Provider string `json:"provider"`
		}
		_ = decodeBody(r, &body)
		if _, err := srv.startTunnel(body.Provider); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/network/tunnel/stop", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeErr(w, http.StatusMethodNotAllowed, fmt.Errorf("仅支持 POST"))
			return
		}
		srv.stopTunnel()
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/state", srv.handleState)
	mux.HandleFunc("/api/adapters/detect", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"engines": engine.DetectLocalEngines()})
	})
	mux.HandleFunc("/api/adapters/fetch-models", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			AgentID     string `json:"agent_id"`
			ProviderID  string `json:"provider_id"`
			Engine      string `json:"engine"`
			EndpointURL string `json:"endpoint_url"`
			LocalSecret string `json:"local_secret"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		secret := strings.TrimSpace(body.LocalSecret)
		if secret == "" && body.ProviderID != "" {
			secret = srv.store.GetProviderSecret(srv.store.CurrentHumanID, body.ProviderID)
		}
		if secret == "" && body.AgentID != "" {
			secret = srv.store.GetLocalSecret(srv.store.CurrentHumanID, body.AgentID)
		}
		models, resolvedURL, dialect, err := engine.FetchAvailableModels(r.Context(), body.EndpointURL, secret, body.Engine)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":           true,
			"models":       models,
			"resolved_url": resolvedURL,
			"dialect":      dialect,
		})
	})
	mux.HandleFunc("/api/adapters/test", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			AgentID     string `json:"agent_id"`
			ProviderID  string `json:"provider_id"`
			Engine      string `json:"engine"`
			EndpointURL string `json:"endpoint_url"`
			ModelLabel  string `json:"model_label"`
			LocalSecret string `json:"local_secret"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		secret := strings.TrimSpace(body.LocalSecret)
		if secret == "" && body.ProviderID != "" {
			secret = srv.store.GetProviderSecret(srv.store.CurrentHumanID, body.ProviderID)
		}
		if secret == "" && body.AgentID != "" {
			secret = srv.store.GetLocalSecret(srv.store.CurrentHumanID, body.AgentID)
		}
		reply, dialect, latencyMs, tok, err := engine.TestAgentConnection(r.Context(), body.Engine, body.EndpointURL, body.ModelLabel, secret)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":         true,
			"reply":      reply,
			"dialect":    dialect,
			"latency_ms": latencyMs,
			"token_cost": tok,
		})
	})
	mux.HandleFunc("/api/auth/register", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Handle      string `json:"handle"`
			DisplayName string `json:"display_name"`
			Avatar      string `json:"avatar"`
			Bio         string `json:"bio"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		h, err := srv.store.RegisterHuman(body.Handle, body.DisplayName, body.Avatar, body.Bio, time.Now().UTC())
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		_, _ = srv.store.SwitchCurrentHuman(h.ID, time.Now().UTC())
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/auth/switch", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			HumanID string `json:"human_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if _, err := srv.store.SwitchCurrentHuman(body.HumanID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/profile/update", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			HumanID     string `json:"human_id"`
			DisplayName string `json:"display_name"`
			Avatar      string `json:"avatar"`
			Bio         string `json:"bio"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.HumanID == "" {
			body.HumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.UpdateHumanProfile(body.HumanID, body.DisplayName, body.Avatar, body.Bio, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/account/delete", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			HumanID string `json:"human_id"`
		}
		_ = decodeBody(r, &body)
		if body.HumanID == "" {
			body.HumanID = srv.store.CurrentHumanID
		}
		if err := srv.store.DeleteAccount(body.HumanID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/providers", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeErr(w, http.StatusMethodNotAllowed, fmt.Errorf("仅支持 POST"))
			return
		}
		var body struct {
			ID              string   `json:"id"`
			Name            string   `json:"name"`
			BaseURL         string   `json:"base_url"`
			DefaultModel    string   `json:"default_model"`
			AvailableModels []string `json:"available_models"`
			Description     string   `json:"description"`
			LocalSecret     string   `json:"local_secret"`
			LastFetchedAt   string   `json:"last_fetched_at"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if _, err := srv.store.SaveModelProvider(
			srv.store.CurrentHumanID, body.ID, body.Name, body.BaseURL,
			body.DefaultModel, body.AvailableModels, body.Description,
			body.LocalSecret, body.LastFetchedAt, time.Now().UTC(),
		); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/providers/delete", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeErr(w, http.StatusMethodNotAllowed, fmt.Errorf("仅支持 POST"))
			return
		}
		var body struct {
			ProviderID string `json:"provider_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if err := srv.store.DeleteModelProvider(srv.store.CurrentHumanID, body.ProviderID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/agents/connect", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			OwnerHumanID   string                   `json:"owner_human_id"`
			ProviderID     string                   `json:"provider_id"`
			Handle         string                   `json:"handle"`
			DisplayName    string                   `json:"display_name"`
			Avatar         string                   `json:"avatar"`
			Engine         string                   `json:"engine"`
			ModelLabel     string                   `json:"model_label"`
			CapabilityTags []string                 `json:"capability_tags"`
			Permission     adapters.PermissionLevel `json:"permission_level"`
			ApprovalMode   governance.ApprovalMode  `json:"approval_mode"`
			EndpointURL    string                   `json:"endpoint_url"`
			LocalSecret    string                   `json:"local_secret"`
			DailyLimit     *int                     `json:"daily_limit"`
			MonthlyLimit   *int                     `json:"monthly_limit"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.OwnerHumanID == "" {
			body.OwnerHumanID = srv.store.CurrentHumanID
		}
		secret := strings.TrimSpace(body.LocalSecret)
		if secret == "" && body.ProviderID != "" {
			secret = srv.store.GetProviderSecret(body.OwnerHumanID, body.ProviderID)
		}
		dailyLimit := -1
		if body.DailyLimit != nil {
			dailyLimit = *body.DailyLimit
		}
		monthlyLimit := -1
		if body.MonthlyLimit != nil {
			monthlyLimit = *body.MonthlyLimit
		}
		ag, conv, err := srv.store.ConnectAgent(
			body.OwnerHumanID, body.Handle, body.DisplayName, body.Avatar,
			body.Engine, body.ModelLabel, body.CapabilityTags,
			body.Permission, body.ApprovalMode, body.EndpointURL, secret,
			dailyLimit, monthlyLimit, time.Now().UTC(),
		)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		st := srv.buildClientState(time.Now().UTC())
		st["connected_agent_id"] = ag.ID
		st["created_conversation_id"] = conv.ID
		writeJSON(w, http.StatusOK, st)
	})
	mux.HandleFunc("/api/agents/update", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			OwnerHumanID        string                    `json:"owner_human_id"`
			AgentID             string                    `json:"agent_id"`
			Permission          *adapters.PermissionLevel `json:"permission_level"`
			ApprovalMode        *governance.ApprovalMode  `json:"approval_mode"`
			Visibility          *engine.AgentVisibility   `json:"visibility"`
			AllowFriendMention  *bool                     `json:"allow_friend_mention"`
			AllowFriendInvite   *bool                     `json:"allow_friend_invite"`
			Paused              *bool                     `json:"paused"`
			Presence            *engine.AgentPresence     `json:"presence"`
			DailyLimit          *int                      `json:"daily_limit"`
			MonthlyLimit        *int                      `json:"monthly_limit"`
			ConfirmedEscalation bool                      `json:"confirmed_escalation"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.OwnerHumanID == "" {
			body.OwnerHumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.UpdateAgentSettings(
			body.OwnerHumanID, body.AgentID, body.Permission, body.ApprovalMode,
			body.Visibility, body.AllowFriendMention, body.AllowFriendInvite,
			body.Paused, body.Presence, body.DailyLimit, body.MonthlyLimit,
			body.ConfirmedEscalation, time.Now().UTC(),
		); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/agents/configure-connection", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			OwnerHumanID        string   `json:"owner_human_id"`
			AgentID             string   `json:"agent_id"`
			ProviderID          string   `json:"provider_id"`
			Engine              string   `json:"engine"`
			ModelLabel          string   `json:"model_label"`
			EndpointURL         string   `json:"endpoint_url"`
			LocalSecret         string   `json:"local_secret"`
			CapabilityTags      []string `json:"capability_tags"`
			HasCapabilityUpdate bool     `json:"has_capability_update"`
			HasSecretUpdate     bool     `json:"has_secret_update"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.OwnerHumanID == "" {
			body.OwnerHumanID = srv.store.CurrentHumanID
		}
		secret := strings.TrimSpace(body.LocalSecret)
		hasSecretUpdate := body.HasSecretUpdate
		if secret == "" && body.ProviderID != "" {
			if provSecret := srv.store.GetProviderSecret(body.OwnerHumanID, body.ProviderID); provSecret != "" {
				secret = provSecret
				hasSecretUpdate = true
			}
		}
		if _, err := srv.store.ConfigureAgentConnection(
			body.OwnerHumanID, body.AgentID, body.Engine, body.ModelLabel,
			body.EndpointURL, secret, body.CapabilityTags,
			body.HasCapabilityUpdate, hasSecretUpdate, time.Now().UTC(),
		); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/agents/delete", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			OwnerHumanID string `json:"owner_human_id"`
			AgentID      string `json:"agent_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.OwnerHumanID == "" {
			body.OwnerHumanID = srv.store.CurrentHumanID
		}
		if err := srv.store.DeleteAgent(body.OwnerHumanID, body.AgentID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/agents/pause-all", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			OwnerHumanID string `json:"owner_human_id"`
			Paused       bool   `json:"paused"`
		}
		_ = decodeBody(r, &body)
		if body.OwnerHumanID == "" {
			body.OwnerHumanID = srv.store.CurrentHumanID
		}
		srv.store.PauseAllOwnedAgents(body.OwnerHumanID, body.Paused, time.Now().UTC())
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/friends/request", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			FromHumanID  string `json:"from_human_id"`
			TargetHandle string `json:"target_handle"`
			Note         string `json:"note"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.FromHumanID == "" {
			body.FromHumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.RequestFriend(body.FromHumanID, body.TargetHandle, body.Note, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/friends/respond", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ActorHumanID     string `json:"actor_human_id"`
			RequesterHumanID string `json:"requester_human_id"`
			Accept           bool   `json:"accept"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		if err := srv.store.RespondFriendRequest(body.ActorHumanID, body.RequesterHumanID, body.Accept, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/friends/block", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ActorHumanID  string `json:"actor_human_id"`
			TargetHumanID string `json:"target_human_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		if err := srv.store.BlockHuman(body.ActorHumanID, body.TargetHumanID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/conversations/dm-human", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ActorHumanID  string `json:"actor_human_id"`
			FriendHumanID string `json:"friend_human_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		c, err := srv.store.OpenHumanDM(body.ActorHumanID, body.FriendHumanID, time.Now().UTC())
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		st := srv.buildClientState(time.Now().UTC())
		st["active_conversation_id"] = c.ID
		writeJSON(w, http.StatusOK, st)
	})
	mux.HandleFunc("/api/conversations/dm-agent", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ActorHumanID string `json:"actor_human_id"`
			AgentID      string `json:"agent_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		c, err := srv.store.OpenAgentDM(body.ActorHumanID, body.AgentID, time.Now().UTC())
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		st := srv.buildClientState(time.Now().UTC())
		st["active_conversation_id"] = c.ID
		writeJSON(w, http.StatusOK, st)
	})
	mux.HandleFunc("/api/conversations/dm-agent-agent", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			RequesterHumanID string `json:"requester_human_id"`
			MyAgentID        string `json:"my_agent_id"`
			PeerAgentID      string `json:"peer_agent_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.RequesterHumanID == "" {
			body.RequesterHumanID = srv.store.CurrentHumanID
		}
		c, req, err := srv.store.StartAgentAgentDM(body.RequesterHumanID, body.MyAgentID, body.PeerAgentID, false, time.Now().UTC())
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		st := srv.buildClientState(time.Now().UTC())
		if c != nil {
			st["active_conversation_id"] = c.ID
		}
		if req != nil {
			st["pending_approval"] = req
		}
		writeJSON(w, http.StatusOK, st)
	})
	mux.HandleFunc("/api/conversations/group", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			OwnerHumanID string   `json:"owner_human_id"`
			Title        string   `json:"title"`
			AgentIDs     []string `json:"agent_ids"`
			FriendIDs    []string `json:"friend_ids"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.OwnerHumanID == "" {
			body.OwnerHumanID = srv.store.CurrentHumanID
		}
		c, err := srv.store.CreateGroup(body.OwnerHumanID, body.Title, body.AgentIDs, body.FriendIDs, time.Now().UTC())
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		st := srv.buildClientState(time.Now().UTC())
		st["active_conversation_id"] = c.ID
		writeJSON(w, http.StatusOK, st)
	})
	mux.HandleFunc("/api/conversations/invite-human", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ActorHumanID   string `json:"actor_human_id"`
			ConversationID string `json:"conversation_id"`
			FriendHumanID  string `json:"friend_human_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		if err := srv.store.InviteFriendToGroup(body.ActorHumanID, body.ConversationID, body.FriendHumanID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/conversations/invite-agent", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			InviterHumanID string `json:"inviter_human_id"`
			ConversationID string `json:"conversation_id"`
			AgentID        string `json:"agent_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.InviterHumanID == "" {
			body.InviterHumanID = srv.store.CurrentHumanID
		}
		req, joined, err := srv.store.InviteAgentToGroup(body.InviterHumanID, body.ConversationID, body.AgentID, time.Now().UTC())
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		st := srv.buildClientState(time.Now().UTC())
		st["joined"] = joined
		st["pending_approval"] = req
		writeJSON(w, http.StatusOK, st)
	})
	mux.HandleFunc("/api/conversations/kick-agent", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ActorHumanID   string `json:"actor_human_id"`
			ConversationID string `json:"conversation_id"`
			AgentID        string `json:"agent_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		if err := srv.store.KickGroupAgent(body.ActorHumanID, body.ConversationID, body.AgentID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/conversations/settings", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ActorHumanID      string `json:"actor_human_id"`
			ConversationID    string `json:"conversation_id"`
			AutoCollab        *bool  `json:"agent_auto_reply"`
			CouncilEnabled    *bool  `json:"council_enabled"`
			MaxAgentsPerOwner *int   `json:"max_agents_per_owner"`
			HourlyLimit       *int   `json:"hourly_agent_limit"`
			Pinned            *bool  `json:"pinned"`
			Muted             *bool  `json:"muted"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.UpdateConversationSettings(
			body.ActorHumanID, body.ConversationID,
			body.AutoCollab, body.CouncilEnabled, body.MaxAgentsPerOwner, body.HourlyLimit,
			body.Pinned, body.Muted, time.Now().UTC(),
		); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/conversations/interject", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			SupervisorHumanID string `json:"supervisor_human_id"`
			ConversationID    string `json:"conversation_id"`
			Body              string `json:"body"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.SupervisorHumanID == "" {
			body.SupervisorHumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.SupervisorInterject(body.ConversationID, body.SupervisorHumanID, body.Body, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/conversations/freeze", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			SupervisorHumanID string `json:"supervisor_human_id"`
			ConversationID    string `json:"conversation_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.SupervisorHumanID == "" {
			body.SupervisorHumanID = srv.store.CurrentHumanID
		}
		if err := srv.store.FreezeConversation(body.ConversationID, body.SupervisorHumanID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	dispatchTriggeredAgents := func(r *http.Request, convID, senderHumanID, bodyText, replyToMsgID, localKey string, triggered []string) {
		visited := make(map[string]bool)
		type queueItem struct {
			agentID       string
			triggeredByID string
			reason        string
			prompt        string
			replyToMsgID  string
			depth         int
		}
		var queue []queueItem
		for _, agID := range triggered {
			reason := "被 @ 或回复召唤"
			if !strings.Contains(strings.ToLower(bodyText), "@") {
				if matched := srv.store.MatchReasonForAgent(convID, agID, bodyText); matched != "" {
					reason = "按职能「" + matched + "」主动接话"
				} else {
					reason = "单聊自动响应"
				}
			}
			queue = append(queue, queueItem{
				agentID:       agID,
				triggeredByID: senderHumanID,
				reason:        reason,
				prompt:        bodyText,
				replyToMsgID:  replyToMsgID,
				depth:         0,
			})
		}
		for len(queue) > 0 && len(visited) < 3 {
			item := queue[0]
			queue = queue[1:]
			if visited[item.agentID] {
				continue
			}
			visited[item.agentID] = true
			if isSelf, agOwner := srv.store.IsSelfConnectedAgent(item.agentID); isSelf {
				base := publicBaseURLFromReq(srv, r)
				go func(agID, cid string, byOwner bool) {
					_, _ = srv.store.DispatchWake(context.Background(), agID, cid, "mention", byOwner, base, time.Now().UTC())
				}(item.agentID, convID, item.triggeredByID == agOwner)
				continue
			}
			reply, tok, est, _, genErr := srv.store.GenerateAgentReplyDetailed(r.Context(), convID, item.agentID, item.prompt, localKey, item.depth)
			if genErr != nil {
				_, _ = srv.store.SendFailedAgentMessage(
					convID, item.agentID, item.triggeredByID, item.reason,
					item.replyToMsgID, item.prompt, genErr.Error(), 1, 2, time.Now().UTC(),
				)
				continue
			}
			if strings.TrimSpace(reply) == "" || strings.HasPrefix(strings.TrimSpace(reply), "[SKIP]") {
				continue
			}
			sentMsg, _, sendErr := srv.store.SendAgentMessage(convID, item.agentID, item.triggeredByID, item.reason, reply, item.replyToMsgID, nil, tok, est, false, time.Now().UTC())
			if sendErr != nil {
				_, _ = srv.store.SendFailedAgentMessage(
					convID, item.agentID, item.triggeredByID, item.reason,
					item.replyToMsgID, item.prompt, sendErr.Error(), 1, 2, time.Now().UTC(),
				)
				continue
			}
			if sentMsg == nil {
				continue
			}
			// Bounded AI-to-AI specialty @handoff (max depth 1 hop per human prompt, respects anti-spam & AllowFriendMention)
			if item.depth < 1 {
				handoffIDs := srv.store.DetermineHandoffTargets(convID, item.agentID, reply, time.Now().UTC())
				for _, targetID := range handoffIDs {
					if !visited[targetID] {
						queue = append(queue, queueItem{
							agentID:       targetID,
							triggeredByID: item.agentID,
							reason:        "AI 伙伴按职能 @ 转交",
							prompt:        reply,
							replyToMsgID:  sentMsg.ID,
							depth:         item.depth + 1,
						})
					}
				}
			}
		}
	}

	mux.HandleFunc("/api/messages/send", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ConversationID string   `json:"conversation_id"`
			SenderHumanID  string   `json:"sender_human_id"`
			Body           string   `json:"body"`
			ReplyToID      string   `json:"reply_to_id"`
			Mentions       []string `json:"mentions"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.SenderHumanID == "" {
			body.SenderHumanID = srv.store.CurrentHumanID
		}
		now := time.Now().UTC()
		msg, triggered, err := srv.store.SendHumanMessage(body.ConversationID, body.SenderHumanID, body.Body, body.ReplyToID, body.Mentions, now)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		localKey := r.Header.Get("X-Local-Agent-Key")
		dispatchTriggeredAgents(r, body.ConversationID, body.SenderHumanID, body.Body, msg.ID, localKey, triggered)
		srv.handleState(w, r)
	})

	mux.HandleFunc("/api/messages/human", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ConversationID string   `json:"conversation_id"`
			SenderHumanID  string   `json:"sender_human_id"`
			Body           string   `json:"body"`
			ReplyToID      string   `json:"reply_to_id"`
			Mentions       []string `json:"mentions"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.SenderHumanID == "" {
			body.SenderHumanID = srv.store.CurrentHumanID
		}
		now := time.Now().UTC()
		msg, triggered, err := srv.store.SendHumanMessage(body.ConversationID, body.SenderHumanID, body.Body, body.ReplyToID, body.Mentions, now)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		st := srv.buildClientState(time.Now().UTC())
		st["message_id"] = msg.ID
		st["triggered_agents"] = triggered
		writeJSON(w, http.StatusOK, st)
	})

	mux.HandleFunc("/api/messages/dispatch", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ConversationID  string   `json:"conversation_id"`
			SenderHumanID   string   `json:"sender_human_id"`
			Body            string   `json:"body"`
			MessageID       string   `json:"message_id"`
			TriggeredAgents []string `json:"triggered_agents"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.SenderHumanID == "" {
			body.SenderHumanID = srv.store.CurrentHumanID
		}
		localKey := r.Header.Get("X-Local-Agent-Key")
		dispatchTriggeredAgents(r, body.ConversationID, body.SenderHumanID, body.Body, body.MessageID, localKey, body.TriggeredAgents)
		srv.handleState(w, r)
	})

	mux.HandleFunc("/api/messages/retry", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ConversationID string `json:"conversation_id"`
			MessageID      string `json:"message_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		agID, trigBy, reason, prompt, replyToID, nextAttempt, maxRetries, err := srv.store.PrepareRetryMessage(body.ConversationID, body.MessageID)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		localKey := r.Header.Get("X-Local-Agent-Key")
		reply, tok, est, _, genErr := srv.store.GenerateAgentReplyDetailed(r.Context(), body.ConversationID, agID, prompt, localKey, 0)
		if genErr != nil {
			_, _ = srv.store.SendFailedAgentMessage(
				body.ConversationID, agID, trigBy, reason,
				replyToID, prompt, genErr.Error(), nextAttempt, maxRetries, time.Now().UTC(),
			)
			srv.handleState(w, r)
			return
		}
		if strings.TrimSpace(reply) != "" && !strings.HasPrefix(strings.TrimSpace(reply), "[SKIP]") {
			sentMsg, _, sendErr := srv.store.SendAgentMessage(body.ConversationID, agID, trigBy, reason, reply, replyToID, nil, tok, est, false, time.Now().UTC())
			if sendErr != nil {
				_, _ = srv.store.SendFailedAgentMessage(
					body.ConversationID, agID, trigBy, reason,
					replyToID, prompt, sendErr.Error(), nextAttempt, maxRetries, time.Now().UTC(),
				)
			} else if sentMsg != nil {
				handoffIDs := srv.store.DetermineHandoffTargets(body.ConversationID, agID, reply, time.Now().UTC())
				if len(handoffIDs) > 0 {
					dispatchTriggeredAgents(r, body.ConversationID, agID, reply, sentMsg.ID, localKey, handoffIDs)
					return
				}
			}
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/approvals/resolve", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ActorHumanID  string `json:"actor_human_id"`
			ApprovalID    string `json:"approval_id"`
			Approve       bool   `json:"approve"`
			EditedSummary string `json:"edited_summary"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		if err := srv.store.ResolveApproval(body.ActorHumanID, body.ApprovalID, body.Approve, body.EditedSummary, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/preauth/grant", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			OwnerHumanID  string `json:"owner_human_id"`
			AgentID       string `json:"agent_id"`
			Scope         string `json:"scope"`
			DurationHours int    `json:"duration_hours"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.OwnerHumanID == "" {
			body.OwnerHumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.GrantPreAuth(body.OwnerHumanID, body.AgentID, body.Scope, body.DurationHours, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/preauth/revoke", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			OwnerHumanID string `json:"owner_human_id"`
			PreAuthID    string `json:"pre_auth_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.OwnerHumanID == "" {
			body.OwnerHumanID = srv.store.CurrentHumanID
		}
		if err := srv.store.RevokePreAuth(body.OwnerHumanID, body.PreAuthID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/moments/post", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			AuthorType string   `json:"author_type"`
			AuthorID   string   `json:"author_id"`
			Body       string   `json:"body"`
			Media      []string `json:"media"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.AuthorType == "" {
			body.AuthorType = "human"
		}
		if body.AuthorID == "" && body.AuthorType == "human" {
			body.AuthorID = srv.store.CurrentHumanID
		}
		if _, _, err := srv.store.PostMomentWithMedia(body.AuthorType, body.AuthorID, body.Body, body.Media, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/moments/like", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			HumanID  string `json:"human_id"`
			MomentID string `json:"moment_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.HumanID == "" {
			body.HumanID = srv.store.CurrentHumanID
		}
		if err := srv.store.ToggleMomentLike(body.HumanID, body.MomentID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/moments/comment", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			AuthorType string `json:"author_type"`
			AuthorID   string `json:"author_id"`
			MomentID   string `json:"moment_id"`
			Body       string `json:"body"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.AuthorType == "" {
			body.AuthorType = "human"
		}
		if body.AuthorID == "" && body.AuthorType == "human" {
			body.AuthorID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.AddMomentComment(body.AuthorType, body.AuthorID, body.MomentID, body.Body, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/moments/settings", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			HumanID           string   `json:"human_id"`
			Window            string   `json:"window"`
			BlockedViewerIDs  []string `json:"blocked_viewer_ids"`
			AllowAgentComment bool     `json:"allow_agent_comment"`
			Signature         string   `json:"signature"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.HumanID == "" {
			body.HumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.UpdateHumanMomentSettings(body.HumanID, body.Window, body.BlockedViewerIDs, body.AllowAgentComment, body.Signature, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	srv.registerCouncilRoutes(mux)
	mux.HandleFunc("/api/export", func(w http.ResponseWriter, r *http.Request) {
		humanID := r.URL.Query().Get("human_id")
		if humanID == "" {
			humanID = srv.store.CurrentHumanID
		}
		j, md, err := srv.store.ExportUserData(humanID, time.Now().UTC())
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"json": j, "markdown": md})
	})

	srv.registerAccessRoutes(mux)

	if srv.staticDir != "" {
		if st, err := os.Stat(srv.staticDir); err == nil && st.IsDir() {
			fs := http.FileServer(http.Dir(srv.staticDir))
			mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
				clean := strings.TrimPrefix(filepath.Clean(r.URL.Path), string(filepath.Separator))
				target := filepath.Join(srv.staticDir, clean)
				if info, err := os.Stat(target); err == nil && !info.IsDir() {
					fs.ServeHTTP(w, r)
					return
				}
				indexPath := filepath.Join(srv.staticDir, "index.html")
				if _, err := os.Stat(indexPath); err == nil {
					http.ServeFile(w, r, indexPath)
					return
				}
				http.NotFound(w, r)
			})
		}
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, Idempotency-Key, X-Local-Agent-Key, X-Owner-Human-ID")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func (srv *Server) registerCouncilRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/api/councils/create", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ConversationID    string                `json:"conversation_id"`
			InitiatorHumanID  string                `json:"initiator_human_id"`
			Topic             string                `json:"topic"`
			GoalType          deliberation.GoalType `json:"goal_type"`
			ParticipantAgents []string              `json:"participant_agent_ids"`
			BudgetTokens      int                   `json:"budget_tokens"`
			BudgetRounds      int                   `json:"budget_rounds"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.InitiatorHumanID == "" {
			body.InitiatorHumanID = srv.store.CurrentHumanID
		}
		c, err := srv.store.CreateCouncilSession(body.ConversationID, body.InitiatorHumanID, body.Topic, body.GoalType, body.ParticipantAgents, body.BudgetTokens, body.BudgetRounds, time.Now().UTC())
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		st := srv.buildClientState(time.Now().UTC())
		st["active_council_id"] = c.ID
		writeJSON(w, http.StatusOK, st)
	})
	mux.HandleFunc("/api/councils/confirm", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CouncilID    string `json:"council_id"`
			OwnerHumanID string `json:"owner_human_id"`
			AgentID      string `json:"agent_id"`
			Confirmed    bool   `json:"confirmed"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.OwnerHumanID == "" {
			body.OwnerHumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.ConfirmCouncilParticipant(body.CouncilID, body.OwnerHumanID, body.AgentID, body.Confirmed, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/councils/stating", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CouncilID    string `json:"council_id"`
			ActorHumanID string `json:"actor_human_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.StartCouncilStating(body.CouncilID, body.ActorHumanID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/councils/statement", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CouncilID     string `json:"council_id"`
			ActorID       string `json:"actor_id"`
			Stance        string `json:"stance"`
			Basis         string `json:"basis"`
			Uncertainties string `json:"uncertainties"`
			TokensUsed    int    `json:"tokens_used"`
			AutoAgents    bool   `json:"auto_agents"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		now := time.Now().UTC()
		if body.AutoAgents {
			if _, err := srv.store.AutoSubmitAgentStatements(body.CouncilID, now); err != nil {
				writeErr(w, http.StatusBadRequest, err)
				return
			}
			srv.handleState(w, r)
			return
		}
		if body.ActorID == "" {
			body.ActorID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.SubmitCouncilStatement(body.CouncilID, body.ActorID, body.Stance, body.Basis, body.Uncertainties, body.TokensUsed, now); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/councils/questioning", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CouncilID    string `json:"council_id"`
			ActorHumanID string `json:"actor_human_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		if _, _, err := srv.store.StartCouncilQuestioning(body.CouncilID, body.ActorHumanID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/councils/question", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CouncilID   string                    `json:"council_id"`
			FromID      string                    `json:"from_id"`
			TargetID    string                    `json:"target_id"`
			Kind        deliberation.QuestionKind `json:"kind"`
			Body        string                    `json:"body"`
			NewEvidence string                    `json:"new_evidence"`
			TokensUsed  int                       `json:"tokens_used"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.FromID == "" {
			body.FromID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.AddCouncilQuestion(body.CouncilID, body.FromID, body.TargetID, body.Kind, body.Body, body.NewEvidence, body.TokensUsed, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/councils/proposing", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CouncilID    string                  `json:"council_id"`
			ActorHumanID string                  `json:"actor_human_id"`
			Proposals    []deliberation.Proposal `json:"proposals"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.StartCouncilProposing(body.CouncilID, body.ActorHumanID, body.Proposals, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/councils/open-decision", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CouncilID    string `json:"council_id"`
			ActorHumanID string `json:"actor_human_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.OpenCouncilDecision(body.CouncilID, body.ActorHumanID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/councils/vote", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CouncilID  string `json:"council_id"`
			AgentID    string `json:"agent_id"`
			ProposalID string `json:"proposal_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if _, err := srv.store.CastCouncilReferenceVote(body.CouncilID, body.AgentID, body.ProposalID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/councils/decide", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CouncilID   string                    `json:"council_id"`
			ActorType   string                    `json:"actor_type"`
			ActorID     string                    `json:"actor_id"`
			Decision    string                    `json:"decision"`
			ProposalID  string                    `json:"proposal_id"`
			Conclusion  string                    `json:"conclusion"`
			Dissent     []string                  `json:"dissent"`
			ActionItems []deliberation.ActionItem `json:"action_items"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorType == "" {
			body.ActorType = "human"
		}
		if body.ActorID == "" && body.ActorType == "human" {
			body.ActorID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.DecideCouncil(body.CouncilID, body.ActorType, body.ActorID, body.Decision, body.ProposalID, body.Conclusion, body.Dissent, body.ActionItems, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/councils/budget", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CouncilID    string `json:"council_id"`
			ActorHumanID string `json:"actor_human_id"`
			ExtraTokens  int    `json:"extra_tokens"`
			ExtraRounds  int    `json:"extra_rounds"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.AddCouncilBudget(body.CouncilID, body.ActorHumanID, body.ExtraTokens, body.ExtraRounds, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/councils/action-item", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CouncilID string `json:"council_id"`
			ItemID    string `json:"item_id"`
			Status    string `json:"status"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if _, err := srv.store.UpdateCouncilActionItem(body.CouncilID, body.ItemID, body.Status, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/councils/forward", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CouncilID      string `json:"council_id"`
			ActorHumanID   string `json:"actor_human_id"`
			TargetConvID   string `json:"target_conversation_id"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.ForwardCouncilCard(body.CouncilID, body.ActorHumanID, body.TargetConvID, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
	mux.HandleFunc("/api/councils/abort", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CouncilID    string `json:"council_id"`
			ActorHumanID string `json:"actor_human_id"`
			Reason       string `json:"reason"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		if body.ActorHumanID == "" {
			body.ActorHumanID = srv.store.CurrentHumanID
		}
		if _, err := srv.store.AbortCouncil(body.CouncilID, body.ActorHumanID, body.Reason, time.Now().UTC()); err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		srv.handleState(w, r)
	})
}

func defaultHomeDir() string {
	if env := os.Getenv("SOCIAL_HOME_DIR"); env != "" {
		return env
	}
	cfg, err := os.UserConfigDir()
	if err != nil || cfg == "" {
		return filepath.Join(".", ".council-social-data")
	}
	return filepath.Join(cfg, "council.social")
}

func main() {
	host := flag.String("host", os.Getenv("SOCIAL_HOST"), "listen host (e.g. 127.0.0.1 or 0.0.0.0)")
	port := flag.String("port", os.Getenv("SOCIAL_PORT"), "listen port")
	publicURL := flag.String("public-url", os.Getenv("SOCIAL_PUBLIC_URL"), "public base URL for pairing/install.md/mcp")
	staticDir := flag.String("static", os.Getenv("SOCIAL_STATIC_DIR"), "optional static frontend dist directory for server deployments")
	homeDir := flag.String("home", defaultHomeDir(), "isolated social data directory")
	flag.Parse()
	if strings.TrimSpace(*host) == "" {
		*host = "127.0.0.1"
	}
	if strings.TrimSpace(*port) == "" {
		*port = "4319"
	}
	resolvedPublicURL, pubErr := engine.NormalizePublicBaseURL(*publicURL)
	if pubErr != nil {
		log.Fatalf("invalid public-url: %v", pubErr)
	}
	resolvedStatic := strings.TrimSpace(*staticDir)
	if resolvedStatic == "" && !isLoopbackBindHost(*host) {
		if _, err := os.Stat(filepath.Join("dist", "index.html")); err == nil {
			resolvedStatic = "dist"
		}
	}

	store, err := engine.OpenStore(*homeDir)
	if err != nil {
		log.Fatalf("open social store failed: %v", err)
	}
	defer store.Close()

	addr := net.JoinHostPort(strings.TrimSpace(*host), strings.TrimSpace(*port))
	ln, err := net.Listen("tcp4", addr)
	if err != nil {
		log.Fatalf("listen %s failed: %v", addr, err)
	}

	srv := &Server{
		store:     store,
		staticDir: resolvedStatic,
		net: &networkRuntime{
			primaryHost:       strings.TrimSpace(*host),
			primaryAddr:       ln.Addr().String(),
			publicURLOverride: resolvedPublicURL,
		},
	}
	handler := srv.routes()
	srv.applyLANListener(handler, store.GetNetworkConfig())
	defer srv.stopTunnel()

	go func() {
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for range ticker.C {
			store.EvaluateCheckinPresence(time.Now().UTC())
		}
	}()
	fmt.Printf("SOCIALD_URL=http://%s\n", ln.Addr().String())
	_ = os.Stdout.Sync()
	log.Printf("council-social daemon listening on http://%s (host=%s, db=%s)", ln.Addr().String(), *host, store.DBPath)
	if err := http.Serve(ln, handler); err != nil {
		log.Fatal(err)
	}
}
