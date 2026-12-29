package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func directTestApp(t *testing.T) *App {
	t.Helper()
	app := open(t.TempDir())
	t.Cleanup(func() { app.db.Close() })
	app.Spaces = []*Workspace{{Roles: append([]Role(nil), defaultRoles...), MaxCalls: 8, MaxRetries: 1, MaxTokens: 5000, MaxRounds: 3}}
	return app
}

func sendRequests(t *testing.T, app *App, requests ...Request) {
	t.Helper()
	for _, q := range requests {
		if err := app.handle(q); err != nil {
			t.Fatalf("%s: %v", q.Op, err)
		}
	}
}

func TestDirectSessionReturnAndRestart(t *testing.T) {
	app := directTestApp(t)
	sendRequests(t, app, Request{Op: "direct"}, Request{Op: "direct"}, Request{Op: "council"})
	if app.w().ActiveSession() != nil || len(app.w().Sessions) != 1 {
		t.Fatal("opening the same empty chat twice duplicated it or returning created a council session")
	}
	sendRequests(t, app, Request{Op: "start", Text: "Council only", Seats: []int{0}})
	council := app.w().ActiveSessionID
	sendRequests(t, app, Request{Op: "direct"}, Request{Op: "mention", Text: "Private note"})
	direct := app.w().ActiveSessionID
	if direct == council || len(app.w().Sessions) != 2 {
		t.Fatal("private chat and single-seat deliberation must be separate")
	}
	sendRequests(t, app, Request{Op: "direct", Role: 1})
	if len(app.w().ActiveSession().Messages) != 0 {
		t.Fatal("private messages transferred across roles")
	}
	sendRequests(t, app, Request{Op: "direct"})
	if err := app.db.Close(); err != nil {
		t.Fatal(err)
	}
	restored := open(app.home)
	defer restored.db.Close()
	chat := restored.w().ActiveSession()
	if chat == nil || !chat.Direct || chat.ID != direct || len(chat.Seats) != 1 || chat.Seats[0] != 0 || chat.Calls != 1 || chat.Step != 0 || len(chat.Messages) != 2 || chat.Messages[1].Failed || chat.Messages[1].Who != "DeepSeek" {
		t.Fatalf("chat after restart: %+v", chat)
	}
	sendRequests(t, restored, Request{Op: "council"})
	if s := restored.w().ActiveSession(); s == nil || s.ID != council || len(s.Messages) != 1 || s.Calls != 0 {
		t.Fatalf("lost council session: %+v", s)
	}
}

func TestDirectRejectsOtherRolesAndTaskActions(t *testing.T) {
	app := directTestApp(t)
	sendRequests(t, app, Request{Op: "direct", Role: 1})
	chat := app.w().ActiveSession()
	for _, q := range []Request{
		{Op: "mention", Text: "wrong role"}, {Op: "step"}, {Op: "approve"}, {Op: "task", Text: "write"},
		{Op: "chat", Text: "bypass"}, {Op: "direct", Role: -1}, {Op: "direct", Role: 9},
	} {
		if app.handle(q) == nil {
			t.Errorf("private session allowed %s", q.Op)
		}
	}
	member := app.w().Roles[1]
	member.Read = false
	sendRequests(t, app, Request{Op: "roles", Role: 1, Member: member})
	if app.handle(Request{Op: "mention", Role: 1, Text: "revoked"}) == nil || len(chat.Messages) != 0 || chat.Calls != 0 {
		t.Fatal("revoked permission still allowed a message")
	}
	sendRequests(t, app, Request{Op: "council"})
	if app.handle(Request{Op: "direct", Role: 1}) == nil || app.handle(Request{Op: "session-switch", ID: chat.ID}) == nil || app.w().ActiveSession() != nil {
		t.Fatal("reopened a private session after permission was revoked")
	}
}

func TestDirectRetryAndBudget(t *testing.T) {
	app := directTestApp(t)
	app.Base = failedGateway(t)
	sendRequests(t, app, Request{Op: "direct"}, Request{Op: "mention", Text: "original question"})
	s := app.w().ActiveSession()
	data, err := json.Marshal(s.Messages[1])
	if err != nil || !strings.Contains(string(data), `"RetryRole":0`) || !s.Messages[1].Retryable {
		t.Fatalf("missing retry for seat zero: %s", data)
	}
	app.Base = ""
	sendRequests(t, app, Request{Op: "again"})
	if app.handle(Request{Op: "again"}) == nil || s.Calls != 2 || len(s.Messages) != 3 || !strings.Contains(s.Messages[2].Text, "original question") {
		t.Fatalf("unexpected retry history: %+v", s)
	}
	app.w().MaxCalls = 2
	if app.handle(Request{Op: "mention", Text: "over budget"}) == nil || len(s.Messages) != 3 || s.Calls != 2 {
		t.Fatal("private chat ignored request budget")
	}
}

func TestReplyScopeAndGatewayContext(t *testing.T) {
	app := directTestApp(t)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Messages []struct{ Content string } }
		var prompt struct{ Request, Context string }
		if json.NewDecoder(r.Body).Decode(&body) != nil || len(body.Messages) != 2 || json.Unmarshal([]byte(body.Messages[1].Content), &prompt) != nil {
			t.Error("invalid gateway payload")
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if strings.Contains(prompt.Context, "Council only") || (prompt.Request == "follow-up" && !strings.Contains(prompt.Context, "引用 DeepSeek「private answer」")) {
			t.Errorf("unexpected prompt: %+v", prompt)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, `data: {"choices":[{"delta":{"content":"private answer"}}],"usage":{"total_tokens":21}}`+"\n\ndata: [DONE]\n\n")
	}))
	defer srv.Close()
	app.Base = srv.URL
	sendRequests(t, app, Request{Op: "start", Text: "Council only"})
	at := app.w().ActiveSession().Messages[0].At
	sendRequests(t, app, Request{Op: "chat", Text: "reply", ReplyTo: at})
	if app.w().ActiveSession().Messages[1].ReplyTo != at || app.handle(Request{Op: "start", Text: "another", ReplyTo: at}) == nil {
		t.Fatal("invalid council reply or reference crossed session boundary")
	}
	sendRequests(t, app, Request{Op: "direct"})
	if app.handle(Request{Op: "mention", Text: "invalid", ReplyTo: at}) == nil || app.w().ActiveSession().Calls != 0 {
		t.Fatal("accepted a cross-session reference")
	}
	sendRequests(t, app, Request{Op: "mention", Text: "question"})
	chat := app.w().ActiveSession()
	reply := chat.Messages[1].At
	sendRequests(t, app, Request{Op: "mention", Text: "follow-up", ReplyTo: reply})
	if chat.Messages[2].Text != "follow-up" || chat.Messages[2].ReplyTo != reply || chat.Tokens != 42 {
		t.Fatalf("wrong reply or usage: %+v", chat)
	}
}
