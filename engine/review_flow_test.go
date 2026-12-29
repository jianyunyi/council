package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestTaskReviewAndProvenance(t *testing.T) {
	a := directTestApp(t)
	w := a.w()
	w.Path = t.TempDir()
	w.Roles[0].Commit = true
	git := func(args ...string) string {
		t.Helper()
		out, err := runDir(w.Path, "git", args...)
		if err != nil {
			t.Fatal(out, err)
		}
		return strings.TrimSpace(out)
	}
	git("init", "-b", "main")
	os.WriteFile(filepath.Join(w.Path, ".gitignore"), []byte("ignored.md\n"), 0600)
	git("add", ".gitignore")
	git("-c", "user.name=Council Test", "-c", "user.email=test@example.org", "commit", "-m", "initial")
	sendRequests(t, a, Request{Op: "start", Text: "review"})
	s := w.ActiveSession()
	s.Approved = true
	task := Task{ID: "my-task", Issue: s.ID, Name: w.Roles[0].Name, Dir: w.Path, Base: git("rev-parse", "HEAD"), Status: "written", Files: []string{"方案 A.md", "ignored.md"}}
	w.Tasks = []Task{task}
	current := &w.Tasks[0]
	write := func(name, text string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(w.Path, name), []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("方案 A.md", "review me\n")
	write("ignored.md", "ignored\n")
	write("unrelated.txt", "other\n")
	inspect := Request{Op: "inspect", ID: task.ID}
	commit := Request{Op: "commit", ID: task.ID}
	if a.handle(inspect) == nil || current.Status != "written" {
		t.Fatal("review permitted before tests")
	}
	current.Status = "tested"
	if a.handle(inspect) == nil || current.Status != "written" {
		t.Fatal("a legacy test result without a snapshot needs retesting")
	}
	if err := a.runTaskTest(current, func() (string, error) {
		write("方案 A.md", "changed while running\n")
		return "ok", nil
	}); err == nil || current.Status != "written" {
		t.Fatal("changes during the test were accepted")
	}
	simulatePassedTest(t, a, current)
	sendRequests(t, a, inspect)
	if !strings.Contains(current.Diff, "方案 A.md") || strings.Contains(current.Diff, "unrelated.txt") || strings.Contains(current.Diff, "ignored.md") || git("diff", "--cached", "--name-only") != "" {
		t.Fatalf("review mismatch: %s", current.Diff)
	}
	write("方案 A.md", "edited after review\n")
	if a.handle(commit) == nil || git("rev-parse", "HEAD") != task.Base || current.Status != "written" {
		t.Fatal("changed task must require retest")
	}
	simulatePassedTest(t, a, current)
	sendRequests(t, a, inspect)
	git("add", "unrelated.txt")
	if a.handle(commit) == nil || git("diff", "--cached", "--name-only") != "unrelated.txt" {
		t.Fatal("unrelated staged changes were not preserved")
	}
	git("restore", "--staged", "unrelated.txt")
	git("config", "commit.gpgsign", "true")
	git("config", "gpg.program", "nonexistent-council-test-signer")
	if a.handle(commit) == nil || git("diff", "--cached", "--name-only") != "" || current.Status != "review" {
		t.Fatal("failed commit must leave review retryable and the index clean")
	}
	git("config", "commit.gpgsign", "false")
	sendRequests(t, a, commit)
	if got := git("-c", "core.quotePath=false", "diff", "--name-only", task.Base, "HEAD"); got != "方案 A.md" {
		t.Fatalf("committed unexpected paths: %s", got)
	}
	if current.Tree != git("rev-parse", "HEAD^{tree}") {
		t.Fatal("review and commit trees differ")
	}
}

func simulatePassedTest(t *testing.T, a *App, task *Task) {
	t.Helper()
	if err := a.runTaskTest(task, func() (string, error) { return "simulated success", nil }); err != nil {
		t.Fatal(err)
	}
}

func TestAuditExportRecovered(t *testing.T) {
	home := t.TempDir()
	a := open(home)
	a.Spaces = []*Workspace{{}}
	sendRequests(t, a, Request{Op: "start", Text: "recover audit"})
	a.db.Close()
	path := filepath.Join(home, "audit.jsonl")
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(path, []byte("partial"), 0600); err != nil {
		t.Fatal(err)
	}
	b := open(home)
	defer b.db.Close()
	after, err := os.ReadFile(path)
	if err != nil || string(after) != string(before) {
		t.Fatal("JSONL was not restored from SQLite")
	}
}
