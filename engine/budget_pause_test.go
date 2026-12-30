package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestBudgetPauseDuringDirectRetry(t *testing.T) {
	app := directTestApp(t)
	app.Base = failedGateway(t)
	sendRequests(t, app, Request{Op: "direct"}, Request{Op: "mention", Text: "original question"})
	s := app.w().ActiveSession()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		io.WriteString(w, `{"choices":[{"message":{"content":"Reading","tool_calls":[{"id":"one","function":{"name":"workspace_list","arguments":"{}"}}]}}],"usage":{"total_tokens":5100}}`)
	}))
	defer srv.Close()
	app.Base = srv.URL
	sendRequests(t, app, Request{Op: "again"})
	if s.Calls != 2 || s.Tokens != 5100 || s.Messages[2].Mode != "budget" || !strings.Contains(s.Messages[2].Text, "Reading") || strings.Contains(s.Messages[2].Text, "手动重试") {
		t.Fatalf("unexpected paused message: %+v", s)
	}
	if app.handle(Request{Op: "again"}) == nil || s.Calls != 2 {
		t.Fatal("retry started despite an exhausted budget")
	}
	app.Base = ""
	sendRequests(t, app, Request{Op: "settings", MaxTokens: 0, MaxCalls: 8}, Request{Op: "again"})
	if s.Calls != 3 || s.Tokens != 5100 || s.Messages[3].Failed || !strings.Contains(s.Messages[3].Text, "original question") || app.handle(Request{Op: "again"}) == nil {
		t.Fatalf("unavailable or duplicated retry after a budget adjustment: %+v", s)
	}
}
