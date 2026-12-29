package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

type toolBridge struct {
	URL   string `json:"url"`
	Token string `json:"token"`
}

type sandboxCall struct {
	Name      string          `json:"name"`
	Arguments json.RawMessage `json:"arguments"`
}

var webFetchAllowTestHTTP = false
var githubAPIBase = "https://api.github.com"
var githubRawBase = "https://raw.githubusercontent.com"
var browserBridgeURL = os.Getenv("COUNCIL_BROWSER_BRIDGE_URL")
var browserBridgeToken = os.Getenv("COUNCIL_BROWSER_BRIDGE_TOKEN")

var (
	stripScriptStyleRe = regexp.MustCompile(`(?is)<(script|style|noscript|svg|head)\b[^>]*>.*?</(script|style|noscript|svg|head)>`)
	htmlTitleRe        = regexp.MustCompile(`(?is)<title\b[^>]*>(.*?)</title>`)
	htmlTagRe          = regexp.MustCompile(`(?is)<[^>]+>`)
	whitespaceCollapse = regexp.MustCompile(`[ \t\r\f\v]+`)
	newlineCollapse    = regexp.MustCompile(`\n{3,}`)
)

func (a *App) sandboxBridge(actor Role, key string, state *sync.Mutex) (toolBridge, func(), error) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return toolBridge{}, nil, errors.New("本地沙盒工具桥接不可用")
	}
	token := rand.Text()
	closed := false
	server := &http.Server{ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 20 * time.Second}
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
	seat := roleIndex(w, actor)
	if seat < 0 || !w.Roles[seat].Read {
		return nil, errors.New("角色缺少当前会话读取权限")
	}
	r := w.Roles[seat]
	switch call.Name {
	case "sandbox_status":
		if err := decodeSandboxArguments(call.Arguments, &struct{}{}); err != nil {
			return nil, err
		}
		tasks := []map[string]any{}
		for _, task := range w.Tasks {
			if task.Issue == session.ID && w.taskOwnerSeat(&task) == seat && task.Status != "discarded" {
				tasks = append(tasks, map[string]any{"task_id": task.ID, "title": task.Title, "branch": task.Branch, "status": task.Status, "test": task.Test})
			}
		}
		available := containerReady()
		reason := ""
		if !available {
			reason = "隔离容器不可用，代码保持未运行。请启动 Docker Desktop 后重试。"
		}
		a.save("查询沙盒状态", actor)
		return map[string]any{
			"runtime":          "Docker",
			"available":        available,
			"network":          "none",
			"approved":         session.Approved,
			"can_request_test": r.Run && session.Approved && !session.Direct,
			"tasks":            tasks,
			"reason":           reason,
			"note":             "静态代码审查、工作区文件读取与公开网页/GitHub 仓库分析不依赖 Docker，可直接调用 workspace_list / workspace_read / workspace_search / web_fetch；仅运行隔离测试需要 Docker Desktop。",
		}, nil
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
		if index < 0 || w.taskOwnerSeat(&w.Tasks[index]) != seat {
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
	case "workspace_list":
		var args struct {
			Dir        string `json:"dir"`
			MaxEntries int    `json:"max_entries"`
		}
		if err := decodeSandboxArguments(call.Arguments, &args); err != nil {
			return nil, err
		}
		limit := args.MaxEntries
		if limit <= 0 {
			limit = 120
		}
		if limit > 300 {
			limit = 300
		}
		files, truncated, err := listWorkspaceFiles(w, args.Dir, limit)
		if err != nil {
			return nil, err
		}
		a.save("模型列出工作区", actor+" / "+strings.TrimSpace(args.Dir))
		return map[string]any{
			"workspace": w.Name,
			"branch":    w.Branch,
			"dir":       strings.TrimSpace(args.Dir),
			"files":     files,
			"truncated": truncated,
		}, nil
	case "workspace_read":
		var args struct {
			Path      string `json:"path"`
			StartLine int    `json:"start_line"`
			EndLine   int    `json:"end_line"`
		}
		if err := decodeSandboxArguments(call.Arguments, &args); err != nil {
			return nil, err
		}
		rel := strings.TrimSpace(args.Path)
		if rel == "" {
			return nil, errors.New("缺少文件路径")
		}
		if sensitiveDocumentPath(rel, w.Exclude) {
			return nil, errors.New("该敏感路径禁止进入模型上下文")
		}
		text, err := readFile(w, rel)
		if err != nil {
			return nil, err
		}
		if !utf8.ValidString(text) || strings.ContainsRune(text, 0) {
			return nil, errors.New("仅支持读取 UTF-8 文本文件")
		}
		lines := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
		total := len(lines)
		start := args.StartLine
		if start <= 0 {
			start = 1
		}
		if start > total {
			start = total
		}
		end := args.EndLine
		if end <= 0 {
			end = min(total, start+249)
		} else if end > total {
			end = total
		}
		if end < start {
			end = start
		}
		snippet := strings.Join(lines[start-1:end], "\n")
		truncated := end < total
		if len(snippet) > 24000 {
			snippet = truncateUTF8(snippet, 24000)
			truncated = true
		}
		a.save("模型读取工作区文件", actor+" / "+rel)
		return map[string]any{
			"path":        filepath.ToSlash(filepath.Clean(rel)),
			"start_line":  start,
			"end_line":    end,
			"total_lines": total,
			"content":     snippet,
			"truncated":   truncated,
		}, nil
	case "workspace_search":
		var args struct {
			Query      string `json:"query"`
			Dir        string `json:"dir"`
			MaxMatches int    `json:"max_matches"`
		}
		if err := decodeSandboxArguments(call.Arguments, &args); err != nil {
			return nil, err
		}
		query := strings.TrimSpace(args.Query)
		if query == "" {
			return nil, errors.New("缺少搜索关键词")
		}
		limit := args.MaxMatches
		if limit <= 0 {
			limit = 30
		}
		if limit > 60 {
			limit = 60
		}
		matches, truncated, err := searchWorkspaceFiles(w, query, args.Dir, limit)
		if err != nil {
			return nil, err
		}
		a.save("模型搜索工作区", actor+" / "+query)
		return map[string]any{
			"query":     query,
			"matches":   matches,
			"truncated": truncated,
		}, nil
	case "web_fetch":
		var args struct {
			URL string `json:"url"`
		}
		if err := decodeSandboxArguments(call.Arguments, &args); err != nil {
			return nil, err
		}
		rawURL := strings.TrimSpace(args.URL)
		if rawURL == "" {
			return nil, errors.New("缺少网页 URL")
		}
		res, host, err := fetchPublicWebOrGitHub(rawURL)
		if err != nil {
			return nil, err
		}
		a.save("模型读取公开网页", actor+" / "+host)
		return res, nil
	case "browser_navigate":
		var args struct {
			URL string `json:"url"`
		}
		if err := decodeSandboxArguments(call.Arguments, &args); err != nil {
			return nil, err
		}
		parsed, err := validateAIBrowserURL(args.URL)
		if err != nil {
			return nil, err
		}
		res, err := callAIBrowserBridge(map[string]any{"action": "navigate", "url": parsed.String()})
		if err != nil {
			return nil, err
		}
		a.save("内置浏览器导航", actor+" / "+parsed.Host)
		return res, nil
	case "browser_snapshot":
		if err := decodeSandboxArguments(call.Arguments, &struct{}{}); err != nil {
			return nil, err
		}
		res, err := callAIBrowserBridge(map[string]any{"action": "snapshot"})
		if err != nil {
			return nil, err
		}
		a.save("内置浏览器快照", actor)
		return res, nil
	case "browser_click":
		var args struct {
			Ref      string `json:"ref"`
			Selector string `json:"selector"`
			Text     string `json:"text"`
		}
		if err := decodeSandboxArguments(call.Arguments, &args); err != nil {
			return nil, err
		}
		if strings.TrimSpace(args.Ref) == "" && strings.TrimSpace(args.Selector) == "" && strings.TrimSpace(args.Text) == "" {
			return nil, errors.New("请提供 ref、selector 或 text")
		}
		res, err := callAIBrowserBridge(map[string]any{
			"action":   "click",
			"ref":      strings.TrimSpace(args.Ref),
			"selector": strings.TrimSpace(args.Selector),
			"text":     strings.TrimSpace(args.Text),
		})
		if err != nil {
			return nil, err
		}
		a.save("内置浏览器点击", actor)
		return res, nil
	case "browser_type":
		var args struct {
			Ref      string `json:"ref"`
			Selector string `json:"selector"`
			Text     string `json:"text"`
			Submit   bool   `json:"submit"`
		}
		if err := decodeSandboxArguments(call.Arguments, &args); err != nil {
			return nil, err
		}
		if strings.TrimSpace(args.Ref) == "" && strings.TrimSpace(args.Selector) == "" {
			return nil, errors.New("请提供目标输入框的 ref 或 selector")
		}
		res, err := callAIBrowserBridge(map[string]any{
			"action":   "type",
			"ref":      strings.TrimSpace(args.Ref),
			"selector": strings.TrimSpace(args.Selector),
			"text":     args.Text,
			"submit":   args.Submit,
		})
		if err != nil {
			return nil, err
		}
		a.save("内置浏览器输入", actor)
		return res, nil
	case "browser_scroll":
		var args struct {
			Direction string `json:"direction"`
		}
		if err := decodeSandboxArguments(call.Arguments, &args); err != nil {
			return nil, err
		}
		dir := strings.ToLower(strings.TrimSpace(args.Direction))
		if dir == "" {
			dir = "down"
		}
		switch dir {
		case "up", "down", "top", "bottom":
		default:
			return nil, errors.New("direction 须为 up / down / top / bottom")
		}
		res, err := callAIBrowserBridge(map[string]any{"action": "scroll", "direction": dir})
		if err != nil {
			return nil, err
		}
		a.save("内置浏览器滚动", actor+" / "+dir)
		return res, nil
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

func skipWorkspaceDir(name string) bool {
	switch strings.ToLower(name) {
	case ".git", "node_modules", "dist", "build", "target", ".next", "__pycache__", ".venv", "venv":
		return true
	}
	return strings.HasPrefix(name, ".") && strings.HasSuffix(name, "-council")
}

func resolveWorkspaceSubdir(w *Workspace, dir string) (string, string, error) {
	if w == nil || strings.TrimSpace(w.Path) == "" {
		return "", "", errors.New("当前工作区没有绑定本地目录")
	}
	root, err := filepath.EvalSymlinks(w.Path)
	if err != nil {
		return "", "", errors.New("当前工作区目录不存在或无法访问")
	}
	clean := filepath.Clean(strings.TrimSpace(dir))
	if clean == "" || clean == "." {
		return root, "", nil
	}
	if filepath.IsAbs(clean) || strings.HasPrefix(clean, ".."+string(os.PathSeparator)) || clean == ".." {
		return "", "", errors.New("只能访问工作区内目录")
	}
	if sensitiveDocumentPath(clean, w.Exclude) {
		return "", "", errors.New("该敏感路径禁止访问")
	}
	target := filepath.Join(root, clean)
	realTarget, err := filepath.EvalSymlinks(target)
	if err != nil {
		return "", "", err
	}
	rel, err := filepath.Rel(root, realTarget)
	if err != nil || !filepath.IsLocal(rel) {
		return "", "", errors.New("路径越界")
	}
	info, err := os.Stat(realTarget)
	if err != nil || !info.IsDir() {
		return "", "", errors.New("目标不是有效目录")
	}
	return root, filepath.ToSlash(rel), nil
}

func listWorkspaceFiles(w *Workspace, dir string, limit int) ([]string, bool, error) {
	root, subRel, err := resolveWorkspaceSubdir(w, dir)
	if err != nil {
		return nil, false, err
	}
	files := []string{}
	truncated := false
	startDir := root
	if subRel != "" {
		startDir = filepath.Join(root, filepath.FromSlash(subRel))
	}
	gitTracked := isRepo(w.Path)
	_ = filepath.WalkDir(startDir, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil
		}
		rel, relErr := filepath.Rel(root, path)
		if relErr != nil {
			return nil
		}
		slash := filepath.ToSlash(rel)
		if d.IsDir() {
			if path != root && (skipWorkspaceDir(d.Name()) || sensitiveDocumentPath(slash, w.Exclude)) {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() || sensitiveDocumentPath(slash, w.Exclude) {
			return nil
		}
		if realFile, err := filepath.EvalSymlinks(path); err != nil {
			return nil
		} else if realRel, err := filepath.Rel(root, realFile); err != nil || !filepath.IsLocal(realRel) {
			return nil
		}
		if gitTracked {
			if _, ignErr := run("git", "-C", w.Path, "check-ignore", "-q", "--", slash); ignErr == nil {
				return nil
			}
		}
		if len(files) >= limit {
			truncated = true
			return fs.SkipAll
		}
		files = append(files, slash)
		return nil
	})
	return files, truncated, nil
}

func searchWorkspaceFiles(w *Workspace, query, dir string, limit int) ([]map[string]any, bool, error) {
	files, _, err := listWorkspaceFiles(w, dir, 500)
	if err != nil {
		return nil, false, err
	}
	needle := strings.ToLower(query)
	matches := []map[string]any{}
	truncated := false
	for _, rel := range files {
		full := filepath.Join(w.Path, filepath.FromSlash(rel))
		info, err := os.Stat(full)
		if err != nil || !info.Mode().IsRegular() || info.Size() > 512*1024 {
			continue
		}
		raw, err := os.ReadFile(full)
		if err != nil || !utf8.Valid(raw) || strings.ContainsRune(string(raw), 0) {
			continue
		}
		lines := strings.Split(strings.ReplaceAll(string(raw), "\r\n", "\n"), "\n")
		for idx, line := range lines {
			if strings.Contains(strings.ToLower(line), needle) {
				preview := strings.TrimSpace(line)
				if len(preview) > 240 {
					preview = truncateUTF8(preview, 240)
				}
				matches = append(matches, map[string]any{
					"path": rel,
					"line": idx + 1,
					"text": preview,
				})
				if len(matches) >= limit {
					truncated = true
					return matches, truncated, nil
				}
			}
		}
	}
	return matches, truncated, nil
}

func workspaceBriefSummary(w *Workspace) string {
	if w == nil || strings.TrimSpace(w.Path) == "" {
		return ""
	}
	return fmt.Sprintf("工作区: %s (分支: %s) · 文件索引已由前序上下文提供，需要细节时请调用 workspace_list / workspace_read / workspace_search。", w.Name, w.Branch)
}

func workspaceSummary(w *Workspace, secret string) string {
	if w == nil || strings.TrimSpace(w.Path) == "" {
		return ""
	}
	files, truncated, err := listWorkspaceFiles(w, "", 60)
	if err != nil || len(files) == 0 {
		return ""
	}
	var b strings.Builder
	fmt.Fprintf(&b, "工作区: %s (分支: %s)\n文件列表(%d%s):\n%s",
		w.Name, w.Branch, len(files), map[bool]string{true: "+", false: ""}[truncated], strings.Join(files, "\n"))
	for _, manifest := range []string{"README.md", "package.json", "go.mod"} {
		if text, readErr := readFile(w, manifest); readErr == nil && utf8.ValidString(text) && !strings.ContainsRune(text, 0) {
			if secret != "" && strings.Contains(text, secret) {
				continue
			}
			excerpt := strings.TrimSpace(text)
			if len(excerpt) > 1500 {
				excerpt = truncateUTF8(excerpt, 1500) + "\n...(truncated)"
			}
			fmt.Fprintf(&b, "\n\n--- %s ---\n%s", manifest, excerpt)
		}
	}
	return b.String()
}

func truncateUTF8(s string, maxBytes int) string {
	if len(s) <= maxBytes {
		return s
	}
	for maxBytes > 0 && !utf8.RuneStart(s[maxBytes]) {
		maxBytes--
	}
	return s[:maxBytes]
}

func isPublicIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if v4 := ip.To4(); v4 != nil {
		ip = v4
	}
	return ip.IsGlobalUnicast() && !ip.IsPrivate() && !ip.IsLoopback() && !ip.IsLinkLocalUnicast() && !ip.IsLinkLocalMulticast() && !ip.IsMulticast() && !ip.IsUnspecified()
}

func validatePublicURL(raw string) (*url.URL, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return nil, errors.New("网页 URL 格式无效")
	}
	if u.User != nil {
		return nil, errors.New("网页 URL 不能包含账号或密码")
	}
	if u.Host == "" || u.Hostname() == "" {
		return nil, errors.New("网页 URL 缺少主机名")
	}
	if !webFetchAllowTestHTTP {
		if u.Scheme != "https" {
			return nil, errors.New("仅允许抓取公开 https:// 网页")
		}
		host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
		if host == "localhost" || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".localhost") {
			return nil, errors.New("禁止访问本地或内网地址")
		}
		if ip := net.ParseIP(host); ip != nil && !isPublicIP(ip) {
			return nil, errors.New("禁止访问内网或保留 IP 地址")
		}
	} else if u.Scheme != "https" && u.Scheme != "http" {
		return nil, errors.New("仅允许 http/https 协议")
	}
	return u, nil
}

func newPublicWebClient() *http.Client {
	dialer := &net.Dialer{Timeout: 8 * time.Second}
	transport := &http.Transport{
		Proxy: http.ProxyFromEnvironment,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			if webFetchAllowTestHTTP {
				return dialer.DialContext(ctx, network, addr)
			}
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, err
			}
			ips, err := net.DefaultResolver.LookupIP(ctx, "ip", host)
			if err != nil || len(ips) == 0 {
				return nil, errors.New("无法解析目标主机")
			}
			for _, ip := range ips {
				if !isPublicIP(ip) {
					return nil, errors.New("禁止访问内网或保留 IP 地址")
				}
			}
			return dialer.DialContext(ctx, network, net.JoinHostPort(ips[0].String(), port))
		},
	}
	return &http.Client{
		Timeout:   15 * time.Second,
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 3 {
				return errors.New("重定向次数过多")
			}
			_, err := validatePublicURL(req.URL.String())
			return err
		},
	}
}

func fetchRawHTTP(client *http.Client, target string, headers map[string]string, maxBytes int64) (int, string, []byte, error) {
	u, err := validatePublicURL(target)
	if err != nil {
		return 0, "", nil, err
	}
	req, err := http.NewRequest(http.MethodGet, u.String(), nil)
	if err != nil {
		return 0, "", nil, err
	}
	req.Header.Set("User-Agent", "Council-Agent/0.3")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := client.Do(req)
	if err != nil {
		return 0, "", nil, fmt.Errorf("网页请求失败：%w", err)
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, maxBytes))
	if err != nil {
		return res.StatusCode, res.Header.Get("Content-Type"), nil, err
	}
	return res.StatusCode, res.Header.Get("Content-Type"), body, nil
}

func fetchPublicWebOrGitHub(rawURL string) (map[string]any, string, error) {
	u, err := validatePublicURL(rawURL)
	if err != nil {
		return nil, "", err
	}
	client := newPublicWebClient()
	host := strings.ToLower(u.Hostname())
	if host == "github.com" || host == "www.github.com" {
		if ghResult, ok := tryFetchGitHubRepo(client, u); ok {
			return ghResult, u.Host, nil
		}
	}
	status, ct, body, err := fetchRawHTTP(client, u.String(), map[string]string{"Accept": "text/html,application/json,text/plain;q=0.9"}, 256*1024)
	if err != nil {
		return nil, "", err
	}
	if status >= 400 {
		return nil, "", fmt.Errorf("目标网页返回 HTTP %d", status)
	}
	text := string(body)
	title := ""
	if strings.Contains(strings.ToLower(ct), "html") || strings.Contains(strings.ToLower(text), "<html") {
		if m := htmlTitleRe.FindStringSubmatch(text); len(m) > 1 {
			title = strings.TrimSpace(html.UnescapeString(htmlTagRe.ReplaceAllString(m[1], "")))
		}
		text = extractReadableHTMLText(text)
	}
	truncated := false
	if len(text) > 16000 {
		text = truncateUTF8(text, 16000)
		truncated = true
	}
	return map[string]any{
		"url":       u.String(),
		"status":    status,
		"title":     title,
		"content":   text,
		"truncated": truncated,
	}, u.Host, nil
}

func tryFetchGitHubRepo(client *http.Client, u *url.URL) (map[string]any, bool) {
	parts := strings.Split(strings.Trim(u.Path, "/"), "/")
	if len(parts) < 2 {
		return nil, false
	}
	owner := parts[0]
	repo := strings.TrimSuffix(parts[1], ".git")
	if owner == "" || repo == "" {
		return nil, false
	}
	if len(parts) >= 5 && parts[2] == "blob" {
		ref := parts[3]
		filePath := strings.Join(parts[4:], "/")
		escapedPath := strings.ReplaceAll(url.PathEscape(filePath), "%2F", "/")
		rawTarget := fmt.Sprintf("%s/%s/%s/%s/%s", strings.TrimRight(githubRawBase, "/"), url.PathEscape(owner), url.PathEscape(repo), url.PathEscape(ref), escapedPath)
		status, _, body, err := fetchRawHTTP(client, rawTarget, nil, 128*1024)
		if err == nil && status == http.StatusOK && utf8.Valid(body) {
			content := string(body)
			truncated := false
			if len(content) > 24000 {
				content = truncateUTF8(content, 24000)
				truncated = true
			}
			return map[string]any{
				"source":    "github_blob",
				"repo":      owner + "/" + repo,
				"ref":       ref,
				"path":      filePath,
				"content":   content,
				"truncated": truncated,
			}, true
		}
		return nil, false
	}
	apiBase := strings.TrimRight(githubAPIBase, "/")
	apiHeaders := map[string]string{"Accept": "application/vnd.github+json"}
	repoURL := fmt.Sprintf("%s/repos/%s/%s", apiBase, url.PathEscape(owner), url.PathEscape(repo))
	status, _, repoBody, err := fetchRawHTTP(client, repoURL, apiHeaders, 128*1024)
	if err != nil || status != http.StatusOK {
		return nil, false
	}
	var meta struct {
		FullName      string `json:"full_name"`
		Description   string `json:"description"`
		Language      string `json:"language"`
		DefaultBranch string `json:"default_branch"`
		Stargazers    int    `json:"stargazers_count"`
	}
	if json.Unmarshal(repoBody, &meta) != nil {
		return nil, false
	}
	ref := meta.DefaultBranch
	subPath := ""
	if len(parts) >= 4 && parts[2] == "tree" {
		ref = parts[3]
		if len(parts) > 4 {
			subPath = strings.Join(parts[4:], "/")
		}
	}
	escapedSubPath := strings.ReplaceAll(url.PathEscape(subPath), "%2F", "/")
	contentsURL := fmt.Sprintf("%s/repos/%s/%s/contents/%s", apiBase, url.PathEscape(owner), url.PathEscape(repo), escapedSubPath)
	if ref != "" {
		contentsURL += "?ref=" + url.QueryEscape(ref)
	}
	entries := []string{}
	if cStatus, _, cBody, cErr := fetchRawHTTP(client, contentsURL, apiHeaders, 256*1024); cErr == nil && cStatus == http.StatusOK {
		var items []struct {
			Name string `json:"name"`
			Type string `json:"type"`
			Path string `json:"path"`
		}
		if json.Unmarshal(cBody, &items) == nil {
			for _, it := range items {
				suffix := ""
				if it.Type == "dir" {
					suffix = "/"
				}
				entries = append(entries, it.Path+suffix)
			}
		}
	}
	readme := ""
	if subPath == "" {
		readmeURL := fmt.Sprintf("%s/repos/%s/%s/readme", apiBase, url.PathEscape(owner), url.PathEscape(repo))
		if rStatus, _, rBody, rErr := fetchRawHTTP(client, readmeURL, map[string]string{"Accept": "application/vnd.github.raw+json"}, 64*1024); rErr == nil && rStatus == http.StatusOK && utf8.Valid(rBody) {
			readme = strings.TrimSpace(string(rBody))
			if len(readme) > 8000 {
				readme = truncateUTF8(readme, 8000) + "\n...(truncated)"
			}
		}
	}
	return map[string]any{
		"source":         "github_repo",
		"repo":           meta.FullName,
		"description":    meta.Description,
		"language":       meta.Language,
		"default_branch": meta.DefaultBranch,
		"stars":          meta.Stargazers,
		"ref":            ref,
		"entries":        entries,
		"readme":         readme,
	}, true
}

func extractReadableHTMLText(raw string) string {
	cleaned := stripScriptStyleRe.ReplaceAllString(raw, "\n")
	cleaned = htmlTagRe.ReplaceAllString(cleaned, " ")
	cleaned = html.UnescapeString(cleaned)
	lines := strings.Split(cleaned, "\n")
	out := make([]string, 0, len(lines))
	for _, line := range lines {
		line = strings.TrimSpace(whitespaceCollapse.ReplaceAllString(line, " "))
		if line != "" {
			out = append(out, line)
		}
	}
	return newlineCollapse.ReplaceAllString(strings.Join(out, "\n"), "\n\n")
}

func validateAIBrowserURL(raw string) (*url.URL, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return nil, errors.New("内置浏览器 URL 格式无效")
	}
	if u.User != nil {
		return nil, errors.New("内置浏览器仅支持不含凭据的网页地址")
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return nil, errors.New("内置浏览器仅支持 http / https 协议")
	}
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	if host == "" || host == "tauri.localhost" || host == "ipc.localhost" || host == "asset.localhost" {
		return nil, errors.New("禁止通过内置浏览器访问受保护宿主地址")
	}
	return u, nil
}

func callAIBrowserBridge(payload map[string]any) (map[string]any, error) {
	bridgeURL := strings.TrimSpace(browserBridgeURL)
	if bridgeURL == "" {
		bridgeURL = strings.TrimSpace(os.Getenv("COUNCIL_BROWSER_BRIDGE_URL"))
	}
	bridgeToken := strings.TrimSpace(browserBridgeToken)
	if bridgeToken == "" {
		bridgeToken = strings.TrimSpace(os.Getenv("COUNCIL_BROWSER_BRIDGE_TOKEN"))
	}
	if bridgeURL == "" || bridgeToken == "" {
		return nil, errors.New("内置浏览器交互桥接仅在 Council 桌面应用中可用")
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequest(http.MethodPost, bridgeURL, bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+bridgeToken)
	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("内置浏览器桥接调用失败：%w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 256*1024))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("内置浏览器返回 HTTP %d", resp.StatusCode)
	}
	var result map[string]any
	if err := json.Unmarshal(body, &result); err != nil {
		return nil, errors.New("内置浏览器返回数据格式无效")
	}
	if errMsg, ok := result["error"].(string); ok && errMsg != "" {
		return nil, errors.New(errMsg)
	}
	return result, nil
}
