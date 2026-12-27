package main

import (
	"os"
	"path/filepath"
	"testing"
)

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
