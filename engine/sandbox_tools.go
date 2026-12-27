package main

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

type toolBridge struct {
	URL   string `json:"url"`
	Token string `json:"token"`
}

type sandboxCall struct {
	Name      string          `json:"name"`
	Arguments json.RawMessage `json:"arguments"`
}

func (a *App) sandboxBridge(actor Role, key string, state *sync.Mutex) (toolBridge, func(), error) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return toolBridge{}, nil, errors.New("本地沙盒工具桥接不可用")
	}
	token := rand.Text()
	closed := false
	server := &http.Server{ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second}
	server.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/" || r.Header.Get("Authorization") != "Bearer "+token {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		var call sandboxCall
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&call) != nil || decoder.Decode(new(any)) != io.EOF {
			http.Error(w, "invalid request", http.StatusBadRequest)
			return
		}
		state.Lock()
		if closed {
			state.Unlock()
			http.Error(w, "bridge closed", http.StatusServiceUnavailable)
			return
		}
		result, err := a.sandboxTool(actor.Name, call)
		if err != nil {
			result = map[string]any{"error": err.Error()}
		}
		data, marshalErr := json.Marshal(result)
		state.Unlock()
		if marshalErr != nil {
			http.Error(w, "invalid result", http.StatusInternalServerError)
			return
		}
		if key != "" && strings.Contains(string(data), key) {
			data = []byte(`{"error":"工具输出包含凭据，已阻止显示"}`)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(data)
	})
	go server.Serve(listener)
	return toolBridge{URL: "http://" + listener.Addr().String() + "/", Token: token}, func() {
		_ = server.Close()
		state.Lock()
		closed = true
		state.Unlock()
	}, nil
}

func (a *App) sandboxTool(actor string, call sandboxCall) (map[string]any, error) {
	w := a.w()
	if w == nil || w.ActiveSession() == nil {
		return nil, errors.New("请先打开工作区会话")
	}
	session := w.ActiveSession()
	r := role(w, actor)
	if !r.Read {
		return nil, errors.New("角色缺少当前会话读取权限")
	}
	switch call.Name {
	case "sandbox_status":
		if err := decodeSandboxArguments(call.Arguments, &struct{}{}); err != nil {
			return nil, err
		}
		tasks := []map[string]any{}
		for _, task := range w.Tasks {
			if task.Issue == session.ID && task.Name == actor && task.Status != "discarded" {
				tasks = append(tasks, map[string]any{"task_id": task.ID, "title": task.Title, "branch": task.Branch, "status": task.Status, "test": task.Test})
			}
		}
		available := containerReady()
		reason := ""
		if !available {
			reason = "隔离容器不可用，代码保持未运行。请启动 Docker Desktop 后重试。"
		}
		a.save("查询沙盒状态", actor)
		return map[string]any{"runtime": "Docker", "available": available, "network": "none", "approved": session.Approved, "can_request_test": r.Run && session.Approved && !session.Direct, "tasks": tasks, "reason": reason}, nil
	case "sandbox_request_tests":
		var args struct {
			TaskID string `json:"task_id"`
		}
		if err := decodeSandboxArguments(call.Arguments, &args); err != nil {
			return nil, err
		}
		if args.TaskID == "" {
			return nil, errors.New("缺少任务 ID")
		}
		index := taskIndex(w, args.TaskID)
		if index < 0 || w.Tasks[index].Name != actor {
			return nil, errors.New("只能请求当前会话中分配给本角色的任务")
		}
		if !session.Approved || session.Direct {
			return nil, errors.New("当前议事任务尚未获用户裁决，禁止执行")
		}
		if !r.Run {
			return nil, errors.New("角色缺少隔离容器运行权限")
		}
		task := &w.Tasks[index]
		if task.Status == "tested" {
			a.save("模型查询隔离测试结果", actor+" / "+task.ID)
			return map[string]any{"task_id": task.ID, "status": task.Status, "command": task.Test, "output": task.Output, "network": "none"}, nil
		}
		if task.Status != "written" {
			return nil, errors.New("只有已写入的任务可以请求隔离测试")
		}
		if _, err := sandboxTestCommand(task.Test); err != nil {
			return nil, err
		}
		a.save("模型请求隔离测试", actor+" / "+task.ID)
		return map[string]any{"task_id": task.ID, "status": "awaiting_user", "command": task.Test, "network": "none", "reason": "请在该任务的隔离工作树面板中点击「运行测试」授权执行。"}, nil
	default:
		return nil, errors.New("未授权的沙盒工具")
	}
}

func decodeSandboxArguments(raw json.RawMessage, args any) error {
	input := strings.TrimSpace(string(raw))
	if !strings.HasPrefix(input, "{") {
		return errors.New("沙盒工具参数无效")
	}
	decoder := json.NewDecoder(strings.NewReader(input))
	decoder.DisallowUnknownFields()
	if decoder.Decode(args) != nil || decoder.Decode(new(any)) != io.EOF {
		return errors.New("沙盒工具参数无效")
	}
	return nil
}
