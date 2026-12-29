package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFinalSeatRetrySurvivesConversationAndRestart(t *testing.T) {
	a := directTestApp(t)
	a.w().MaxTokens = 0
	sendRequests(t, a, Request{Op: "start", Text: "recover the decision"}, Request{Op: "step"}, Request{Op: "step"}, Request{Op: "step"})
	a.Base = failedGateway(t)
	sendRequests(t, a, Request{Op: "step"})
	failure := a.w().ActiveSession().Messages[4]
	a.Base = ""
	sendRequests(t, a, Request{Op: "note", Text: "keep this clarification"}, Request{Op: "relay", Role: 3, Text: "discuss the clarification"})
	if a.handle(Request{Op: "approve"}) == nil {
		t.Fatal("approved without a final decision")
	}
	if err := a.db.Close(); err != nil {
		t.Fatal(err)
	}
	restored := open(a.home)
	defer restored.db.Close()
	sendRequests(t, restored, Request{Op: "again", Role: 3, ID: failure.At}, Request{Op: "approve"})
	s := restored.w().ActiveSession()
	if !s.Approved || s.Decision == "" || s.Step != 4 || s.Calls != 6 || s.Messages[4].Retryable {
		t.Fatalf("retry did not finalize the original decision: %+v", s)
	}
}

func TestFinalSeatContinueUsesRetryAllowance(t *testing.T) {
	a := directTestApp(t)
	w := a.w()
	w.MaxTokens = 0
	sendRequests(t, a, Request{Op: "start", Text: "limited retries"}, Request{Op: "step"}, Request{Op: "step"}, Request{Op: "step"})
	a.Base = failedGateway(t)
	sendRequests(t, a, Request{Op: "step"}, Request{Op: "step"})
	s := w.ActiveSession()
	if a.handle(Request{Op: "step"}) == nil || s.Calls != 5 || s.Decision != "" || s.Approved {
		t.Fatal("continuing the final phase exceeded the shared retry allowance")
	}
	w.MaxRetries = 2
	a.Base = ""
	sendRequests(t, a, Request{Op: "step"}, Request{Op: "approve"})
	if !s.Approved || s.Calls != 6 {
		t.Fatal("the final phase could not recover after a budget increase")
	}
}

func TestRetryTargetsOriginalRequest(t *testing.T) {
	a := directTestApp(t)
	a.Base = failedGateway(t)
	sendRequests(t, a, Request{Op: "start", Text: "topic"}, Request{Op: "chat", Text: "round prompt"},
		Request{Op: "relay", Text: "specific seat prompt"}, Request{Op: "note", Text: "unrelated note"},
		Request{Op: "mention", Role: 1, Text: "another failed request"})
	s := a.w().ActiveSession()
	failure := s.Messages[2]
	a.Base = ""
	if a.handle(Request{Op: "again", Role: 1, ID: failure.At}) == nil || s.Calls != 2 {
		t.Fatal("retried a different seat with a mismatched request")
	}
	sendRequests(t, a, Request{Op: "again", ID: failure.At})
	if got := s.Messages[len(s.Messages)-1].Text; !strings.Contains(got, "specific seat prompt") || s.Round != 2 || s.Step != 0 {
		t.Fatalf("retry lost the original prompt or changed the round: %q", got)
	}
	if a.handle(Request{Op: "again", ID: failure.At}) == nil || s.Calls != 3 {
		t.Fatal("retry reused an already consumed failure")
	}
}

func recoveryTask(t *testing.T) (*App, *Task, func(...string) string) {
	t.Helper()
	a := directTestApp(t)
	w := a.w()
	w.Path = filepath.Join(t.TempDir(), "repo")
	if err := os.Mkdir(w.Path, 0750); err != nil {
		t.Fatal(err)
	}
	git := func(args ...string) string {
		t.Helper()
		out, err := run("git", append([]string{"-C", w.Path}, args...)...)
		if err != nil {
			t.Fatalf("git %v: %v %s", args, err, out)
		}
		return strings.TrimSpace(out)
	}
	git("init", "-b", "main")
	git("-c", "user.name=Council Test", "-c", "user.email=test@example.org", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "initial")
	sendRequests(t, a, Request{Op: "start", Text: "task recovery"})
	s := w.ActiveSession()
	s.Approved, s.Decision, s.Step = true, "approved fixture", 4
	w.Roles[0].Write, w.Roles[0].Run = true, true
	sendRequests(t, a, Request{Op: "task", Text: "fixture"})
	return a, &w.Tasks[0], git
}

func TestRenamedRoleKeepsOwnershipAndCurrentPermissions(t *testing.T) {
	for _, legacy := range []bool{false, true} {
		name := "new task"
		if legacy {
			name = "legacy task"
		}
		t.Run(name, func(t *testing.T) {
			a, task, _ := recoveryTask(t)
			w := a.w()
			if legacy {
				copy := *task
				*task = Task{ID: copy.ID, Issue: copy.Issue, Name: copy.Name, Model: copy.Model,
					Title: copy.Title, Dir: copy.Dir, Branch: copy.Branch, Base: copy.Base, Status: copy.Status, Decision: copy.Decision}
			}
			originalName := task.Name
			member := w.Roles[0]
			member.Name, member.Run = "Renamed", false
			sendRequests(t, a, Request{Op: "roles", Member: member})
			other := member
			other.Name, other.Run = originalName, true
			sendRequests(t, a, Request{Op: "roles", Role: -1, Member: other})
			if err := a.db.Close(); err != nil {
				t.Fatal(err)
			}
			restored := open(a.home)
			defer restored.db.Close()
			execute := Request{Op: "execute", ID: task.ID}
			if restored.handle(execute) == nil || restored.w().Tasks[0].Status != "isolated" {
				t.Fatal("the new holder of the old name inherited task permissions")
			}
			member.Run = true
			sendRequests(t, restored, Request{Op: "roles", Member: member}, execute)
			if restored.w().Tasks[0].Status != "written" {
				t.Fatal("renamed owner lost its task")
			}
			call := sandboxCall{Name: "sandbox_request_tests", Arguments: []byte(`{"task_id":"` + task.ID + `"}`)}
			if _, err := restored.sandboxTool(originalName, call); err == nil {
				t.Fatal("the new holder of the old name can access the old task")
			}
			if _, err := restored.sandboxTool(member.Name, call); err != nil {
				t.Fatalf("renamed owner cannot request tests: %v", err)
			}
		})
	}
}

func TestDiscardReportsGitFailureAndCanRetry(t *testing.T) {
	for _, locked := range []bool{true, false} {
		name := "branch"
		if locked {
			name = "worktree"
		}
		t.Run(name, func(t *testing.T) {
			a, task, git := recoveryTask(t)
			if locked {
				git("worktree", "lock", task.Dir)
			} else {
				refLock := filepath.Join(a.w().Path, ".git", "refs", "heads", filepath.FromSlash(task.Branch)+".lock")
				if err := os.WriteFile(refLock, nil, 0600); err != nil {
					t.Fatal(err)
				}
				t.Cleanup(func() { _ = os.Remove(refLock) })
			}
			discard := Request{Op: "discard", ID: task.ID}
			if a.handle(discard) == nil || task.Status == "discarded" {
				t.Fatal("reported success when Git cleanup failed")
			}
			if git("branch", "--list", task.Branch) == "" {
				t.Fatal("lost the branch before Git cleanup was confirmed")
			}
			_, err := os.Stat(task.Dir)
			if (locked && err != nil) || (!locked && !os.IsNotExist(err)) {
				t.Fatalf("unexpected worktree path after cleanup failure: %v", err)
			}
			if locked {
				git("worktree", "unlock", task.Dir)
			} else {
				refLock := filepath.Join(a.w().Path, ".git", "refs", "heads", filepath.FromSlash(task.Branch)+".lock")
				if err := os.Remove(refLock); err != nil {
					t.Fatal(err)
				}
			}
			sendRequests(t, a, discard, discard)
			if _, err := os.Stat(task.Dir); !os.IsNotExist(err) || task.Status != "discarded" || git("branch", "--list", task.Branch) != "" {
				t.Fatal("retry did not remove both the worktree and the branch")
			}
		})
	}
}
