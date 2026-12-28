package main

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestChangedDesignFiles(t *testing.T) {
	dir := t.TempDir()
	write := func(name, text string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	git := func(args ...string) {
		t.Helper()
		if output, err := runDir(dir, "git", args...); err != nil {
			t.Fatal(output, err)
		}
	}
	git("init", "-q")
	write(".gitignore", "ignored.md")
	write("existing.md", "original")
	write("unchanged.md", "same")
	git("add", ".")
	write("existing.md", "updated")
	write("unchanged.md", "same")
	write("ignored.md", "ignored")
	write("README.md", "instructions")
	write("other.md", "outside task")
	if err := os.Mkdir(filepath.Join(dir, "docs"), 0700); err != nil {
		t.Fatal(err)
	}
	newName := filepath.Join("docs", "新设计.md")
	write(newName, "new")
	got := changedDesignFiles(dir, map[string]bool{newName: true, "existing.md": true, "unchanged.md": true, "ignored.md": true, "README.md": false})
	if len(got) != 2 || !slices.Contains(got, newName) || !slices.Contains(got, "existing.md") {
		t.Fatalf("expected only new and modified design files, got %v", got)
	}
}

func TestOnlyDesignDocumentsFromCompletedWrites(t *testing.T) {
	a := directTestApp(t)
	w := a.w()
	sendRequests(t, a, Request{Op: "start", Text: "Design", Seats: []int{0}})
	dir := t.TempDir()
	files := []string{"README.md", "logs.txt", "redesign-notes.md", "design.js", "设计方案.md", "api-design.mdx", "architecture.rst"}
	for _, name := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("text"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	w.Tasks = []Task{{Issue: w.ActiveSessionID, ID: "design", Dir: dir, Status: "written", Files: files}}
	if docs := sessionDocuments(w); len(docs) != 3 || docs[0].Name != files[4] || docs[1].Name != files[5] || docs[2].Name != files[6] {
		t.Fatalf("unexpected design documents: %+v", docs)
	}
	if _, err := readSessionDocument(w, "design", "README.md"); err == nil {
		t.Fatal("ordinary document available through preview")
	}
	w.Tasks[0].DesignFiles = []string{}
	if docs := sessionDocuments(w); len(docs) != 0 {
		t.Fatal("explicit empty classification must override filename", docs)
	}
	w.Tasks[0].DesignFiles = []string{"api-design.mdx", "design.js", "not-written.md"}
	if docs := sessionDocuments(w); len(docs) != 1 || docs[0].Name != "api-design.mdx" {
		t.Fatal("expected only classified task documents", docs)
	}
	for _, status := range []string{"isolated", "discarded"} {
		w.Tasks[0].Status = status
		if docs := sessionDocuments(w); len(docs) != 0 {
			t.Fatalf("unexpected documents for %s: %+v", status, docs)
		}
	}
}

func TestSessionDocumentsAndWorkspaceSwitch(t *testing.T) {
	a := directTestApp(t)
	w := a.w()
	w.Path = t.TempDir()
	sendRequests(t, a, Request{Op: "start", Text: "A", Seats: []int{0}})
	first := w.ActiveSessionID
	dir := t.TempDir()
	for file, text := range map[string]string{
		filepath.Join(dir, "design.md"): "draft", filepath.Join(w.Path, "design.md"): "merged",
		filepath.Join(dir, "ignored.md"): "excluded", filepath.Join(dir, "token.txt"): "sensitive",
		filepath.Join(dir, "private.md"): "other session", filepath.Join(dir, "code.mjs"): "code",
	} {
		if err := os.WriteFile(file, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	w.Exclude = "ignored.md"
	w.Tasks = []Task{
		{Issue: first, ID: "a", Dir: dir, Status: "written", Files: []string{"design.md", "token.txt", "missing.md", "code.mjs", "ignored.md", "../other.md"}},
		{Issue: "other", ID: "b", Dir: dir, Status: "written", Files: []string{"private.md"}},
	}
	if docs := sessionDocuments(w); len(docs) != 1 || docs[0].Path != filepath.Join(dir, "design.md") {
		t.Fatal(docs)
	}
	for _, name := range []string{"ignored.md", "private.md", "token.txt", "code.mjs", "../other.md"} {
		if _, err := readSessionDocument(w, "a", name); err == nil {
			t.Fatal(name)
		}
	}
	sendRequests(t, a, Request{Op: "document", ID: "a", Path: "design.md"})
	if a.preview != "draft" {
		t.Fatal(a.preview)
	}
	w.Tasks[0].Status = "merged"
	sendRequests(t, a, Request{Op: "document", ID: "a", Path: "design.md"})
	if a.preview != "merged" {
		t.Fatal(a.preview)
	}
	sendRequests(t, a, Request{Op: "direct"})
	private := w.ActiveSessionID
	if len(sessionDocuments(w)) != 0 {
		t.Fatal("private chat listed shared documents")
	}
	sendRequests(t, a, Request{Op: "create", Path: t.TempDir(), Text: "B"}, Request{Op: "start", Text: "B"})
	second := a.w().ActiveSessionID
	for _, id := range []string{private, second, "missing"} {
		if a.handle(Request{Op: "session-switch", Path: w.Path, ID: id}) == nil || a.Current != 1 || a.w().ActiveSessionID != second {
			t.Fatal("invalid switch changed the active workspace")
		}
	}
	sendRequests(t, a, Request{Op: "session-switch", Path: w.Path, ID: first})
	if a.Current != 0 || a.w().ActiveSessionID != first {
		t.Fatal("wrong session selected")
	}
}
