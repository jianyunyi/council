package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
)

var defaultRoles = []Role{{"DeepSeek", "deepseek-chat", "提出可落地方案", "", "讨论", true, false, false, false, false}, {"GPT", "gpt-4.1", "质疑假设并寻找失败路径", "", "讨论", true, false, false, false, false}, {"Claude", "claude-sonnet-4", "独立审查安全和测试", "", "讨论", true, false, false, false, false}, {"Kimi", "kimi-k2", "合并意见并解释权衡", "", "讨论", true, false, false, false, false}}

var workspaceAccent = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func (a *App) create(q Request) error {
	p := filepath.Clean(q.Path)
	if !filepath.IsAbs(p) || q.Text == "" || strings.ContainsRune(p, 0) {
		return errors.New("请输入绝对文件夹路径和名称")
	}
	if q.AccentHex != "" && !workspaceAccent.MatchString(q.AccentHex) {
		return errors.New("请选择有效的工作区颜色")
	}
	if !isRepo(p) {
		if q.Op == "import" {
			return errors.New("请选择 Git 仓库根目录")
		}
		branch := strings.TrimSpace(q.Branch)
		if branch == "" {
			branch = "main"
		}
		if checked, err := run("git", "check-ref-format", "--branch", branch); err != nil || strings.TrimSpace(checked) != branch {
			return errors.New("默认分支名称无效")
		}
		if err := os.MkdirAll(p, 0750); err != nil {
			return err
		}
		if _, err := run("git", "-C", p, "init", "-b", branch); err != nil || !isRepo(p) {
			return errors.New("工作区无法建立独立 Git 根目录")
		}
	}
	branch, err := run("git", "-C", p, "symbolic-ref", "--quiet", "--short", "HEAD")
	if err != nil {
		branch = "HEAD"
	}
	info, err := os.Stat(p)
	if err != nil {
		return err
	}
	for i, existing := range a.Spaces {
		if other, err := os.Stat(existing.Path); err == nil && os.SameFile(info, other) {
			a.Current = i
			existing.Branch = strings.TrimSpace(branch)
			a.save("", "")
			return nil
		}
	}
	w := &Workspace{
		Name: q.Text, Path: p, Branch: strings.TrimSpace(branch),
		Description: strings.TrimSpace(q.Description), AccentHex: q.AccentHex,
		Roles: append([]Role(nil), defaultRoles...), MaxRounds: 3, MaxCalls: 12, MaxTokens: 10000,
		MaxRetries: 1,
		Exclude: ".env,.env.*,**/*secret*,**/*credential*,**/*token*",
	}
	a.Spaces = append(a.Spaces, w)
	a.Current = len(a.Spaces) - 1
	a.save("创建工作区", filepath.Base(p))
	return nil
}
func (a *App) ask(route modelRoute, stage, topic, context string, limit, timeoutSec int) (string, error) {
	if timeoutSec < 10 || timeoutSec > 300 {
		timeoutSec = 90
	}
	autoRetries := 0
	if w := a.w(); w != nil && w.AutoRetry && stage != "models" && w.MaxRetries > 0 {
		autoRetries = min(5, w.MaxRetries)
	}
	req := map[string]any{
		"Base": route.base, "Key": route.key, "Provider": route.provider, "TimeoutSec": timeoutSec,
		"AutoRetries": autoRetries,
		"Model": route.role.Model, "Role": route.role.Name, "Skill": route.role.Skill,
		"Stage": stage, "Text": topic, "Context": context, "Limit": limit,
	}
	var toolState sync.Mutex
	metered := false
	var toolSession *Session
	if w := a.w(); route.base != "" && stage != "models" && stage != "执行" && route.role.Read && w != nil {
		if summary := workspaceSummary(w, route.key); summary != "" {
			req["Workspace"] = summary
		}
		if toolSession = w.ActiveSession(); toolSession != nil {
			bridge, closeBridge, err := a.sandboxBridge(route.role, route.key, &toolState)
			if err != nil {
				return "", err
			}
			defer closeBridge()
			req["Tools"], req["ToolBridge"] = true, bridge
			roundLimit := 8
			if w.MaxCalls > 0 {
				roundLimit = min(8, w.MaxCalls-toolSession.Calls+1)
			}
			req["RoundLimit"] = roundLimit
		}
	}
	data, e := json.Marshal(req)
	if e != nil {
		return "", e
	}
	bridge := ""
	runDir := ""
	exe, e := os.Executable()
	if e == nil {
		for _, candidate := range []string{
			filepath.Join(filepath.Dir(exe), "resources", "adapter", "bridge.mjs"),
			filepath.Join(filepath.Dir(exe), "adapter", "bridge.mjs"),
		} {
			if _, err := os.Stat(candidate); err == nil {
				bridge = candidate
				break
			}
		}
	}
	if bridge == "" {
		cwd, err := os.Getwd()
		if err != nil {
			return "", errors.New("找不到模型桥接")
		}
		for _, root := range []string{cwd, filepath.Dir(cwd)} {
			candidate := filepath.Join(root, "adapter", "bridge.mjs")
			if _, err := os.Stat(candidate); err == nil {
				bridge = candidate
				runDir = root
				break
			}
		}
	}
	if bridge == "" {
		return "", errors.New("找不到模型桥接")
	}
	node := "node"
	if e == nil {
		for _, candidate := range []string{
			filepath.Join(filepath.Dir(exe), "node.exe"),
			filepath.Join(filepath.Dir(exe), "resources", "node.exe"),
		} {
			if _, err := os.Stat(candidate); err == nil {
				node = candidate
				break
			}
		}
	}
	var stderrBuf bytes.Buffer
	cmd := exec.CommandContext(contextpkg(), node, bridge)
	configureBackgroundProcess(cmd)
	cmd.Dir = runDir
	cmd.Stdin = bytes.NewReader(data)
	cmd.Stderr = &stderrBuf
	pipe, e := cmd.StdoutPipe()
	if e != nil {
		return "", errors.New("模型桥接不可用")
	}
	if e = cmd.Start(); e != nil {
		return "", fmt.Errorf("网关启动失败：%w", e)
	}
	var result struct {
		Done  bool
		Text  string
		Usage int
		Error string
	}
	scan := bufio.NewScanner(pipe)
	scan.Buffer(make([]byte, 4096), 1<<20)
	var err error
	for scan.Scan() {
		var v struct {
			Delta          string
			RetryAttempt   int
			MaxRetries     int
			Reason         string
			Done           bool
			Text           string
			Usage          int
			Error          string
			ToolRound      bool
			AdditionalCall bool
		}
		if err = json.Unmarshal(scan.Bytes(), &v); err != nil {
			_ = cmd.Process.Kill()
			_ = cmd.Wait()
			return "", errors.New("模型响应格式无效")
		}
		if route.key != "" && (strings.Contains(v.Text, route.key) || strings.Contains(v.Error, route.key) || strings.Contains(v.Delta, route.key) || strings.Contains(v.Reason, route.key)) {
			_ = cmd.Process.Kill()
			_ = cmd.Wait()
			return "", errors.New("模型响应包含凭据，已阻止显示")
		}
		if toolSession != nil && (v.ToolRound || v.AdditionalCall) {
			toolState.Lock()
			if v.ToolRound {
				toolSession.Tokens += max(0, v.Usage)
				metered = true
			}
			if v.AdditionalCall {
				toolSession.Calls++
			}
			toolState.Unlock()
		}
		if v.RetryAttempt > 0 && stage != "models" {
			a.send(fmt.Sprintf("（第 %d/%d 次自动重试：%s）\n", v.RetryAttempt, v.MaxRetries, v.Reason))
		}
		if v.Delta != "" && stage != "models" {
			a.send(v.Delta)
		}
		if v.Error != "" {
			result.Error = v.Error
		}
		if v.Done {
			result.Done = v.Done
			result.Text = v.Text
			result.Usage = v.Usage
			result.Error = v.Error
		}
	}
	if e = scan.Err(); e != nil {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		return "", errors.New("模型响应中断")
	}
	if e = cmd.Wait(); e != nil {
		if result.Error != "" {
			return "", errors.New(result.Error)
		}
		stderrText := strings.TrimSpace(stderrBuf.String())
		if route.key != "" && stderrText != "" {
			stderrText = strings.ReplaceAll(stderrText, route.key, "[REDACTED]")
		}
		if stderrText != "" {
			if len(stderrText) > 200 {
				stderrText = stderrText[:200]
			}
			return "", fmt.Errorf("模型连接失败：%s", stderrText)
		}
		return "", fmt.Errorf("模型连接失败（%v）", e)
	}
	if result.Error != "" {
		return "", errors.New(result.Error)
	}
	if !result.Done {
		return "", errors.New("模型未返回完整结果")
	}
	if w := a.w(); w != nil && stage != "models" && !metered {
		if session := w.ActiveSession(); session != nil {
			session.Tokens += result.Usage
		}
	}
	return result.Text, nil
}

var contextpkg = context.Background

func (a *App) openDirect(index int) error {
	w := a.w()
	if index < 0 || index >= len(w.Roles) || !w.Roles[index].Read {
		return errors.New("请选择已启用的私聊角色")
	}
	if current := w.ActiveSession(); current == nil || !current.Direct {
		w.CouncilSessionID = w.ActiveSessionID
	}
	for i := range w.Sessions {
		s := &w.Sessions[i]
		if s.Direct && len(s.Seats) == 1 && s.Seats[0] == index {
			if w.ActiveSessionID != s.ID {
				w.ActiveSessionID = s.ID
				a.save("切换私聊", "")
			}
			return nil
		}
	}
	created := now()
	s := Session{
		ID: id(), Topic: w.Roles[index].Name + " 私聊", Direct: true, Seats: []int{index},
		Round: 1, CreatedAt: created, UpdatedAt: created, UsageKnown: true,
	}
	w.Sessions = append(w.Sessions, s)
	w.ActiveSessionID = s.ID
	a.save("开启私聊", "")
	return nil
}

func (a *App) meeting(q Request) error {
	w := a.w()
	session := w.ActiveSession()
	if session == nil {
		return errors.New("请先提出议题")
	}
	if session.Direct && ((q.Op != "mention" && q.Op != "again") || len(session.Seats) != 1 || session.Seats[0] != q.Role) {
		return errors.New("私聊仅可向当前角色发送消息或重试")
	}
	if q.ReplyTo != "" {
		found := false
		for _, m := range session.Messages {
			if m.At == q.ReplyTo && m.Issue == session.ID {
				found = true
				break
			}
		}
		if !found {
			return errors.New("找不到当前会话中的引用消息")
		}
	}
	switch q.Op {
	case "chat", "note":
		if q.Text == "" || q.Text == "/stop" {
			return errors.New("内容为空")
		}
		session.Messages = append(session.Messages, Message{Who: "我", Stage: "补充意见", Text: q.Text, At: now(), Issue: session.ID, ReplyTo: q.ReplyTo})
		a.save("用户补充议事", hash(q.Text))
		return nil
	case "approve":
		if session.Step != 4 || session.Decision == "" {
			return errors.New("议事提案及独立评审完成后才能裁决")
		}
		session.Approved = true
		a.save("用户裁决通过", hash(session.Decision))
		return nil
	}
	stages := [...]string{"提案", "质询", "独立评审", "方案合并"}
	if q.Op == "step" && (session.Approved || session.Step >= len(stages)) {
		return errors.New("议事环节已结束")
	}
	if (w.MaxCalls > 0 && session.Calls >= w.MaxCalls) || (w.MaxRounds > 0 && session.Round > w.MaxRounds) || (w.MaxTokens > 0 && session.Tokens >= w.MaxTokens) {
		if q.Op != "step" {
			return errors.New("已达到议事预算上限")
		}
		session.Step = len(stages)
		session.Messages = append(session.Messages, Message{Who: "Council", Stage: "预算停止", Text: "达到议事预算上限，已停止调度。", At: now(), Issue: session.ID, Failed: true, Mode: "error"})
		a.save("预算停止议事", "")
		return nil
	}

	index, request := q.Role, session.Topic
	var stage string
	var delegated bool
	maxRetries := w.MaxRetries
	if maxRetries <= 0 {
		// Preserve 1 default manual retry for unconfigured/legacy workspaces
		maxRetries = 1
	}
	if maxRetries > 5 {
		maxRetries = 5
	}
	attemptCount := 1
	switch q.Op {
	case "mention":
		if q.Text == "" {
			return errors.New("请选择角色并输入要委派的内容")
		}
		delegated, request, stage = true, q.Text, "对话"
		if !session.Approved && session.Step < len(stages) {
			stage = stages[session.Step]
		}
		if session.Direct {
			stage = "私聊"
		}
	case "again":
		n := len(session.Messages)
		if n < 2 || index < 0 || index >= len(w.Roles) {
			return errors.New("无可重试席位")
		}
		last := &session.Messages[n-1]
		if !last.Failed || !last.Retryable || last.RetryRole != index || last.Who != w.Roles[index].Name || last.Issue != session.ID {
			return errors.New(fmt.Sprintf("已达最大重试次数（%d/%d）或当前没有可重试的失败席位", max(0, last.Attempts-1), maxRetries))
		}
		stage = last.Stage
		if last.Attempts > 0 {
			attemptCount = last.Attempts + 1
		} else {
			attemptCount = 2
		}
		if last.Delegated {
			delegated = true
			for i := n - 2; i >= 0; i-- {
				prev := session.Messages[i]
				if prev.Issue != session.ID {
					break
				}
				if prev.Who == "我" {
					request = prev.Text
					break
				}
			}
		}
	case "step":
		seats := session.Seats
		if len(seats) == 0 {
			for i, r := range w.Roles {
				if r.Read {
					seats = append(seats, i)
				}
			}
		}
		if len(seats) == 0 {
			return errors.New("请先启用议事角色")
		}
		index = seats[session.Step%len(seats)]
		stage = stages[session.Step]
	default:
		return errors.New("未知议事操作")
	}
	if index < 0 || index >= len(w.Roles) || !w.Roles[index].Read {
		return errors.New("参会角色的读取权限已撤销")
	}
	if len(session.Seats) > 0 && q.Op != "step" {
		seated := false
		for _, seat := range session.Seats {
			if seat == index {
				seated = true
				break
			}
		}
		if !seated {
			return errors.New("该角色未加入当前会话")
		}
	}
	if q.Op == "mention" {
		userStage := "委派"
		if session.Direct {
			userStage = "私聊"
		}
		session.Messages = append(session.Messages, Message{Who: "我", Stage: userStage, Text: request, At: now(), Issue: session.ID, ReplyTo: q.ReplyTo})
	} else if q.Op == "again" {
		session.Messages[len(session.Messages)-1].Retryable = false
	} else {
		session.Step++
	}
	r := w.Roles[index]
	route := a.route(r)
	session.Calls++
	tokenLimit := 10000
	if w.MaxTokens > 0 {
		tokenLimit = min(10000, w.MaxTokens-session.Tokens)
	}
	answer, err := a.ask(route, stage, request, contextOf(w), tokenLimit, q.TimeoutSec)
	message := Message{Who: r.Name, Model: route.role.Model, Stage: stage, Text: answer, At: now(), Issue: session.ID, Mode: "live", Delegated: delegated}
	if route.base == "" {
		message.Mode = "demo"
	}
	action := "议事阶段完成"
	if q.Op == "again" {
		action = "席位重试"
	} else if session.Direct {
		action = "私聊回复"
	} else if delegated {
		action = "用户提及角色"
	}
	if err != nil {
		reason := strings.TrimSpace(err.Error())
		if reason == "" {
			reason = "未知上游错误"
		}
		if route.key != "" {
			reason = strings.ReplaceAll(reason, route.key, "[REDACTED]")
		}
		retriesUsed := attemptCount - 1
		message.Failed, message.Mode = true, "error"
		message.Error = reason
		message.Attempts = attemptCount
		message.MaxRetries = maxRetries
		if retriesUsed < maxRetries {
			remaining := maxRetries - retriesUsed
			message.Retryable, message.RetryRole = true, index
			message.Text = fmt.Sprintf("请求上游模型失败（原因：%s）。当前可继续手动重试（剩余 %d/%d 次）。", reason, remaining, maxRetries)
			action = "席位失败"
			if delegated {
				action = "提及席位失败"
			}
		} else {
			message.Retryable = false
			message.Text = fmt.Sprintf("席位重试失败，已达最大重试次数（%d/%d），已记录缺席。错误原因：%s", retriesUsed, maxRetries, reason)
			action = "席位重试失败"
		}
	} else if !delegated && stage == "方案合并" {
		session.Decision = answer
	}
	session.Messages = append(session.Messages, message)
	a.save(action, r.Name+" / "+stage)
	return nil
}
func contextOf(w *Workspace) string {
	session := w.ActiveSession()
	if session == nil {
		return ""
	}
	var b strings.Builder
	byTime := make(map[string]int, len(session.Messages))
	for i, m := range session.Messages {
		if m.Failed {
			continue
		}
		if index, ok := byTime[m.ReplyTo]; m.ReplyTo != "" && ok {
			quoted := session.Messages[index]
			fmt.Fprintf(&b, "引用 %s「%.160s」\n", quoted.Who, quoted.Text)
		}
		fmt.Fprintf(&b, "[%s · %s] %s\n", m.Who, m.Stage, m.Text)
		byTime[m.At] = i
	}
	if len(b.String()) > 50000 {
		return b.String()[len(b.String())-50000:]
	}
	return b.String()
}
func isRepo(path string) bool {
	top, e := run("git", "-C", path, "rev-parse", "--show-toplevel")
	if e != nil {
		return false
	}
	root, e := os.Stat(strings.TrimSpace(top))
	if e != nil {
		return false
	}
	target, e := os.Stat(path)
	return e == nil && os.SameFile(root, target)
}
func readFile(w *Workspace, rel string) (string, error) {
	rel = filepath.Clean(rel)
	if filepath.IsAbs(rel) || rel == "." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return "", errors.New("只能读取工作区内文件")
	}
	if strings.HasPrefix(rel, ".env") || strings.Contains(strings.ToLower(rel), "secret") || strings.Contains(strings.ToLower(rel), "credential") || strings.Contains(strings.ToLower(rel), "token") {
		return "", errors.New("该敏感路径禁止进入模型上下文")
	}
	path := filepath.Join(w.Path, rel)
	real, e := filepath.EvalSymlinks(path)
	if e != nil {
		return "", e
	}
	root, e := filepath.EvalSymlinks(w.Path)
	if e != nil || !strings.HasPrefix(strings.ToLower(real+string(os.PathSeparator)), strings.ToLower(root+string(os.PathSeparator))) {
		return "", errors.New("路径越界")
	}
	if _, e = run("git", "-C", w.Path, "check-ignore", "-q", "--", rel); e == nil {
		return "", errors.New("Git 忽略文件禁止进入模型上下文")
	}
	i, e := os.Stat(real)
	if e != nil {
		return "", e
	}
	if !i.Mode().IsRegular() || i.Size() > 1<<20 {
		return "", errors.New("文件类型或尺寸不支持")
	}
	v, e := os.ReadFile(real)
	return string(v), e
}
