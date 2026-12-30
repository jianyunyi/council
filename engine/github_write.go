package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"time"
)

type GitHubTarget struct {
	Repo, Login, Branch, Base, Head string
	Number                          int
}

type GitHubReceipt struct {
	GitHubTarget
	URL, MergeSHA, PushEvent, PREvent, MergeEvent string
}

type githubRef struct {
	Ref, SHA string
	Repo     struct {
		FullName string `json:"full_name"`
	}
}

type githubPull struct {
	Number         int
	Commits        int
	State, Body    string
	Head, Base     githubRef
	Merged, Draft  bool
	User           struct{ Login string }
	MergeCommitSHA string `json:"merge_commit_sha"`
}

type githubTransport interface {
	api(method, endpoint string, fields map[string]any, result any) error
	push(*Task, string) error
}

type localGH struct{ token string }

var ghSlug = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]{1,100}$`)
var ghLogin = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9-]{0,38}$`)
var gitSHA = regexp.MustCompile(`^[0-9a-f]{40}$`)

func gitHubRepoOK(repo string) bool {
	if !ghSlug.MatchString(repo) {
		return false
	}
	_, name, _ := strings.Cut(repo, "/")
	return name != "." && name != ".."
}

func workspaceGitHubRepo(w *Workspace, repo string) bool {
	names, err := runDir(w.Path, "git", "remote")
	if err != nil {
		return false
	}
	for _, name := range strings.Fields(names) {
		urls, err := runDir(w.Path, "git", "remote", "get-url", "--push", "--all", "--", name)
		if err != nil {
			continue
		}
		for _, remote := range strings.Split(strings.TrimSpace(urls), "\n") {
			lower := strings.ToLower(strings.TrimSuffix(remote, "\r"))
			for _, prefix := range []string{"https://github.com/", "git@github.com:", "ssh://git@github.com/", "ssh://git@ssh.github.com:443/"} {
				if slug, ok := strings.CutPrefix(lower, prefix); ok && strings.EqualFold(strings.TrimSuffix(slug, ".git"), repo) {
					return true
				}
			}
		}
	}
	return false
}

func githubEnv(stripGit bool, token string) []string {
	env := make([]string, 0)
	for _, entry := range os.Environ() {
		key, _, _ := strings.Cut(entry, "=")
		key = strings.ToUpper(key)
		switch key {
		case "GH_HOST", "GH_DEBUG", "GH_FORCE_TTY", "GH_PROMPT_DISABLED", "GH_NO_UPDATE_NOTIFIER", "GH_NO_EXTENSION_UPDATE_NOTIFIER", "NO_COLOR":
			continue
		}
		if token != "" && (key == "GH_TOKEN" || key == "GITHUB_TOKEN") {
			continue
		}
		if stripGit && strings.HasPrefix(key, "GIT_") {
			continue
		}
		env = append(env, entry)
	}
	if token != "" {
		env = append(env, "GH_TOKEN="+token)
	}
	return append(env, "GH_PROMPT_DISABLED=1", "GH_NO_UPDATE_NOTIFIER=1", "GH_NO_EXTENSION_UPDATE_NOTIFIER=1", "NO_COLOR=1")
}

func newLocalGH() (localGH, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "gh", "auth", "token", "--hostname", "github.com")
	configureBackgroundProcess(cmd)
	cmd.Env = githubEnv(false, "")
	out, err := cmd.Output()
	if errors.Is(err, exec.ErrNotFound) {
		return localGH{}, errors.New("找不到本机 GitHub CLI（gh）")
	}
	token := strings.TrimSpace(string(out))
	if err != nil || token == "" || len(token) > 4096 || strings.ContainsAny(token, " \r\n\t\x00") {
		return localGH{}, errors.New("无法取得当前 gh 登录凭据，请刷新 GitHub 登录状态")
	}
	return localGH{token: token}, nil
}

func (gh localGH) api(method, endpoint string, fields map[string]any, result any) error {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	args := []string{"api", "--hostname", "github.com", "--method", method, endpoint}
	var input string
	if fields != nil {
		raw, err := json.Marshal(fields)
		if err != nil {
			return err
		}
		args = append(args, "--input", "-")
		input = string(raw)
	}
	cmd := exec.CommandContext(ctx, "gh", args...)
	configureBackgroundProcess(cmd)
	cmd.Env = githubEnv(false, gh.token)
	if fields != nil {
		cmd.Stdin = strings.NewReader(input)
	}
	out, err := cmd.Output()
	if err != nil {
		if ctx.Err() != nil {
			return errors.New("GitHub 请求超时。请核实远端状态后重试")
		}
		if errors.Is(err, exec.ErrNotFound) {
			return errors.New("找不到本机 GitHub CLI（gh）")
		}
		return errors.New("GitHub 请求失败。请检查登录、仓库权限或分支规则后核实远端状态")
	}
	if err := json.Unmarshal(out, result); err != nil {
		return errors.New("无法读取 GitHub 响应")
	}
	return nil
}

func (gh localGH) push(t *Task, repo string) error {
	out, err := runDir(t.Dir, "git", "rev-parse", "--path-format=absolute", "--git-path", "objects")
	objects := strings.TrimSpace(out)
	if err != nil || objects == "" {
		return errors.New("无法找到任务提交的 Git 对象")
	}
	tmp, err := os.MkdirTemp("", "council-github-")
	if err != nil {
		return errors.New("无法创建 GitHub 推送临时目录")
	}
	defer os.RemoveAll(tmp)
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()
	runGit := func(args ...string) error {
		cmd := exec.CommandContext(ctx, "git", args...)
		configureBackgroundProcess(cmd)
		cmd.Dir = tmp
		cmd.Env = append(githubEnv(true, gh.token), "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_TERMINAL_PROMPT=0", "GCM_INTERACTIVE=Never", "GIT_ALTERNATE_OBJECT_DIRECTORIES="+objects)
		return cmd.Run()
	}
	if err := runGit("init", "--bare", "--template="); err != nil {
		return errors.New("无法初始化推送用的临时 Git 仓库")
	}
	ref := "refs/heads/" + t.Branch
	// The empty lease requires a new branch and cannot overwrite an existing one.
	if err := runGit("-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "-c", "http.followRedirects=false", "push", "--no-verify", "--no-follow-tags", "--force-with-lease="+ref+":", "--", "https://github.com/"+repo+".git", t.Commit+":"+ref); err != nil {
		return errors.New("GitHub 推送失败或目标分支已经存在。请核实远端状态后重试")
	}
	return nil
}

func (a *App) githubTask(q Request) error {
	w := a.w()
	i := taskIndex(w, q.ID)
	if i < 0 {
		return errors.New("请在关联议事中选择任务")
	}
	t := &w.Tasks[i]
	if t.Status != "committed" && t.Status != "merged" {
		return errors.New("请先审查并提交任务")
	}
	if err := a.validateTaskProvenance(w, t); err != nil {
		return err
	}
	if q.Op != "github-verify" && !w.taskRole(t).Share {
		return errors.New("角色缺少对外分享权限")
	}
	target := q.GitHub
	if !gitHubRepoOK(target.Repo) || !ghLogin.MatchString(target.Login) || !gitSHA.MatchString(target.Head) ||
		target.Head != t.Commit || target.Branch != t.Branch || !strings.HasPrefix(t.Branch, "council/") ||
		target.Base == "" || target.Base != t.Target || target.Branch == target.Base {
		return errors.New("确认的仓库、账号、分支或提交与当前任务不一致")
	}
	for _, branch := range []string{target.Branch, target.Base} {
		if _, err := run("git", "check-ref-format", "refs/heads/"+branch); err != nil {
			return errors.New("分支名无效")
		}
	}
	receipt := t.GitHub
	if receipt != nil && (!strings.EqualFold(receipt.Repo, target.Repo) || !strings.EqualFold(receipt.Login, target.Login) ||
		receipt.Branch != target.Branch || receipt.Base != target.Base || receipt.Head != target.Head || receipt.Number != target.Number) {
		return errors.New("目标与已记录的 GitHub 操作不一致")
	}
	if q.Op != "github-verify" && !workspaceGitHubRepo(w, target.Repo) {
		return errors.New("所选 GitHub 仓库与工作区 Git 推送远端不匹配")
	}
	if err := validateGitHubReceipts(w, t); err != nil {
		return err
	}
	switch q.Op {
	case "github-push":
		if target.Number != 0 || receipt != nil {
			return errors.New("此任务已记录推送，请继续创建 PR")
		}
	case "github-pr":
		if receipt == nil || receipt.PushEvent == "" || target.Number != 0 {
			return errors.New("请先完成推送，每个任务仅关联一个 PR")
		}
	case "github-merge", "github-verify":
		if receipt == nil || receipt.PREvent == "" || target.Number <= 0 {
			return errors.New("任务尚无已记录的 GitHub PR")
		}
		if q.Op == "github-merge" && receipt.MergeEvent != "" {
			return errors.New("此 PR 已记录合并")
		}
	default:
		return errors.New("未知 GitHub 操作")
	}
	gh := a.github
	if gh == nil {
		client, err := newLocalGH()
		if err != nil {
			return err
		}
		gh = client
	}
	var user struct{ Login string }
	if err := gh.api("GET", "user", nil, &user); err != nil {
		return err
	}
	if !strings.EqualFold(user.Login, target.Login) {
		return errors.New("gh 当前登录账号与授权账号不同，请刷新评审页")
	}
	endpoint := "repos/" + target.Repo
	var repo struct {
		FullName string `json:"full_name"`
	}
	if err := gh.api("GET", endpoint, nil, &repo); err != nil {
		return err
	}
	if !strings.EqualFold(repo.FullName, target.Repo) {
		return errors.New("GitHub 返回的仓库与确认目标不一致")
	}
	if q.Op == "github-push" || q.Op == "github-pr" {
		// Only the reviewed commit may be new to the destination's history.
		var comparison struct {
			MergeBase struct{ SHA string } `json:"merge_base_commit"`
		}
		path := endpoint + "/compare/" + t.Base + "..." + url.PathEscape(target.Base) + "?per_page=1"
		if err := gh.api("GET", path, nil, &comparison); err != nil || comparison.MergeBase.SHA != t.Base {
			return errors.New("无法确认目标分支已包含任务基线，请核实远端分支与本地历史")
		}
	}
	switch q.Op {
	case "github-push":
		a.save("用户授权推送 GitHub", githubEvidence(t, target, ""))
		if err := gh.push(t, target.Repo); err != nil {
			// A retry can reconcile an identical branch after a lost response.
			if checkGitHubHead(gh, endpoint, target) != nil {
				return err
			}
		} else if err := checkGitHubHead(gh, endpoint, target); err != nil {
			return err
		}
		t.GitHub = &GitHubReceipt{GitHubTarget: target}
		a.save("核实 GitHub 推送", githubEvidence(t, target, ""), func(event string) { t.GitHub.PushEvent = event })
	case "github-pr":
		if err := checkGitHubHead(gh, endpoint, target); err != nil {
			return err
		}
		var prs []githubPull
		owner, _, _ := strings.Cut(target.Repo, "/")
		// Encode ref query values independently of the path.
		list := endpoint + "/pulls?state=all&per_page=2&head=" + url.QueryEscape(owner+":"+target.Branch) + "&base=" + url.QueryEscape(target.Base)
		if err := gh.api("GET", list, nil, &prs); err != nil {
			return err
		}
		if len(prs) > 1 {
			return errors.New("找到多个匹配的 PR，请在 GitHub 检查任务分支")
		}
		a.save("用户授权创建 GitHub PR", githubEvidence(t, target, ""))
		var pr githubPull
		if len(prs) == 1 {
			if prs[0].Number <= 0 {
				return errors.New("GitHub 返回的 PR 编号无效")
			}
			if err := gh.api("GET", fmt.Sprintf("%s/pulls/%d", endpoint, prs[0].Number), nil, &pr); err != nil {
				return err
			}
		} else {
			title := strings.Join(strings.Fields(t.Title), " ")
			if title == "" {
				title = "Council task"
			}
			if runes := []rune(title); len(runes) > 150 {
				title = string(runes[:150])
			}
			if err := gh.api("POST", endpoint+"/pulls", map[string]any{"title": title, "body": t.publicProvenance(), "head": target.Branch, "base": target.Base}, &pr); err != nil {
				return err
			}
		}
		if err := verifyGitHubPull(pr, t, target); err != nil {
			return err
		}
		if pr.State != "open" {
			return errors.New("找到的 PR 已关闭或创建账号与授权账号不一致")
		}
		approved := target
		approved.Number = pr.Number
		receipt.Number, receipt.URL = pr.Number, fmt.Sprintf("https://github.com/%s/pull/%d", target.Repo, pr.Number)
		a.save("核实 GitHub PR", githubEvidence(t, approved, ""), func(event string) { receipt.PREvent = event })
	case "github-merge", "github-verify":
		path := fmt.Sprintf("%s/pulls/%d", endpoint, target.Number)
		var pr githubPull
		if err := gh.api("GET", path, nil, &pr); err != nil {
			return err
		}
		if err := verifyGitHubPull(pr, t, target); err != nil {
			return err
		}
		if q.Op == "github-verify" {
			if receipt.MergeSHA != "" && (!pr.Merged || pr.MergeCommitSHA != receipt.MergeSHA) {
				return errors.New("远端合并提交与审计回执不一致")
			}
			a.preview = "已核实 GitHub PR、提交与 Council 来源摘要"
			if pr.Merged {
				a.preview += "。GitHub 已合并"
			}
			return nil
		}
		if (!pr.Merged && (pr.State != "open" || pr.Draft)) || (pr.Merged && !gitSHA.MatchString(pr.MergeCommitSHA)) {
			return errors.New("该 PR 当前无法合并，请查看 GitHub 上的状态")
		}
		a.save("用户授权合并 GitHub PR", githubEvidence(t, target, ""))
		if pr.Merged {
			receipt.MergeSHA = pr.MergeCommitSHA
		} else {
			var merged struct {
				Merged bool
				SHA    string
			}
			if err := gh.api("PUT", path+"/merge", map[string]any{"sha": target.Head, "merge_method": "merge"}, &merged); err != nil {
				return err
			}
			if !merged.Merged || !gitSHA.MatchString(merged.SHA) {
				return errors.New("GitHub 未确认合并成功，请查看 PR 状态和分支保护")
			}
			receipt.MergeSHA = merged.SHA
		}
		a.save("核实 GitHub PR 合并", githubEvidence(t, target, receipt.MergeSHA), func(event string) { receipt.MergeEvent = event })
	}
	return nil
}

func checkGitHubHead(gh githubTransport, endpoint string, target GitHubTarget) error {
	var ref struct{ Commit struct{ SHA string } }
	if err := gh.api("GET", endpoint+"/branches/"+url.PathEscape(target.Branch), nil, &ref); err != nil {
		return err
	}
	if ref.Commit.SHA != target.Head {
		return errors.New("GitHub 分支头提交与审查提交不一致")
	}
	return nil
}

func verifyGitHubPull(pr githubPull, t *Task, target GitHubTarget) error {
	if pr.Number <= 0 || (target.Number > 0 && pr.Number != target.Number) || pr.Commits != 1 ||
		!strings.EqualFold(pr.User.Login, target.Login) ||
		pr.Head.SHA != target.Head || pr.Head.Ref != target.Branch || pr.Base.Ref != target.Base ||
		!strings.EqualFold(pr.Head.Repo.FullName, target.Repo) || !strings.EqualFold(pr.Base.Repo.FullName, target.Repo) ||
		strings.TrimSpace(strings.ReplaceAll(pr.Body, "\r\n", "\n")) != t.publicProvenance() {
		return errors.New("GitHub PR 的仓库、分支、提交或 Council 来源摘要与任务不一致")
	}
	return nil
}

func githubEvidence(t *Task, target GitHubTarget, merge string) string {
	target.Repo, target.Login = strings.ToLower(target.Repo), strings.ToLower(target.Login)
	return t.ID + " / " + auditDigest([]any{target, t.provenanceTrailer(), merge})
}

func validateGitHubReceipts(w *Workspace, t *Task) error {
	r := t.GitHub
	if r == nil {
		return nil
	}
	if r.Number < 0 || (r.Number == 0) != (r.PREvent == "") ||
		(r.MergeSHA == "") != (r.MergeEvent == "") ||
		(r.MergeSHA != "" && (r.Number <= 0 || !gitSHA.MatchString(r.MergeSHA))) {
		return errors.New("GitHub 回执字段不完整")
	}
	target := r.GitHubTarget
	target.Number = 0
	type receiptStep struct{ approval, result, event, detail, resultDetail string }
	evidence := githubEvidence(t, target, "")
	steps := []receiptStep{{"用户授权推送 GitHub", "核实 GitHub 推送", r.PushEvent, evidence, evidence}}
	target.Number = r.Number
	if r.Number > 0 {
		prEvidence := githubEvidence(t, target, "")
		steps = append(steps, receiptStep{"用户授权创建 GitHub PR", "核实 GitHub PR", r.PREvent, evidence, prEvidence})
		if r.MergeSHA != "" {
			steps = append(steps, receiptStep{"用户授权合并 GitHub PR", "核实 GitHub PR 合并", r.MergeEvent, prEvidence, githubEvidence(t, target, r.MergeSHA)})
		}
	}
	approved, index, committed := false, 0, false
	for _, event := range w.Events {
		if event.Hash == t.Provenance.CommittedEvent {
			committed = true
			continue
		}
		if !committed || event.Issue != t.Issue || index >= len(steps) {
			continue
		}
		s := steps[index]
		if event.Action == s.approval && event.Detail == s.detail {
			approved = true
		}
		if approved && event.Hash == s.event && event.Action == s.result && event.Detail == s.resultDetail {
			approved = false
			index++
		}
	}
	if index != len(steps) {
		return errors.New("GitHub 授权与远端回执的审计记录不完整")
	}
	return nil
}
