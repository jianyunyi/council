package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

type CodeBlock struct {
	File, Lines, Digest string
	MatchesGeneration   bool
}

type TaskProvenance struct {
	DecisionEvent                                                    string
	GeneratedDigest, TestCommandDigest, TestOutputDigest, DiffDigest string
	CreatedEvent, GeneratedEvent, TestedEvent, ReviewedEvent         string
	CommittedEvent                                                   string `json:",omitempty"`
	GeneratedBlocks, Blocks                                          []CodeBlock
	TestedTree, TestedDiff                                           string
}

var hunkLine = regexp.MustCompile(`^@@ -[0-9]+(?:,[0-9]+)? \+[0-9]+(?:,[0-9]+)? @@`)

func diffBlocks(diff string) []CodeBlock {
	var blocks []CodeBlock
	var path, lines string
	var block, header strings.Builder
	var hasHunk bool
	flush := func() {
		if lines != "" {
			blocks = append(blocks, CodeBlock{File: path, Lines: lines, Digest: hash(block.String())})
		}
		block.Reset()
		lines = ""
	}
	for _, line := range strings.SplitAfter(diff, "\n") {
		switch {
		case strings.HasPrefix(line, "diff --git "):
			flush()
			if header.Len() > 0 && !hasHunk {
				blocks = append(blocks, CodeBlock{File: path, Lines: "file metadata", Digest: hash(header.String())})
			}
			header.Reset()
			header.WriteString(line)
			hasHunk = false
			path = strings.TrimSuffix(strings.TrimPrefix(line, "diff --git "), "\n")
		case hunkLine.MatchString(line):
			flush()
			hasHunk = true
			lines = hunkLine.FindString(line)
			block.WriteString(line)
		case lines != "":
			block.WriteString(line)
		case header.Len() > 0:
			header.WriteString(line)
			for _, prefix := range []string{"--- a/", "+++ b/", "--- \"a/", "+++ \"b/"} {
				if !strings.HasPrefix(line, prefix) {
					continue
				}
				name := strings.TrimSuffix(strings.TrimSuffix(line[4:], "\n"), "\t")
				if decoded, err := strconv.Unquote(name); err == nil {
					name = decoded
				}
				if len(name) >= 2 {
					path = name[2:]
				}
			}
		}
	}
	flush()
	if header.Len() > 0 && !hasHunk {
		blocks = append(blocks, CodeBlock{File: path, Lines: "file metadata", Digest: hash(header.String())})
	}
	return blocks
}

func auditDigest(value any) string {
	data, _ := json.Marshal(value)
	return hash(string(data))
}

func (t *Task) creationEvidence() string {
	return t.ID + " / " + auditDigest([]any{t.Issue, t.Name, t.OwnerSeat, t.Base, t.Branch, t.Target, t.Decision})
}

func (t *Task) generationEvidence() string {
	return t.ID + " / " + auditDigest([]any{t.Model, t.Files, t.Provenance.GeneratedDigest, t.Provenance.GeneratedBlocks})
}

func (t *Task) testEvidence() string {
	p := t.Provenance
	return t.ID + " / " + auditDigest([]any{p.TestCommandDigest, p.TestOutputDigest, p.TestedTree, p.TestedDiff, p.Blocks})
}

func (p TaskProvenance) digest(t *Task) string {
	p.CommittedEvent = ""
	body, _ := json.Marshal(struct {
		Task, Session, Decision, Base, Tree, Branch, Target, Role, Model string
		Seat                                                             *int
		Evidence                                                         TaskProvenance
	}{t.ID, t.Issue, t.Decision, t.Base, t.Tree, t.Branch, t.Target, t.Name, t.Model, t.OwnerSeat, p})
	return hash(string(body))
}

func (t *Task) provenanceTrailer() string {
	if t.Provenance == nil || t.Provenance.ReviewedEvent == "" {
		return ""
	}
	return "Council-Provenance: sha256:" + t.Provenance.digest(t)
}

func (a *App) validateTaskProvenance(w *Workspace, t *Task) error {
	p := t.Provenance
	if p == nil || p.CreatedEvent == "" || p.GeneratedEvent == "" || p.GeneratedDigest == "" ||
		p.TestedEvent == "" || p.ReviewedEvent == "" || p.CommittedEvent == "" ||
		p.TestCommandDigest != hash(t.Test) || p.DiffDigest != hash(t.Diff) ||
		p.TestedDiff != p.DiffDigest || p.TestedTree != t.Tree || len(p.Blocks) == 0 ||
		t.Decision == "" || w.ActiveSession() == nil || !w.ActiveSession().Approved ||
		t.Decision != hash(w.ActiveSession().Decision) {
		return errors.New("缺少完整任务来源记录。请从新建任务开始生成、测试、审查并提交")
	}
	expected := []struct{ digest, action, detail string }{
		{p.DecisionEvent, "用户裁决通过", t.Decision},
		{p.CreatedEvent, "隔离工作树", t.creationEvidence()},
		{p.GeneratedEvent, "角色写入工作树", t.generationEvidence()},
		{p.TestedEvent, "隔离容器测试通过", t.testEvidence()},
		{p.ReviewedEvent, "审查工作树差异", t.ID + " / " + p.DiffDigest},
		{p.CommittedEvent, "用户授权本地提交", t.Commit},
	}
	position := 0
	prev := ""
	for _, event := range w.Events {
		candidate := event
		candidate.Hash = ""
		raw, _ := json.Marshal(candidate)
		if event.Prev != prev || event.Hash != hash(string(raw)) {
			return errors.New("工作区审计事件链不连续或内容不匹配")
		}
		prev = event.Hash
		if position < len(expected) && event.Hash == expected[position].digest {
			want := expected[position]
			if event.Issue != t.Issue || event.Action != want.action || event.Detail != want.detail {
				return errors.New("任务来源与审计事件不匹配")
			}
			position++
		}
	}
	if position != len(expected) {
		return errors.New("找不到完整且有序的任务来源事件")
	}
	// Cross-check the workspace snapshot against the append-only SQLite events.
	rows, err := a.db.Query("SELECT digest, event FROM audit ORDER BY seq")
	if err != nil {
		return errors.New("无法读取本地审计记录")
	}
	defer rows.Close()
	next := 0
	for rows.Next() && next < len(w.Events) {
		var key string
		var raw []byte
		if rows.Scan(&key, &raw) != nil {
			return errors.New("无法读取本地审计记录")
		}
		if w.Events[next].Hash != key {
			continue
		}
		var event Event
		if json.Unmarshal(raw, &event) != nil || event != w.Events[next] {
			return errors.New("审计记录与工作区快照不匹配")
		}
		next++
	}
	if rows.Err() != nil || next != len(w.Events) {
		return errors.New("本地审计记录不完整")
	}
	if !validCommit(t) {
		return errors.New("任务提交的内容、父提交或审阅摘要已变化")
	}
	return nil
}

func (t *Task) publicProvenance() string {
	return fmt.Sprintf("Council provenance v1\n\n%s\n\nBase: `%s`\nTree: `%s`\nCode blocks: %d",
		t.provenanceTrailer(), t.Base, t.Tree, len(t.Provenance.Blocks))
}
