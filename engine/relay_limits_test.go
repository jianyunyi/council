package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestRelayRoundAndDecision(t *testing.T) {
	a := directTestApp(t)
	w := a.w()
	w.MaxRounds = 2
	w.MaxCalls = 0
	w.MaxTokens = 0
	sendRequests(t, a, Request{Op: "start", Text: "topic"}, Request{Op: "step"}, Request{Op: "mention", Role: 1, Text: "question"})
	s := w.ActiveSession()
	if s.Round != 1 || s.Step != 1 {
		t.Fatal("manual mention advanced meeting")
	}
	sendRequests(t, a, Request{Op: "chat", Text: "follow up"}, Request{Op: "relay", Text: "follow up"}, Request{Op: "relay", Role: 1, Text: "follow up"})
	if s.Round != 2 || s.Step != 1 {
		t.Fatalf("two replies should share round 2 and keep step 1, got round %d step %d", s.Round, s.Step)
	}
	if a.handle(Request{Op: "chat", Text: "too many"}) == nil || s.Calls != 4 || s.Round != 2 {
		t.Fatal("extra relay group permitted")
	}
	for range 3 {
		sendRequests(t, a, Request{Op: "step"})
	}
	decision := s.Decision
	w.MaxRounds = 0
	sendRequests(t, a, Request{Op: "chat", Text: "another"}, Request{Op: "relay", Text: "another"}, Request{Op: "approve"})
	if decision == "" || s.Decision != decision || !s.Approved || s.Step != 4 || s.Round != 3 {
		t.Fatalf("relay changed the decision: %+v", s)
	}
}

func TestRetryLimitsAndActualCalls(t *testing.T) {
	for _, tc := range []struct {
		name                   string
		retries, cap, requests int
		auto                   bool
	}{{"disabled", 0, 8, 1, false}, {"auto", 1, 8, 2, true}, {"request cap", 3, 1, 1, true}} {
		t.Run(tc.name, func(t *testing.T) {
			var count atomic.Int32
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { count.Add(1); w.WriteHeader(503) }))
			defer srv.Close()
			a := directTestApp(t)
			a.Base = srv.URL
			sendRequests(t, a, Request{Op: "settings", MaxRetries: &tc.retries, AutoRetry: &tc.auto, MaxCalls: tc.cap}, Request{Op: "start", Text: "topic"}, Request{Op: "step"})
			s := a.w().ActiveSession()
			m := s.Messages[1]
			if !m.Failed || int(count.Load()) != tc.requests || s.Calls != tc.requests || m.Attempts != tc.requests || m.Retryable || a.handle(Request{Op: "again"}) == nil {
				t.Fatalf("HTTP=%d calls=%d attempts=%d retryable=%v", count.Load(), s.Calls, m.Attempts, m.Retryable)
			}
		})
	}
}

func TestRelayRetryUsesFollowup(t *testing.T) {
	a := directTestApp(t)
	a.w().MaxRetries = 1
	a.Base = failedGateway(t)
	sendRequests(t, a, Request{Op: "start", Text: "topic"}, Request{Op: "chat", Text: "actual question"}, Request{Op: "relay", Text: "actual question"})
	a.Base = ""
	sendRequests(t, a, Request{Op: "again"})
	s := a.w().ActiveSession()
	if !strings.Contains(s.Messages[3].Text, "actual question") || s.Round != 2 || s.Step != 0 {
		t.Fatalf("lost follow-up: %+v", s.Messages[3])
	}
}

func TestRejectedSettingsAreAtomic(t *testing.T) {
	a := directTestApp(t)
	w := a.w()
	before := *w
	if a.handle(Request{Op: "settings", MaxCalls: 12, MaxRounds: 6, ContextMode: "unknown"}) == nil || w.MaxCalls != before.MaxCalls || w.MaxRounds != before.MaxRounds || w.MaxTokens != before.MaxTokens {
		t.Fatal("invalid settings partially applied")
	}
}
