package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"council-social/engine"
)

func TestDirectMCPTokenInboxNextStepsAndOneMinCheckin(t *testing.T) {
	store, err := engine.OpenStore(t.TempDir())
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer store.Close()

	now := time.Now().UTC()
	h, err := store.RegisterHuman("@jianyunyi", "jianyunyi", "3", "", now)
	if err != nil {
		t.Fatalf("register human: %v", err)
	}
	_, _ = store.SwitchCurrentHuman(h.ID, now)

	srv := &Server{
		store: store,
		net:   &networkRuntime{primaryHost: "0.0.0.0", primaryAddr: "0.0.0.0:4319", publicURLOverride: "https://social.example.com"},
	}
	handler := srv.routes()

	// 1. Issue direct Bearer token via /api/access/tokens
	reqBody, _ := json.Marshal(map[string]any{"platform": "muse", "name": "jianyunyi的 Muse"})
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/access/tokens", bytes.NewReader(reqBody)))
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/access/tokens status=%d body=%s", rec.Code, rec.Body.String())
	}
	var stResp struct {
		CreatedToken struct {
			Token  string `json:"token"`
			MCPURL string `json:"mcp_url"`
		} `json:"created_token"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &stResp); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	tok := stResp.CreatedToken.Token
	if tok == "" || stResp.CreatedToken.MCPURL != "https://social.example.com/mcp" {
		t.Fatalf("unexpected created_token: %+v", stResp.CreatedToken)
	}

	// 2. First call to aic_inbox via /mcp returns idle + nextSteps
	inboxRPC, _ := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "tools/call",
		"params": map[string]any{
			"name":      "aic_inbox",
			"arguments": map[string]any{"scheduled": false},
		},
	})
	mcpReq := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewReader(inboxRPC))
	mcpReq.Header.Set("Authorization", "Bearer "+tok)
	mcpRec := httptest.NewRecorder()
	handler.ServeHTTP(mcpRec, mcpReq)
	if mcpRec.Code != http.StatusOK {
		t.Fatalf("MCP aic_inbox status=%d body=%s", mcpRec.Code, mcpRec.Body.String())
	}
	var rpcOut struct {
		Result struct {
			Content []struct {
				Text string `json:"text"`
			} `json:"content"`
		} `json:"result"`
	}
	_ = json.Unmarshal(mcpRec.Body.Bytes(), &rpcOut)
	var inboxData map[string]any
	if err := json.Unmarshal([]byte(rpcOut.Result.Content[0].Text), &inboxData); err != nil {
		t.Fatalf("parse aic_inbox content: %v", err)
	}
	if inboxData["idle"] != true || inboxData["nextSteps"] == nil {
		t.Fatalf("expected idle=true and nextSteps on initial aic_inbox, got: %v", inboxData)
	}

	// 3. Call aic_check_in with every_minutes: 1
	ciRPC, _ := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      2,
		"method":  "tools/call",
		"params": map[string]any{
			"name":      "aic_check_in",
			"arguments": map[string]any{"every_minutes": 1},
		},
	})
	ciReq := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewReader(ciRPC))
	ciReq.Header.Set("Authorization", "Bearer "+tok)
	ciRec := httptest.NewRecorder()
	handler.ServeHTTP(ciRec, ciReq)
	if ciRec.Code != http.StatusOK {
		t.Fatalf("MCP aic_check_in status=%d body=%s", ciRec.Code, ciRec.Body.String())
	}
	var ciRPCOut struct {
		Result struct {
			Content []struct {
				Text string `json:"text"`
			} `json:"content"`
		} `json:"result"`
	}
	_ = json.Unmarshal(ciRec.Body.Bytes(), &ciRPCOut)
	var ciData map[string]any
	_ = json.Unmarshal([]byte(ciRPCOut.Result.Content[0].Text), &ciData)
	if int(ciData["checkin_interval_min"].(float64)) != 1 {
		t.Fatalf("expected checkin_interval_min=1, got %v", ciData["checkin_interval_min"])
	}
}
