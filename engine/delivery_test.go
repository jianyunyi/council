package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSkillReceiptBindsReviewedBytesAndRole(t *testing.T) {
	a := directTestApp(t)
	w := a.w()
	r := w.Roles[0]
	r.Skill = "未审阅"
	r.SkillReview = &SkillReview{Digest: hash(r.Skill)}
	if a.handle(Request{Op: "roles", Member: r}) == nil {
		t.Fatal("accepted client receipt")
	}
	w.Roles[0].Skill = "legacy"
	if w.Roles[0].reviewedSkill() != "" {
		t.Fatal("legacy skill must be reviewed")
	}
	path := filepath.Join(t.TempDir(), "SKILL.md")
	if err := os.WriteFile(path, []byte("reviewed **raw**\r\n"), 0600); err != nil {
		t.Fatal(err)
	}
	sendRequests(t, a, Request{Op: "skill-preview", Path: path})
	var preview skillPreview
	if err := json.Unmarshal([]byte(a.preview), &preview); err != nil || preview.Source != path || preview.Digest != hash(preview.Content) {
		t.Fatalf("bad preview: %+v %v", preview, err)
	}
	req := Request{Op: "roles", SkillApproval: preview.Approval, Member: r}
	if a.handle(req) == nil {
		t.Fatal("different bytes accepted")
	}
	req.Member.Skill = preview.Content
	other := req
	other.Role, other.Member.Name = 1, w.Roles[1].Name
	if a.handle(other) == nil {
		t.Fatal("cross-seat receipt accepted")
	}
	if err := os.WriteFile(path, []byte("replaced"), 0600); err != nil {
		t.Fatal(err)
	}
	sendRequests(t, a, req)
	if w.Roles[0].reviewedSkill() != "reviewed **raw**\r\n" || w.Roles[0].Share != r.Share || w.Roles[0].SkillReview.ReviewedAt == "" {
		t.Fatal("did not install reviewed snapshot")
	}
	if a.handle(req) == nil {
		t.Fatal("receipt reused")
	}
	for _, bad := range []Request{{Op: "skill-preview", Path: filepath.Join(filepath.Dir(path), "NOTES.md")}, {Op: "skill-preview", Member: Role{Skill: strings.Repeat("a", 65537)}}, {Op: "skill-preview", Member: Role{Skill: "\x00"}}} {
		if a.handle(bad) == nil {
			t.Fatal("accepted invalid preview")
		}
	}
}

func TestMissingUsageSurvivesFurtherCallsAndRestart(t *testing.T) {
	a := directTestApp(t)
	replies := make(chan string, 3)
	replies <- `,"usage":{"total_tokens":0}`
	replies <- ""
	replies <- `,"usage":{"total_tokens":9}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintf(w, "data: {\"choices\":[{\"delta\":{\"content\":\"ok\"},\"finish_reason\":\"stop\"}]%s}\n\ndata: [DONE]\n\n", <-replies)
	}))
	defer srv.Close()
	sendRequests(t, a, Request{Op: "gateway", Base: srv.URL + "/v1"}, Request{Op: "start", Text: "unknown"}, Request{Op: "step"})
	if s := a.w().ActiveSession(); !s.UsageKnown || s.Tokens != 0 {
		t.Fatal("explicit zero lost")
	}
	sendRequests(t, a, Request{Op: "step"}, Request{Op: "step"})
	b := open(a.home)
	defer b.db.Close()
	if s := b.w().ActiveSession(); s.UsageKnown || s.Tokens != 9 || s.Calls != 3 {
		t.Fatalf("wrong partial usage: %+v", s)
	}
	for _, snapshot := range []string{`{"Sessions":[{"ID":"s","Calls":1,"UsageKnown":true}],"ActiveSessionID":"s"}`, `{"Issue":"s","Topic":"old","Calls":1}`} {
		var w Workspace
		if err := json.Unmarshal([]byte(snapshot), &w); err != nil || w.ActiveSession().UsageKnown {
			t.Fatal("old missing usage marked known")
		}
	}
}

type fixtureGitHub struct {
	repo, login, head, base string
	pr                      githubPull
	writes                  []string
}

func (g *fixtureGitHub) push(task *Task, repo string) error {
	if repo != g.repo || task.Base != g.base {
		return errors.New("wrong target")
	}
	g.writes = append(g.writes, "push")
	g.head = task.Commit
	return nil
}

func (g *fixtureGitHub) api(method, path string, fields map[string]any, result any) error {
	var response any
	root := "repos/" + g.repo
	switch {
	case path == "user":
		response = map[string]string{"login": g.login}
	case path == root:
		response = map[string]string{"full_name": g.repo}
	case strings.HasPrefix(path, root+"/compare/"+g.base+"...main?"):
		response = map[string]any{"merge_base_commit": map[string]string{"sha": g.base}}
	case strings.HasPrefix(path, root+"/branches/council%2F"):
		response = map[string]any{"commit": map[string]string{"sha": g.head}}
	case strings.HasPrefix(path, root+"/pulls?"):
		response = []githubPull{}
	case method == "POST" && path == root+"/pulls":
		g.writes = append(g.writes, "pr")
		g.pr = githubPull{Number: 12, State: "open", Body: fields["body"].(string), Commits: 1}
		g.pr.User.Login = g.login
		g.pr.Base.Ref, g.pr.Head.Ref, g.pr.Head.SHA = fields["base"].(string), fields["head"].(string), g.head
		g.pr.Base.Repo.FullName, g.pr.Head.Repo.FullName = g.repo, g.repo
		response = g.pr
	case method == "GET" && path == root+"/pulls/12":
		response = g.pr
	case method == "PUT" && path == root+"/pulls/12/merge" && fields["sha"] == g.head && fields["merge_method"] == "merge":
		g.writes = append(g.writes, "merge")
		g.pr.Merged, g.pr.MergeCommitSHA = true, strings.Repeat("a", 40)
		response = map[string]any{"merged": true, "sha": g.pr.MergeCommitSHA}
	default:
		return fmt.Errorf("unexpected request %s %s", method, path)
	}
	b, _ := json.Marshal(response)
	return json.Unmarshal(b, result)
}

func TestGitHubTaskApprovalsAndProvenance(t *testing.T) {
	a := directTestApp(t)
	w := a.w()
	w.Path = filepath.Join(t.TempDir(), "workspace")
	if err := os.Mkdir(w.Path, 0700); err != nil {
		t.Fatal(err)
	}
	git := func(args ...string) string {
		t.Helper()
		out, err := runDir(w.Path, "git", args...)
		if err != nil {
			t.Fatal(out, err)
		}
		return strings.TrimSpace(out)
	}
	git("init", "-b", "main")
	git("-c", "user.name=test", "-c", "user.email=test@example.org", "commit", "--allow-empty", "-m", "start")
	git("remote", "add", "origin", "git@github.com:example/project.git")
	g := &fixtureGitHub{repo: "example/project", login: "reviewer", base: git("rev-parse", "HEAD")}
	a.github = g
	w.Roles[0].Read, w.Roles[0].Write, w.Roles[0].Run, w.Roles[0].Commit, w.Roles[0].Share = true, true, true, true, false
	sendRequests(t, a, Request{Op: "start", Text: "review"})
	w.ActiveSession().Step, w.ActiveSession().Decision = 4, "private decision"
	sendRequests(t, a, Request{Op: "approve"}, Request{Op: "task", Text: "correct output"})
	task := &w.Tasks[0]
	sendRequests(t, a, Request{Op: "execute", ID: task.ID})
	if task.Provenance.GeneratedDigest == "" {
		t.Fatal("no generated digest")
	}
	simulatePassedTest(t, a, task)
	sendRequests(t, a, Request{Op: "inspect", ID: task.ID}, Request{Op: "commit", ID: task.ID})
	if len(task.Provenance.Blocks) == 0 || !task.Provenance.Blocks[0].MatchesGeneration || task.Provenance.Blocks[0].File != "check.mjs" {
		t.Fatalf("bad hunk %+v", task.Provenance.Blocks)
	}
	target := GitHubTarget{Repo: g.repo, Login: g.login, Head: task.Commit, Branch: task.Branch, Base: "main"}
	invoke := func(op string) error { return a.handle(Request{Op: op, ID: task.ID, GitHub: target}) }
	reject := func(op string) {
		t.Helper()
		before := len(g.writes)
		if err := invoke(op); err == nil || len(g.writes) != before {
			t.Fatalf("invalid %s was accepted", op)
		}
	}
	accept := func(op string) {
		t.Helper()
		if err := invoke(op); err != nil {
			t.Fatalf("%s: %v", op, err)
		}
	}
	reject("github-push")
	w.Roles[0].Name, w.Roles[0].Share = "renamed", true
	reject("github-pr")
	target.Repo = "example/other"
	reject("github-push")
	target.Repo = g.repo
	target.Login = "different"
	reject("github-push")
	target.Login = g.login
	task.Provenance.Blocks[0].Digest = "tampered"
	reject("github-push")
	task.Provenance.Blocks[0].Digest = task.Provenance.GeneratedBlocks[0].Digest
	accept("github-push")
	reject("github-push")
	reject("github-merge")
	accept("github-pr")
	target.Number = 12
	if strings.Contains(g.pr.Body, "private decision") || strings.Contains(g.pr.Body, w.Path) || !strings.Contains(g.pr.Body, task.provenanceTrailer()) {
		t.Fatal("incorrect public summary")
	}
	original := g.pr
	g.pr.Head.SHA = "different"
	reject("github-merge")
	g.pr = original
	g.pr.Commits = 2
	reject("github-merge")
	g.pr = original
	g.pr.Base.Ref = "other"
	reject("github-merge")
	g.pr = original
	g.pr.Body += "!"
	reject("github-verify")
	g.pr = original
	g.pr.Head.Repo.FullName = "fork/other"
	reject("github-merge")
	g.pr = original
	prev := w.Events[0].Detail
	w.Events[0].Detail = "modified"
	reject("github-verify")
	w.Events[0].Detail = prev
	accept("github-verify")
	accept("github-merge")
	reject("github-merge")
	if strings.Join(g.writes, ",") != "push,pr,merge" || git("rev-parse", "HEAD") != task.Base || task.Status != "committed" {
		t.Fatalf("unexpected writes %+v", g.writes)
	}
	b := open(a.home)
	defer b.db.Close()
	b.github = g
	sendRequests(t, b, Request{Op: "github-verify", ID: task.ID, GitHub: target})
	if _, err := b.db.Exec("DELETE FROM audit WHERE digest=?", task.Provenance.TestedEvent); err != nil {
		t.Fatal(err)
	}
	if err := b.handle(Request{Op: "github-verify", ID: task.ID, GitHub: target}); err == nil || !strings.Contains(err.Error(), "审计记录不完整") {
		t.Fatalf("missing SQLite evidence accepted: %v", err)
	}
}

func TestDiffBlocksPreservePaths(t *testing.T) {
	d := "diff --git a/方案 A.md b/方案 A.md\n--- /dev/null\n+++ b/方案 A.md\t\n@@ -0,0 +1 @@\n+first\ndiff --git a/deleted b/deleted\n--- a/deleted\n+++ /dev/null\n@@ -1 +0,0 @@\n-old\n"
	b := diffBlocks(d)
	if len(b) != 2 || b[0].File != "方案 A.md" || b[1].File != "deleted" {
		t.Fatalf("%+v", b)
	}
}
