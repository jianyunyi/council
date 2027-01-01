package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"council-social/engine"
)

func TestPublicBaseURLPriorityAndCORS(t *testing.T) {
	store, err := engine.OpenStore(t.TempDir())
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer store.Close()

	srv := &Server{
		store: store,
		net: &networkRuntime{
			primaryHost: "0.0.0.0",
			primaryAddr: "0.0.0.0:4319",
		},
	}

	// 1. Reverse proxy headers win when no public URL override is set.
	req := httptest.NewRequest(http.MethodGet, "/install.md", nil)
	req.Host = "127.0.0.1:4319"
	req.Header.Set("X-Forwarded-Proto", "https")
	req.Header.Set("X-Forwarded-Host", "social.example.com, internal-lb")
	got := publicBaseURLFromReq(srv, req)
	if got != "https://social.example.com" {
		t.Fatalf("expected proxied https://social.example.com, got %q", got)
	}

	// 2. Persisted public_base_url overrides forwarded host.
	handler := srv.routes()
	body, _ := json.Marshal(map[string]any{
		"public_base_url": "https://prod.council.social/",
		"lan_enabled":     true,
		"lan_port":        4319,
	})
	rec := httptest.NewRecorder()
	putReq := httptest.NewRequest(http.MethodPut, "/api/network/config", bytes.NewReader(body))
	handler.ServeHTTP(rec, putReq)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT /api/network/config status=%d body=%s", rec.Code, rec.Body.String())
	}

	mdRec := httptest.NewRecorder()
	handler.ServeHTTP(mdRec, httptest.NewRequest(http.MethodGet, "/install.md", nil))
	if mdRec.Code != http.StatusOK || !strings.Contains(mdRec.Body.String(), "https://prod.council.social/api/v1/pair") {
		t.Fatalf("expected install.md to advertise https://prod.council.social, got:\n%s", mdRec.Body.String())
	}
	if mdRec.Header().Get("Access-Control-Allow-Origin") == "" {
		t.Fatalf("expected CORS header on /install.md")
	}

	// 3. Private LAN HTTP model gateway allowed; public internet plain HTTP rejected.
	if _, err := engine.ValidateEndpointURL("http://192.168.1.50:11434/v1"); err != nil {
		t.Fatalf("expected private LAN HTTP endpoint to be allowed, got: %v", err)
	}
	if _, err := engine.ValidateEndpointURL("http://api.public-example.com/v1"); err == nil {
		t.Fatalf("expected public HTTP endpoint to be rejected")
	}
}
