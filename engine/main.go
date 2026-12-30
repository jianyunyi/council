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
	SkillReview                     *SkillReview `json:",omitempty"`
}
type ToolTrace struct {
	ID      string `json:"id,omitempty"`
	Name    string `json:"name"`
	Status  string `json:"status"`
	Summary string `json:"summary,omitempty"`
	Error   string `json:"error,omitempty"`
}
type Message struct {
	Who, Model, Stage, Text, At, Issue, Mode string
	Failed, Retryable                        bool
	RetryRole                                int
	Error                                    string      `json:",omitempty"`
	Attempts, MaxRetries                     int         `json:",omitempty"`
	ReplyTo                                  string      `json:",omitempty"`
	Delegated                                bool        `json:",omitempty"`
	RetryText                                string      `json:",omitempty"`
	Retried                                  bool        `json:",omitempty"`
	ToolCalls                                []ToolTrace `json:",omitempty"`
}
type Event struct{ At, Issue, Action, Detail, Prev, Hash string }
type Session struct {
	ID, Topic, Decision, CreatedAt, UpdatedAt string
	Direct                                    bool
	Seats                                     []int
	Messages                                  []Message
	Step, Round, Calls, Tokens                int
	Approved, UsageKnown                      bool
	UsageTracked                              bool `json:",omitempty"`
}
type Task struct {
	ID, Issue, Name, Model, Title, Dir, Branch, Base, Target, Diff, Commit, Status, Output, PR, Test, Tree, Decision string
	Pushed                                                                                                           bool
	Files                                                                                                            []string
	DesignFiles                                                                                                      []string
	Provenance                                                                                                       *TaskProvenance `json:",omitempty"`
	GitHub                                                                                                           *GitHubReceipt  `json:",omitempty"`
	OwnerSeat                                                                                                        *int            `json:",omitempty"`
}
type Workspace struct {
	Name, Path, Exclude            string
	Branch, Description, AccentHex string
	Roles                          []Role
	Providers                      []Provider
	providerKeys                   map[string]string
	Sessions                       []Session
	ActiveSessionID                string
	CouncilSessionID               string
	Tasks                          []Task
	Events                         []Event
	MaxCalls, MaxTokens, MaxRounds int
	MaxRetries                     int
	AutoRetry                      bool
	ContextMode                    string `json:",omitempty"`
	Files                          []string
}

type workspaceJSON Workspace

func (w *Workspace) UnmarshalJSON(data []byte) error {
	current := workspaceJSON{MaxRetries: 1}
	if err := json.Unmarshal(data, &current); err != nil {
		return err
	}
	*w = Workspace(current)
	for i := range w.Sessions {
		s := &w.Sessions[i]
		if !s.UsageTracked && s.Calls > 0 {
			s.UsageKnown = false
		}
		s.UsageTracked = true
	}
	w.bindTaskOwners()
	for i := range w.Providers {
		p := &w.Providers[i]
		if p.APIBaseURL != "" {
			p.Endpoint = p.APIBaseURL
		}
		p.EnvRef = ""
	}
	if len(w.Sessions) != 0 || w.ActiveSessionID != "" {
		return nil
	}

	var legacy struct {
		Issue    string
		Topic    string
		Decision string
		Seats    []int
		Messages []Message
		Step     int
		Round    int
		Calls    int
		Tokens   int
		Approved bool
	}
	if err := json.Unmarshal(data, &legacy); err != nil {
		return err
	}

	type history struct {
		session Session
		hasData bool
	}
	byID := make(map[string]*history)
	order := make([]string, 0)
	get := func(issue string) *history {
		if issue == "" {
			return nil
		}
		if value := byID[issue]; value != nil {
			return value
		}
		value := &history{session: Session{ID: issue, Round: 1}}
		byID[issue] = value
		order = append(order, issue)
		return value
	}
	for _, message := range legacy.Messages {
		h := get(message.Issue)
		if h == nil {
			continue
		}
		h.session.Messages = append(h.session.Messages, message)
		h.hasData = true
		if h.session.Topic == "" && message.Who == "我" && message.Stage == "议题" {
			h.session.Topic = message.Text
			h.session.CreatedAt = message.At
		}
		if message.At > h.session.UpdatedAt {
			h.session.UpdatedAt = message.At
		}
		if message.Stage == "方案合并" && !message.Failed {
			h.session.Decision = message.Text
		}
	}
	for _, task := range w.Tasks {
		if h := get(task.Issue); h != nil {
			h.hasData = true
			if h.session.Topic == "" && strings.TrimSpace(task.Title) != "" {
				h.session.Topic = task.Title
			}
		}
	}
	var bootstrap string
	for _, event := range w.Events {
		if event.Action == "创建工作区" {
			bootstrap = event.Issue
			continue
		}
		if event.Issue == bootstrap {
			continue
		}
		if h := get(event.Issue); h != nil {
			h.hasData = true
		}
	}
	active := get(legacy.Issue)
	if active != nil && (legacy.Topic != "" || active.hasData) {
		active.hasData = true
		if legacy.Topic != "" {
			active.session.Topic = legacy.Topic
		}
		active.session.Decision = legacy.Decision
		active.session.Seats = append([]int(nil), legacy.Seats...)
		active.session.Step = legacy.Step
		active.session.Round = legacy.Round
		active.session.Calls = legacy.Calls
		active.session.Tokens = legacy.Tokens
		active.session.Approved = legacy.Approved
		active.session.UsageKnown = legacy.Topic != "" && (legacy.Calls == 0 || legacy.Tokens > 0)
	}
	for _, issue := range order {
		h := byID[issue]
		if h.hasData && h.session.Topic == "" {
			h.session.Topic = "历史议题 " + issue
		}
		if h.hasData && h.session.Topic != "" {
			h.session.UsageTracked = true
			w.Sessions = append(w.Sessions, h.session)
		}
	}
	if active != nil && active.hasData {
		if active.session.Topic == "" {
			active.session.Topic = "历史议题 " + active.session.ID
		}
		w.ActiveSessionID = active.session.ID
	}
	return nil
}

func (w *Workspace) ActiveSession() *Session {
	for i := range w.Sessions {
		if w.Sessions[i].ID == w.ActiveSessionID {
			return &w.Sessions[i]
		}
	}
	return nil
}

type State struct {
	Spaces  []*Workspace
	Current int
	Base    string
	Models  []string
	HasKey  bool
}
type App struct {
	github       githubTransport
	pendingSkill *skillPreview
	State
	db        *sql.DB
	home, key string
	send      func(string)
	sendTool  func(ToolTrace)
	preview   string
	proxy     localProxy
}

// Private fields are serialized only inside the encrypted SQLite snapshot.
type localSnapshot struct {
	State
	Key          string
	ProviderKeys []map[string]string
}

type Request struct {
	ReplyTo                              string
	Provider                             Provider
	TimeoutSec                           int
	MaxRetries                           *int
	AutoRetry                            *bool
	Branch, Description, AccentHex       string
	ContextMode                          string
	Seats                                []int
	Op, Path, Text, ID, Base, Key        string
	Role, MaxRounds, MaxCalls, MaxTokens int
	Member                               Role
	SkillApproval                        string
	GitHub                               GitHubTarget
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
		var v localSnapshot
		must(json.Unmarshal(crypt(b, false), &v))
		a.State = v.State
		a.key = v.Key
		for i, w := range a.Spaces {
			if i < len(v.ProviderKeys) {
				w.providerKeys = v.ProviderKeys[i]
			}
		}
	} else if e != sql.ErrNoRows {
		panic(e)
	}
	a.restoreAudit()
	return a
}
func (a *App) w() *Workspace {
	if len(a.Spaces) == 0 {
		return nil
	}
	return a.Spaces[a.Current]
}
func (a *App) save(action, info string, record ...func(string)) {
	tx, e := a.db.Begin()
	must(e)
	defer tx.Rollback()
	var line []byte
	if w := a.w(); w != nil && action != "" {
		issue := ""
		if session := w.ActiveSession(); session != nil {
			issue = session.ID
			session.UpdatedAt = now()
		}
		v := Event{At: now(), Issue: issue, Action: action, Detail: info}
		if n := len(w.Events); n > 0 {
			v.Prev = w.Events[n-1].Hash
		}
		raw, _ := json.Marshal(v)
		v.Hash = hash(string(raw))
		w.Events = append(w.Events, v)
		for _, update := range record {
			update(v.Hash)
		}
		line, _ = json.Marshal(v)
		_, e = tx.Exec("INSERT INTO audit(digest,event) VALUES(?,?)", v.Hash, line)
		must(e)
	}
	snapshot := localSnapshot{State: a.State, Key: a.key}
	for _, w := range a.Spaces {
		snapshot.ProviderKeys = append(snapshot.ProviderKeys, w.providerKeys)
	}
	b, e := json.Marshal(snapshot)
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
	if q.ReplyTo != "" && q.Op != "chat" && q.Op != "note" && q.Op != "mention" {
		return errors.New("只能引用当前会话中的消息")
	}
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
	case "proxy-start":
		if err := a.startProxy(); err != nil {
			return err
		}
		a.preview = a.proxy.token
		return nil
	case "proxy-stop":
		a.stopProxy()
		return nil
	case "gateway":
		base := strings.TrimSpace(q.Base)
		if base != "" {
			var err error
			if base, err = validatedBase(base); err != nil {
				return err
			}
		}
		if base != a.Base || strings.TrimSpace(q.Key) != "" {
			a.stopProxy()
		}
		if base == "" {
			a.key = ""
		} else if base != a.Base || strings.TrimSpace(q.Key) != "" {
			a.key = strings.TrimSpace(q.Key)
		}
		a.Base, a.HasKey = base, a.key != ""
		a.Models = nil
		a.save("网关变更", hash(a.Base))
		return nil
	case "models":
		s, e := a.ask(modelRoute{base: a.Base, key: a.key}, "models", "", "", 0, q.TimeoutSec)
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
	case "direct":
		return a.openDirect(q.Role)
	case "council":
		if s := w.ActiveSession(); s != nil && s.Direct {
			w.ActiveSessionID = w.CouncilSessionID
			a.save("返回议事", "")
		}
		return nil
	case "session-switch":
		target := a.Current
		if q.Path != "" {
			target = -1
			for i, space := range a.Spaces {
				if space.Path == q.Path {
					target = i
					break
				}
			}
			if target < 0 {
				return errors.New("找不到工作区")
			}
			w = a.Spaces[target]
		}
		for i := range w.Sessions {
			s := &w.Sessions[i]
			if s.ID != q.ID {
				continue
			}
			if s.Direct {
				if target != a.Current || len(s.Seats) != 1 {
					return errors.New("私聊角色无效")
				}
				return a.openDirect(s.Seats[0])
			}
			a.Current = target
			w.ActiveSessionID = s.ID
			a.save("切换议题", "")
			return nil
		}
		return errors.New("找不到议题")
	case "provider-save", "provider-models", "provider-remove":
		return a.provider(q)
	case "roles":
		r := q.Member
		if strings.TrimSpace(r.Name) == "" || r.Model == "" || strings.ContainsAny(r.Name, " @\r\n") || q.Role < -1 || q.Role >= len(w.Roles) {
			return errors.New("请检查名称和模型")
		}
		for i, x := range w.Roles {
			if i != q.Role && strings.EqualFold(x.Name, r.Name) {
				return errors.New("角色名称重复")
			}
		}
		w.bindTaskOwners()
		if err := a.applySkillReview(q, &r); err != nil {
			return err
		}
		if q.Role < 0 {
			w.Roles = append(w.Roles, r)
		} else {
			w.Roles[q.Role] = r
		}
		if q.SkillApproval != "" {
			a.save("用户审阅并安装 Skill", r.Name+" / "+r.SkillReview.Digest+" / "+hash(r.SkillReview.Source))
		}
		a.save("角色授权", r.Name+" / "+r.Model)
		return nil
	case "skill-preview":
		return a.previewSkill(q)
	case "github-push", "github-pr", "github-merge", "github-verify":
		return a.githubTask(q)
	case "settings":
		if q.MaxCalls < 0 || q.MaxRounds < 0 || q.MaxTokens < 0 || (q.MaxTokens > 0 && q.MaxTokens < 128) {
			return errors.New("预算无效（填 0 表示无限制，自定义 Token 上限须 ≥ 128）")
		}
		if q.MaxRetries != nil && (*q.MaxRetries < 0 || *q.MaxRetries > 5) {
			return errors.New("最大重试次数须在 0~5 之间")
		}
		if mode := strings.TrimSpace(q.ContextMode); mode != "" {
			switch mode {
			case "summary", "last_only", "full":
				w.ContextMode = mode
			default:
				return errors.New("上下文模式无效（支持 summary / last_only / full）")
			}
		}
		w.MaxCalls = q.MaxCalls
		w.MaxRounds = q.MaxRounds
		w.MaxTokens = q.MaxTokens
		if q.MaxRetries != nil {
			w.MaxRetries = *q.MaxRetries
		}
		if q.AutoRetry != nil {
			w.AutoRetry = *q.AutoRetry
		}
		w.Exclude = q.Text
		a.save("议事设置", "")
		return nil
	case "document":
		s, e := readSessionDocument(w, q.ID, q.Path)
		a.preview = s
		return e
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
		created := now()
		session := Session{ID: id(), Topic: q.Text, Seats: append([]int(nil), q.Seats...), Round: 1, CreatedAt: created, UpdatedAt: created, UsageKnown: true, UsageTracked: true}
		session.Messages = append(session.Messages, Message{Who: "我", Stage: "议题", Text: q.Text, At: created, Issue: session.ID})
		w.Sessions = append(w.Sessions, session)
		w.ActiveSessionID = session.ID
		a.save("提出议题", hash(q.Text))
		return nil
	case "step", "chat", "note", "mention", "relay", "again", "approve":
		return a.meeting(q)
	default:
		if s := w.ActiveSession(); s != nil && s.Direct {
			return errors.New("请返回议事会话操作任务")
		}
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
	defer a.stopProxy()
	enc := json.NewEncoder(os.Stdout)
	a.send = func(s string) { enc.Encode(map[string]string{"Delta": s}) }
	a.sendTool = func(tc ToolTrace) { enc.Encode(map[string]any{"ToolCall": tc}) }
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
		enc.Encode(map[string]any{"State": a.State, "ProxyAddress": a.proxy.address, "Error": reason, "Preview": a.preview, "Database": filepath.Join(a.home, "council.db"), "Documents": sessionDocuments(a.w())})
	}
}
