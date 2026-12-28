package main

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var rid = regexp.MustCompile(`^[A-Za-z0-9._/-]+$`)
var containerReady = dockerReady

func run(name string, args ...string) (string, error) {
	c := exec.Command(name, args...)
	return runCommand(c)
}
func runDir(dir, name string, args ...string) (string, error) {
	c := exec.Command(name, args...)
	c.Dir = dir
	return runCommand(c)
}
func runCommand(c *exec.Cmd) (string, error) {
	configureBackgroundProcess(c)
	var b bytes.Buffer
	c.Stdout = &b
	c.Stderr = &b
	e := c.Run()
	if e != nil {
		m := strings.TrimSpace(b.String())
		if len(m) > 500 {
			m = m[:500]
		}
		return m, e
	}
	return b.String(), nil
}
func files(w *Workspace) []string {
	var out []string
	session := w.ActiveSession()
	if session == nil {
		return out
	}
	for _, t := range w.Tasks {
		if t.Issue == session.ID && t.Status != "merged" && t.Status != "discarded" {
			out = append(out, t.Files...)
		}
	}
	return out
}
func (a *App) work(q Request) (resultErr error) {
	var err error
	w := a.w()
	session := w.ActiveSession()
	if session == nil {
		return errors.New("请先提出议题")
	}
	switch q.Op {
	case "task":
		if !session.Approved || q.Role < 0 || q.Role >= len(w.Roles) || q.Text == "" {
			return errors.New("议事须先获用户裁决，并指定角色与任务")
		}
		r := w.Roles[q.Role]
		if !r.Write {
			return errors.New("该角色没有工作树写入权限")
		}
		head, e := run("git", "-C", w.Path, "rev-parse", "HEAD")
		if e != nil {
			return errors.New("共享工作区须有初始 Git commit 才能建任务工作树")
		}
		base := strings.TrimSpace(head)
		id := fmt.Sprintf("%s-%d", session.ID, len(w.Tasks)+1)
		branch := "council/" + id
		if !rid.MatchString(branch) {
			return errors.New("分支名称无效")
		}
		dir := filepath.Join(filepath.Dir(w.Path), "."+filepath.Base(w.Path)+"-council", "worktrees", id)
		if _, e = os.Stat(dir); e == nil {
			return errors.New("工作树目录已存在")
		}
		if _, e = run("git", "-C", w.Path, "worktree", "add", "-b", branch, dir, base); e != nil {
			return fmt.Errorf("Git worktree 创建失败")
		}
		t := Task{ID: id, Issue: session.ID, Name: r.Name, Model: a.route(r).role.Model, Title: q.Text, Dir: dir, Branch: branch, Base: base, Status: "isolated", Decision: hash(session.Decision)}
		w.Tasks = append(w.Tasks, t)
		a.save("隔离工作树", r.Name+" / "+branch)
		return nil
	case "execute":
		i := taskIndex(w, q.ID)
		if i < 0 {
			return errors.New("找不到执行任务")
		}
		t := &w.Tasks[i]
		if t.Status != "isolated" {
			return errors.New("任务状态不允许执行")
		}
		r := role(w, t.Name)
		if !r.Write {
			return errors.New("角色缺少工作树写入权限")
		}
		if !r.Run {
			return errors.New("角色缺少代码执行权限")
		}
		if !r.Read {
			return errors.New("角色缺少方案读取权限")
		}
		if (w.MaxCalls > 0 && session.Calls >= w.MaxCalls) || (w.MaxTokens > 0 && session.Tokens >= w.MaxTokens) {
			return errors.New("已达到议事预算上限")
		}
		context := "已裁决方案：" + session.Decision + "\n任务：" + t.Title + "\n仅在该工作树创建或修改必要源码。"
		session.Calls++
		defer func() {
			if resultErr != nil {
				a.save("任务生成失败", t.ID+": "+resultErr.Error())
			}
		}()
		route := a.route(r)
		t.Model = route.role.Model
		execLimit := 4000
		if w.MaxTokens > 0 {
			execLimit = min(4000, w.MaxTokens-session.Tokens)
		}
		s, e := a.ask(route, "执行", t.Title, context, execLimit, q.TimeoutSec)
		if e != nil {
			return fmt.Errorf("AI 生成任务变更失败：%w", e)
		}
		var plan struct {
			Files []struct {
				Path, Content  string
				DesignDocument *bool
			}
			Test string
		}
		if e = jsonUnmarshal(s, &plan); e != nil {
			return errors.New("角色未返回有效结构化变更")
		}
		if len(plan.Files) == 0 || len(plan.Files) > 32 {
			return errors.New("变更文件数超出限制")
		}
		t.Files = nil
		designs := make(map[string]bool)
		for _, f := range plan.Files {
			p := filepath.Clean(f.Path)
			if filepath.IsAbs(p) || p == "." || strings.HasPrefix(p, ".."+string(os.PathSeparator)) || strings.ContainsAny(f.Content, "\x00") {
				return errors.New("文件路径或内容非法")
			}
			dst := filepath.Join(t.Dir, p)
			if err = os.MkdirAll(filepath.Dir(dst), 0750); err != nil {
				return err
			}
			if err = atomicWrite(dst, []byte(f.Content)); err != nil {
				return err
			}
			t.Files = append(t.Files, p)
			if route.base != "" {
				if f.DesignDocument != nil {
					designs[p] = *f.DesignDocument
				} else {
					designs[p] = designFilename(p)
				}
			}
		}
		t.DesignFiles = changedDesignFiles(t.Dir, designs)
		t.Test = plan.Test
		t.Status = "written"
		t.Output = "等待用户在隔离容器中批准并运行"
		a.save("角色写入工作树", r.Name+" / "+hash(strings.Join(t.Files, "|")))
		return nil
	case "test":
		i := taskIndex(w, q.ID)
		if i < 0 {
			return errors.New("找不到测试任务")
		}
		t := &w.Tasks[i]
		if t.Status != "written" {
			return errors.New("只有已写入任务可以运行测试")
		}
		if !role(w, t.Name).Run {
			return errors.New("角色缺少运行权限")
		}
		if !session.Approved || session.Direct {
			return errors.New("任务须先获用户裁决")
		}
		parts, err := sandboxTestCommand(t.Test)
		if err != nil {
			return err
		}
		if !containerReady() {
			return errors.New("隔离容器不可用，保持代码未运行。请启动 Docker Desktop 后重试")
		}
		image := os.Getenv("COUNCIL_RUNNER_IMAGE")
		if image == "" {
			image = "node:22-alpine"
		}
		args := []string{"run", "--rm", "--pull=never", "--network", "none", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--pids-limit", "128", "--memory", "1g", "--cpus", "2", "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m", "-v", t.Dir + ":/workspace:rw", "-w", "/workspace"}
		args = append(args, image)
		args = append(args, parts...)
		output, runErr := run("docker", args...)
		if len(output) > 12000 {
			output = output[:12000]
		}
		t.Output = output
		if runErr != nil {
			a.save("隔离容器测试失败", t.Name+" / "+hash(output))
			return fmt.Errorf("隔离容器测试失败：%s", strings.TrimSpace(output))
		}
		t.Status = "tested"
		a.save("隔离容器测试通过", t.Name+" / "+hash(output))
		return nil
	case "inspect":
		i := taskIndex(w, q.ID)
		if i < 0 {
			return errors.New("找不到任务")
		}
		t := &w.Tasks[i]
		out, e := run("git", "-C", t.Dir, "diff", "--no-ext-diff", "--")
		if e != nil {
			return errors.New("变更检查失败")
		}
		status, e := run("git", "-C", t.Dir, "status", "--porcelain", "--untracked-files=all")
		if e != nil {
			return errors.New("工作树状态检查失败")
		}
		for _, line := range strings.Split(strings.TrimRight(status, "\r\n"), "\n") {
			if len(line) < 4 || (line[0] != '?' && line[1] != '?') {
				continue
			}
			name := strings.TrimSpace(line[3:])
			if name == "" || filepath.IsAbs(name) || strings.HasPrefix(filepath.Clean(name), "..") {
				continue
			}
			content, readErr := os.ReadFile(filepath.Join(t.Dir, name))
			if readErr != nil {
				return errors.New("无法读取未跟踪变更")
			}
			if bytes.IndexByte(content, 0) >= 0 {
				return errors.New("二进制未跟踪文件不支持审查")
			}
			rows := strings.Split(strings.TrimSuffix(string(content), "\n"), "\n")
			if len(content) == 0 {
				rows = nil
			}
			one := fmt.Sprintf("diff --git a/%s b/%s\nnew file mode 100644\n--- /dev/null\n+++ b/%s\n@@ -0,0 +1,%d @@\n", name, name, name, len(rows))
			for _, row := range rows {
				one += "+" + row + "\n"
			}
			if len(content) > 0 && content[len(content)-1] != '\n' {
				one += "\\ No newline at end of file\n"
			}
			out += one
		}
		if len(out) > 200000 {
			return errors.New("差异过大，需要拆分")
		}
		t.Diff = out
		if len(out) == 0 {
			return errors.New("工作树中没有可审查变更")
		}
		for _, f := range t.Files {
			b, e := os.ReadFile(filepath.Join(t.Dir, f))
			if e == nil {
				sum := sha256.Sum256(b)
				t.Tree += fmt.Sprintf("%s:%x ", f, sum[:8])
			}
		}
		t.Status = "review"
		t.Output = "已读取差异和文件摘要。请逐项审查"
		a.save("审查工作树差异", t.Name+" / "+hash(out))
		return nil
	case "commit":
		i := taskIndex(w, q.ID)
		if i < 0 {
			return errors.New("找不到任务")
		}
		t := &w.Tasks[i]
		if t.Status != "review" || t.Diff == "" {
			return errors.New("先审查差异")
		}
		if !role(w, t.Name).Commit {
			return errors.New("角色缺少本地提交权限")
		}
		head, e := run("git", "-C", t.Dir, "rev-parse", "HEAD")
		if e != nil || strings.TrimSpace(head) != t.Base {
			return errors.New("工作树基线变化")
		}
		for _, f := range t.Files {
			path := filepath.Join(t.Dir, f)
			info, statErr := os.Stat(path)
			if statErr != nil || !info.Mode().IsRegular() || info.Size() == 0 {
				return fmt.Errorf("提交文件无效：%s (%v)", path, statErr)
			}
			// Stage the reviewed bytes via the Git index API. This avoids pathspec
			// interpretation differences across Windows Git installations.
			if _, e = runDir(t.Dir, "git", "add", "-f", "--", filepath.Join(t.Dir, f)); e != nil {
				return fmt.Errorf("添加变更失败：%s", e.Error())
			}
		}
		staged, e := runDir(t.Dir, "git", "diff", "--cached", "--name-only")
		if e != nil || strings.TrimSpace(staged) == "" {
			status, _ := runDir(t.Dir, "git", "status", "--porcelain", "--untracked-files=all")
			return fmt.Errorf("Git 暂存为空：worktree=%s files=%v status=%q error=%v", t.Dir, t.Files, status, e)
		}
		if out, commitErr := runDir(t.Dir, "git", "-c", "user.name=Council", "-c", "user.email=council@localhost", "commit", "-m", "Council: "+t.Title); commitErr != nil {
			return fmt.Errorf("本地提交失败：%s", strings.TrimSpace(out))
		}
		v, e := runDir(t.Dir, "git", "rev-parse", "HEAD")
		if e != nil {
			return e
		}
		t.Commit = strings.TrimSpace(v)
		t.Status = "committed"
		t.Output = "提交已创建，尚未合并"
		a.save("用户授权本地提交", t.Commit)
		return nil
	case "merge":
		i := taskIndex(w, q.ID)
		if i < 0 {
			return errors.New("找不到任务")
		}
		t := &w.Tasks[i]
		if t.Status != "committed" || !validCommit(t) {
			return errors.New("提交或来源审计无效")
		}
		head, e := run("git", "-C", w.Path, "rev-parse", "HEAD")
		if e != nil || strings.TrimSpace(head) != t.Base {
			return errors.New("共享工作区已变化。请在新基线创建任务")
		}
		if _, e = run("git", "-C", w.Path, "merge", "--no-ff", t.Commit, "-m", "Council: "+t.Title); e != nil {
			return errors.New("合并失败或冲突；共享工作区未保证处于干净状态，请检查 git status")
		}
		t.Status = "merged"
		a.save("用户授权合入共享工作区", t.Commit)
		return nil
	case "discard":
		i := taskIndex(w, q.ID)
		if i < 0 {
			return errors.New("找不到任务")
		}
		t := &w.Tasks[i]
		if t.Status == "committed" || t.Status == "merged" {
			return errors.New("提交任务不可自动删除")
		}
		_, _ = run("git", "-C", w.Path, "worktree", "remove", "--force", t.Dir)
		_, _ = run("git", "-C", w.Path, "branch", "-D", t.Branch)
		t.Status = "discarded"
		a.save("丢弃独立工作树", t.ID)
		return nil
	default:
		return errors.New("未知任务操作")
	}
}
func taskIndex(w *Workspace, id string) int {
	if w == nil || w.ActiveSession() == nil {
		return -1
	}
	for i, t := range w.Tasks {
		if t.ID == id && t.Issue == w.ActiveSessionID {
			return i
		}
	}
	return -1
}
func roleIndex(w *Workspace, name string) int {
	for i, r := range w.Roles {
		if r.Name == name {
			return i
		}
	}
	return -1
}
func role(w *Workspace, name string) Role {
	i := roleIndex(w, name)
	if i < 0 {
		return Role{}
	}
	return w.Roles[i]
}
func validCommit(t *Task) bool {
	out, e := run("git", "-C", t.Dir, "rev-parse", "HEAD")
	return e == nil && strings.TrimSpace(out) == t.Commit
}
func sandboxTestCommand(command string) ([]string, error) {
	if strings.TrimSpace(command) == "" || len(command) > 2000 || strings.ContainsAny(command, "\x00\r\n;&|`$><") {
		return nil, errors.New("任务没有有效的单行测试命令")
	}
	parts := strings.Fields(command)
	if len(parts) < 2 || parts[0] != "node" || !filepath.IsLocal(parts[1]) || strings.HasPrefix(parts[1], "-") || filepath.Ext(parts[1]) != ".mjs" {
		return nil, errors.New("仅允许执行工作树内的 Node.js .mjs 测试文件")
	}
	parts[1] = filepath.ToSlash(filepath.Clean(parts[1]))
	return parts, nil
}
func dockerReady() bool {
	_, e := run("docker", "info", "--format", "{{.ServerVersion}}")
	return e == nil
}
func atomicWrite(p string, data []byte) error {
	temp := p + ".tmp-" + time.Now().Format("150405.000000000")
	f, e := os.OpenFile(temp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return e
	}
	_, e = f.Write(data)
	if e == nil {
		e = f.Sync()
	}
	f.Close()
	if e != nil {
		os.Remove(temp)
		return e
	}
	return os.Rename(temp, p)
}
