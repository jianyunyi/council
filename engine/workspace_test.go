package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestWorkspaceMetadataAndDuplicateImport(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "data")
	repo := filepath.Join(root, "project")
	app := open(home)
	for _, q := range []Request{
		{Op: "create", Path: repo, Text: "project", Branch: "release/v3", Description: "scope", AccentHex: "#00C29F"},
		{Op: "start", Text: "original discussion"},
		{Op: "create", Path: filepath.Join(root, "second"), Text: "second"},
		{Op: "import", Path: repo + string(os.PathSeparator) + ".", Text: "duplicate", Branch: "main"},
	} {
		if err := app.handle(q); err != nil {
			t.Fatal(q.Op, err)
		}
	}
	if err := app.db.Close(); err != nil {
		t.Fatal(err)
	}
	reopened := open(home)
	defer reopened.db.Close()
	w := reopened.w()
	if len(reopened.Spaces) != 2 || w.Name != "project" || w.Branch != "release/v3" || w.Description != "scope" || w.AccentHex != "#00C29F" || w.ActiveSession() == nil || w.ActiveSession().Topic != "original discussion" {
		t.Fatalf("workspace metadata or discussion lost: %+v", w)
	}
	if reopened.Spaces[1].Branch != "main" {
		t.Fatal("default branch should be main")
	}
	importer := open(filepath.Join(root, "another-user"))
	defer importer.db.Close()
	if err := importer.handle(Request{Op: "import", Path: repo, Text: "imported", Branch: "main"}); err != nil {
		t.Fatal(err)
	}
	branch, err := run("git", "-C", repo, "symbolic-ref", "--short", "HEAD")
	if err != nil || strings.TrimSpace(branch) != "release/v3" || importer.w().Branch != "release/v3" {
		t.Fatalf("import changed or misreported the existing branch: git=%q workspace=%q err=%v", branch, importer.w().Branch, err)
	}
}

func TestInvalidWorkspaceMetadataDoesNotCreateDirectory(t *testing.T) {
	app := open(t.TempDir())
	defer app.db.Close()
	for _, q := range []Request{{Branch: "bad..branch"}, {AccentHex: "invalid"}} {
		q.Op, q.Path, q.Text = "create", filepath.Join(t.TempDir(), "project"), "test"
		if app.handle(q) == nil || len(app.Spaces) != 0 {
			t.Fatal("invalid workspace created")
		}
		if _, err := os.Stat(q.Path); !os.IsNotExist(err) {
			t.Fatalf("invalid request created a directory: %v", err)
		}
	}
}
