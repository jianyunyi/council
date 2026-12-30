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

var defaultRoles = []Role{
	{Name: "DeepSeek", Model: "deepseek-chat", Duty: "提出可落地方案", Scope: "讨论", Read: true},
	{Name: "GPT", Model: "gpt-4.1", Duty: "质疑假设并寻找失败路径", Scope: "讨论", Read: true},
	{Name: "Claude", Model: "claude-sonnet-4", Duty: "独立审查安全和测试", Scope: "讨论", Read: true},
	{Name: "Kimi", Model: "kimi-k2", Duty: "合并意见并解释权衡", Scope: "讨论", Read: true},
}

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
		Exclude:    ".env,.env.*,**/*secret*,**/*credential*,**/*token*",
	}
	a.Spaces = append(a.Spaces, w)
	a.Current = len(a.Spaces) - 1
	a.save("创建工作区", filepath.Base(p))
	return nil
}
func (a *App) ask(route modelRoute, stage, topic, context string, limit, timeoutSec int) (string, error) {
	attempt := 1
	text, _, err := a.askWithTools(route, stage, topic, context, limit, timeoutSec, &attempt)
	return text, err
}

var errTokenBudget = errors.New("会话 token 预算已用完")

func (a *App) askWithTools(route modelRoute, stage, topic, context string, limit, timeoutSec int, attempt *int) (string, []ToolTrace, error) {
	if timeoutSec < 10 || timeoutSec > 300 {
		timeoutSec = 90
	}
	autoRetries := 0
	if w := a.w(); w != nil && w.AutoRetry && stage != "models" && w.MaxRetries > 0 {
		autoRetries = max(0, min(5, w.MaxRetries)-(*attempt-1))
		if session := w.ActiveSession(); session != nil && w.MaxCalls > 0 {
			autoRetries = min(autoRetries, max(0, w.MaxCalls-session.Calls))
		}
	}
	req := map[string]any{
		"Base": route.base, "Key": route.key, "Provider": route.provider, "TimeoutSec": timeoutSec,
		"AutoRetries": autoRetries,
		"Model":       route.role.Model, "Role": route.role.Name, "Skill": route.role.reviewedSkill(),
		"Stage": stage, "Text": topic, "Context": context, "Limit": limit,
	}
	var toolState sync.Mutex
	metered := false
	latestCallMetered := false
	var toolSession *Session
	var usageSession *Session
	if w := a.w(); w != nil && stage != "models" {
		usageSession = w.ActiveSession()
	}
	if w := a.w(); route.base != "" && stage != "models" && stage != "执行" && route.role.Read && w != nil {
		toolSession = w.ActiveSession()
		if summary := workspaceSummaryForSession(w, toolSession, route.key); summary != "" {
			req["Workspace"] = summary
		}
		if toolSession != nil {
			if w.MaxTokens > 0 {
				remaining := w.MaxTokens - toolSession.Tokens
				if remaining <= 0 {
					return "", nil, errTokenBudget
				}
				req["TokenBudget"] = remaining
			}
			bridge, closeBridge, err := a.sandboxBridge(route.role, route.key, &toolState)
			if err != nil {
				return "", nil, err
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
		return "", nil, e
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
			return "", nil, errors.New("找不到模型桥接")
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
		return "", nil, errors.New("找不到模型桥接")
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
		return "", nil, errors.New("模型桥接不可用")
	}
	if e = cmd.Start(); e != nil {
		return "", nil, fmt.Errorf("网关启动失败：%w", e)
	}
	defer func() {
		if usageSession != nil && !latestCallMetered {
			usageSession.recordUsage(nil)
		}
	}()
	var result struct {
		Done       bool
		BudgetStop bool
		Text       string
		Usage      *int
		Error      string
	}
	var traces []ToolTrace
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
			BudgetStop     bool
			Text           string
			Usage          *int
			Error          string
			ToolRound      bool
			AdditionalCall bool
			ToolCall       *ToolTrace
		}
		if err = json.Unmarshal(scan.Bytes(), &v); err != nil {
			_ = cmd.Process.Kill()
			_ = cmd.Wait()
			return "", traces, errors.New("模型响应格式无效")
		}
		if route.key != "" && (strings.Contains(v.Text, route.key) || strings.Contains(v.Error, route.key) || strings.Contains(v.Delta, route.key) || strings.Contains(v.Reason, route.key) || (v.ToolCall != nil && (strings.Contains(v.ToolCall.Summary, route.key) || strings.Contains(v.ToolCall.Error, route.key)))) {
			_ = cmd.Process.Kill()
			_ = cmd.Wait()
			return "", traces, errors.New("模型响应包含凭据，已阻止显示")
		}
		if v.ToolCall != nil {
			tc := *v.ToolCall
			replaced := false
			if tc.ID != "" {
				for i := range traces {
					if traces[i].ID == tc.ID {
						traces[i] = tc
						replaced = true
						break
					}
				}
			}
			if !replaced {
				traces = append(traces, tc)
			}
			if a.sendTool != nil && stage != "models" {
				a.sendTool(tc)
			}
		}
		if toolSession != nil && (v.ToolRound || v.AdditionalCall) {
			toolState.Lock()
			if v.ToolRound {
				toolSession.recordUsage(v.Usage)
				metered = true
				latestCallMetered = true
			}
			if v.AdditionalCall {
				toolSession.Calls++
				latestCallMetered = false
			}
			toolState.Unlock()
		}
		if v.RetryAttempt > 0 && stage != "models" {
			*attempt++
			if w := a.w(); w != nil && w.ActiveSession() != nil {
				toolState.Lock()
				w.ActiveSession().Calls++
				w.ActiveSession().recordUsage(nil)
				latestCallMetered = false
				toolState.Unlock()
			}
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
			result.BudgetStop = v.BudgetStop
			result.Text = v.Text
			result.Usage = v.Usage
			result.Error = v.Error
		}
	}
	if e = scan.Err(); e != nil {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		return "", traces, errors.New("模型响应中断")
	}
	if e = cmd.Wait(); e != nil {
		if result.Error != "" {
			return "", traces, errors.New(result.Error)
		}
		stderrText := strings.TrimSpace(stderrBuf.String())
		if route.key != "" && stderrText != "" {
			stderrText = strings.ReplaceAll(stderrText, route.key, "[REDACTED]")
		}
		if stderrText != "" {
			if len(stderrText) > 200 {
				stderrText = stderrText[:200]
			}
			return "", traces, fmt.Errorf("模型连接失败：%s", stderrText)
		}
		return "", traces, fmt.Errorf("模型连接失败（%v）", e)
	}
	if result.Error != "" {
		return "", traces, errors.New(result.Error)
	}
	if !result.Done {
		return "", traces, errors.New("模型未返回完整结果")
	}
	if usageSession != nil && !metered {
		usageSession.recordUsage(result.Usage)
		latestCallMetered = true
	}
	if result.BudgetStop {
		return result.Text, traces, errTokenBudget
	}
	return result.Text, traces, nil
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
		Round: 1, CreatedAt: created, UpdatedAt: created, UsageKnown: true, UsageTracked: true,
	}
	w.Sessions = append(w.Sessions, s)
	w.ActiveSessionID = s.ID
	a.save("开启私聊", "")
	return nil
}

func (s *Session) requestLimitReached(w *Workspace) bool {
	return (w.MaxCalls > 0 && s.Calls >= w.MaxCalls) || (w.MaxTokens > 0 && s.Tokens >= w.MaxTokens)
}

func (s *Session) recordUsage(usage *int) {
	if usage == nil || *usage < 0 {
		s.UsageKnown = false
		return
	}
	s.Tokens += min(*usage, int(^uint(0)>>1)-s.Tokens)
}

func (s *Session) budgetSummary(w *Workspace) error {
	if w.MaxTokens > 0 && s.Tokens >= w.MaxTokens {
		return fmt.Errorf("本会话已记录 %d tokens，达到设置的 %d 上限，已暂停后续调用。可在顶部「预算」中调高 Token 上限或设为 0（不限额），也可以新建会话。", s.Tokens, w.MaxTokens)
	}
	usage := fmt.Sprintf("%d tokens", s.Tokens)
	if !s.UsageKnown {
		usage = fmt.Sprintf("已记录 %d tokens，总用量未知", s.Tokens)
	}
	return fmt.Errorf("已达到议事预算上限，已停止调度。累计 %d 轮、%d 次请求、%s，已完成 %d/4 个议事阶段。", s.Round, s.Calls, usage, s.Step)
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
		if q.Op == "chat" {
			if (w.MaxRounds > 0 && session.Round >= w.MaxRounds) || session.requestLimitReached(w) {
				return session.budgetSummary(w)
			}
			session.Round++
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
	resumeFinal := q.Op == "step" && !session.Approved && session.Step == len(stages) && session.Decision == ""
	if q.Op == "step" && !resumeFinal && (session.Approved || session.Step >= len(stages)) {
		return errors.New("议事环节已结束")
	}
	if session.requestLimitReached(w) || (w.MaxRounds > 0 && session.Round > w.MaxRounds) {
		return session.budgetSummary(w)
	}

	index, request := q.Role, session.Topic
	var stage string
	var delegated bool
	maxRetries := min(5, max(0, w.MaxRetries))
	attemptCount := 1
	retryIndex := -1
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
	case "relay":
		request = strings.TrimSpace(q.Text)
		if request == "" {
			request = session.Topic
		}
		stage = "协同回应"
	case "step":
		if resumeFinal {
			break
		}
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
	case "again":
	default:
		return errors.New("未知议事操作")
	}
	if resumeFinal || q.Op == "again" {
		for i := len(session.Messages) - 1; i >= 0; i-- {
			m := &session.Messages[i]
			if m.Issue != session.ID || !m.Failed || m.Retried || m.Mode == "budget" {
				continue
			}
			seat := m.RetryRole
			if m.RetryText == "" && !m.Retryable {
				seat = roleIndex(w, m.Who)
			}
			if resumeFinal {
				if m.Stage != stages[len(stages)-1] || m.Delegated {
					continue
				}
			} else if !m.Retryable || seat != index || (q.ID != "" && q.ID != m.At) {
				continue
			}
			attempts := max(1, m.Attempts)
			if attempts > maxRetries {
				return fmt.Errorf("已达该席位最大重试次数（%d/%d），可调整重试额度后继续", attempts-1, maxRetries)
			}
			retryIndex, index, stage, delegated, attemptCount = i, seat, m.Stage, m.Delegated, attempts+1
			if m.RetryText != "" {
				request = m.RetryText
			} else if delegated || stage == "协同回应" {
				for j := i - 1; j >= 0; j-- {
					prev := session.Messages[j]
					if prev.Issue == session.ID && prev.Who == "我" {
						request = prev.Text
						break
					}
				}
			}
			break
		}
		if retryIndex < 0 {
			return errors.New("当前没有可重试的失败席位")
		}
	}
	if index < 0 || index >= len(w.Roles) || !w.Roles[index].Read {
		return errors.New("参会角色的读取权限已撤销")
	}
	if len(session.Seats) > 0 && (q.Op != "step" || resumeFinal) {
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
	} else if retryIndex >= 0 {
		session.Messages[retryIndex].Retryable = false
		session.Messages[retryIndex].Retried = true
	} else if q.Op == "step" {
		session.Step++
	}
	r := w.Roles[index]
	route := a.route(r)
	session.Calls++
	tokenLimit := 10000
	if w.MaxTokens > 0 {
		tokenLimit = min(10000, w.MaxTokens-session.Tokens)
	}
	answer, toolCalls, err := a.askWithTools(route, stage, request, contextOfForRequest(w, request), tokenLimit, q.TimeoutSec, &attemptCount)
	if err == nil && !delegated && stage == "方案合并" && strings.TrimSpace(answer) == "" {
		err = errors.New("模型未返回合并方案")
	}
	message := Message{Who: r.Name, Model: route.role.Model, Stage: stage, Text: answer, At: now(), Issue: session.ID, Mode: "live", Delegated: delegated, ToolCalls: toolCalls}
	if route.base == "" {
		message.Mode = "demo"
	}
	action := "议事阶段完成"
	if retryIndex >= 0 {
		action = "席位重试"
	} else if q.Op == "relay" {
		action = "AI 接力回应"
	} else if session.Direct {
		action = "私聊回复"
	} else if delegated {
		action = "用户提及角色"
	}
	if errors.Is(err, errTokenBudget) {
		// A partial tool turn must not advance the meeting or become a decision.
		if retryIndex >= 0 {
			previous := &session.Messages[retryIndex]
			previous.Retried = false
			previous.Retryable = true
		} else if q.Op == "step" {
			session.Step--
		}
		message.Failed, message.Mode = true, "budget"
		message.Text = strings.TrimSpace(answer + "\n\n" + session.budgetSummary(w).Error())
		message.RetryRole, message.RetryText = index, request
		action = "会话 token 预算用完"
	} else if err != nil {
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
		action = "席位失败"
		message.Attempts = attemptCount
		message.MaxRetries = maxRetries
		message.RetryRole, message.RetryText = index, request
		if session.requestLimitReached(w) {
			message.Text = fmt.Sprintf("请求失败（原因：%s）。%s", reason, session.budgetSummary(w))
		} else if maxRetries == 0 {
			message.Text = fmt.Sprintf("请求失败，重试已关闭，已记录缺席。错误原因：%s", reason)
		} else if retriesUsed < maxRetries {
			remaining := maxRetries - retriesUsed
			message.Retryable = true
			message.Text = fmt.Sprintf("请求上游模型失败（原因：%s）。当前可继续手动重试（剩余 %d/%d 次）。", reason, remaining, maxRetries)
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
func workspaceSummaryForSession(w *Workspace, session *Session, secret string) string {
	if w == nil || strings.TrimSpace(w.Path) == "" {
		return ""
	}
	if session != nil {
		for _, m := range session.Messages {
			if !m.Failed && m.Who != "我" && m.Who != "Council" {
				return workspaceBriefSummary(w)
			}
		}
	}
	return workspaceSummary(w, secret)
}

var fencedCodeBlockRe = regexp.MustCompile("(?s)```[^\\n]*\\n.*?```")

func summarizeContextText(text string, maxBytes int) string {
	clean := strings.ReplaceAll(strings.TrimSpace(text), "\r\n", "\n")
	if clean == "" {
		return ""
	}
	clean = fencedCodeBlockRe.ReplaceAllStringFunc(clean, func(block string) string {
		if len(block) <= 220 {
			return block
		}
		return "[代码块已省略]"
	})
	if len(clean) <= maxBytes {
		return clean
	}
	lines := strings.Split(clean, "\n")
	var highlights []string
	var fallback []string
	for _, raw := range lines {
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "#") ||
			strings.HasPrefix(line, "- ") ||
			strings.HasPrefix(line, "* ") ||
			strings.Contains(line, "结论") ||
			strings.Contains(line, "建议") ||
			strings.Contains(line, "总结") ||
			strings.Contains(line, "风险") {
			highlights = append(highlights, line)
		} else {
			fallback = append(fallback, line)
		}
	}
	selected := highlights
	if len(selected) == 0 {
		selected = fallback
	} else if len(fallback) > 0 && len(selected) < 3 {
		selected = append([]string{fallback[0]}, selected...)
	}
	joined := strings.Join(selected, "\n")
	if len(joined) > maxBytes {
		return strings.TrimSpace(truncateUTF8(joined, maxBytes)) + " …[摘要]"
	}
	return joined + " …[摘要]"
}

func contextOf(w *Workspace) string {
	return contextOfForRequest(w, "")
}

func contextOfForRequest(w *Workspace, currentRequest string) string {
	session := w.ActiveSession()
	if session == nil {
		return ""
	}
	mode := strings.TrimSpace(w.ContextMode)
	if mode == "" {
		mode = "summary"
	}
	trimmedReq := strings.TrimSpace(currentRequest)

	// Collect valid (non-failed) indices and track the last AI response index
	var valid []int
	lastAIIndex := -1
	lastUserIdx := -1
	topicIndex := -1
	for i, m := range session.Messages {
		if m.Failed {
			continue
		}
		valid = append(valid, i)
		if topicIndex < 0 && m.Who == "我" && m.Stage == "议题" {
			topicIndex = i
		}
		if m.Who == "我" {
			lastUserIdx = i
		} else if m.Who != "Council" {
			lastAIIndex = i
		}
	}
	if len(valid) == 0 {
		return ""
	}

	lastMsgIdx := valid[len(valid)-1]
	dedupLastUser := func(idx int) bool {
		if idx != lastUserIdx || trimmedReq == "" {
			return false
		}
		m := session.Messages[idx]
		return m.Who == "我" && strings.TrimSpace(m.Text) == trimmedReq
	}

	var b strings.Builder
	byTime := make(map[string]int, len(session.Messages))
	for _, i := range valid {
		m := session.Messages[i]
		byTime[m.At] = i
	}

	for _, i := range valid {
		m := session.Messages[i]
		isTopic := i == topicIndex
		isLastAI := i == lastAIIndex
		isLastUser := m.Who == "我" && i == lastMsgIdx

		if mode == "last_only" {
			if !isTopic && !isLastAI && !(isLastUser && m.ReplyTo != "") {
				continue
			}
		}

		// Preserve explicit quote reference even if trailing message body is deduplicated
		if index, ok := byTime[m.ReplyTo]; m.ReplyTo != "" && ok {
			quoted := session.Messages[index]
			fmt.Fprintf(&b, "引用 %s「%.160s」\n", quoted.Who, quoted.Text)
		}

		if dedupLastUser(i) {
			continue
		}

		body := m.Text
		switch mode {
		case "full":
			// Keep full message text (only trailing duplicate request is stripped above)
		case "last_only":
			if isTopic && len(body) > 400 {
				body = strings.TrimSpace(truncateUTF8(body, 400)) + " …[摘要]"
			} else if isLastAI && len(body) > 1600 {
				body = summarizeContextText(body, 1600)
			}
		default: // "summary"
			if isTopic && len(body) > 1000 {
				body = strings.TrimSpace(truncateUTF8(body, 1000)) + " …[摘要]"
			} else if m.Who != "我" && m.Who != "Council" {
				if isLastAI {
					if len(body) > 1800 {
						body = summarizeContextText(body, 1800)
					}
				} else {
					body = summarizeContextText(body, 320)
				}
			}
		}
		fmt.Fprintf(&b, "[%s · %s] %s\n", m.Who, m.Stage, body)
	}

	maxTotal := 12000
	if mode == "full" {
		maxTotal = 50000
	} else if mode == "last_only" {
		maxTotal = 4000
	}
	res := b.String()
	if len(res) > maxTotal {
		tail := res[len(res)-maxTotal:]
		if idx := strings.IndexByte(tail, '\n'); idx >= 0 && idx+1 < len(tail) {
			tail = tail[idx+1:]
		}
		return tail
	}
	return res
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
