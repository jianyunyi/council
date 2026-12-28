package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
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
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil || len(request.Tools) != 11 || request.Tools[0].Function.Name != "sandbox_status" {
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

func TestWorkspaceReadSearchListWithoutDocker(t *testing.T) {
	app := directTestApp(t)
	w := app.w()
	w.Path = t.TempDir()
	w.Exclude = ".env,.env.*,**/*secret*"
	if err := os.WriteFile(filepath.Join(w.Path, "README.md"), []byte("# Council Project\nLine two optimization\nLine three\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(w.Path, "src"), 0750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(w.Path, "src", "main.go"), []byte("package main\nfunc OptimizeTarget() {}\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(w.Path, ".env"), []byte("SECRET_KEY=should-not-leak\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(w.Path, "my-secret.txt"), []byte("top-secret\n"), 0600); err != nil {
		t.Fatal(err)
	}
	old := containerReady
	containerReady = func() bool { return false }
	t.Cleanup(func() { containerReady = old })

	sendRequests(t, app, Request{Op: "start", Text: "Analyze this project", Seats: []int{0}})

	listed, err := app.sandboxTool("DeepSeek", sandboxCall{"workspace_list", json.RawMessage(`{}`)})
	if err != nil {
		t.Fatal(err)
	}
	files := listed["files"].([]string)
	joined := strings.Join(files, ",")
	if !strings.Contains(joined, "README.md") || !strings.Contains(joined, "src/main.go") || strings.Contains(joined, ".env") || strings.Contains(joined, "secret") {
		t.Fatalf("unexpected workspace_list result: %v", files)
	}

	readRes, err := app.sandboxTool("DeepSeek", sandboxCall{"workspace_read", json.RawMessage(`{"path":"README.md","start_line":2,"end_line":3}`)})
	if err != nil || !strings.Contains(readRes["content"].(string), "Line two optimization") {
		t.Fatalf("unexpected workspace_read result: %+v (%v)", readRes, err)
	}
	for _, blocked := range []string{`{"path":".env"}`, `{"path":"my-secret.txt"}`, `{"path":"../outside.txt"}`} {
		if _, err := app.sandboxTool("DeepSeek", sandboxCall{"workspace_read", json.RawMessage(blocked)}); err == nil {
			t.Fatalf("expected sensitive/traversal path %s to be rejected", blocked)
		}
	}

	searchRes, err := app.sandboxTool("DeepSeek", sandboxCall{"workspace_search", json.RawMessage(`{"query":"OptimizeTarget"}`)})
	if err != nil {
		t.Fatal(err)
	}
	matches := searchRes["matches"].([]map[string]any)
	if len(matches) != 1 || matches[0]["path"] != "src/main.go" || matches[0]["line"] != 2 {
		t.Fatalf("unexpected search matches: %+v", matches)
	}

	summary := workspaceSummary(w, "")
	if !strings.Contains(summary, "src/main.go") || !strings.Contains(summary, "Council Project") || strings.Contains(summary, "should-not-leak") {
		t.Fatalf("unexpected workspace summary: %s", summary)
	}
}

func TestWebFetchPublicSecurityAndGitHubRepoExtraction(t *testing.T) {
	app := directTestApp(t)
	sendRequests(t, app, Request{Op: "start", Text: "Inspect repo URL", Seats: []int{0}})

	for _, bad := range []string{
		`{"url":"http://example.com"}`,
		`{"url":"https://127.0.0.1/admin"}`,
		`{"url":"https://192.168.1.10/"}`,
		`{"url":"https://localhost:8080/"}`,
		`{"url":"https://user:pass@example.com/"}`,
	} {
		if _, err := app.sandboxTool("DeepSeek", sandboxCall{"web_fetch", json.RawMessage(bad)}); err == nil {
			t.Fatalf("expected private/unsafe url %s to be blocked", bad)
		}
	}

	ghSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/jianyunyi/council":
			io.WriteString(w, `{"full_name":"jianyunyi/council","description":"AI Council Desktop","language":"TypeScript","default_branch":"main","stargazers_count":42}`)
		case "/repos/jianyunyi/council/contents/":
			io.WriteString(w, `[{"name":"README.md","type":"file","path":"README.md"},{"name":"engine","type":"dir","path":"engine"}]`)
		case "/repos/jianyunyi/council/readme":
			io.WriteString(w, "# Council\nMulti-agent workbench")
		case "/page":
			w.Header().Set("Content-Type", "text/html")
			io.WriteString(w, `<html><head><title>Doc Page</title><script>evil()</script></head><body><h1>Real Content</h1></body></html>`)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer ghSrv.Close()

	oldAllow := webFetchAllowTestHTTP
	oldAPI := githubAPIBase
	webFetchAllowTestHTTP = true
	githubAPIBase = ghSrv.URL
	t.Cleanup(func() {
		webFetchAllowTestHTTP = oldAllow
		githubAPIBase = oldAPI
	})

	htmlRes, err := app.sandboxTool("DeepSeek", sandboxCall{"web_fetch", json.RawMessage(`{"url":"` + ghSrv.URL + `/page"}`)})
	if err != nil || htmlRes["title"] != "Doc Page" || !strings.Contains(htmlRes["content"].(string), "Real Content") || strings.Contains(htmlRes["content"].(string), "evil()") {
		t.Fatalf("unexpected web_fetch html result: %+v (%v)", htmlRes, err)
	}

	uParsed, _ := http.NewRequest(http.MethodGet, "https://github.com/jianyunyi/council", nil)
	ghRes, ok := tryFetchGitHubRepo(newPublicWebClient(), uParsed.URL)
	if !ok || ghRes["source"] != "github_repo" || ghRes["repo"] != "jianyunyi/council" || !strings.Contains(ghRes["readme"].(string), "Multi-agent workbench") {
		t.Fatalf("unexpected GitHub repo fetch result: %+v (ok=%v)", ghRes, ok)
	}
}

func TestAIBrowserToolsBridgeAndValidation(t *testing.T) {
	app := directTestApp(t)
	sendRequests(t, app, Request{Op: "start", Text: "Test built-in browser tools", Seats: []int{0}})

	for _, bad := range []struct {
		name, args string
	}{
		{"browser_navigate", `{"url":"file:///C:/Windows/System32"}`},
		{"browser_navigate", `{"url":"https://user:pass@localhost:3000"}`},
		{"browser_navigate", `{"url":"http://tauri.localhost/"}`},
		{"browser_click", `{}`},
		{"browser_type", `{"text":"hello"}`},
		{"browser_scroll", `{"direction":"sideways"}`},
	} {
		if _, err := app.sandboxTool("DeepSeek", sandboxCall{bad.name, json.RawMessage(bad.args)}); err == nil {
			t.Fatalf("expected %s(%s) to be rejected", bad.name, bad.args)
		}
	}

	var calls []map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test-browser-token" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		var req map[string]any
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		calls = append(calls, req)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"url":      "http://127.0.0.1:3000/",
			"title":    "Local Dev",
			"text":     "Submit button ready",
			"elements": []map[string]any{{"ref": "e1", "tag": "button", "label": "Submit"}},
		})
	}))
	defer srv.Close()

	oldURL, oldToken := browserBridgeURL, browserBridgeToken
	browserBridgeURL, browserBridgeToken = srv.URL, "test-browser-token"
	t.Cleanup(func() {
		browserBridgeURL, browserBridgeToken = oldURL, oldToken
	})

	if _, err := app.sandboxTool("DeepSeek", sandboxCall{"browser_navigate", json.RawMessage(`{"url":"http://127.0.0.1:3000/"}`)}); err != nil {
		t.Fatal(err)
	}
	if _, err := app.sandboxTool("DeepSeek", sandboxCall{"browser_snapshot", json.RawMessage(`{}`)}); err != nil {
		t.Fatal(err)
	}
	if _, err := app.sandboxTool("DeepSeek", sandboxCall{"browser_click", json.RawMessage(`{"ref":"e1"}`)}); err != nil {
		t.Fatal(err)
	}
	if _, err := app.sandboxTool("DeepSeek", sandboxCall{"browser_type", json.RawMessage(`{"ref":"e2","text":"council","submit":true}`)}); err != nil {
		t.Fatal(err)
	}
	if _, err := app.sandboxTool("DeepSeek", sandboxCall{"browser_scroll", json.RawMessage(`{"direction":"down"}`)}); err != nil {
		t.Fatal(err)
	}
	if len(calls) != 5 || calls[0]["action"] != "navigate" || calls[1]["action"] != "snapshot" || calls[2]["action"] != "click" || calls[3]["action"] != "type" || calls[4]["action"] != "scroll" {
		t.Fatalf("unexpected bridge call sequence: %+v", calls)
	}
	w := app.w()
	if w.Events[len(w.Events)-1].Action != "内置浏览器滚动" {
		t.Fatalf("missing audit log for browser tool: %+v", w.Events[len(w.Events)-1])
	}
}
