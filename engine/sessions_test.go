package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

func TestSessionsPersistAndSwitchIsolatesState(t *testing.T) {
	home := t.TempDir()
	app := open(home)
	app.Spaces = []*Workspace{{Name: "workspace", Roles: append([]Role(nil), defaultRoles...), MaxRounds: 3, MaxCalls: 8, MaxTokens: 5000}}
	app.save("", "")
	firstWorkspace := app.w()
	if err := app.handle(Request{Op: "start", Text: "First issue"}); err != nil {
		t.Fatal(err)
	}
	first := firstWorkspace.ActiveSession()
	first.Calls, first.Tokens, first.Step = 3, 321, 2
	if err := app.handle(Request{Op: "note", Text: "first-only message"}); err != nil {
		t.Fatal(err)
	}
	firstID := first.ID
	firstWorkspace.Tasks = append(firstWorkspace.Tasks, Task{ID: "task-first", Issue: firstID, Title: "first task"})
	if err := app.handle(Request{Op: "start", Text: "Second issue"}); err != nil {
		t.Fatal(err)
	}
	second := firstWorkspace.ActiveSession()
	second.Calls, second.Tokens, second.Step = 1, 42, 1
	if err := app.handle(Request{Op: "note", Text: "second-only message"}); err != nil {
		t.Fatal(err)
	}
	secondID := second.ID
	firstWorkspace.Tasks = append(firstWorkspace.Tasks, Task{ID: "task-second", Issue: secondID, Title: "second task"})
	app.save("snapshot", "")

	if err := app.handle(Request{Op: "session-switch", ID: firstID}); err != nil {
		t.Fatal(err)
	}
	if got := app.w().ActiveSession(); got.ID != firstID || got.Topic != "First issue" || got.Calls != 3 || got.Tokens != 321 || got.Step != 2 || len(got.Messages) != 2 || got.Messages[1].Text != "first-only message" {
		t.Fatalf("first session changed: %+v", got)
	}
	if taskIndex(app.w(), "task-second") != -1 || taskIndex(app.w(), "task-first") < 0 {
		t.Fatal("task lookup crossed session boundary")
	}
	if err := app.handle(Request{Op: "session-switch", ID: secondID}); err != nil {
		t.Fatal(err)
	}
	if got := app.w().ActiveSession(); got.Topic != "Second issue" || got.Calls != 1 || got.Tokens != 42 || got.Step != 1 || len(got.Messages) != 2 || got.Messages[1].Text != "second-only message" {
		t.Fatalf("second session changed: %+v", got)
	}
	if len(app.w().Events) < 4 {
		t.Fatalf("expected workspace audit chain to retain events: %+v", app.w().Events)
	}
	for _, event := range app.w().Events {
		if event.Issue != firstID && event.Issue != secondID {
			t.Fatalf("unexpected event session id %q", event.Issue)
		}
	}
	previous := ""
	for _, event := range app.w().Events {
		if event.Prev != previous {
			t.Fatalf("audit chain split at event %+v, want prev %q", event, previous)
		}
		withoutHash := event
		withoutHash.Hash = ""
		encoded, err := json.Marshal(withoutHash)
		if err != nil || event.Hash != hash(string(encoded)) {
			t.Fatalf("audit hash invalid at event %+v, marshal error %v", event, err)
		}
		previous = event.Hash
	}
	if err := app.db.Close(); err != nil {
		t.Fatal(err)
	}

	reloaded := open(home)
	defer reloaded.db.Close()
	if got := reloaded.w().ActiveSession(); got == nil || got.ID != secondID || got.Topic != "Second issue" || got.Calls != 1 || got.Tokens != 42 || len(got.Messages) != 2 {
		t.Fatalf("persisted active session was not restored: %+v", got)
	}
	if len(reloaded.w().Sessions) != 2 || len(reloaded.w().Tasks) != 2 || len(reloaded.w().Events) != len(firstWorkspace.Events) {
		t.Fatalf("workspace data missing after reload: sessions=%d tasks=%d events=%d", len(reloaded.w().Sessions), len(reloaded.w().Tasks), len(reloaded.w().Events))
	}
}

func TestLegacyWorkspaceSessionMigrationIsIdempotent(t *testing.T) {
	legacy := []byte(`{"Name":"legacy","Issue":"current","Topic":"current topic","Decision":"current decision","Seats":[1,2],"Step":3,"Round":2,"Calls":7,"Tokens":777,"Approved":true,"Messages":[{"Who":"我","Stage":"议题","Text":"historical topic","At":"2026-01-01T00:00:00Z","Issue":"history"},{"Who":"GPT","Stage":"提案","Text":"historical answer","At":"2026-01-01T00:01:00Z","Issue":"history"},{"Who":"我","Stage":"议题","Text":"current topic","At":"2026-01-02T00:00:00Z","Issue":"current"}],"Tasks":[{"ID":"task-only","Issue":"task-issue","Title":"task-only topic"}],"Events":[{"Issue":"history","Action":"old event"}]}`)
	var migrated Workspace
	if err := json.Unmarshal(legacy, &migrated); err != nil {
		t.Fatal(err)
	}
	if len(migrated.Sessions) != 3 || migrated.ActiveSessionID != "current" {
		t.Fatalf("unexpected migrated sessions: %+v", migrated)
	}
	find := func(id string) *Session {
		for i := range migrated.Sessions {
			if migrated.Sessions[i].ID == id {
				return &migrated.Sessions[i]
			}
		}
		return nil
	}
	current := find("current")
	history := find("history")
	taskOnly := find("task-issue")
	if current == nil || current.Topic != "current topic" || current.Decision != "current decision" || current.Calls != 7 || current.Tokens != 777 || current.Step != 3 || current.Round != 2 || !current.Approved || !current.UsageKnown {
		t.Fatalf("current session state was not preserved: %+v", current)
	}
	if history == nil || history.Topic != "historical topic" || history.UsageKnown || len(history.Messages) != 2 || history.Messages[1].Mode != "" {
		t.Fatalf("historical session migration failed: %+v", history)
	}
	if taskOnly == nil || taskOnly.Topic != "task-only topic" || taskOnly.UsageKnown {
		t.Fatalf("task-only session migration failed: %+v", taskOnly)
	}
	encoded, err := json.Marshal(migrated)
	if err != nil {
		t.Fatal(err)
	}
	var repeated Workspace
	if err = json.Unmarshal(encoded, &repeated); err != nil {
		t.Fatal(err)
	}
	if !reflectSessionsEqual(migrated.Sessions, repeated.Sessions) || repeated.ActiveSessionID != migrated.ActiveSessionID || len(repeated.Events) != 1 {
		t.Fatalf("migration changed on repeated load: first=%+v second=%+v", migrated, repeated)
	}
}

func failedGateway(t *testing.T) string {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	t.Cleanup(srv.Close)
	return srv.URL
}

func TestRetryPreservesRequestAndProvenanceAcrossRestart(t *testing.T) {
	gateway := failedGateway(t)
	home := t.TempDir()
	app := open(home)
	w := &Workspace{Roles: append([]Role(nil), defaultRoles...), MaxRounds: 3, MaxCalls: 8, MaxRetries: 1, MaxTokens: 5000}
	app.Spaces = []*Workspace{w}
	for _, q := range []Request{
		{Op: "start", Text: "original"},
		{Op: "gateway", Base: gateway},
		{Op: "mention", Role: 1, Text: "review the budget"},
		{Op: "gateway"},
		{Op: "again", Role: 1},
		{Op: "gateway", Base: gateway},
	} {
		if err := app.handle(q); err != nil {
			t.Fatal(q.Op, err)
		}
	}
	if err := app.db.Close(); err != nil {
		t.Fatal(err)
	}
	reopened := open(home)
	defer reopened.db.Close()
	s := reopened.w().ActiveSession()
	if s.Step != 0 || s.Calls != 2 || len(s.Messages) != 4 {
		t.Fatalf("unexpected session progress %+v", s)
	}
	failure, answer := s.Messages[2], s.Messages[3]
	if !failure.Failed || failure.Mode != "error" || failure.Retryable || answer.Failed || answer.Mode != "demo" || !strings.Contains(answer.Text, "review the budget") {
		t.Fatalf("lost request or provenance: %+v", s.Messages)
	}
}

func TestAutomaticRetryOnlyOnceAndFinalDecision(t *testing.T) {
	gateway := failedGateway(t)
	app := open(t.TempDir())
	defer app.db.Close()
	w := &Workspace{Roles: append([]Role(nil), defaultRoles...), MaxRounds: 3, MaxCalls: 8, MaxRetries: 1, MaxTokens: 5000}
	app.Spaces = []*Workspace{w}
	call := func(q Request) {
		t.Helper()
		if err := app.handle(q); err != nil {
			t.Fatal(q.Op, err)
		}
	}
	call(Request{Op: "start", Text: "release"})
	s := w.ActiveSession()
	app.Base = gateway
	call(Request{Op: "step"})
	if s.Step != 1 || !s.Messages[1].Retryable || !s.Messages[1].Failed {
		t.Fatalf("seat was not recorded: %+v", s)
	}
	call(Request{Op: "again", Role: 0})
	if s.Messages[2].Retryable || app.handle(Request{Op: "again", Role: 0}) == nil || s.Calls != 2 || s.Step != 1 {
		t.Fatalf("allowed a second retry: %+v", s)
	}
	app.Base = ""
	call(Request{Op: "step"})
	call(Request{Op: "step"})
	call(Request{Op: "mention", Role: 1, Text: "manual question"})
	app.Base = gateway
	call(Request{Op: "step"})
	if s.Step != 4 || s.Decision != "" || app.handle(Request{Op: "approve"}) == nil {
		t.Fatalf("manual reply became the decision: %+v", s)
	}
	app.Base = ""
	call(Request{Op: "again", Role: 3})
	call(Request{Op: "approve"})
	if !s.Approved || s.Decision == "" || s.Decision != s.Messages[len(s.Messages)-1].Text || s.Step != 4 {
		t.Fatalf("retry did not produce an approvable decision: %+v", s)
	}
}

func reflectSessionsEqual(a, b []Session) bool {
	left, _ := json.Marshal(a)
	right, _ := json.Marshal(b)
	return string(left) == string(right)
}

func TestLegacyBootstrapIssueDoesNotCreateVisibleSession(t *testing.T) {
	var workspace Workspace
	if err := json.Unmarshal([]byte(`{"Issue":"bootstrap","Events":[{"Issue":"bootstrap","Action":"创建工作区"},{"Issue":"bootstrap","Action":"角色授权"}]}`), &workspace); err != nil {
		t.Fatal(err)
	}
	if len(workspace.Sessions) != 0 || workspace.ActiveSessionID != "" {
		t.Fatalf("empty bootstrap issue became visible: %+v", workspace)
	}
}

func TestRetryRechecksWorkspacePermissionsAndBudgetAfterSwitch(t *testing.T) {
	gateway := failedGateway(t)
	for _, guard := range []string{"read", "calls", "tokens", "rounds"} {
		t.Run(guard, func(t *testing.T) {
			app := open(t.TempDir())
			defer app.db.Close()
			w := &Workspace{Roles: append([]Role(nil), defaultRoles...), MaxRounds: 3, MaxCalls: 8, MaxRetries: 1, MaxTokens: 5000}
			app.Spaces = []*Workspace{w}
			app.Base = gateway
			for _, q := range []Request{{Op: "start", Text: "first"}, {Op: "step"}, {Op: "start", Text: "second"}} {
				if err := app.handle(q); err != nil {
					t.Fatal(err)
				}
			}
			first := &w.Sessions[0]
			if !first.Messages[1].Failed {
				t.Fatal("test gateway should have failed")
			}
			switch guard {
			case "read":
				w.Roles[0].Read = false
			case "calls":
				w.MaxCalls = 1
			case "tokens":
				first.Tokens = w.MaxTokens
			case "rounds":
				first.Round = w.MaxRounds + 1
			}
			app.Base = ""
			if err := app.handle(Request{Op: "session-switch", ID: first.ID}); err != nil {
				t.Fatal(err)
			}
			if app.handle(Request{Op: "again", Role: 0}) == nil || first.Calls != 1 || !first.Messages[1].Failed {
				t.Fatalf("retry bypassed %s check, calls=%d", guard, first.Calls)
			}
		})
	}
}

func TestExecuteHonorsSessionBudgetAcrossRestart(t *testing.T) {
	home := t.TempDir()
	app := open(home)
	defer app.db.Close()
	w := &Workspace{Roles: append([]Role(nil), defaultRoles...), MaxRounds: 3, MaxCalls: 1, MaxTokens: 5000}
	app.Spaces = []*Workspace{w}
	w.Roles[0].Run, w.Roles[0].Write = true, true
	if err := app.handle(Request{Op: "start", Text: "first"}); err != nil {
		t.Fatal(err)
	}
	s := w.ActiveSession()
	s.Approved = true
	w.Tasks = []Task{{ID: "task", Issue: s.ID, Name: w.Roles[0].Name, Dir: t.TempDir(), Status: "isolated"}}
	execute := Request{Op: "execute", ID: "task"}
	s.Tokens = w.MaxTokens
	if app.handle(execute) == nil || s.Calls != 0 || w.Tasks[0].Status != "isolated" {
		t.Fatal("exhausted token budget did not stop execution")
	}
	s.Tokens = 0
	app.Base = failedGateway(t)
	if app.handle(execute) == nil || s.Calls != 1 || w.Tasks[0].Status != "isolated" {
		t.Fatal("a failed generation should consume one request")
	}
	if err := app.db.Close(); err != nil {
		t.Fatal(err)
	}
	reopened := open(home)
	defer reopened.db.Close()
	reopened.Base = ""
	if reopened.handle(execute) == nil || reopened.w().ActiveSession().Calls != 1 || reopened.w().Tasks[0].Status != "isolated" {
		t.Fatal("restarting the app reset a task's request budget")
	}
}

func TestExecuteRechecksPermissionsAfterSessionSwitch(t *testing.T) {
	app := open(t.TempDir())
	defer app.db.Close()
	w := &Workspace{Roles: append([]Role(nil), defaultRoles...), MaxRounds: 3, MaxCalls: 8, MaxTokens: 5000}
	app.Spaces = []*Workspace{w}
	w.Roles[0].Run, w.Roles[0].Write = true, true
	if err := app.handle(Request{Op: "start", Text: "first"}); err != nil {
		t.Fatal(err)
	}
	first := w.ActiveSessionID
	w.ActiveSession().Approved = true
	w.Tasks = []Task{{ID: "task", Issue: first, Name: w.Roles[0].Name, Dir: t.TempDir(), Status: "isolated"}}
	if err := app.handle(Request{Op: "start", Text: "second"}); err != nil {
		t.Fatal(err)
	}
	if app.handle(Request{Op: "execute", ID: "task"}) == nil {
		t.Fatal("executed a task from a different session")
	}
	second := w.ActiveSessionID
	member := w.Roles[0]
	for _, revoked := range []string{"write", "read", "run"} {
		member.Read, member.Write, member.Run = revoked != "read", revoked != "write", revoked != "run"
		for _, q := range []Request{{Op: "session-switch", ID: second}, {Op: "roles", Role: 0, Member: member}, {Op: "session-switch", ID: first}} {
			if err := app.handle(q); err != nil {
				t.Fatal(err)
			}
		}
		if app.handle(Request{Op: "execute", ID: "task"}) == nil || w.Tasks[0].Status != "isolated" || w.ActiveSession().Tokens != 0 || w.ActiveSession().Calls != 0 {
			t.Fatalf("task executed after losing %s permission", revoked)
		}
	}
}

func TestNewWorkspacePreservesGatewayFailureWithOneManualRetry(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusServiceUnavailable)
		json.NewEncoder(w).Encode(map[string]any{"error": map[string]string{"code": "busy", "detail": "Capacity exhausted test-secret"}})
	}))
	defer srv.Close()
	app := open(t.TempDir())
	defer app.db.Close()
	for _, q := range []Request{
		{Op: "create", Path: t.TempDir(), Text: "workspace"},
		{Op: "gateway", Base: srv.URL, Key: "test-secret"},
		{Op: "start", Text: "release"},
		{Op: "step"},
	} {
		if err := app.handle(q); err != nil {
			t.Fatal(q.Op, err)
		}
	}
	s := app.w().ActiveSession()
	first := s.Messages[len(s.Messages)-1]
	if calls.Load() != 1 || !first.Retryable || first.MaxRetries != 1 {
		t.Fatalf("expected one manual retry after one request, got %d requests and %+v", calls.Load(), first)
	}
	if err := app.handle(Request{Op: "again", Role: 0}); err != nil {
		t.Fatal(err)
	}
	last := s.Messages[len(s.Messages)-1]
	if last.Retryable || app.handle(Request{Op: "again", Role: 0}) == nil || calls.Load() != 2 {
		t.Fatalf("allowed extra requests after retry: %d", calls.Load())
	}
	for _, m := range []Message{first, last} {
		if !strings.Contains(m.Error, "HTTP 503：busy · Capacity exhausted") || !strings.Contains(m.Text, m.Error) || strings.Contains(m.Text, "test-secret") {
			t.Fatalf("expected sanitized upstream detail: %+v", m)
		}
	}
}

func TestConfigurableMaxRetriesAndUpstreamErrorReason(t *testing.T) {
	srv := failedGateway(t)
	app := open(t.TempDir())
	defer app.db.Close()
	w := &Workspace{
		Roles:      append([]Role(nil), defaultRoles...),
		MaxRounds:  3,
		MaxCalls:   8,
		MaxTokens:  5000,
		MaxRetries: 2,
		AutoRetry:  false,
	}
	app.Spaces = []*Workspace{w}
	if err := app.handle(Request{Op: "start", Text: "check retries"}); err != nil {
		t.Fatal(err)
	}
	app.Base = srv
	if err := app.handle(Request{Op: "step"}); err != nil {
		t.Fatal(err)
	}
	s := w.ActiveSession()
	first := s.Messages[len(s.Messages)-1]
	if !first.Failed || !first.Retryable || first.Attempts != 1 || first.MaxRetries != 2 || !strings.Contains(first.Error, "HTTP 503") {
		t.Fatalf("expected error reason and retry metadata, got: %+v", first)
	}
	// 1st manual retry (attempt 2 of max 2 retries -> still retryable)
	if err := app.handle(Request{Op: "again", Role: 0}); err != nil {
		t.Fatal(err)
	}
	second := s.Messages[len(s.Messages)-1]
	if !second.Failed || !second.Retryable || second.Attempts != 2 || !strings.Contains(second.Text, "HTTP 503") {
		t.Fatalf("expected second attempt to remain retryable with reason, got: %+v", second)
	}
	// 2nd manual retry (attempt 3 -> exhausted 2/2 retries)
	if err := app.handle(Request{Op: "again", Role: 0}); err != nil {
		t.Fatal(err)
	}
	third := s.Messages[len(s.Messages)-1]
	if !third.Failed || third.Retryable || third.Attempts != 3 || !strings.Contains(third.Text, "最大重试次数（2/2）") {
		t.Fatalf("expected third attempt to exhaust max retries, got: %+v", third)
	}
	if err := app.handle(Request{Op: "again", Role: 0}); err == nil {
		t.Fatal("expected retry beyond MaxRetries to be rejected")
	}
}

func TestZeroBudgetMeansUnlimited(t *testing.T) {
	app := open(t.TempDir())
	defer app.db.Close()
	w := &Workspace{
		Roles:      append([]Role(nil), defaultRoles...),
		MaxRounds:  3,
		MaxCalls:   8,
		MaxTokens:  5000,
		MaxRetries: 1,
	}
	app.Spaces = []*Workspace{w}
	if err := app.handle(Request{Op: "settings", MaxCalls: 0, MaxTokens: 0, MaxRounds: 0, Text: w.Exclude}); err != nil {
		t.Fatalf("expected 0 budget settings to succeed: %v", err)
	}
	if err := app.handle(Request{Op: "settings", MaxCalls: 1, MaxTokens: 64, MaxRounds: 1}); err == nil {
		t.Fatal("expected positive token budget < 128 to be rejected")
	}
	if err := app.handle(Request{Op: "start", Text: "unlimited budget"}); err != nil {
		t.Fatal(err)
	}
	s := w.ActiveSession()
	s.Calls = 100
	s.Tokens = 999999
	s.Round = 20
	if err := app.handle(Request{Op: "step"}); err != nil {
		t.Fatalf("expected unlimited budget to allow stepping: %v", err)
	}
	if len(s.Messages) < 2 || s.Messages[len(s.Messages)-1].Failed {
		t.Fatalf("unexpected failed message under unlimited budget: %+v", s.Messages)
	}
	s.Approved = true
	w.Roles[0].Write, w.Roles[0].Run = true, true
	w.Tasks = []Task{{ID: "t0", Issue: s.ID, Name: w.Roles[0].Name, Dir: t.TempDir(), Status: "isolated"}}
	if err := app.handle(Request{Op: "execute", ID: "t0"}); err != nil {
		t.Fatalf("expected unlimited budget to allow task execution: %v", err)
	}
}

func TestSequentialRelayAndToolTracePersistence(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Model    string
			Messages []json.RawMessage
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		// Round 1 for DeepSeek: request workspace_list tool, then finish with answer
		if body.Model == "deepseek-chat" && len(body.Messages) == 2 {
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, `{"choices":[{"message":{"tool_calls":[{"id":"tc-list","function":{"name":"workspace_list","arguments":"{}"}}]},"finish_reason":"tool_calls"}],"usage":{"total_tokens":12}}`)
			return
		}
		if body.Model == "deepseek-chat" {
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, `{"choices":[{"message":{"content":"DeepSeek 先排查了目录结构"},"finish_reason":"stop"}],"usage":{"total_tokens":18}}`)
			return
		}
		// GPT (relay #2) must see DeepSeek's response in Context without duplicating the user's request text
		var userMsg struct{ Role, Content string }
		var prompt struct{ Workspace, Context, Request string }
		if err := json.Unmarshal(body.Messages[1], &userMsg); err != nil || json.Unmarshal([]byte(userMsg.Content), &prompt) != nil {
			t.Fatal(err)
		}
		if !strings.Contains(prompt.Context, "DeepSeek 先排查了目录结构") || prompt.Request != "请补充并发方案" || strings.Contains(prompt.Context, "请补充并发方案") {
			t.Fatalf("expected deduplicated sequential relay context with DeepSeek reply and no duplicate user prompt, got: %+v", prompt)
		}
		if !strings.Contains(prompt.Workspace, "文件索引已由前序上下文提供") {
			t.Fatalf("expected second AI in session to receive brief workspace summary, got: %q", prompt.Workspace)
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"choices":[{"message":{"content":"GPT 基于 DeepSeek 的结论补充锁优化"},"finish_reason":"stop"}],"usage":{"total_tokens":20}}`)
	}))
	defer srv.Close()

	repo := t.TempDir()
	if err := os.WriteFile(filepath.Join(repo, "README.md"), []byte("council test"), 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := run("git", "-C", repo, "init"); err != nil {
		t.Fatal(err)
	}
	app := open(t.TempDir())
	defer app.db.Close()
	var liveTools []ToolTrace
	app.send = func(string) {}
	app.sendTool = func(tc ToolTrace) { liveTools = append(liveTools, tc) }
	if err := app.handle(Request{Op: "create", Path: repo, Text: "relay-test"}); err != nil {
		t.Fatal(err)
	}
	if err := app.handle(Request{Op: "gateway", Base: srv.URL + "/v1", Key: "local-test-key"}); err != nil {
		t.Fatal(err)
	}
	if err := app.handle(Request{Op: "start", Text: "初始议题"}); err != nil {
		t.Fatal(err)
	}
	if err := app.handle(Request{Op: "chat", Text: "请补充并发方案"}); err != nil {
		t.Fatal(err)
	}
	if err := app.handle(Request{Op: "relay", Role: 0, Text: "请补充并发方案"}); err != nil {
		t.Fatal(err)
	}
	if err := app.handle(Request{Op: "relay", Role: 1, Text: "请补充并发方案"}); err != nil {
		t.Fatal(err)
	}
	s := app.w().ActiveSession()
	if len(s.Messages) != 4 {
		t.Fatalf("expected 1 topic + 1 chat + 2 sequential relay messages without duplicating user prompt, got %d: %+v", len(s.Messages), s.Messages)
	}
	if len(liveTools) < 2 || liveTools[0].Name != "workspace_list" || liveTools[0].Status != "running" || liveTools[len(liveTools)-1].Status != "done" {
		t.Fatalf("unexpected live tool events: %+v", liveTools)
	}
	if len(s.Messages[2].ToolCalls) != 1 || s.Messages[2].ToolCalls[0].Name != "workspace_list" || s.Messages[2].ToolCalls[0].Status != "done" {
		t.Fatalf("expected persisted ToolCalls on message, got: %+v", s.Messages[2].ToolCalls)
	}
	if !strings.Contains(s.Messages[3].Text, "GPT 基于 DeepSeek") {
		t.Fatalf("unexpected GPT relay output: %+v", s.Messages[3])
	}
}

func TestContextModesSummaryLastOnlyAndFull(t *testing.T) {
	app := open(t.TempDir())
	defer app.db.Close()
	w := &Workspace{Roles: append([]Role(nil), defaultRoles...), MaxRounds: 3, MaxCalls: 8, MaxTokens: 5000}
	app.Spaces = []*Workspace{w}
	if err := app.handle(Request{Op: "settings", MaxCalls: 8, MaxTokens: 5000, MaxRounds: 3, ContextMode: "bad-mode"}); err == nil {
		t.Fatal("expected invalid ContextMode to be rejected")
	}
	longA1 := "结论：使用分片锁。\n" + strings.Repeat("详细推演内容非常冗长。", 60)
	longA2 := "结论：GPT 建议补齐降级路径。"
	s := Session{
		ID: "s1", Topic: "并发设计议题", Round: 1, UsageKnown: true,
		Messages: []Message{
			{Who: "我", Stage: "议题", Text: "并发设计议题", At: "t1", Issue: "s1"},
			{Who: "DeepSeek", Stage: "提案", Text: longA1, At: "t2", Issue: "s1"},
			{Who: "GPT", Stage: "质询", Text: longA2, At: "t3", Issue: "s1"},
			{Who: "我", Stage: "补充意见", Text: "新的追问", At: "t4", Issue: "s1"},
		},
	}
	w.Sessions = []Session{s}
	w.ActiveSessionID = "s1"

	// 1. Default/summary: compresses earlier AI (DeepSeek) with [摘要], keeps last AI (GPT), deduplicates "新的追问"
	if err := app.handle(Request{Op: "settings", MaxCalls: 8, MaxTokens: 5000, MaxRounds: 3, ContextMode: "summary"}); err != nil {
		t.Fatal(err)
	}
	summaryCtx := contextOfForRequest(w, "新的追问")
	if !strings.Contains(summaryCtx, "并发设计议题") || !strings.Contains(summaryCtx, "…[摘要]") || !strings.Contains(summaryCtx, longA2) || strings.Contains(summaryCtx, "新的追问") {
		t.Fatalf("unexpected summary context: %q", summaryCtx)
	}

	// 2. last_only: keeps topic and last AI only, omits earlier DeepSeek message
	if err := app.handle(Request{Op: "settings", MaxCalls: 8, MaxTokens: 5000, MaxRounds: 3, ContextMode: "last_only"}); err != nil {
		t.Fatal(err)
	}
	lastCtx := contextOfForRequest(w, "新的追问")
	if !strings.Contains(lastCtx, "并发设计议题") || strings.Contains(lastCtx, "分片锁") || !strings.Contains(lastCtx, longA2) || strings.Contains(lastCtx, "新的追问") {
		t.Fatalf("unexpected last_only context: %q", lastCtx)
	}

	// 3. full: keeps full earlier AI text, still deduplicates current request
	if err := app.handle(Request{Op: "settings", MaxCalls: 8, MaxTokens: 5000, MaxRounds: 3, ContextMode: "full"}); err != nil {
		t.Fatal(err)
	}
	fullCtx := contextOfForRequest(w, "新的追问")
	if !strings.Contains(fullCtx, longA1) || !strings.Contains(fullCtx, longA2) || strings.Contains(fullCtx, "新的追问") {
		t.Fatalf("unexpected full context: %q", fullCtx)
	}
}
