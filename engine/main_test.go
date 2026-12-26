package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCouncil(t *testing.T) {
	root := t.TempDir()
	repo := filepath.Join(root, "project")
	a := open(filepath.Join(root, "data"))
	defer a.db.Close()
	call := func(q Request) {
		t.Helper()
		if err := a.handle(q); err != nil {
			t.Fatal(q.Op, err)
		}
	}
	deny := func(q Request) {
		t.Helper()
		if a.handle(q) == nil {
			t.Fatal("allowed", q.Op)
		}
	}
	call(Request{Op: "create", Path: repo, Text: "示例"})
	if _, err := os.Stat(filepath.Join(repo, ".git")); err != nil {
		t.Fatal("missing independent repository", err)
	}
	if err := os.WriteFile(filepath.Join(repo, "README.md"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := run("git", "-C", repo, "add", "README.md"); err != nil {
		t.Fatal(err)
	}
	if _, err := run("git", "-C", repo, "-c", "user.name=Council Test", "-c", "user.email=test@council.local", "commit", "-m", "Initial"); err != nil {
		t.Fatal(err)
	}
	for n := range []int{0, 1} {
		call(Request{Op: "roles", Role: n, Member: Role{
			Name:   a.w().Roles[n].Name,
			Model:  a.w().Roles[n].Model,
			Duty:   a.w().Roles[n].Duty,
			Read:   true,
			Write:  true,
			Run:    true,
			Commit: true,
		}})
	}
	call(Request{Op: "start", Text: "制定发布方案"})
	deny(Request{Op: "mention", Role: 99, Text: "检查方案"})
	call(Request{Op: "mention", Role: 1, Text: "请检查预算限制"})
	if user, reply := a.w().Messages[len(a.w().Messages)-2], a.w().Messages[len(a.w().Messages)-1]; user.Who != "我" || user.Stage != "委派" || reply.Who != "GPT" || !strings.Contains(reply.Text, "请检查预算限制") {
		t.Fatalf("提及角色记录不完整：user=%+v reply=%+v", user, reply)
	}
	deny(Request{Op: "mention", Role: 1, Text: "   "})
	deny(Request{Op: "task", Role: 0, Text: "提前"})
	deny(Request{Op: "approve"})
	for range 4 {
		call(Request{Op: "step", Role: -1})
	}
	if len(a.w().Messages) != 7 {
		t.Fatal(a.w().Messages)
	}
	call(Request{Op: "approve"})
	for _, n := range []int{0, 1} {
		call(Request{Op: "task", Role: n, Text: "实现发布检查"})
	}
	w := a.w()
	if w.Tasks[0].Dir == w.Tasks[1].Dir {
		t.Fatal("not isolated")
	}
	if _, err := os.Stat(filepath.Join(repo, "check.mjs")); !os.IsNotExist(err) {
		t.Fatal("leaked into main")
	}
	for _, task := range w.Tasks {
		call(Request{Op: "execute", ID: task.ID})
		data, err := os.ReadFile(filepath.Join(task.Dir, "check.mjs"))
		if err != nil || len(data) == 0 {
			t.Fatal(err)
		}
		status, err := runDir(task.Dir, "git", "status", "--porcelain")
		t.Logf("%s/check.mjs bytes=%d status=%q", task.Dir, len(data), status)
		if err != nil || strings.TrimSpace(status) != "?? check.mjs" {
			t.Fatal(status, err)
		}
		call(Request{Op: "inspect", ID: task.ID})
	}
	call(Request{Op: "commit", ID: w.Tasks[0].ID})
	names, err := runDir(w.Tasks[0].Dir, "git", "diff", "--name-status", w.Tasks[0].Base, "HEAD")
	t.Logf("committed=%q", names)
	if err != nil || strings.TrimSpace(names) != "A\tcheck.mjs" {
		t.Fatal(names, err)
	}
	if _, e := os.Stat(filepath.Join(repo, "check.mjs")); !os.IsNotExist(e) {
		t.Fatal("premature merge")
	}
	call(Request{Op: "merge", ID: w.Tasks[0].ID})
	if _, err := os.Stat(filepath.Join(repo, "check.mjs")); err != nil {
		t.Fatal(err)
	}
	deny(Request{Op: "merge", ID: w.Tasks[0].ID})
	if !strings.Contains(w.Tasks[0].Diff, "@@") {
		t.Fatal("missing hunk")
	}
}

func TestTestTaskRejectsUnavailableContainerWithoutStateTransition(t *testing.T) {
	root := t.TempDir()
	repo := filepath.Join(root, "project")
	a := open(filepath.Join(root, "data"))
	defer a.db.Close()
	if err := a.handle(Request{Op: "create", Path: repo, Text: "示例"}); err != nil {
		t.Fatal(err)
	}
	if _, err := run("git", "-C", repo, "-c", "user.name=Test", "-c", "user.email=test@local", "commit", "--allow-empty", "-m", "Initial"); err != nil {
		t.Fatal(err)
	}
	if err := a.handle(Request{Op: "roles", Role: 0, Member: Role{Name: a.w().Roles[0].Name, Model: a.w().Roles[0].Model, Write: true, Run: true}}); err != nil {
		t.Fatal(err)
	}
	a.w().Approved = true
	a.w().Issue = "test"
	if err := a.work(Request{Op: "task", Role: 0, Text: "run test"}); err != nil {
		t.Fatal(err)
	}
	task := &a.w().Tasks[0]
	task.Status = "written"
	task.Test = "node check.mjs"
	old := containerReady
	containerReady = func() bool { return false }
	defer func() { containerReady = old }()
	if err := a.handle(Request{Op: "test", ID: task.ID}); err == nil || !strings.Contains(err.Error(), "隔离容器不可用") {
		t.Fatalf("expected unavailable container rejection, got %v", err)
	}
	if task.Status != "written" {
		t.Fatalf("status changed to %q", task.Status)
	}
	member := a.w().Roles[0]
	member.Name = "Renamed"
	if err := a.handle(Request{Op: "roles", Role: 0, Member: member}); err != nil {
		t.Fatal(err)
	}
	if err := a.handle(Request{Op: "test", ID: task.ID}); err == nil || !strings.Contains(err.Error(), "缺少运行权限") {
		t.Fatalf("expected missing role rejection, got %v", err)
	}
}

func TestExecuteRejectsRoleWithoutRunPermission(t *testing.T) {
	root := t.TempDir()
	repo := filepath.Join(root, "project")
	a := open(filepath.Join(root, "data"))
	defer a.db.Close()
	if err := a.handle(Request{Op: "create", Path: repo, Text: "示例"}); err != nil {
		t.Fatal(err)
	}
	if _, err := run("git", "-C", repo, "-c", "user.name=Test", "-c", "user.email=test@local", "commit", "--allow-empty", "-m", "Initial"); err != nil {
		t.Fatal(err)
	}
	if err := a.handle(Request{Op: "roles", Role: 0, Member: Role{Name: a.w().Roles[0].Name, Model: a.w().Roles[0].Model, Write: true}}); err != nil {
		t.Fatal(err)
	}
	a.w().Approved = true
	a.w().Issue = "permission-test"
	if err := a.work(Request{Op: "task", Role: 0, Text: "run task"}); err != nil {
		t.Fatal(err)
	}
	task := &a.w().Tasks[0]
	if err := a.work(Request{Op: "execute", ID: task.ID}); err == nil {
		t.Fatal("expected missing Run permission rejection")
	}
	if task.Status != "isolated" {
		t.Fatalf("status changed to %q", task.Status)
	}
}

func TestCommitRequiresRoleCommitPermission(t *testing.T) {
	root := t.TempDir()
	repo := filepath.Join(root, "project")
	a := open(filepath.Join(root, "data"))
	defer a.db.Close()
	if err := a.handle(Request{Op: "create", Path: repo, Text: "示例"}); err != nil {
		t.Fatal(err)
	}
	if _, err := run("git", "-C", repo, "-c", "user.name=Test", "-c", "user.email=test@local", "commit", "--allow-empty", "-m", "Initial"); err != nil {
		t.Fatal(err)
	}
	if err := a.handle(Request{Op: "roles", Role: 0, Member: Role{
		Name: a.w().Roles[0].Name, Model: a.w().Roles[0].Model,
		Write: true, Run: true, Commit: false, Read: true,
	}}); err != nil {
		t.Fatal(err)
	}
	a.w().Approved = true
	a.w().Issue = "commit-permission-test"
	if err := a.work(Request{Op: "task", Role: 0, Text: "run task"}); err != nil {
		t.Fatal(err)
	}
	task := &a.w().Tasks[0]
	if err := a.work(Request{Op: "execute", ID: task.ID}); err != nil {
		t.Fatal(err)
	}
	if err := a.work(Request{Op: "inspect", ID: task.ID}); err != nil {
		t.Fatal(err)
	}
	if err := a.work(Request{Op: "commit", ID: task.ID}); err == nil || !strings.Contains(err.Error(), "提交权限") {
		t.Fatalf("expected commit permission rejection, got %v", err)
	}
	if task.Status != "review" {
		t.Fatalf("commit rejection changed status to %q", task.Status)
	}
}

func TestSelectedParticipants(t *testing.T) {
	a := open(t.TempDir())
	defer a.db.Close()
	w := &Workspace{Roles: append([]Role{}, defaultRoles...), MaxRounds: 1, MaxCalls: 8, MaxTokens: 5000}
	a.Spaces = []*Workspace{w}
	for _, seats := range [][]int{{-1}, {4}, {1, 1}} {
		if a.handle(Request{Op: "start", Text: "test", Seats: seats}) == nil || w.Issue != "" {
			t.Fatal("invalid seats accepted")
		}
	}
	if err := a.handle(Request{Op: "start", Text: "test", Seats: []int{2, 1}}); err != nil {
		t.Fatal(err)
	}
	if err := a.handle(Request{Op: "step", Role: -1}); err != nil || w.Messages[1].Who != "Claude" || w.Step != 1 {
		t.Fatal(err, w.Messages)
	}
	w.Roles[1].Read = false
	if a.handle(Request{Op: "step", Role: -1}) == nil || w.Step != 1 || w.Calls != 1 {
		t.Fatal("revoked seat ran")
	}
}

func TestStartRejectsParticipantsWithoutReadPermission(t *testing.T) {
	a := open(t.TempDir())
	defer a.db.Close()
	w := &Workspace{
		Roles: append([]Role{}, defaultRoles...),
		MaxRounds: 1,
		MaxCalls: 8,
		MaxTokens: 5000,
	}
	a.Spaces = []*Workspace{w}
	w.Roles[0].Read = false
	if err := a.handle(Request{Op: "start", Text: "test", Seats: []int{0}}); err == nil {
		t.Fatal("start accepted a participant without Read permission")
	}
	if w.Issue != "" || len(w.Messages) != 0 {
		t.Fatalf("rejected start changed discussion state: issue=%q messages=%+v", w.Issue, w.Messages)
	}
}
