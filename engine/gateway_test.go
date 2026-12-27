package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestMentionStreamsThroughGateway(t *testing.T) {
	type gatewayRequest struct {
		Model    string
		Stream   bool
		Messages []struct{ Role, Content string }
	}
	const instruction = "检查重试预算"
	const topic = "制定发布计划"
	const priorTopic = "已经结束的旧议题"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body gatewayRequest
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("decode gateway request: %v", err)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if r.Method != http.MethodPost || r.URL.Path != "/v1/chat/completions" || r.Header.Get("Authorization") != "Bearer local-test-key" || body.Model != "gpt-4.1" || !body.Stream {
			t.Errorf("unexpected gateway request: %s %s model=%q stream=%v", r.Method, r.URL.Path, body.Model, body.Stream)
		}
		var prompt struct{ Request, Context string }
		if len(body.Messages) != 2 || body.Messages[1].Role != "user" || json.Unmarshal([]byte(body.Messages[1].Content), &prompt) != nil || prompt.Request != instruction || !strings.Contains(prompt.Context, topic) {
			t.Errorf("unexpected prompt: %+v", prompt)
		}
		if strings.Contains(prompt.Context, priorTopic) {
			t.Error("gateway received context from a previous discussion")
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"private\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"预算\"}}]}\n\n")
		w.(http.Flusher).Flush()
		fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"通过\"}}],\"usage\":{\"total_tokens\":23}}\n\ndata: [DONE]\n\n")
	}))
	defer srv.Close()

	root := t.TempDir()
	app := open(filepath.Join(root, "data"))
	defer app.db.Close()
	var deltas []string
	app.send = func(delta string) { deltas = append(deltas, delta) }
	for _, req := range []Request{
		{Op: "create", Path: filepath.Join(root, "project"), Text: "测试工作区"},
		{Op: "gateway", Base: srv.URL + "/v1", Key: "local-test-key"},
		{Op: "start", Text: priorTopic},
		{Op: "start", Text: topic},
		{Op: "mention", Role: 1, Text: instruction},
	} {
		if err := app.handle(req); err != nil {
			t.Fatalf("%s: %v", req.Op, err)
		}
	}
	workspace := app.w()
	reply := workspace.ActiveSession().Messages[len(workspace.ActiveSession().Messages)-1]
	if reply.Failed || reply.Mode != "live" || reply.Who != "GPT" || reply.Text != "预算通过" {
		t.Fatalf("unexpected reply: %+v", reply)
	}
	if len(deltas) != 2 || deltas[0] != "预算" || deltas[1] != "通过" || workspace.ActiveSession().Calls != 1 || workspace.ActiveSession().Tokens != 23 {
		t.Fatalf("unexpected deltas=%q calls=%d tokens=%d", deltas, workspace.ActiveSession().Calls, workspace.ActiveSession().Tokens)
	}
}
