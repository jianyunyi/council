package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

func TestSandboxModelRoundTripAfterApproval(t *testing.T) {
	app := directTestApp(t)
	sendRequests(t, app, Request{Op: "start", Text: "Write a check", Seats: []int{0}})
	w := app.w()
	s := w.ActiveSession()
	s.Step, s.Decision = 4, "Use an isolated test"
	sendRequests(t, app, Request{Op: "approve"})
	old := containerReady
	containerReady = func() bool { return false }
	t.Cleanup(func() { containerReady = old })
	w.Roles[0].Run = true
	w.Tasks = []Task{
		{ID: "own", Issue: s.ID, Name: "DeepSeek", Status: "written", Test: "node check.mjs"},
		{ID: "wrong-role", Issue: s.ID, Name: "GPT", Status: "written"},
		{ID: "wrong-session", Issue: "other", Name: "DeepSeek", Status: "written"},
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request struct {
			Tools    []struct{ Function struct{ Name string } }
			Messages []struct{ Role, Content string }
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil || len(request.Tools) != 2 || request.Tools[0].Function.Name != "sandbox_status" {
			t.Errorf("unexpected gateway request: %+v (%v)", request, err)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if len(request.Messages) == 2 {
			io.WriteString(w, `{"choices":[{"message":{"tool_calls":[{"id":"status","function":{"name":"sandbox_status","arguments":"{}"}}]}}],"usage":{"total_tokens":11}}`)
			return
		}
		if len(request.Messages) != 4 || request.Messages[3].Role != "tool" {
			t.Errorf("unexpected tool continuation: %+v", request.Messages)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		var result struct {
			Available, Approved bool
			Network, Reason     string
			Tasks               []struct {
				ID string `json:"task_id"`
			}
		}
		if err := json.Unmarshal([]byte(request.Messages[3].Content), &result); err != nil || result.Available || !result.Approved || result.Network != "none" || !strings.Contains(result.Reason, "Docker Desktop") || len(result.Tasks) != 1 || result.Tasks[0].ID != "own" {
			t.Errorf("incorrect live tool result: %+v (%v)", result, err)
		}
		io.WriteString(w, `{"choices":[{"message":{"content":"Docker Desktop 未运行，测试未执行。","reasoning_content":"private reasoning"}}],"usage":{"total_tokens":13}}`)
	}))
	defer srv.Close()
	app.Base = srv.URL
	var stream strings.Builder
	app.send = func(part string) { stream.WriteString(part) }
	sendRequests(t, app, Request{Op: "mention", Text: "Check the sandbox"})
	last := s.Messages[len(s.Messages)-1]
	if s.Step != 4 || !s.Approved || s.Decision != "Use an isolated test" || s.Calls != 2 || s.Tokens != 24 || w.Tasks[0].Status != "written" || last.Failed || last.Stage != "对话" || last.Text != stream.String() || !strings.Contains(last.Text, "测试未执行") {
		t.Fatalf("unexpected conversation result: %+v", s)
	}
	if strings.Contains(stream.String(), "private reasoning") || w.Events[len(w.Events)-2].Action != "查询沙盒状态" {
		t.Fatal("private reasoning streamed or tool action missing from audit")
	}
}

func TestSandboxTestRequestsPreserveAuthorization(t *testing.T) {
	app := directTestApp(t)
	sendRequests(t, app, Request{Op: "start", Text: "Test permissions"})
	w := app.w()
	s := w.ActiveSession()
	w.Roles[0].Run = true
	w.Tasks = []Task{{ID: "current", Issue: s.ID, Name: "DeepSeek", Status: "written", Test: "node check.mjs"}, {ID: "other", Issue: "other", Name: "DeepSeek", Status: "written"}}
	request := sandboxCall{"sandbox_request_tests", json.RawMessage(`{"task_id":"current"}`)}
	reject := func(actor string, call sandboxCall, reason string) {
		t.Helper()
		if _, err := app.sandboxTool(actor, call); err == nil || !strings.Contains(err.Error(), reason) {
			t.Fatalf("%s %+v: expected %q, got %v", actor, call, reason, err)
		}
	}
	reject("unknown", request, "读取权限")
	reject("GPT", request, "分配给本角色")
	reject("DeepSeek", sandboxCall{request.Name, json.RawMessage(`{"task_id":"other"}`)}, "分配给本角色")
	reject("DeepSeek", request, "用户裁决")
	s.Approved, s.Direct = true, true
	reject("DeepSeek", request, "用户裁决")
	s.Direct, w.Roles[0].Run = false, false
	reject("DeepSeek", request, "运行权限")
	w.Roles[0].Run = true
	for _, args := range []string{"null", "[]", `{"task_id":5}`, `{"task_id":"current","command":"node different.mjs"}`, `{} {}`} {
		reject("DeepSeek", sandboxCall{request.Name, json.RawMessage(args)}, "参数无效")
	}
	reject("DeepSeek", sandboxCall{"sandbox_status", json.RawMessage(`{"task_id":""}`)}, "参数无效")
	reject("DeepSeek", sandboxCall{"shell", json.RawMessage(`{}`)}, "未授权")
	w.Tasks[0].Status = "isolated"
	reject("DeepSeek", request, "已写入")
	w.Tasks[0].Status = "written"
	w.Tasks[0].Test = ""
	reject("DeepSeek", request, "单行测试命令")
	w.Tasks[0].Test = "node ../outside.mjs"
	reject("DeepSeek", request, "工作树内")
	w.Tasks[0].Test = "node check.mjs"
	result, err := app.sandboxTool("DeepSeek", request)
	if err != nil || result["status"] != "awaiting_user" || w.Tasks[0].Status != "written" || w.Tasks[0].Output != "" || w.Events[len(w.Events)-1].Action != "模型请求隔离测试" {
		t.Fatalf("expected an audited request with no execution: %+v, %v, %+v", result, err, w.Tasks[0])
	}
	w.Tasks[0].Status, w.Tasks[0].Output = "tested", "verified test output"
	result, err = app.sandboxTool("DeepSeek", request)
	if err != nil || result["status"] != "tested" || result["output"] != "verified test output" {
		t.Fatalf("test result unavailable: %+v, %v", result, err)
	}
}

func TestSandboxBridgeAuthenticationAndRedaction(t *testing.T) {
	app := directTestApp(t)
	sendRequests(t, app, Request{Op: "start", Text: "Test bridge"})
	w := app.w()
	s := w.ActiveSession()
	s.Approved, w.Roles[0].Run = true, true
	const key = "secret-provider-key-3479"
	w.Tasks = []Task{{ID: "own", Issue: s.ID, Name: "DeepSeek", Status: "tested", Output: key}}
	bridge, closeBridge, err := app.sandboxBridge(w.Roles[0], key, &sync.Mutex{})
	if err != nil {
		t.Fatal(err)
	}
	defer closeBridge()
	const request = `{"name":"sandbox_request_tests","arguments":{"task_id":"own"}}`
	post := func(token, input string, status int) string {
		t.Helper()
		req, err := http.NewRequest(http.MethodPost, bridge.URL, strings.NewReader(input))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		body, err := io.ReadAll(res.Body)
		if err != nil || res.StatusCode != status {
			t.Fatalf("expected status %d, got %d: %v", status, res.StatusCode, err)
		}
		return string(body)
	}
	post("wrong", request, http.StatusUnauthorized)
	for _, input := range []string{request + " {}", `{"name":"sandbox_status","arguments":{},"command":"run"}`, strings.Repeat(" ", 8192) + request} {
		post(bridge.Token, input, http.StatusBadRequest)
	}
	if len(w.Events) != 1 {
		t.Fatal("rejected requests reached the tool")
	}
	if body := post(bridge.Token, request, http.StatusOK); strings.Contains(body, key) || !strings.Contains(body, "已阻止显示") {
		t.Fatalf("invalid credential protection: %s", body)
	}
}
