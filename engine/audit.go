package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

func (a *App) restoreAudit() {
	rows, e := a.db.Query("SELECT event FROM audit ORDER BY seq")
	must(e)
	defer rows.Close()
	var data bytes.Buffer
	for rows.Next() {
		var b []byte
		must(rows.Scan(&b))
		data.Write(b)
		data.WriteByte('\n')
	}
	must(rows.Err())
	path := filepath.Join(a.home, "audit.jsonl")
	old, e := os.ReadFile(path)
	if e == nil && bytes.Equal(old, data.Bytes()) {
		return
	}
	must(atomicWrite(path, data.Bytes()))
}
func jsonUnmarshal(b string, v any) error { return json.Unmarshal([]byte(b), v) }
func export(w *Workspace, home string) error {
	p := filepath.Join(w.Path, ".council", "audit", "workspace.jsonl")
	if e := os.MkdirAll(filepath.Dir(p), 0750); e != nil {
		return e
	}
	var b bytes.Buffer
	for _, v := range w.Events {
		x, e := json.Marshal(v)
		if e != nil {
			return e
		}
		b.Write(x)
		b.WriteByte('\n')
	}
	return atomicWrite(p, b.Bytes())
}
func (a *App) status() error { return errors.New("未执行") }
func idempotencyKey(s string) string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte(strings.TrimSpace(s))))
}
func backoff(attempt int) time.Duration { return time.Duration(attempt+1) * 100 * time.Millisecond }
func configureProcess(c *exec.Cmd) {
	c.Env = append(os.Environ(), "MAGPIE_NO_ACCOUNTS=1", "MAGPIE_NO_KEYCHAIN=1")
}
