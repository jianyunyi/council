package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestGitAddForceShortFlagStagesUntrackedWindowsPath(t *testing.T) {
	root := t.TempDir()
	repo := filepath.Join(root, "repo")
	if e := os.MkdirAll(repo, 0755); e != nil {
		t.Fatal(e)
	}
	git := func(args ...string) string {
		o, e := run("git", append([]string{"-C", repo}, args...)...)
		if e != nil {
			t.Fatalf("git %v: %s (%v)", args, o, e)
		}
		return strings.TrimSpace(o)
	}
	git("init", "-b", "main")
	git("-c", "user.name=Council", "-c", "user.email=council@localhost", "commit", "--allow-empty", "-m", "initial")
	base := git("rev-parse", "HEAD")
	wt := filepath.Join(root, "worktree")
	git("worktree", "add", "-b", "council/diag", wt, base)
	name := "check.mjs"
	full := filepath.Join(wt, name)
	if e := os.WriteFile(full, []byte("console.log('ok')\n"), 0600); e != nil {
		t.Fatal(e)
	}
	if _, e := os.Stat(full); e != nil {
		t.Fatalf("written path missing %s: %v", full, e)
	}
	if _, e := runDir(wt, "git", "add", "-f", "--", name); e != nil {
		t.Fatalf("git add in worktree: %v", e)
	}
	staged, e := runDir(wt, "git", "diff", "--cached", "--name-only")
	if e != nil {
		t.Fatal(e)
	}
	staged = strings.TrimSpace(staged)
	if staged != name {
		t.Fatalf("staged %q, want %q", staged, name)
	}
	if _, e := runDir(wt, "git", "-c", "user.name=Council", "-c", "user.email=council@localhost", "commit", "-m", "diag"); e != nil {
		t.Fatal(e)
	}
}
