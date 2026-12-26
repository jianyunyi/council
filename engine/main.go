package main

import (
	"bufio"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"golang.org/x/sys/windows"
	_ "modernc.org/sqlite"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unsafe"
)

type Role struct {
	Name, Model, Duty, Skill, Scope string
	Read, Write, Run, Commit, Share bool
}
type Message struct {
	Who, Model, Stage, Text, At, Issue string
	Failed                             bool
}
type Event struct{ At, Issue, Action, Detail, Prev, Hash string }
type Task struct {
	ID, Issue, Name, Model, Title, Dir, Branch, Base, Target, Diff, Commit, Status, Output, PR, Test, Tree, Decision string
	Pushed                                                                                                           bool
	Files                                                                                                            []string
}
type Workspace struct {
	Seats                                                      []int
	Name, Path, Issue, Topic, Decision, Exclude                string
	Roles                                                      []Role
	Messages                                                   []Message
	Tasks                                                      []Task
	Events                                                     []Event
	Step, Round, Calls, Tokens, MaxCalls, MaxTokens, MaxRounds int
	Approved                                                   bool
	Files                                                      []string
}
type State struct {
	Spaces  []*Workspace
	Current int
	Base    string
	Models  []string
	HasKey  bool
}
type App struct {
	State
	db        *sql.DB
	home, key string
	send      func(string)
	preview   string
}
type Request struct {
	Seats                                []int
	Op, Path, Text, ID, Base, Key        string
	Role, MaxRounds, MaxCalls, MaxTokens int
	Member                               Role
}

func id() string           { b := make([]byte, 6); rand.Read(b); return fmt.Sprintf("%x", b) }
func hash(s string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(s))) }
func now() string          { return time.Now().Format(time.RFC3339Nano) }
func must(e error) {
	if e != nil {
		panic(e)
	}
}
func crypt(data []byte, seal bool) []byte {
	var out windows.DataBlob
	in := windows.DataBlob{Size: uint32(len(data)), Data: &data[0]}
	if seal {
		must(windows.CryptProtectData(&in, nil, nil, 0, nil, 1, &out))
	} else {
		must(windows.CryptUnprotectData(&in, nil, nil, 0, nil, 1, &out))
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	return append([]byte(nil), unsafe.Slice(out.Data, out.Size)...)
}
func open(home string) *App {
	must(os.MkdirAll(home, 0700))
	db, e := sql.Open("sqlite", filepath.Join(home, "council.db"))
	must(e)
	db.SetMaxOpenConns(1)
	_, e = db.Exec(`CREATE TABLE IF NOT EXISTS local(id INTEGER PRIMARY KEY,payload BLOB);CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY, digest TEXT UNIQUE, event BLOB)`)
	must(e)
	a := &App{home: home, db: db, send: func(string) {}}
	var b []byte
	e = db.QueryRow("SELECT payload FROM local WHERE id=1").Scan(&b)
	if e == nil {
		var v struct {
			State
			Key string
		}
		must(json.Unmarshal(crypt(b, false), &v))
		a.State = v.State
		a.key = v.Key
	} else if e != sql.ErrNoRows {
		panic(e)
	}
	return a
}
func (a *App) w() *Workspace {
	if len(a.Spaces) == 0 {
		return nil
	}
	return a.Spaces[a.Current]
}
func (a *App) save(action, info string) {
	tx, e := a.db.Begin()
	must(e)
	defer tx.Rollback()
	var line []byte
	if w := a.w(); w != nil && action != "" {
		v := Event{At: now(), Issue: w.Issue, Action: action, Detail: info}
		if n := len(w.Events); n > 0 {
			v.Prev = w.Events[n-1].Hash
		}
		raw, _ := json.Marshal(v)
		v.Hash = hash(string(raw))
		w.Events = append(w.Events, v)
		line, _ = json.Marshal(v)
		_, e = tx.Exec("INSERT INTO audit(digest,event) VALUES(?,?)", v.Hash, line)
		must(e)
	}
	b, e := json.Marshal(struct {
		State
		Key string
	}{a.State, a.key})
	must(e)
	_, e = tx.Exec("REPLACE INTO local VALUES(1,?)", crypt(b, true))
	must(e)
	must(tx.Commit())
	if line != nil {
		f, e := os.OpenFile(filepath.Join(a.home, "audit.jsonl"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0600)
		must(e)
		defer f.Close()
		_, e = f.Write(append(line, '\n'))
		must(e)
	}
}
func (a *App) handle(q Request) error {
	w := a.w()
	q.Text = strings.TrimSpace(q.Text)
	switch q.Op {
	case "state":
		return nil
	case "create", "import":
		return a.create(q)
	case "switch":
		for i, x := range a.Spaces {
			if x.Path == q.Path {
				a.Current = i
				a.save("", "")
				return nil
			}
		}
		return errors.New("找不到工作区")
	case "gateway":
		a.Base = strings.TrimRight(strings.TrimSpace(q.Base), "/")
		a.key = q.Key
		a.HasKey = q.Key != ""
		a.Models = nil
		a.save("网关变更", hash(a.Base))
		return nil
	case "models":
		s, e := a.ask(Role{}, "models", "", "", 0)
		if e != nil {
			return e
		}
		if e = json.Unmarshal([]byte(s), &a.Models); e != nil {
			return e
		}
		a.save("", "")
		return nil
	}
	if w == nil {
		return errors.New("请先创建工作区")
	}
	switch q.Op {
	case "roles":
		r := q.Member
		if strings.TrimSpace(r.Name) == "" || r.Model == "" || strings.ContainsAny(r.Name, " @\r\n") || q.Role >= len(w.Roles) {
			return errors.New("请检查名称和模型")
		}
		for i, x := range w.Roles {
			if i != q.Role && strings.EqualFold(x.Name, r.Name) {
				return errors.New("角色名称重复")
			}
		}
		if q.Role < 0 {
			w.Roles = append(w.Roles, r)
		} else {
			w.Roles[q.Role] = r
		}
		a.save("角色授权", r.Name+" / "+r.Model)
		return nil
	case "settings":
		if q.MaxCalls < 1 || q.MaxRounds < 1 || q.MaxTokens < 128 {
			return errors.New("预算无效")
		}
		w.MaxCalls = q.MaxCalls
		w.MaxRounds = q.MaxRounds
		w.MaxTokens = q.MaxTokens
		w.Exclude = q.Text
		a.save("议事设置", "")
		return nil
	case "read":
		s, e := readFile(w, q.Path)
		a.preview = s
		return e
	case "start":
		if q.Text == "" {
			return errors.New("议题为空")
		}
		seen := map[int]bool{}
		for _, index := range q.Seats {
			if index < 0 || index >= len(w.Roles) || seen[index] || !w.Roles[index].Read {
				return errors.New("请选择可读取议题的不同角色")
			}
			seen[index] = true
		}
		w.Seats = append([]int(nil), q.Seats...)
		w.Issue = id()
		w.Topic = q.Text
		w.Step = 0
		w.Approved = false
		w.Decision = ""
		w.Round = 1
		w.Calls = 0
		w.Tokens = 0
		w.Messages = append(w.Messages, Message{"我", "", "议题", q.Text, now(), w.Issue, false})
		a.save("提出议题", hash(q.Text))
		return nil
	case "step", "chat", "note", "mention", "again", "approve":
		return a.meeting(q)
	default:
		return a.work(q)
	}
}
func main() {
	home, _ := os.UserConfigDir()
	home = filepath.Join(home, "Council")
	if len(os.Args) > 1 {
		home = os.Args[1]
	}
	a := open(home)
	defer a.db.Close()
	enc := json.NewEncoder(os.Stdout)
	a.send = func(s string) { enc.Encode(map[string]string{"Delta": s}) }
	in := bufio.NewScanner(os.Stdin)
	in.Buffer(nil, 4<<20)
	for in.Scan() {
		var q Request
		a.preview = ""
		err := json.Unmarshal(in.Bytes(), &q)
		if err == nil {
			err = a.handle(q)
		}
		reason := ""
		if err != nil {
			reason = err.Error()
		}
		if w := a.w(); w != nil {
			w.Files = files(w)
		}
		enc.Encode(map[string]any{"State": a.State, "Error": reason, "Preview": a.preview})
	}
}
