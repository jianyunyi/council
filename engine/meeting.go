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
	"strings"
)

var defaultRoles = []Role{{"DeepSeek", "deepseek-chat", "提出可落地方案", "", "讨论", true, false, false, false, false}, {"GPT", "gpt-4.1", "质疑假设并寻找失败路径", "", "讨论", true, false, false, false, false}, {"Claude", "claude-sonnet-4", "独立审查安全和测试", "", "讨论", true, false, false, false, false}, {"Kimi", "kimi-k2", "合并意见并解释权衡", "", "讨论", true, false, false, false, false}}

func (a *App) create(q Request) error {
	p := filepath.Clean(q.Path)
	if !filepath.IsAbs(p) || q.Text == "" || strings.ContainsRune(p, 0) {
		return errors.New("请输入绝对文件夹路径和名称")
	}
	if q.Op == "import" && !isRepo(p) {
		return errors.New("请选择 Git 仓库根目录")
	}
	if _, e := os.Stat(p); os.IsNotExist(e) {
		if e = os.MkdirAll(p, 0750); e != nil {
			return e
		}
	}
	if !isRepo(p) {
		if _, e := run("git", "-C", p, "init", "-b", "main"); e != nil {
			return e
		}
	}
	if !isRepo(p) {
		return errors.New("工作区无法建立独立 Git 根目录")
	}
	w := &Workspace{Name: q.Text, Path: p, Issue: id(), Roles: append([]Role(nil), defaultRoles...), MaxRounds: 3, MaxCalls: 12, MaxTokens: 10000, Exclude: ".env,.env.*,**/*secret*,**/*credential*,**/*token*"}
	a.Spaces = append(a.Spaces, w)
	a.Current = len(a.Spaces) - 1
	a.save("创建工作区", filepath.Base(p))
	return nil
}
func (a *App) ask(role Role, stage, topic, context string, limit int) (string, error) {
	req := map[string]any{"Base": a.Base, "Model": role.Model, "Key": a.key, "Role": role.Name, "Stage": stage, "Text": topic, "Context": context, "Skill": role.Skill, "Limit": limit}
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
	cmd := exec.CommandContext(contextpkg(), node, bridge)
	cmd.Dir = runDir
	cmd.Stdin = bytes.NewReader(data)
	cmd.Stderr = &bytes.Buffer{}
	pipe, e := cmd.StdoutPipe()
	if e != nil {
		return "", errors.New("模型桥接不可用")
	}
	if e = cmd.Start(); e != nil {
		return "", fmt.Errorf("网关连接失败")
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
			Delta string
			Done  bool
			Text  string
			Usage int
			Error string
		}
		if err = json.Unmarshal(scan.Bytes(), &v); err != nil {
			_ = cmd.Process.Kill()
			return "", errors.New("模型响应格式无效")
		}
		if v.Delta != "" {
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
		return "", errors.New("模型连接失败")
	}
	if result.Error != "" {
		return "", errors.New(result.Error)
	}
	if !result.Done {
		return "", errors.New("模型未返回完整结果")
	}
	if w := a.w(); w != nil {
		w.Tokens += result.Usage
	}
	return result.Text, nil
}

var contextpkg = context.Background

func (a *App) meeting(q Request) error {
	w := a.w()
	if q.Op == "mention" {
		if q.Role < 0 || q.Role >= len(w.Roles) || strings.TrimSpace(q.Text) == "" {
			return errors.New("请选择角色并输入要委派的内容")
		}
		if w.Approved || w.Step >= 4 {
			return errors.New("议事已结束，不能继续委派发言")
		}
		if w.Calls >= w.MaxCalls || w.Round > w.MaxRounds || w.Tokens >= w.MaxTokens {
			return errors.New("已达到议事预算上限")
		}
		r := w.Roles[q.Role]
		if !r.Read {
			return errors.New("该角色没有读取议事上下文的权限")
		}
		w.Messages = append(w.Messages, Message{"我", "", "委派", q.Text, now(), w.Issue, false})
		stage := []string{"提案", "质询", "独立评审", "方案合并"}[min(w.Step, 3)]
		w.Calls++
		answer, err := a.ask(r, stage, q.Text, contextOf(w), min(10000, w.MaxTokens-w.Tokens))
		if err != nil {
			w.Messages = append(w.Messages, Message{r.Name, r.Model, stage, "席位暂不可用，可重试一次。", now(), w.Issue, true})
			a.save("提及席位失败", r.Name+" / "+stage)
			return nil
		}
		w.Messages = append(w.Messages, Message{r.Name, r.Model, stage, answer, now(), w.Issue, false})
		a.save("用户提及角色", r.Name+" / "+stage)
		return nil
	}
	if q.Op == "chat" || q.Op == "note" {
		if q.Text == "" || q.Text == "/stop" {
			return errors.New("内容为空")
		}
		w.Messages = append(w.Messages, Message{"我", "", "补充意见", q.Text, now(), w.Issue, false})
		a.save("用户补充议事", hash(q.Text))
		return nil
	}
	if q.Op == "again" {
		if q.Role < 0 || q.Role >= len(w.Roles) || len(w.Messages) == 0 {
			return errors.New("无可重试席位")
		}
		m := w.Messages[len(w.Messages)-1]
		if m.Who != w.Roles[q.Role].Name || m.Issue != w.Issue || !m.Failed {
			return errors.New("只能重试最后失败的席位")
		}
		m.Failed = false
		w.Messages = w.Messages[:len(w.Messages)-1]
		w.Calls++
		s, e := a.ask(w.Roles[q.Role], m.Stage, w.Topic, contextOf(w), min(10000, w.MaxTokens-w.Tokens))
		if e != nil {
			m.Failed = true
			w.Messages = append(w.Messages, m)
			a.save("席位重试失败", w.Roles[q.Role].Name)
			return e
		}
		m.Text = s
		m.At = now()
		w.Messages = append(w.Messages, m)
		a.save("席位重试", w.Roles[q.Role].Name+" / "+m.Stage)
		return nil
	}
	if q.Op == "approve" {
		if w.Step != 4 || summary(w) == "" {
			return errors.New("议事提案及独立评审完成后才能裁决")
		}
		w.Approved = true
		w.Decision = summary(w)
		a.save("用户裁决通过", hash(w.Decision))
		return nil
	}
	if q.Op != "step" {
		return errors.New("未知议事操作")
	}
	if w.Step >= 4 || w.Approved {
		return errors.New("议事环节已结束")
	}
	if w.Calls >= w.MaxCalls || w.Round > w.MaxRounds || w.Tokens >= w.MaxTokens {
		w.Step = 4
		w.Messages = append(w.Messages, Message{"Council", "", "预算停止", "达到议事预算上限，等待用户裁决。", now(), w.Issue, true})
		a.save("预算停止议事", "")
		return nil
	}
	n := w.Step
	names := []string{"提案", "质询", "独立评审", "方案合并"}
	stage := names[n]
	seats := w.Seats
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
	index := seats[n%len(seats)]
	if index < 0 || index >= len(w.Roles) || !w.Roles[index].Read {
		return errors.New("参会角色的读取权限已撤销")
	}
	r := w.Roles[index]
	w.Calls++
	s, e := a.ask(r, stage, w.Topic, contextOf(w), min(10000, w.MaxTokens-w.Tokens))
	if e != nil {
		w.Messages = append(w.Messages, Message{r.Name, r.Model, stage, "席位暂不可用，可重试一次或继续其他席位。", now(), w.Issue, true})
		a.save("席位失败", r.Name+" / "+stage)
		return nil
	}
	w.Messages = append(w.Messages, Message{r.Name, r.Model, stage, s, now(), w.Issue, false})
	w.Step = n + 1
	if n == 3 {
		w.Step = 4
		w.Decision = s
	}
	a.save("议事阶段完成", stage+" / "+r.Name)
	return nil
}
func contextOf(w *Workspace) string {
	var b strings.Builder
	for _, m := range w.Messages {
		if m.Issue != w.Issue {
			continue
		}
		fmt.Fprintf(&b, "[%s · %s] %s\n", m.Who, m.Stage, m.Text)
	}
	if len(b.String()) > 50000 {
		return b.String()[len(b.String())-50000:]
	}
	return b.String()
}
func summary(w *Workspace) string {
	for i := len(w.Messages) - 1; i >= 0; i-- {
		if w.Messages[i].Issue == w.Issue && w.Messages[i].Stage == "方案合并" && !w.Messages[i].Failed {
			return w.Messages[i].Text
		}
	}
	return ""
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
