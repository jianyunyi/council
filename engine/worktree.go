package main

import (
	"bytes"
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
		target, _ := run("git", "-C", w.Path, "symbolic-ref", "--quiet", "--short", "HEAD")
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
		seat := q.Role
		t := Task{ID: id, Issue: session.ID, Name: r.Name, Model: a.route(r).role.Model, Title: q.Text, Dir: dir, Branch: branch, Base: base, Target: strings.TrimSpace(target), Status: "isolated", Decision: hash(session.Decision), OwnerSeat: &seat, Provenance: &TaskProvenance{}}
		for i := len(w.Events) - 1; i >= 0; i-- {
			event := w.Events[i]
			if event.Issue == t.Issue && event.Action == "用户裁决通过" && event.Detail == t.Decision {
				t.Provenance.DecisionEvent = event.Hash
				break
			}
		}
		w.Tasks = append(w.Tasks, t)
		a.save("隔离工作树", t.creationEvidence(), func(event string) { t.Provenance.CreatedEvent = event })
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
		r := w.taskRole(t)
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
				a.save("任务生成失败", t.ID)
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
			if !filepath.IsLocal(p) || p == "." || sensitiveDocumentPath(filepath.ToSlash(p), w.Exclude) || strings.ContainsAny(f.Content, "\x00") {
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
		if t.Provenance == nil {
			t.Provenance = &TaskProvenance{}
		}
		_, generatedDiff, snapshotErr := taskSnapshot(t)
		if snapshotErr == nil {
			t.Provenance.GeneratedDigest = hash(generatedDiff)
			t.Provenance.GeneratedBlocks = diffBlocks(generatedDiff)
		}
		t.Status = "written"
		t.Output = "等待用户在隔离容器中批准并运行"
		if snapshotErr != nil {
			t.Output = "变更已写入，未获得生成快照，无法核验远端来源。" + snapshotErr.Error()
		}
		a.save("角色写入工作树", t.generationEvidence(), func(event string) { t.Provenance.GeneratedEvent = event })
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
		if !w.taskRole(t).Run {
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
		return a.runTaskTest(t, func() (string, error) { return run("docker", args...) })
	case "inspect":
		i := taskIndex(w, q.ID)
		if i < 0 {
			return errors.New("找不到任务")
		}
		t := &w.Tasks[i]
		if t.Status != "tested" {
			return errors.New("请先在隔离容器中运行并通过测试")
		}
		tree, diff, e := taskSnapshot(t)
		if e != nil || tree != t.Tree || t.Provenance == nil || t.Provenance.TestedDiff != hash(diff) {
			return a.requireRetest(t)
		}
		t.Tree, t.Diff = tree, diff
		t.Status = "review"
		t.Output = "已读取差异和文件摘要。请逐项审查"
		if t.Provenance == nil {
			t.Provenance = &TaskProvenance{}
		}
		t.Provenance.DiffDigest = hash(diff)
		t.Provenance.ReviewedEvent = ""
		a.save("审查工作树差异", t.ID+" / "+hash(diff), func(event string) { t.Provenance.ReviewedEvent = event })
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
		if !w.taskRole(t).Commit {
			return errors.New("角色缺少本地提交权限")
		}
		head, e := run("git", "-C", t.Dir, "rev-parse", "HEAD")
		if e != nil || strings.TrimSpace(head) != t.Base {
			return errors.New("工作树基线变化")
		}
		tree, diff, e := taskSnapshot(t)
		if e != nil || tree != t.Tree || diff != t.Diff {
			return a.requireRetest(t)
		}
		if _, e = runDir(t.Dir, "git", "diff", "--cached", "--quiet", "HEAD", "--"); e != nil {
			return errors.New("工作树有其他暂存变更，请先处理后再提交")
		}
		if _, e = runDir(t.Dir, "git", "read-tree", tree); e != nil {
			return errors.New("无法暂存已审查的变更")
		}
		args := []string{"-c", "user.name=Council", "-c", "user.email=council@localhost", "commit", "-m", "Council: " + t.Title}
		if trailer := t.provenanceTrailer(); trailer != "" {
			args = append(args, "-m", trailer)
		}
		if out, commitErr := runDir(t.Dir, "git", args...); commitErr != nil {
			// Restore only our staging, leaving edits from hooks or the user alone.
			staged, indexErr := runDir(t.Dir, "git", "write-tree")
			head, headErr := runDir(t.Dir, "git", "rev-parse", "HEAD")
			if indexErr == nil && headErr == nil && strings.TrimSpace(staged) == tree && strings.TrimSpace(head) == t.Base {
				if _, err := runDir(t.Dir, "git", "read-tree", t.Base); err != nil {
					return errors.New("本地提交失败，无法恢复暂存区，请检查 git status")
				}
			}
			return fmt.Errorf("本地提交失败：%s", strings.TrimSpace(out))
		}
		v, e := runDir(t.Dir, "git", "rev-parse", "HEAD")
		if e != nil {
			return e
		}
		t.Commit = strings.TrimSpace(v)
		if !validCommit(t) {
			return errors.New("提交已创建，但内容、父提交或审计摘要与审批结果不同，请检查任务分支")
		}
		t.Status = "committed"
		t.Output = "提交已创建，尚未合并"
		a.save("用户授权本地提交", t.Commit, func(event string) {
			if t.Provenance != nil {
				t.Provenance.CommittedEvent = event
			}
		})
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
		if err := discardTaskWorktree(w.Path, t); err != nil {
			return err
		}
		if t.Status != "discarded" {
			t.Status = "discarded"
			a.save("丢弃独立工作树", t.ID)
		}
		return nil
	default:
		return errors.New("未知任务操作")
	}
}

func discardTaskWorktree(repo string, t *Task) error {
	git := func(args ...string) (string, error) {
		return run("git", append([]string{"-C", repo}, args...)...)
	}
	registered := func() (bool, error) {
		out, err := git("worktree", "list", "--porcelain", "-z")
		if err != nil {
			return false, fmt.Errorf("无法核实 Git 工作树登记：%s", out)
		}
		for _, field := range strings.Split(out, "\x00") {
			if path, ok := strings.CutPrefix(field, "worktree "); ok && strings.EqualFold(filepath.Clean(path), filepath.Clean(t.Dir)) {
				return true, nil
			}
		}
		return false, nil
	}
	exists, err := registered()
	if err != nil {
		return err
	}
	if exists {
		if out, err := git("worktree", "remove", "--force", "--", t.Dir); err != nil {
			return fmt.Errorf("Git 工作树删除失败，未删除分支：%s", out)
		}
		if exists, err = registered(); err != nil {
			return err
		} else if exists {
			return errors.New("Git 工作树仍在登记中，未删除分支")
		}
	}
	if _, err := os.Lstat(t.Dir); !os.IsNotExist(err) {
		return errors.New("无法确认工作树目录已删除，未删除分支")
	}
	out, err := git("branch", "--list", "--format=%(refname:short)", "--", t.Branch)
	if err != nil {
		return fmt.Errorf("无法核实任务分支：%s", out)
	}
	if strings.TrimSpace(out) != "" {
		if out, err := git("branch", "-D", "--", t.Branch); err != nil {
			return fmt.Errorf("工作树已清理，任务分支删除失败，可重试：%s", out)
		}
		out, err = git("branch", "--list", "--format=%(refname:short)", "--", t.Branch)
		if err != nil || strings.TrimSpace(out) != "" {
			return errors.New("无法确认任务分支已删除，可重试")
		}
	}
	return nil
}
func (a *App) runTaskTest(t *Task, runContainer func() (string, error)) error {
	before, diff, err := taskSnapshot(t)
	if err != nil {
		return err
	}
	output, runErr := runContainer()
	if len(output) > 12000 {
		output = output[:12000]
	}
	t.Output = output
	if runErr != nil {
		a.save("隔离容器测试失败", t.ID+" / "+hash(output))
		return fmt.Errorf("隔离容器测试失败：%s", strings.TrimSpace(output))
	}
	after, _, err := taskSnapshot(t)
	if err != nil || before != after {
		return a.requireRetest(t)
	}
	t.Tree, t.Status = after, "tested"
	if t.Provenance == nil {
		t.Provenance = &TaskProvenance{}
	}
	blocks := diffBlocks(diff)
	generated := make(map[CodeBlock]bool)
	for _, block := range t.Provenance.GeneratedBlocks {
		generated[block] = true
	}
	for i := range blocks {
		blocks[i].MatchesGeneration = generated[blocks[i]]
	}
	t.Provenance.Blocks = blocks
	t.Provenance.TestCommandDigest, t.Provenance.TestOutputDigest = hash(t.Test), hash(output)
	t.Provenance.TestedTree, t.Provenance.TestedDiff = after, hash(diff)
	a.save("隔离容器测试通过", t.testEvidence(), func(event string) { t.Provenance.TestedEvent = event })
	return nil
}

func (a *App) requireRetest(t *Task) error {
	t.Status, t.Tree, t.Diff = "written", "", ""
	t.Output = "工作树内容已变化，请重新运行测试并审查差异"
	a.save("工作树需要重新测试", t.ID)
	return errors.New(t.Output)
}

// A private index lets Git handle path quoting, ignore rules and line endings
// without staging anything in the task worktree before the user approves it.
func taskSnapshot(t *Task) (string, string, error) {
	if len(t.Files) == 0 {
		return "", "", errors.New("任务没有记录变更文件")
	}
	tmp, err := os.MkdirTemp("", "council-review-")
	if err != nil {
		return "", "", err
	}
	defer os.RemoveAll(tmp)
	git := func(args ...string) (string, error) {
		c := exec.Command("git", append([]string{"-C", t.Dir, "-c", "core.quotePath=false", "--literal-pathspecs"}, args...)...)
		c.Env = append(os.Environ(), "GIT_INDEX_FILE="+filepath.Join(tmp, "index"))
		var out bytes.Buffer
		c.Stdout = &out
		configureBackgroundProcess(c)
		err := c.Run()
		return out.String(), err
	}
	if _, err = git("read-tree", t.Base); err != nil {
		return "", "", errors.New("工作树基线读取失败")
	}
	paths, err := git(append([]string{"ls-files", "-z", "--cached", "--others", "--exclude-standard", "--"}, t.Files...)...)
	if err != nil || paths == "" {
		return "", "", errors.New("没有可审查的任务文件")
	}
	names := strings.Split(strings.TrimSuffix(paths, "\x00"), "\x00")
	if _, err = git(append([]string{"add", "--"}, names...)...); err != nil {
		return "", "", errors.New("变更读取失败")
	}
	diff, err := git("diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/", t.Base, "--")
	if err != nil || diff == "" {
		return "", "", errors.New("工作树中没有可审查变更")
	}
	if len(diff) > 200000 {
		return "", "", errors.New("差异过大，需要拆分")
	}
	if strings.Contains(diff, "\nBinary files ") {
		return "", "", errors.New("二进制变更不支持审查")
	}
	tree, err := git("write-tree")
	if err != nil {
		return "", "", errors.New("无法生成工作树摘要")
	}
	return strings.TrimSpace(tree), diff, nil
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

// Roles are appended or edited in place, so their seat is stable across renames.
func (w *Workspace) bindTaskOwners() {
	for i := range w.Tasks {
		t := &w.Tasks[i]
		if t.OwnerSeat == nil {
			seat := roleIndex(w, t.Name)
			t.OwnerSeat = &seat
		}
	}
}

func (w *Workspace) taskOwnerSeat(t *Task) int {
	if t.OwnerSeat == nil {
		return roleIndex(w, t.Name)
	}
	return *t.OwnerSeat
}

func (w *Workspace) taskRole(t *Task) Role {
	i := w.taskOwnerSeat(t)
	if i < 0 || i >= len(w.Roles) {
		return Role{}
	}
	return w.Roles[i]
}
func validCommit(t *Task) bool {
	out, e := run("git", "--no-replace-objects", "-C", t.Dir, "show", "-s", "--format=%H%n%P%n%T%n%B", "HEAD")
	if e != nil {
		return false
	}
	parts := strings.SplitN(strings.TrimSpace(out), "\n", 4)
	if len(parts) != 4 || strings.TrimSpace(parts[0]) != t.Commit || strings.TrimSpace(parts[1]) != t.Base || strings.TrimSpace(parts[2]) != t.Tree {
		return false
	}
	trailer := t.provenanceTrailer()
	return trailer == "" || strings.HasSuffix(strings.TrimSpace(parts[3]), "\n"+trailer)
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
