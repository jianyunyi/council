package main

import (
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

type SkillReview struct {
	Source, Digest, ReviewedAt string
}

type skillPreview struct {
	SkillReview
	Content, Approval string
	workspace         *Workspace
	role              int
}

func (r Role) reviewedSkill() string {
	if r.SkillReview != nil && r.SkillReview.Source != "" && r.SkillReview.ReviewedAt != "" && r.SkillReview.Digest == hash(r.Skill) {
		return r.Skill
	}
	return ""
}

func (a *App) previewSkill(q Request) error {
	a.pendingSkill = nil
	w := a.w()
	if q.Role < -1 || q.Role >= len(w.Roles) {
		return errors.New("找不到待安装 Skill 的角色")
	}
	source, content := "手动输入", q.Member.Skill
	const maxSize = 64 << 10
	if q.Path != "" {
		if !filepath.IsAbs(q.Path) || len(filepath.VolumeName(q.Path)) != 2 || !strings.EqualFold(filepath.Base(q.Path), "SKILL.md") {
			return errors.New("请选择本地 SKILL.md 文件")
		}
		real, err := filepath.EvalSymlinks(q.Path)
		if err != nil || len(filepath.VolumeName(real)) != 2 || !strings.EqualFold(filepath.Base(real), "SKILL.md") {
			return errors.New("无法确定 SKILL.md 的实际来源")
		}
		info, err := os.Stat(real)
		if err != nil || !info.Mode().IsRegular() || info.Size() > maxSize {
			return errors.New("Skill 必须是 64 KiB 以内的 UTF-8 文本文件")
		}
		f, err := os.Open(real)
		if err != nil {
			return errors.New("无法打开 SKILL.md")
		}
		defer f.Close()
		data, err := io.ReadAll(io.LimitReader(f, maxSize+1))
		if err != nil {
			return errors.New("无法读取 SKILL.md")
		}
		source, content = real, string(data)
	}
	if len(content) > maxSize || !utf8.ValidString(content) || strings.ContainsRune(content, 0) || strings.TrimSpace(content) == "" {
		return errors.New("Skill 必须是 64 KiB 以内的非空 UTF-8 文本")
	}
	p := &skillPreview{
		SkillReview: SkillReview{Source: source, Digest: hash(content)},
		Content:     content,
		Approval:    id() + id(),
		workspace:   w,
		role:        q.Role,
	}
	data, err := json.Marshal(p)
	if err != nil {
		return err
	}
	a.pendingSkill, a.preview = p, string(data)
	return nil
}

func (a *App) applySkillReview(q Request, r *Role) error {
	// Only the engine can preserve or issue a review receipt.
	r.SkillReview = nil
	if q.SkillApproval != "" {
		p := a.pendingSkill
		if p == nil || p.Approval != q.SkillApproval || p.workspace != a.w() || p.role != q.Role || p.Content != r.Skill {
			return errors.New("Skill 审阅已过期或内容已变更，请重新审阅")
		}
		a.pendingSkill = nil
		review := p.SkillReview
		review.ReviewedAt = now()
		r.SkillReview = &review
		return nil
	}
	if r.Skill == "" {
		return nil
	}
	if q.Role >= 0 && r.Skill == a.w().Roles[q.Role].Skill {
		r.SkillReview = a.w().Roles[q.Role].SkillReview
		return nil
	}
	return errors.New("请先审阅 Skill 来源与完整内容")
}
