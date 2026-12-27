package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

type sessionDocument struct {
	TaskID, Name, Path, Status string
}

func readSessionDocument(w *Workspace, id, name string) (string, error) {
	for _, doc := range sessionDocuments(w) {
		if doc.TaskID != id || doc.Name != name {
			continue
		}
		switch strings.ToLower(filepath.Ext(name)) {
		case ".md", ".mdx", ".txt", ".rst", ".adoc":
		default:
			return "", errors.New("该文档仅显示存放位置")
		}
		root := w.Tasks[taskIndex(w, id)].Dir
		if doc.Status == "merged" {
			root = w.Path
		}
		text, err := readFile(&Workspace{Path: root}, name)
		if err != nil {
			return "", err
		}
		if !utf8.ValidString(text) || strings.ContainsRune(text, 0) {
			return "", errors.New("仅支持预览 UTF-8 文本")
		}
		return text, nil
	}
	return "", errors.New("当前会话没有可读取的该文档")
}

// List only files recorded by this session's tasks and verified on disk.
func sessionDocuments(w *Workspace) []sessionDocument {
	if w == nil || w.ActiveSession() == nil || w.ActiveSession().Direct {
		return nil
	}
	var docs []sessionDocument
	for _, task := range w.Tasks {
		if task.Issue != w.ActiveSessionID || task.Status == "discarded" {
			continue
		}
		dir := task.Dir
		if task.Status == "merged" {
			dir = w.Path
		}
		if dir == "" {
			continue
		}
		root, err := filepath.EvalSymlinks(dir)
		if err != nil {
			continue
		}
		for _, name := range task.Files {
			switch strings.ToLower(filepath.Ext(name)) {
			case ".md", ".mdx", ".txt", ".rst", ".adoc", ".pdf", ".docx":
			default:
				continue
			}
			if !filepath.IsLocal(name) || sensitiveDocumentPath(name, w.Exclude) {
				continue
			}
			file := filepath.Join(dir, name)
			real, err := filepath.EvalSymlinks(file)
			if err != nil {
				continue
			}
			rel, err := filepath.Rel(root, real)
			if err != nil || !filepath.IsLocal(rel) || sensitiveDocumentPath(rel, w.Exclude) {
				continue
			}
			if info, err := os.Stat(real); err != nil || !info.Mode().IsRegular() {
				continue
			}
			docs = append(docs, sessionDocument{task.ID, name, file, task.Status})
		}
	}
	return docs
}

func sensitiveDocumentPath(name, exclude string) bool {
	path := strings.ToLower(filepath.ToSlash(name))
	for _, part := range strings.Split(path, "/") {
		if part == ".git" || strings.HasPrefix(part, ".env") || strings.Contains(part, "secret") || strings.Contains(part, "credential") || strings.Contains(part, "token") {
			return true
		}
	}
	for _, entry := range strings.Split(exclude, ",") {
		pattern := strings.ToLower(filepath.ToSlash(strings.TrimSpace(entry)))
		if pattern == "" {
			continue
		}
		pattern = strings.TrimSuffix(pattern, "/")
		if path == pattern || strings.HasPrefix(path, pattern+"/") {
			return true
		}
		if match, _ := filepath.Match(filepath.FromSlash(pattern), filepath.FromSlash(path)); match {
			return true
		}
		if strings.HasPrefix(pattern, "**/") {
			for tail := path; ; {
				if match, _ := filepath.Match(filepath.FromSlash(pattern[3:]), filepath.FromSlash(tail)); match {
					return true
				}
				i := strings.IndexByte(tail, '/')
				if i < 0 {
					break
				}
				tail = tail[i+1:]
			}
		}
	}
	return false
}
