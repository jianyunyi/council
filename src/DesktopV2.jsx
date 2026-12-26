import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { X } from "lucide-react";
import { TopBar } from "./components/TopBar";
import { LeftSidebar } from "./components/LeftSidebar";
import { RightPanel } from "./components/RightPanel";
import { DeliberationView } from "./components/DeliberationView";
import { ReviewView } from "./components/ReviewView";
import { SandboxView } from "./components/SandboxView";
import { BrowserView } from "./components/BrowserView";
import { WorktreeView } from "./components/WorktreeView";
import { MagpieModal } from "./components/MagpieModal";
import { NewSessionModal } from "./components/NewSessionModal";
import { AgentDetailModal } from "./components/AgentDetailModal";
import { CreateWorkspaceModal } from "./components/CreateWorkspaceModal";
import { CommandPaletteModal } from "./components/CommandPaletteModal";
import { AuthModal } from "./components/AuthModal";
import { SettingsModal } from "./components/SettingsModal";
import { CouncilBrandIcon, ModelBadgeIcon } from "./components/ModelIcons";
import { parseDiff } from "./diff.mjs";
import {
  DEFAULT_GITHUB_SYNC,
  fetchGitHubPullRequests,
  validateRepoSlug,
} from "./utils/githubSync";
import {
  ACCOUNT_STORAGE_KEY,
  DEFAULT_PROVIDERS,
  DEFAULT_SETTINGS,
  PROVIDERS_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
} from "./types/settings";
const phases = ["proposal", "review", "evaluation", "consensus"];
const actions = {
  isolated: ["execute", "请求 AI 写入"],
  written: ["inspect", "审查差异"],
  tested: ["inspect", "审查差异"],
  review: ["commit", "授权本地提交"],
  committed: ["merge", "授权合入"],
  merged: [null, "已合入"],
};
const colors = [
  "text-blue-500 bg-blue-500/10",
  "text-emerald-500 bg-emerald-500/10",
  "text-orange-500 bg-orange-500/10",
  "text-violet-500 bg-violet-500/10",
];
const stages = ["提案", "质询", "独立评审", "方案合并"];

const emptyRole = {
  Name: "",
  Model: "",
  Duty: "",
  Skill: "",
  Scope: "工作区",
  Read: true,
  Write: false,
  Run: false,
  Commit: false,
  Share: false,
};
const minutes = (value) =>
  value
    ? new Date(value).toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
const EMPTY_GITHUB = { ...DEFAULT_GITHUB_SYNC };
const EMPTY_PULL_REQUEST = {
  id: "empty-pr",
  number: 0,
  title: "暂无 Pull Request",
  branch: "—",
  baseBranch: "—",
  authorHandle: "@—",
  model: "—",
  additions: 0,
  deletions: 0,
  updatedAt: "—",
  status: "open",
  summary: "当前工作区还没有可显示的 Pull Request。",
  findingsCount: 0,
  recommendations: [],
  diffs: [],
};

export default function Desktop() {
  const [theme, toggle] = useState(localStorage.getItem("ai-council-theme-v1") || "dark"),
    [drawer, showDrawer] = useState(false),
    [agentId, selectAgent] = useState("0"),
    [reply, quote] = useState(null),
    [model, pick] = useState("Magpie Quorum (4 Models)"),
    [speaking, speak] = useState("Council");
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("ai-council-theme-v1", theme);
  }, [theme]);
  const flip = () => toggle(theme === "dark" ? "light" : "dark");
  const [snapshot, setSnapshot] = useState(null);
  const [view, setView] = useState("deliberation");
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [stream, setStream] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const [text, setText] = useState("");
  const [modal, setModal] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [workspacePath, setWorkspacePath] = useState("");
  const [isImport, setIsImport] = useState(false);
  const [gateway, setGateway] = useState({ Base: "", Key: "" });
  const [roleDraft, setRoleDraft] = useState(emptyRole);
  const [roleIndex, setRoleIndex] = useState(-1);
  const [taskRole, setTaskRole] = useState(0);
  const [taskTitle, setTaskTitle] = useState("");
  const [selectedTask, setSelectedTask] = useState("");
  const [selectedReviewId, setSelectedReviewId] = useState("");
  const [filter, setFilter] = useState("所有角色");
  const [filterOpen, setFilterOpen] = useState(false);
  const [messageReactions, setMessageReactions] = useState({});
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [rightPanelCollapsed, setRightPanelCollapsed] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [createWorkspaceAgentId, setCreateWorkspaceAgentId] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState("login");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsCategory, setSettingsCategory] = useState("commonly");
  const [account, setAccount] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(ACCOUNT_STORAGE_KEY) || "null");
    } catch {
      return null;
    }
  });
  const [settings, setSettings] = useState(() => {
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || "{}") };
    } catch {
      return DEFAULT_SETTINGS;
    }
  });
  const [providers, setProviders] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PROVIDERS_STORAGE_KEY) || "null");
      return Array.isArray(saved) ? saved : DEFAULT_PROVIDERS;
    } catch {
      return DEFAULT_PROVIDERS;
    }
  });
  const [githubConfig, setGithubConfig] = useState(() => {
    try {
      return { ...EMPTY_GITHUB, ...JSON.parse(localStorage.getItem("ai-council-github-sync-v1") || "{}") };
    } catch {
      return EMPTY_GITHUB;
    }
  });
  const [githubPrs, setGithubPrs] = useState([]);
  const [githubSyncing, setGithubSyncing] = useState(false);
  const [githubLastSynced, setGithubLastSynced] = useState(null);
  const [githubError, setGithubError] = useState(null);

  const workspace = snapshot?.Spaces?.[snapshot?.Current] ?? null;
  useEffect(() => {
    setMessageReactions({});
  }, [workspace?.Issue]);
  const roles = workspace?.Roles ?? [];
  const tasks = (workspace?.Tasks ?? []).filter(
    (task) => task.Issue === workspace?.Issue,
  );
  const messages = workspace?.Messages ?? [];
  const events = workspace?.Events ?? [];
  const visibleMessages =
    filter === "所有角色"
      ? messages
      : messages.filter((message) => message.Who === filter);
  const currentTask =
    tasks.find((task) => task.ID === selectedTask) ?? tasks.at(-1) ?? null;
  const budget = workspace?.MaxTokens
    ? Math.min(100, Math.round((workspace.Tokens / workspace.MaxTokens) * 100))
    : 0;
  const currentStage = Math.min(workspace?.Step ?? 0, 4);
  const stageActor = (index) => roles[index]?.Name ?? `席位 ${index + 1}`;

  const openSettings = (category = "commonly") => {
    setSettingsCategory(category);
    setSettingsOpen(true);
  };
  const updateSettings = (key, value) => {
    setSettings((current) => {
      const next = { ...current, [key]: value };
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };
  const resetSettings = () => {
    setSettings(DEFAULT_SETTINGS);
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(DEFAULT_SETTINGS));
  };
  const updateProvider = (id, patch) => {
    setProviders((current) => {
      const next = current.map((provider) =>
        provider.id === id ? { ...provider, ...patch } : provider,
      );
      localStorage.setItem(PROVIDERS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };
  const toggleProvider = (id, connected) => updateProvider(id, { connected });
  const addProvider = (provider) => {
    setProviders((current) => {
      const next = [
        ...current,
        { ...provider, id: `custom-${Date.now()}`, connected: false, isCustom: true },
      ];
      localStorage.setItem(PROVIDERS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };
  const removeProvider = (id) => {
    setProviders((current) => {
      const next = current.filter((provider) => provider.id !== id);
      localStorage.setItem(PROVIDERS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };
  const openAuth = (mode = "login") => {
    setAuthMode(mode);
    setAuthOpen(true);
  };
  const authenticate = (nextAccount) => {
    setAccount(nextAccount);
    localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(nextAccount));
    setAuthOpen(false);
  };
  const signOut = () => {
    setAccount(null);
    localStorage.removeItem(ACCOUNT_STORAGE_KEY);
  };
  const syncGitHub = async (repo = githubConfig.repo) => {
    const slug = validateRepoSlug(repo);
    if (!slug) {
      setGithubError("仓库格式无效，请输入 owner/repo");
      return;
    }
    setGithubSyncing(true);
    setGithubError(null);
    try {
      const result = await fetchGitHubPullRequests(slug);
      setGithubConfig((current) => {
        const next = { ...current, repo: result.repo };
        localStorage.setItem("ai-council-github-sync-v1", JSON.stringify(next));
        return next;
      });
      setGithubPrs(result.items);
      setGithubLastSynced(result.syncedAt);
    } catch (cause) {
      setGithubError(cause?.message || String(cause));
    } finally {
      setGithubSyncing(false);
    }
  };

  useEffect(() => {
    if (!githubConfig.repo || !githubConfig.autoSync) return undefined;
    const intervalMs = Math.max(10, Number(githubConfig.intervalSec) || 30) * 1000;
    const timer = window.setInterval(() => {
      void syncGitHub(githubConfig.repo);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [githubConfig.repo, githubConfig.autoSync, githubConfig.intervalSec]);

  useEffect(() => {
    let alive = true;
    let stopListening;
    (async () => {
      try {
        if (!window.__TAURI_INTERNALS__) throw Error("请使用桌面应用");
        stopListening = await listen("engine-delta", (event) => {
          if (alive)
            setStream((current) => current + (event.payload?.text ?? ""));
        });
        const response = await invoke("engine_request", {
          request: { Op: "state" },
        });
        if (!alive) return;
        setSnapshot(response.State);
        if (response.Error) setError(response.Error);
      } catch (cause) {
        if (alive)
          setError(
            `桌面引擎连接失败。请从 Council 桌面入口启动。${cause?.message ? ` ${cause.message}` : ""}`,
          );
      }
    })();
    return () => {
      alive = false;
      stopListening?.();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key === "k") {
        event.preventDefault();
        setCommandPaletteOpen((open) => !open);
      } else if (key === "b") {
        event.preventDefault();
        setSidebarCollapsed((collapsed) => !collapsed);
      } else if (event.key === "\\") {
        event.preventDefault();
        setRightPanelCollapsed((collapsed) => !collapsed);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const call = async (Op, fields = {}, label = Op) => {
    if (busy) return null;
    setBusy(true);
    setBusyLabel(label);
    setError("");
    setPreview("");
    setStream("");
    try {
      const response = await invoke("engine_request", {
        request: { Op, ...fields },
      });
      if (response.State) setSnapshot(response.State);
      if (response.Preview) setPreview(response.Preview);
      if (response.Error) setError(response.Error);
      return response;
    } catch (cause) {
      setError(cause?.message || String(cause));
      return null;
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const createWorkspace = async (event) => {
    event.preventDefault();
    if (!workspaceName.trim() || !workspacePath.trim()) return;
    const response = await call(
      isImport ? "import" : "create",
      { Text: workspaceName.trim(), Path: workspacePath.trim() },
      isImport ? "导入工作区" : "创建工作区",
    );
    if (response && !response.Error) {
      setWorkspaceName("");
      setWorkspacePath("");
      setModal("");
      setView("deliberation");
    }
  };

  const saveRole = async (event) => {
    event.preventDefault();
    const response = await call(
      "roles",
      { Role: roleIndex, Member: roleDraft },
      "保存角色",
    );
    if (response && !response.Error) setModal("");
  };

  const saveGateway = async (event) => {
    event.preventDefault();
    const response = await call("gateway", gateway, "保存模型网关");
    if (response && !response.Error) setModal("");
  };

  const createTask = async (event) => {
    event.preventDefault();
    if (!taskTitle.trim()) return false;
    if (!roles[taskRole]?.Write) {
      setError("所选角色尚未获准写入独立工作树");
      return false;
    }
    if (!roles[taskRole]?.Run) {
      setError("所选角色尚未获准运行隔离任务");
      return false;
    }
    const response = await call(
      "task",
      { Role: taskRole, Text: taskTitle.trim() },
      "创建隔离工作树",
    );
    if (response && !response.Error) {
      setTaskTitle("");
      selectAgent(String(taskRole));
      setSelectedTask(
        response.State?.Spaces?.[response.State?.Current]?.Tasks?.at(-1)?.ID ??
          "",
      );
      setModal("");
      setView("sandbox");
      return true;
    }
    return false;
  };

  const openRole = (index) => {
    setRoleIndex(index);
    setRoleDraft(
      index < 0
        ? { ...emptyRole, Model: snapshot?.Models?.[0] ?? "deepseek-chat" }
        : { ...roles[index] },
    );
    setModal("role");
  };

  if (!snapshot)
    return (
      <div className="welcome">
        <CouncilBrandIcon className="size-10" />
        <p>{error || "正在连接本地引擎…"}</p>
        {error && (
          <button className="outline-button" onClick={() => window.location.reload()}>
            重试连接
          </button>
        )}
      </div>
    );
  const w = workspace,
    localEvents = events.filter((e) => e.Issue === w?.Issue);
  const nav = (v, id) => {
    if (id != null) selectAgent(id);
    setView(v);
    showDrawer(false);
  };
  const mention = (handle) => {
    setText((t) => `${t} ${handle} `.trimStart());
    nav("deliberation");
  };
  const setPermission = async (id, permission) => {
    const index = Number(id);
    const role = roles[index];
    if (!role) {
      setError("找不到要更新权限的角色");
      return;
    }
    const response = await call(
      "roles",
      { Role: index, Member: { ...role, Write: permission === "write-approved" } },
      permission === "write-approved" ? "授予写入权限" : "撤销写入权限",
    );
    if (!response || response.Error) return;
  };
  const activePhase = phases[Math.min(currentStage, 3)];
  const channels = (snapshot.Spaces || []).map((space) => ({
    id: space.Path,
    name: space.Name,
    topic: space.Topic || "输入议题或使用 @ 指定角色",
    activePhase,
    locked: busy,
  }));
  const userWorkspaces = (snapshot.Spaces || []).map((space) => ({
    id: space.Path,
    name: space.Name,
    description: space.Topic || "本地 Council 工作区",
    rootPath: space.Path,
    branch: "main",
    primaryChannelId: space.Path,
    accentHex: "#00C29F",
    createdAt: space.CreatedAt || "",
  }));
  const reviewItems = tasks.map((t, i) => {
    const diffs = parseDiff(t.Diff),
      [action, label] = actions[t.Status] || [null, t.Status];
    return {
      local: true,
      id: t.ID,
      number: i + 1,
      title: t.Title,
      model: t.Model,
      authorHandle: "@" + t.Name,
      branch: t.Branch,
      baseBranch: t.Base.slice(0, 10),
      updatedAt: t.Status,
      summary: t.Output || t.Title,
      status:
        t.Status === "merged"
          ? "approved"
          : t.Status === "review"
            ? "reviewing"
            : "open",
      diffs,
      additions: diffs.reduce((n, f) => n + f.additions, 0),
      deletions: diffs.reduce((n, f) => n + f.deletions, 0),
      recommendations: [],
      findingsCount: 0,
      action,
      label,
      audit: [
        t.Dir,
        t.Commit,
        t.Tree,
        ...localEvents.map((e) => `${minutes(e.At)} ${e.Action} · ${e.Detail}`),
      ]
        .filter(Boolean)
        .join("\n"),
    };
  });
  const allPullRequests = [...githubPrs, ...reviewItems];
  const activePr =
    allPullRequests.find((p) => p.id === selectedReviewId) ||
    allPullRequests.find((p) => p.id === currentTask?.ID) ||
    githubPrs[0];
  const safeActivePr = activePr ?? EMPTY_PULL_REQUEST;
  const agents = roles.map((r, i) => {
    const list = tasks.filter(
        (t) => t.Name === r.Name && t.Status !== "discarded",
      ),
      task = list.find((t) => t.ID === selectedTask) || list.at(-1);
    const sandbox = (t) => ({
      branch: t?.Branch || "未创建",
      runtimeLabel: "Docker · Node.js",
      previewTitle: t?.Title || "尚未创建工作树",
      previewEndpoint: t?.Dir || "—",
      previewStatus: t?.Status || "—",
      uploadedToShared: t?.Status === "merged",
      files: (t?.Files || []).map((path) => ({
        path,
        language: "diff",
        content:
          parseDiff(t.Diff)
            .find((f) => f.filePath === path.replaceAll("\\", "/"))
            ?.lines.map(
              (l) =>
                (l.type === "add" ? "+" : l.type === "remove" ? "-" : " ") +
                l.content,
            )
            .join("\n") || "请先审查差异",
        modified: true,
      })),
      diffs: parseDiff(t?.Diff),
      terminalLogs: [t?.Test, t?.Output].filter(Boolean),
    });
    return {
      id: String(i),
      name: r.Name,
      handle: "@" + r.Name.toLowerCase(),
      role: r.Duty,
      model: r.Model,
      provider: snapshot.Base ? "Gateway" : "离线演练",
      magpieRoute: snapshot.Base || "离线演练",
      enabledInWorkspace: r.Read,
      permission: r.Write ? "write-approved" : "read",
      avatarBgClass: colors[i % 4],
      avatarTextClass: colors[i % 4].split(" ")[0],
      status:
        busy && speaking === r.Name
          ? "deliberating"
          : task?.Status === "merged"
            ? "completed"
            : task?.Status === "review"
              ? "waiting-approval"
              : "ready",
      worktree: task?.Branch || "未创建",
      workspaces: list.map(sandbox),
      sandbox: sandbox(task),
      task,
    };
  });
  const enabled = agents.filter((a) => a.enabledInWorkspace),
    actor = enabled.find((a) => a.id === agentId) || enabled[0],
    task = actor?.task;
  const shared = tasks.flatMap((t) =>
    (t.Files || []).map((path) => ({
      id: t.ID + path,
      path,
      stack: t.Status === "merged" ? "Shared" : "Worktree",
      lastEditedBy: "@" + t.Name,
      updatedAt: t.Status,
      writableBy: [],
      task: t,
    })),
  );
  const displayMessages = messages
    .filter((m) => m.Issue === w?.Issue)
    .map((m) => ({
      id: m.At,
      channelId: w.Path,
      senderType: m.Who === "我" ? "human" : "agent",
      senderName: m.Who,
      senderHandle: m.Who === "我" ? "@Lead" : "@" + m.Who.toLowerCase(),
      model: m.Model,
      timestamp: minutes(m.At),
      phase: phases[stages.indexOf(m.Stage)] || "proposal",
      content: m.Text,
      reaction: messageReactions[m.At],
    }));
  if (busy && stream)
    displayMessages.push({
      id: "stream",
      senderType: "agent",
      senderName: speaking,
      senderHandle: "@" + speaking.toLowerCase(),
      phase: activePhase,
      content: stream,
      timestamp: "…",
    });
  const send = async (value) => {
    if (busy) return;
    const first = value.match(/(?:^|\s)@([^\s，,：:]+)/)?.[1];
    const target = first
      ? enabled.find((a) => a.name.toLowerCase() === first.toLowerCase())
      : enabled.find((a) => a.id === model);
    if (first && !target) {
      setError("该角色未启用或不存在");
      setText(value);
      return;
    }
    const Text = reply
      ? `引用 ${reply.senderHandle}「${reply.preview}」\n${value}`
      : value;
    const fresh = !w.Topic || w.Approved || w.Step >= 4;
    if (target) {
      speak(target.name);
      const res = fresh
        ? await call("start", {
            Text,
            Seats: [Number(target.id)],
          })
        : await call("mention", { Text, Role: Number(target.id) });
      if (!res || res.Error) setText(value);
    } else if (fresh) {
      const res = await call("start", { Text });
      if (!res || res.Error) setText(value);
    } else {
      const res = await call("chat", { Text });
      if (!res || res.Error) setText(value);
    }
    quote(null);
  };
  const startTask = (id) => {
    if (!w?.Approved) {
      setError("请先完成议事并裁决方案");
      return;
    }
    if (!roles[Number(id)]) {
      setError("请选择有效的任务角色");
      return;
    }
    setTaskRole(Number(id));
    setModal("task");
  };
  const edit = (id) => {
    openRole(Number(id));
  };
  const inspect = (id) => {
    selectAgent(id);
    setModal("detail");
  };
  const manage = () => setModal("magpie");
  const direct = (id) => {
    pick(id);
    if (agents[id]) mention(agents[id].handle);
  };
  const handleApprovalDecision = async (_messageId, decision) => {
    if (decision === "approved") {
      await call("approve", {}, "批准议事方案");
      return;
    }
    await call(
      "note",
      { Text: decision === "skipped" ? "用户跳过该审批请求" : "用户要求先继续讨论" },
      decision === "skipped" ? "跳过审批" : "继续讨论",
    );
  };
  const toggleReaction = (messageId, emoji) => {
    setMessageReactions((current) => {
      const next = { ...current };
      if (next[messageId] === emoji) delete next[messageId];
      else next[messageId] = emoji;
      return next;
    });
  };
  const applyRecommendation = () => {
    setError("当前引擎没有自动应用评审建议的协议。请审查差异并通过已授权的任务流程操作。");
  };
  const pushTask = () => {
    if (task) {
      void act(task);
      return Number(task.PR) || 0;
    }
    return 0;
  };
  const act = async (t) => {
    if (!t) return startTask(actor.id);
    const op = actions[t.Status]?.[0];
    setSelectedTask(t.ID);
    if (!op || (["commit", "merge"].includes(op) && view !== "review")) {
      nav("review");
      return;
    }
    speak(t.Name);
    const res = await call(op, { ID: t.ID });
    if (res && !res.Error && op === "inspect") nav("review");
  };
  const openWorkspace = (imp) => {
    setIsImport(imp);
    setModal("workspace");
  };
  const gatewayForm = () => {
    setGateway({ Base: snapshot.Base || "", Key: "" });
    setModal("gateway");
  };
  const workspaceControls = (
    <select
      className="min-w-0 truncate"
      aria-label="工作区"
      value={w?.Path || ""}
      onChange={(e) => {
        const v = e.target.value;
        if (v === "new" || v === "import") openWorkspace(v === "import");
        else switchWorkspace(v);
      }}
    >
      {channels.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
      <option value="new">＋ 创建工作区</option>
      <option value="import">导入 Git 仓库</option>
    </select>
  );
  const switchWorkspace = async (Path) => {
    if (busy) return;
    const response = await call("switch", { Path }, "切换工作区");
    if (!response || response.Error) return;
    setText("");
    pick("Magpie Quorum (4 Models)");
    quote(null);
    selectAgent("0");
    setSelectedTask("");
    nav("deliberation");
  };
  const right = (
    <RightPanel
      activeView={view}
      pullRequests={allPullRequests}
      activePr={safeActivePr}
      onSelectPr={(id) => {
        setSelectedReviewId(id);
        setSelectedTask(id);
        nav("review");
      }}
      sharedFiles={shared}
      onInspectSharedFile={(f) => {
        setSelectedTask(f.task.ID);
        nav("sandbox", agents.find((a) => a.name === f.task.Name)?.id);
      }}
      onSelectView={nav}
      onApplyRecommendation={applyRecommendation}
      collapsed={rightPanelCollapsed}
      onToggleCollapse={() => setRightPanelCollapsed((collapsed) => !collapsed)}
      collapsible
    />
  );
  const blank = (label) => (
    <div className="welcome">
      <CouncilBrandIcon className="size-10" />
      <h2>{label}</h2>
      <button className="approve-button" onClick={() => nav("deliberation")}>
        Council Stream
      </button>
    </div>
  );
  return (
    <div className="h-dvh flex flex-col overflow-hidden bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      <TopBar
        activeView={view}
        theme={theme}
        onSelectView={nav}
        onOpenSummonModal={() =>
          w ? setModal("summon") : openWorkspace(false)
        }
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
      />
      {error && (
        <button
          role="alert"
          className="fixed z-[100] left-1/2 -translate-x-1/2 top-16 max-w-xl break-all rounded-lg border bg-[var(--surface-card)] text-rose-500 p-3 text-sm shadow-xl"
          onClick={() => setError("")}
        >
          {error} ×
        </button>
      )}
      {!w && view !== "design-spec" ? (
        <div className="welcome">
          <CouncilBrandIcon className="size-12" />
          <h1 className="font-bold text-2xl">AI Council</h1>
          <p>创建共享工作区，邀请 AI 角色参与议事。</p>
          <div className="flex gap-3">
            <button
              className="approve-button"
              onClick={() => openWorkspace(false)}
            >
              创建工作区
            </button>
            <button
              className="outline-button"
              onClick={() => openWorkspace(true)}
            >
              导入 Git 仓库
            </button>
          </div>
        </div>
      ) : view === "worktrees" ? (
        <WorktreeView
          nodes={tasks.map((item) => ({
            id: item.ID,
            label: item.Title,
            branch: item.Branch,
            parentId: null,
            agentHandle: `@${item.Name.toLowerCase()}`,
            model: item.Model,
            gitOp: item.Status === "merged" ? "merge" : item.Status === "committed" ? "commit" : "branch",
            additions: parseDiff(item.Diff).reduce((n, file) => n + file.additions, 0),
            deletions: parseDiff(item.Diff).reduce((n, file) => n + file.deletions, 0),
            timestamp: item.Output || item.Status,
            status: item.Status === "merged" ? "merged" : item.Status === "review" ? "pending-approval" : "active",
            prNumber: Number(item.PR) || undefined,
            commitMessage: item.Title,
          }))}
          agents={agents}
          onOpenSandbox={(id) => nav("sandbox", id)}
          onNavigateReview={(number) => {
            const item = reviewItems.find((candidate) => candidate.number === number);
            if (item) setSelectedTask(item.id);
            nav("review");
          }}
          onNavigateView={nav}
          onInspectAgent={inspect}
        />
      ) : (
        <div className="flex-1 min-h-0 grid grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)_340px]">
          {w ? (
            <LeftSidebar
              userWorkspaces={userWorkspaces}
              activeWorkspaceId={w.Path}
              onSelectWorkspace={switchWorkspace}
              onOpenCreateUserWorkspace={() => openWorkspace(false)}
              channels={channels}
              activeChannelId={w.Path}
              onSelectChannel={switchWorkspace}
              agents={agents}
              activeAgentId={agentId}
              onMentionAgent={mention}
              onOpenDirectChat={direct}
              onOpenSandbox={(id) => nav("sandbox", id)}
              onOpenCreateWorkspace={startTask}
              onInspectAgent={inspect}
              onChangePermission={setPermission}
              activeView={view}
              onSelectView={nav}
              onOpenMagpieModal={manage}
              theme={theme}
              onToggleTheme={flip}
              account={account}
              connectedProviderCount={snapshot.Base ? 1 : 0}
              totalProviderCount={snapshot.Models?.length || 0}
              onOpenAuth={openAuth}
              onOpenSettings={openSettings}
              onSignOut={signOut}
              collapsed={sidebarCollapsed}
              onToggleCollapse={() => setSidebarCollapsed((collapsed) => !collapsed)}
              collapsible
              expandedWidth={260}
            />
          ) : null}
          <main className="min-w-0 min-h-0 overflow-hidden flex flex-col">
            <div className="tools">
              {w && (
                <>
                  <span>
                    {snapshot.Base ? "Gateway" : "离线演练"} · {w.Calls}/
                    {w.MaxCalls} · {w.Tokens}/{w.MaxTokens} tokens
                  </span>
                  <button onClick={() => setModal("audit")}>审计</button>
                  <button onClick={() => setModal("settings")}>预算</button>
                  {messages.at(-1)?.Failed &&
                    messages.at(-1).Issue === w.Issue &&
                    roles.some((r) => r.Name === messages.at(-1).Who) && (
                      <button
                        onClick={() =>
                          call("again", {
                            Role: roles.findIndex(
                              (r) => r.Name === messages.at(-1).Who,
                            ),
                          })
                        }
                      >
                        重试席位
                      </button>
                    )}
                  <button
                    className="xl:hidden"
                    onClick={() => showDrawer(true)}
                  >
                    Shared & PRs
                  </button>
                  {view === "deliberation" &&
                    w.Topic &&
                    (w.Approved ? (
                      <button onClick={() => startTask(agentId)}>
                        ＋ 创建任务
                      </button>
                    ) : currentStage < 4 ? (
                      <button
                        disabled={busy}
                        onClick={() => {
                          speak(
                            w.Seats?.length
                              ? roles[w.Seats[currentStage % w.Seats.length]]
                                  ?.Name
                              : enabled[currentStage % enabled.length]?.name ||
                                  "Council",
                          );
                          call("step", { Role: -1 });
                        }}
                      >
                        {busy ? "处理中…" : "继续 · " + stages[currentStage]}
                      </button>
                    ) : (
                      <button
                        disabled={busy || !w.Decision}
                        onClick={() => call("approve")}
                      >
                        裁决通过
                      </button>
                    ))}
                </>
              )}
            </div>
            <div className="flex-1 min-h-0">
              {view === "deliberation" && (
                <DeliberationView
                  key={w.Issue}
                  channel={channels[snapshot.Current]}
                  messages={displayMessages}
                  agents={agents}
                  skills={enabled
                    .filter((a) => roles[a.id].Skill)
                    .map((a) => ({
                      command: a.handle,
                      title: a.name,
                      description: roles[a.id].Skill,
                      category: "Role",
                    }))}
                  composerDraft={text}
                  onComposerDraftChange={setText}
                  selectedModel={model}
                  onSelectModel={pick}
                  isStreaming={busy && Boolean(stream)}
                  streamingStepIndex={Math.min(currentStage, 2)}
                  queuedPrompts={[]}
                  replyingTo={reply}
                  onSetReplyingTo={quote}
                  onToggleReaction={toggleReaction}
                  onSendMessage={send}
                  onApprovalDecision={handleApprovalDecision}
                  onNavigateView={nav}
                  onInspectAgent={inspect}
                  onBackToCouncil={() => nav("deliberation")}
                />
              )}
              {view === "sandbox" &&
                (actor ? (
                  <SandboxView
                    key={actor.id}
                    busy={busy}
                    agents={agents}
                    activeAgentId={actor.id}
                    onSelectAgent={selectAgent}
                    onPushToPr={pushTask}
                    onChangePermission={setPermission}
                    onInspectAgent={inspect}
                    onSwitchWorkspace={(_, b) =>
                      setSelectedTask(tasks.find((t) => t.Branch === b)?.ID)
                    }
                    onOpenCreateWorkspace={(id) => startTask(id)}
                    onOpenSettings={openSettings}
                  />
                ) : (
                  blank("请在 Magpie 中启用角色")
                ))}
              {view === "review" && (
                  <ReviewView
                    key={activePr?.id ?? "github-sync"}
                    pullRequest={activePr ?? null}
                    theme={theme}
                    onApprovePr={() => {
                      if (activePr?.source === "github") {
                        setError("GitHub PR 的合并需要通过已授权的 gh 流程操作。");
                        return;
                      }
                      if (currentTask) act(currentTask);
                    }}
                    onApplyRecommendation={applyRecommendation}
                    onNavigateView={(v) => {
                      const currentAgentId = currentTask
                        ? agents.find((a) => a.name === currentTask.Name)?.id
                        : undefined;
                      nav(v, currentAgentId);
                    }}
                    githubConfig={githubConfig}
                    githubSyncing={githubSyncing}
                    githubLastSynced={githubLastSynced}
                    githubError={githubError}
                    githubPrCount={githubPrs.length}
                    onConnectGitHubRepo={(repo) => {
                      const slug = validateRepoSlug(repo);
                      if (!slug) {
                        setGithubError("仓库格式无效，请输入 owner/repo");
                        return;
                      }
                      setGithubConfig((current) => ({ ...current, repo: slug }));
                      syncGitHub(slug);
                    }}
                    onDisconnectGitHubRepo={() => {
                      setGithubConfig(EMPTY_GITHUB);
                      setGithubPrs([]);
                      setGithubLastSynced(null);
                      setGithubError(null);
                      localStorage.removeItem("ai-council-github-sync-v1");
                    }}
                    onToggleGitHubAutoSync={(enabled) => {
                      const next = { ...githubConfig, autoSync: enabled };
                      setGithubConfig(next);
                      localStorage.setItem("ai-council-github-sync-v1", JSON.stringify(next));
                    }}
                    onManualGitHubSync={() => syncGitHub()}
                  />
              )}
              {view === "browser" && (
                <BrowserView
                  agents={agents}
                  onSendToChat={(url, title) => {
                    setText(`[${title}](${url})`);
                    nav("deliberation");
                  }}
                  onOpenSandbox={(id) => nav("sandbox", id)}
                />
              )}
            </div>
          </main>
          <div className="hidden xl:block min-h-0 overflow-hidden">{right}</div>
        </div>
      )}
      {drawer && (
        <div
          className="fixed inset-0 bg-black/50 z-40 flex justify-end"
          onClick={() => showDrawer(false)}
        >
          <div className="w-80 h-full">{right}</div>
        </div>
      )}
      {modal === "settings" && (
        <Modal title="议事预算" onClose={() => setModal("")}>
          <form
            className="dialog-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const res = await call("settings", {
                MaxCalls: Number(data.get("MaxCalls")),
                MaxTokens: Number(data.get("MaxTokens")),
                MaxRounds: Number(data.get("MaxRounds")),
                Text: w.Exclude,
              });
              if (res && !res.Error) setModal("");
            }}
          >
            {[
              ["MaxCalls", "请求数"],
              ["MaxTokens", "Token 上限"],
              ["MaxRounds", "轮次"],
            ].map(([k, label]) => (
              <label key={k}>
                {label}
                <input
                  name={k}
                  required
                  type="number"
                  min={k === "MaxTokens" ? 128 : 1}
                  defaultValue={w[k]}
                />
              </label>
            ))}
            <button className="approve-button">保存</button>
          </form>
        </Modal>
      )}
      {modal === "audit" && (
        <Modal title="工作区审计" onClose={() => setModal("")}>
          {[...events].reverse().map((e) => (
            <p className="break-all mb-3 text-xs" key={e.Hash}>
              {e.At} · {e.Action}
              <br />
              {e.Detail}
              <br />
              {e.Hash}
            </p>
          ))}
        </Modal>
      )}
      {modal === "summon" && (
        <NewSessionModal
          isOpen
          origin={w.Path}
          agents={agents}
          onClose={() => setModal("")}
          onCreateSession={async ({ topic, selectedAgentIds }) => {
            if (!selectedAgentIds.length) {
              setError("请启用角色");
              return false;
            }
            const response = await call(
              "start",
              { Text: topic, Seats: selectedAgentIds.map(Number) },
              "建立议题",
            );
            if (!response || response.Error) return false;
            nav("deliberation");
            return true;
          }}
        />
      )}
      <MagpieModal
        isOpen={modal === "magpie"}
        agents={agents}
        onClose={() => setModal("")}
        onInspectAgent={inspect}
        onChangePermission={setPermission}
        onToggleModelInWorkspace={(id) =>
          call("roles", {
            Role: Number(id),
            Member: { ...roles[id], Read: !roles[id].Read },
          })
        }
        controls={
          <div className="tools">
            <button onClick={gatewayForm}>模型网关</button>
            <button onClick={() => openRole(-1)}>＋ 添加角色</button>
          </div>
        }
      />
      <AgentDetailModal
        agent={modal === "detail" ? agents[agentId] : null}
        sharedFiles={shared}
        onClose={() => setModal("")}
        onEnterWorkspace={(id) => nav("sandbox", id)}
        onStartChat={direct}
        onMentionInCouncil={mention}
        onChangePermission={setPermission}
        controls={
          <div className="tools">
            <button onClick={() => edit(agentId)}>编辑角色与权限</button>
          </div>
        }
      />
      {modal === "workspace" && (
        <Modal
          title={isImport ? "导入 Git 工作区" : "创建工作区"}
          onClose={() => setModal("")}
        >
          <form onSubmit={createWorkspace} className="dialog-form">
            <label>
              工作区名称
              <input
                autoFocus
                value={workspaceName}
                onChange={(event) => setWorkspaceName(event.target.value)}
                placeholder="例如：我的项目"
              />
            </label>
            <label>
              本机文件夹路径
              <input
                value={workspacePath}
                onChange={(event) => setWorkspacePath(event.target.value)}
                placeholder="例如：F:\projects\my-app"
              />
            </label>
            <p>
              {isImport
                ? "需要选择已有 Git 仓库根目录。"
                : "目标文件夹不存在时将由应用创建，并初始化独立 Git 仓库。"}
            </p>
            <div className="dialog-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => setModal("")}
              >
                取消
              </button>
              <button
                className="approve-button"
                disabled={
                  busy || !workspaceName.trim() || !workspacePath.trim()
                }
              >
                {isImport ? "导入仓库" : "创建工作区"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {modal === "role" && (
        <Modal
          title={
            roleIndex < 0 ? "添加 AI 角色" : `角色授权 · ${roleDraft.Name}`
          }
          onClose={() => setModal("")}
        >
          <form onSubmit={saveRole} className="dialog-form">
            <div className="field-grid">
              <label>
                显示名称
                <input
                  autoFocus
                  value={roleDraft.Name}
                  onChange={(event) =>
                    setRoleDraft({ ...roleDraft, Name: event.target.value })
                  }
                  placeholder="例如：审查员"
                />
              </label>
              <label>
                模型 ID
                <input
                  value={roleDraft.Model}
                  onChange={(event) =>
                    setRoleDraft({ ...roleDraft, Model: event.target.value })
                  }
                  placeholder="deepseek-chat"
                />
              </label>
            </div>
            <label>
              职责
              <input
                value={roleDraft.Duty}
                onChange={(event) =>
                  setRoleDraft({ ...roleDraft, Duty: event.target.value })
                }
                placeholder="负责哪类任务"
              />
            </label>
            <label>
              Skill
              <input
                value={roleDraft.Skill}
                onChange={(event) =>
                  setRoleDraft({ ...roleDraft, Skill: event.target.value })
                }
                placeholder="可选的技能说明"
              />
            </label>
            <label>
              上下文范围
              <input
                value={roleDraft.Scope}
                onChange={(event) =>
                  setRoleDraft({ ...roleDraft, Scope: event.target.value })
                }
              />
            </label>
            <div className="permission-grid">
              {[
                ["Read", "读取授权上下文"],
                ["Write", "写入独立工作树"],
                ["Run", "请求运行测试"],
                ["Commit", "创建本地提交"],
                ["Share", "向远端分享"],
              ].map(([key, label]) => (
                <label key={key} className="permission-toggle">
                  <input
                    type="checkbox"
                    checked={!!roleDraft[key]}
                    onChange={(event) =>
                      setRoleDraft({
                        ...roleDraft,
                        [key]: event.target.checked,
                      })
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            <p>
              读取、写入、执行、提交和分享权限分别记录。角色内容不会自动授予工具权限。
            </p>
            <div className="dialog-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => setModal("")}
              >
                取消
              </button>
              <button className="approve-button" disabled={busy}>
                保存角色
              </button>
            </div>
          </form>
        </Modal>
      )}
      {modal === "gateway" && (
        <Modal title="模型网关" onClose={() => setModal("")}>
          <form onSubmit={saveGateway} className="dialog-form">
            <label>
              OpenAI 兼容网关地址
              <input
                autoFocus
                type="url"
                value={gateway.Base}
                onChange={(event) =>
                  setGateway({ ...gateway, Base: event.target.value })
                }
                placeholder="https://api.example.com/v1"
              />
            </label>
            <label>
              API 密钥
              <input
                type="password"
                autoComplete="new-password"
                value={gateway.Key}
                onChange={(event) =>
                  setGateway({ ...gateway, Key: event.target.value })
                }
                placeholder={
                  snapshot.HasKey
                    ? "已保存密钥，输入新值以替换"
                    : "密钥由 Windows DPAPI 加密保存在本机"
                }
              />
            </label>
            <p>只允许 HTTPS 或本机 HTTP。留空地址使用离线演练。</p>
            <div className="dialog-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => call("models", {}, "获取模型列表")}
              >
                刷新模型
              </button>
              <button className="approve-button" disabled={busy}>
                保存网关
              </button>
            </div>
            {snapshot.Models?.length > 0 && (
              <div className="model-list">
                可用模型 {snapshot.Models.slice(0, 12).join(" · ")}
              </div>
            )}
          </form>
        </Modal>
      )}
      {modal === "task" && (
        <Modal title="创建隔离代码任务" onClose={() => setModal("")}>
          <form onSubmit={createTask} className="dialog-form">
            <label>
              AI 角色
              <select
                value={taskRole}
                onChange={(event) => setTaskRole(Number(event.target.value))}
              >
                {roles.map((role, index) => (
                  <option
                    key={role.Name}
                    value={index}
                    disabled={!role.Write || !role.Run}
                  >
                    {role.Name} · {role.Model}
                    {!role.Write
                      ? " · 无写入权限"
                      : !role.Run
                        ? " · 无运行权限"
                        : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              任务说明
              <textarea
                autoFocus
                value={taskTitle}
                onChange={(event) => setTaskTitle(event.target.value)}
                rows="4"
                placeholder="说明要在独立工作树中完成的改动"
              />
            </label>
            <p>
              创建工作树需要写入和运行权限。提交和分享还需各自授权，所有代码操作都在隔离环境中进行。
            </p>
            <div className="dialog-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => setModal("")}
              >
                取消
              </button>
              <button
                className="approve-button"
                  disabled={
                    busy ||
                    !roles[taskRole]?.Write ||
                    !roles[taskRole]?.Run ||
                    !taskTitle.trim()
                  }
              >
                创建工作树
              </button>
            </div>
          </form>
        </Modal>
      )}
      <CommandPaletteModal
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        theme={theme}
        leftSidebarCollapsed={sidebarCollapsed}
        rightPanelCollapsed={rightPanelCollapsed}
        userWorkspaces={userWorkspaces}
        channels={channels}
        agents={agents}
        pullRequests={allPullRequests}
        skills={roles
          .filter((role) => role.Skill)
          .map((role) => ({
            command: `@${role.Name}`,
            title: role.Name,
            description: role.Skill,
            category: "Role",
          }))}
        onSelectWorkspace={(id) => {
          setCommandPaletteOpen(false);
          switchWorkspace(id);
        }}
        onOpenCreateUserWorkspace={() => {
          setCommandPaletteOpen(false);
          openWorkspace(false);
        }}
        onSelectView={(nextView, nextAgentId) => {
          setCommandPaletteOpen(false);
          nav(nextView, nextAgentId);
        }}
        onSelectChannel={(id) => {
          setCommandPaletteOpen(false);
          switchWorkspace(id);
        }}
        onSelectPr={(id) => {
          setCommandPaletteOpen(false);
          setSelectedReviewId(id);
          setSelectedTask(id);
          nav("review");
        }}
        onOpenDirectChat={(id) => {
          setCommandPaletteOpen(false);
          direct(id);
        }}
        onOpenCreateWorkspace={(id) => {
          setCommandPaletteOpen(false);
          startTask(id);
        }}
        onInsertSkill={(command) => {
          setCommandPaletteOpen(false);
          setText((current) => `${current}${current ? " " : ""}${command} `);
          nav("deliberation");
        }}
        onOpenSummonModal={() => {
          setCommandPaletteOpen(false);
          setModal("summon");
        }}
        onOpenMagpieModal={() => {
          setCommandPaletteOpen(false);
          manage();
        }}
        onOpenSettings={() => {
          setCommandPaletteOpen(false);
          openSettings();
        }}
        onToggleTheme={flip}
        onToggleLeftSidebar={() => setSidebarCollapsed((current) => !current)}
        onToggleRightPanel={() => setRightPanelCollapsed((current) => !current)}
      />
      <AuthModal
        isOpen={authOpen}
        initialMode={authMode}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={authenticate}
      />
      <SettingsModal
        isOpen={settingsOpen}
        initialCategory={settingsCategory}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onToggleTheme={flip}
        settings={settings}
        onUpdateSettings={updateSettings}
        onResetSettings={resetSettings}
        providers={providers}
        onToggleProvider={toggleProvider}
        onUpdateProvider={updateProvider}
        onAddProvider={addProvider}
        onRemoveProvider={removeProvider}
        account={account}
        onOpenAuth={openAuth}
        onSignOut={signOut}
        onReplayIntro={() => setError("启动动画将在下次启动时显示")}
      />
    </div>
  );
}
function Modal({ title, onClose, children }) {
  return (
    <div
      className="modal-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button onClick={onClose} aria-label="关闭">
            <X size={17} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

function Timeline({ tasks, events, select }) {
  const [selected, choose] = useState(null),
    current = tasks.find((t) => t.ID === selected) || tasks.at(-1);
  const times = events.map((e) => Date.parse(e.At)),
    start = times[0],
    span = Math.max(1, times.at(-1) - start);
  return (
    <div className="flex flex-1 min-h-0 bg-[var(--surface-card)]">
      <section className="flex-1 min-w-0 overflow-auto">
        <div className="p-5 border-b border-[var(--border-hairline)]">
          <h1 className="font-semibold">Multi-Agent Gantt</h1>
          <p className="text-xs opacity-65">
            {tasks.length} worktrees · {events.length} events
          </p>
        </div>
        {tasks.map((t) => {
          const points = events.filter(
            (e) =>
              e.Detail.includes(t.Branch) ||
              e.Detail.startsWith(t.Name + " / ") ||
              (t.Commit && e.Detail === t.Commit),
          );
          return (
            <button
              key={t.ID}
              className="flex items-center w-full p-5 gap-4 text-left border-b border-[var(--border-hairline)] hover:bg-[var(--surface-panel)]"
              onClick={() => choose(t.ID)}
            >
              <ModelBadgeIcon modelKey={t.Model} />
              <span className="w-52 truncate text-sm">
                {t.Name} · {t.Model}
                <br />
                <code className="text-xs opacity-60">{t.Branch}</code>
              </span>
              <span className="relative flex-1 h-9 border-x border-[var(--border-hairline)] bg-[var(--surface-panel)] rounded-md">
                {points.map((e) => (
                  <span
                    key={e.Hash}
                    title={e.At + " " + e.Action}
                    className="absolute top-1 bottom-1 w-1.5 rounded-full bg-[var(--accent-teal)]"
                    style={{
                      left: `${((Date.parse(e.At) - start) / span) * 98}%`,
                    }}
                  />
                ))}
              </span>
              <small>{t.Status}</small>
            </button>
          );
        })}
        {!tasks.length && (
          <p className="welcome">
            裁决方案并创建独立工作树后，在这里查看任务和操作时间。
          </p>
        )}
      </section>
      <aside className="w-80 shrink-0 p-5 overflow-auto border-l border-[var(--border-hairline)] bg-[var(--surface-panel)]">
        <h2 className="font-semibold mb-4">
          {current?.Title || "Council Timeline"}
        </h2>
        {current && (
          <button className="approve-button" onClick={() => select(current)}>
            查看评审
          </button>
        )}
        {events.map((e) => (
          <div key={e.Hash} className="my-4 text-xs break-all">
            <time className="opacity-60">{minutes(e.At)}</time> · {e.Action}
            <p className="mt-1 opacity-70">{e.Detail}</p>
          </div>
        ))}
      </aside>
    </div>
  );
}
