package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func providerApp(t *testing.T) *App {
	t.Helper()
	a := open(t.TempDir())
	t.Cleanup(func() { a.db.Close() })
	for _, name := range []string{"one", "two"} {
		a.Spaces = append(a.Spaces, &Workspace{Path: name, Roles: append([]Role(nil), defaultRoles...), MaxRounds: 3, MaxCalls: 8, MaxTokens: 5000})
	}
	return a
}

func providerCall(t *testing.T, app *App, q Request) {
	t.Helper()
	if err := app.handle(q); err != nil {
		t.Fatal(q.Op, err)
	}
}

func TestProviderCredentialsAndModelPreview(t *testing.T) {
	const secret = "private-first-key-412"
	const otherSecret = "private-other-key-526"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		expected := map[string]string{"/one/models": "Bearer " + secret, "/two/models": "Bearer " + otherSecret, "/fresh/models": ""}
		want, ok := expected[r.URL.Path]
		if !ok || r.Method != http.MethodGet || r.Header.Get("Authorization") != want {
			t.Errorf("unexpected models route or key at %s", r.URL.Path)
		}
		fmt.Fprint(w, `{"data":[{"id":"fresh-model"}]}`)
	}))
	defer srv.Close()
	a := providerApp(t)
	p := Provider{ID: "p", Name: "one", ModelKey: "gpt", DefaultModel: "version-1", Connected: true, APIBaseURL: srv.URL + "/one"}
	providerCall(t, a, Request{Op: "provider-save", Provider: p, Key: secret})
	p.Name = "changed"
	p.APIBaseURL += "/"
	providerCall(t, a, Request{Op: "provider-save", Provider: p})
	if len(a.w().Providers) != 1 || !a.w().Providers[0].HasAPIKey || a.w().Providers[0].Name != "changed" {
		t.Fatal("upsert failed")
	}
	providerCall(t, a, Request{Op: "switch", Path: "two"})
	providerCall(t, a, Request{Op: "provider-save", Provider: p})
	if a.w().Providers[0].HasAPIKey {
		t.Fatal("a new workspace borrowed another workspace's key")
	}
	p.APIBaseURL = srv.URL + "/two"
	providerCall(t, a, Request{Op: "provider-save", Provider: p, Key: otherSecret})
	if err := a.db.Close(); err != nil {
		t.Fatal(err)
	}
	a = open(a.home)
	defer a.db.Close()
	for _, path := range []string{"two", "one"} {
		providerCall(t, a, Request{Op: "switch", Path: path})
		providerCall(t, a, Request{Op: "provider-models", Provider: a.w().Providers[0]})
		if a.preview != `["fresh-model"]` {
			t.Fatalf("unexpected model list %q", a.preview)
		}
	}
	before, _ := json.Marshal(a.State)
	for _, id := range []string{"p", ""} {
		providerCall(t, a, Request{Op: "provider-models", Provider: Provider{ID: id, APIBaseURL: srv.URL + "/fresh"}})
	}
	after, _ := json.Marshal(a.State)
	if !bytes.Equal(before, after) {
		t.Fatal("preview changed routing or persistent state")
	}
	audit, err := os.ReadFile(filepath.Join(a.home, "audit.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	var payload []byte
	if err := a.db.QueryRow("SELECT payload FROM local WHERE id=1").Scan(&payload); err != nil {
		t.Fatal(err)
	}
	for _, data := range [][]byte{after, audit, payload} {
		if bytes.Contains(data, []byte(secret)) || bytes.Contains(data, []byte(otherSecret)) || bytes.Contains(data, []byte(`"apiKey"`)) {
			t.Fatal("credential leaked into public or unencrypted data")
		}
	}
	providerCall(t, a, Request{Op: "provider-save", Provider: p})
	if a.w().Providers[0].HasAPIKey {
		t.Fatal("key retained when URL changed")
	}
	providerCall(t, a, Request{Op: "provider-save", Provider: p, Key: secret})
	providerCall(t, a, Request{Op: "provider-remove", ID: "p"})
	if len(a.w().Providers) != 0 || len(a.w().providerKeys) != 0 {
		t.Fatal("provider and key must be removed together")
	}
}

func TestProviderRoutingAndTaskModel(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request struct{ Model string }
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Error(err)
		}
		models := map[string]string{"/named/chat/completions": "routed-gpt", "/exact/chat/completions": "gpt-4.1"}
		if models[r.URL.Path] != request.Model || request.Model == "" {
			t.Errorf("unexpected model or provider %s %s", request.Model, r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"choices":[{"message":{"content":"{\"files\":[{\"path\":\"example.txt\",\"content\":\"ok\"}]}"}}]}`)
	}))
	defer srv.Close()
	a := providerApp(t)
	w := a.w()
	w.Roles[1].Run, w.Roles[1].Write = true, true
	original := w.Roles[1]
	named := Provider{ID: "a", Name: "one", ModelKey: "gpt", APIBaseURL: srv.URL + "/named", DefaultModel: "routed-gpt", Connected: true}
	exact := Provider{ID: "b", Name: "two", ModelKey: "claude", IsCustom: true, APIBaseURL: srv.URL + "/exact", DefaultModel: "another", AvailableModels: []string{"gpt-4.1"}, Connected: true}
	providerCall(t, a, Request{Op: "provider-save", Provider: named})
	providerCall(t, a, Request{Op: "provider-save", Provider: exact})
	providerCall(t, a, Request{Op: "start", Text: "discussion", Seats: []int{1}})
	s := w.ActiveSession()
	providerCall(t, a, Request{Op: "step"})
	if s.Messages[1].Mode != "live" || s.Messages[1].Model != "gpt-4.1" {
		t.Fatal("explicit model ID must win over role name")
	}
	if err := a.handle(Request{Op: "mention", Role: 2, Text: "excluded"}); err == nil || s.Calls != 1 || len(s.Messages) != 2 {
		t.Fatal("an unseated role received this session's context")
	}
	s.Seats = []int{1, 2}
	providerCall(t, a, Request{Op: "mention", Role: 2, Text: "question"})
	if s.Messages[3].Mode != "demo" {
		t.Fatal("unmatched role was routed to a custom provider")
	}
	s.Seats = []int{1}
	exact.Connected = false
	providerCall(t, a, Request{Op: "provider-save", Provider: exact})
	providerCall(t, a, Request{Op: "step"})
	if s.Messages[4].Model != "routed-gpt" || s.Messages[4].Mode != "live" || w.Roles[1] != original {
		t.Fatal("preset default model missing or role mutated")
	}
	s.Approved = true
	w.Tasks = []Task{{ID: "t", Issue: s.ID, Name: original.Name, Dir: t.TempDir(), Status: "isolated"}}
	providerCall(t, a, Request{Op: "execute", ID: "t"})
	if w.Tasks[0].Model != "routed-gpt" || w.Tasks[0].Status != "written" {
		t.Fatal("task did not record its actual model")
	}
}

func TestGatewayAndProviderAddressBoundary(t *testing.T) {
	a := providerApp(t)
	const key = "private-marker"
	for _, raw := range []string{"http://example.org", "file:///test", "https://user:" + key + "@example.org", "https://example.org/?key=" + key, "https://example.org/#" + key, "https://", "http://localhost.example.net"} {
		for _, op := range []string{"gateway", "provider-save", "provider-models"} {
			err := a.handle(Request{Op: op, Base: raw, Key: key, Provider: Provider{ID: "one", Name: "test", DefaultModel: "id", APIBaseURL: raw}})
			if err == nil || strings.Contains(err.Error(), key) {
				t.Fatalf("invalid address accepted or exposed by %s", op)
			}
		}
	}
	providerCall(t, a, Request{Op: "gateway", Base: "https://example.org/v1", Key: key})
	providerCall(t, a, Request{Op: "gateway", Base: "https://example.org/v1/"})
	if !a.HasKey || a.key != key {
		t.Fatal("gateway forgot an unchanged key")
	}
	providerCall(t, a, Request{Op: "gateway", Base: "http://[::1]:3100"})
	if a.HasKey || a.key != "" {
		t.Fatal("gateway changed address but kept credentials")
	}
}
