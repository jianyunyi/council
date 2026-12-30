import { lazy, Suspense, useState, useEffect, useCallback, useRef } from "react";
import { OpeningSplash } from "./components/OpeningSplash";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { X } from "lucide-react";
import { TopBar } from "./components/TopBar";
import { LeftSidebar } from "./components/LeftSidebar";
import { RightPanel } from "./components/RightPanel";
import { DeliberationView } from "./components/DeliberationView";
import { I18nProvider, resolveUiLocale } from "./utils/i18n";
import { useProviders } from "./useProviders";
import { PaneSeparator, usePaneSizes } from "./components/PaneSeparator";
import { toReplyPreview } from "./replyPreview.mjs";
import { ToastStack, useToastStack } from "./components/ToastStack";
import { RoleManagerModal } from "./components/RoleManagerModal";
import { NewSessionModal } from "./components/NewSessionModal";
import { AgentDetailModal } from "./components/AgentDetailModal";
import { CreateUserWorkspaceModal } from "./components/CreateUserWorkspaceModal";
import { CommandPaletteModal } from "./components/CommandPaletteModal";
import { ProfileModal } from "./components/ProfileModal";
import { AuditSummaryPanel } from "./components/AuditSummaryPanel";
import { CouncilBrandIcon } from "./components/ModelIcons";
import { parseDiff } from "./diff.mjs";
import { copyTextToClipboard } from "./components/CopyStreamButton";
import { useGitHubReview } from "./useGitHubReview";
import {
  ACCOUNT_STORAGE_KEY,
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
} from "./types/settings";
const ReviewView = lazy(() => import("./components/ReviewView").then(m => ({ default: m.ReviewView })));
const SandboxView = lazy(() => import("./components/SandboxView").then(m => ({ default: m.SandboxView })));
const BrowserView = lazy(() => import("./components/BrowserView").then(m => ({ default: m.BrowserView })));
const WorktreeView = lazy(() => import("./components/WorktreeView").then(m => ({ default: m.WorktreeView })));
const SettingsModal = lazy(() => import("./components/SettingsModal").then(m => ({ default: m.SettingsModal })));
const loadingView = <div className="welcome" role="status">正在加载工作区…</div>;
const phases = ["proposal", "review", "evaluation", "consensus"];
const actions = {
  isolated: ["execute", "请求 AI 写入"],
  written: [null, "前往沙盒测试"],
  tested: ["inspect", "审查差异"],
  review: ["commit", "授权本地提交"],
  committed: ["merge", "授权本地合入"],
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
const sessionTimestamp = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
};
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

function useCollapsed(key) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(key) === "true");
  useEffect(() => localStorage.setItem(key, JSON.stringify(collapsed)), [key, collapsed]);
  return [collapsed, setCollapsed];
}

export default function Desktop() {
  const [theme, toggle] = useState(() => ["light", '"light"'].includes(localStorage.getItem("ai-council-theme-v1")) ? "light" : "dark"),
    [drawer, showDrawer] = useState(false),
    [agentId, selectAgent] = useState("0"),
    [reply, quote] = useState(null),
    [model, pick] = useState("all-seats"),
    [speaking, speak] = useState("Council");
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("ai-council-theme-v1", theme);
  }, [theme]);
  const flip = () => toggle(theme === "dark" ? "light" : "dark");
  const [snapshot, setSnapshot] = useState(null);
  const [proxyAddress, setProxyAddress] = useState("");
  const [proxyToken, setProxyToken] = useState("");
  const [tokenCopied, setTokenCopied] = useState(false);
  const [documents, setDocuments] = useState([]);
  const acceptState = (response) => {
    setSnapshot(response.State);
    setProxyAddress(response.ProxyAddress || "");
    if (!response.ProxyAddress) setProxyToken("");
    setDocuments(response.Documents ?? []);
  };
  const [view, setView] = useState("deliberation");
  const [browserOpened, setBrowserOpened] = useState(false);
  const [aiBrowserSteps, setAiBrowserSteps] = useState([]);
  const [aiBrowserActive, setAiBrowserActive] = useState(false);
  const [browserPaused, setBrowserPaused] = useState(false);
  async function changeBrowserControl(paused) {
    try {
      const value = await invoke("browser_user_control", { paused });
      setBrowserPaused(value);
      if (value) setAiBrowserActive(false);
    } catch (cause) {
      notifyError(String(cause));
    }
  }
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [stream, setStream] = useState("");
  const [liveToolCalls, setLiveToolCalls] = useState([]);
  const [relayProgress, setRelayProgress] = useState(null);
  const stopRelayRef = useRef(false);
  const relayingRef = useRef(false);
  const [startupError, setStartupError] = useState("");
  const [text, setText] = useState("");
  const [modal, setModal] = useState("");
  const [isImport, setIsImport] = useState(false);
  const [gateway, setGateway] = useState({ Base: "", Key: "" });
  const [roleDraft, setRoleDraft] = useState(emptyRole);
  const [roleIndex, setRoleIndex] = useState(-1);
  const [skillPreview, setSkillPreview] = useState(null);
  const [skillApproved, setSkillApproved] = useState(false);
  const [githubApproval, setGitHubApproval] = useState(null);
  const [githubVerified, setGitHubVerified] = useState(null);
  const [taskRole, setTaskRole] = useState(0);
  const [taskTitle, setTaskTitle] = useState("");
  const [selectedTask, setSelectedTask] = useState("");
  const [selectedReviewId, setSelectedReviewId] = useState("");
  const [messageReactions, setMessageReactions] = useState({});
  const [sidebarCollapsed, setSidebarCollapsed] = useCollapsed("ai-council-sidebar-collapsed-v1");
  const [rightPanelCollapsed, setRightPanelCollapsed] = useCollapsed("ai-council-right-panel-collapsed-v1");
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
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
      const saved = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || "{}");
      return Object.fromEntries(Object.entries(DEFAULT_SETTINGS).map(([key, fallback]) => [key, saved[key] ?? fallback]));
    } catch {
      return DEFAULT_SETTINGS;
    }
  });
  const [contextModeDraft, setContextModeDraft] = useState("summary");
  const { toasts, push: pushToast, dismiss: dismissToast } = useToastStack();
  const { sizes, resizePane, resizing, stopResizing } = usePaneSizes();
  const [queue, setQueue] = useState([]);
  const [sendingPrompt, setSendingPrompt] = useState(null);
  const pending = useRef(false);
  useEffect(() => {
    document.documentElement.lang = resolveUiLocale(settings.replyLanguage);
    document.documentElement.classList.toggle("reduce-motion", settings.reduceMotion);
    document.documentElement.dataset.reducedMotion = String(settings.reduceMotion);
  }, [settings.replyLanguage, settings.reduceMotion]);
  const [showIntro, setShowIntro] = useState(() => settings.playIntroOnLaunch && !settings.reduceMotion && !sessionStorage.getItem("ai-council-intro-shown-v1"));
  const finishIntro = useCallback(() => {
    sessionStorage.setItem("ai-council-intro-shown-v1", "1");
    setShowIntro(false);
  }, []);
  const notifyError = (body) => pushToast({
    kind: "error",
    title: resolveUiLocale(settings.replyLanguage) === "en-US" ? "Action failed" : "操作未完成",
    body,
  });
  const github = useGitHubReview(view === "review");
  const githubPrs = github.items;
  const [browserRequest, setBrowserRequest] = useState(null);

  const workspace = snapshot?.Spaces?.[snapshot?.Current] ?? null;
  const activeSession =
    workspace?.Sessions?.find(
      (session) => session.ID === workspace?.ActiveSessionID,
    ) ?? null;
  const directRole = activeSession?.Direct ? activeSession.Seats[0] : null;
  const pendingMention = useRef("");
  useEffect(() => {
    setMessageReactions({});
    setSelectedTask("");
    setSelectedReviewId("");
    setText(pendingMention.current);
    pendingMention.current = "";
    quote(null);
    pick("all-seats");
    selectAgent(String(directRole ?? 0));
  }, [workspace?.Path, activeSession?.ID, directRole]);
  const roles = workspace?.Roles ?? [];
  const tasks = (workspace?.Tasks ?? []).filter(
    (task) => task.Issue === activeSession?.ID,
  );
  const messages = activeSession?.Messages ?? [];
  const events = workspace?.Events ?? [];
  const currentTask =
    tasks.find((task) => task.ID === selectedTask) ?? tasks.at(-1) ?? null;
  const currentStage = Math.min(activeSession?.Step ?? 0, 4);
  const tokenBudgetUsed = workspace?.MaxTokens > 0 && activeSession?.Tokens >= workspace.MaxTokens;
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
  const openProfile = () => setProfileOpen(true);
  const saveProfile = (nextAccount) => {
    setAccount(nextAccount);
    localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(nextAccount));
    setProfileOpen(false);
  };
  const clearProfile = () => {
    setAccount(null);
    localStorage.removeItem(ACCOUNT_STORAGE_KEY);
  };
  useEffect(() => {
    let alive = true;
    let stopListening;
    let stopToolListening;
    let stopBrowserListening;
    (async () => {
      try {
        if (!window.__TAURI_INTERNALS__) throw Error("请使用桌面应用");
        await changeBrowserControl(null);
        stopListening = await listen("engine-delta", (event) => {
          if (alive)
            setStream((current) => current + (event.payload?.text ?? ""));
        }, { target: { kind: "Webview", label: "main" } });
        stopToolListening = await listen("engine-tool", (event) => {
          const tc = event.payload;
          if (!alive || !tc?.name) return;
          setLiveToolCalls((prev) => {
            const idx = tc.id ? prev.findIndex((item) => item.id === tc.id) : -1;
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = { ...next[idx], ...tc };
              return next;
            }
            return [...prev, tc];
          });
        }, { target: { kind: "Webview", label: "main" } });
        stopBrowserListening = await listen("browser-ai-event", ({ payload }) => {
          if (!alive || !payload) return;
          setBrowserOpened(true);
          setAiBrowserActive(true);
          setAiBrowserSteps((prev) => [
            ...prev.slice(-19),
            {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              label: payload.label || "browser-ai",
              action: payload.action || "",
              detail: payload.detail || payload.action || "",
              url: payload.url || "",
              title: payload.title || "",
              at: new Date().toLocaleTimeString(),
            },
          ]);
        }, { target: { kind: "Webview", label: "main" } });
        const response = await invoke("engine_request", {
          request: { Op: "state" },
        });
        if (!alive) return;
        acceptState(response);
        if (response.Error) {
          if (response.State) notifyError(response.Error);
          else setStartupError(response.Error);
        }
      } catch (cause) {
        if (alive)
          setStartupError(
            `桌面引擎连接失败。请从 Council 桌面入口启动。${cause?.message ? ` ${cause.message}` : ""}`,
          );
      }
    })();
    return () => {
      alive = false;
      stopListening?.();
      stopToolListening?.();
      stopBrowserListening?.();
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
    if (pending.current) return null;
    pending.current = true;
    setBusy(true);
    setBusyLabel(label);
    setStream("");
    setLiveToolCalls([]);
    try {
      const response = await invoke("engine_request", {
        request: { Op, ...fields, ...(["step", "again", "mention", "relay", "execute", "models", "provider-models"].includes(Op) ? {TimeoutSec: settings.requestTimeoutSec} : {}) },
      });
      if (response.State) acceptState(response);
      if (response.Error) notifyError(response.Error);
      return response;
    } catch (cause) {
      notifyError(cause?.message || String(cause));
      return null;
    } finally {
      setSendingPrompt(null);
      pending.current = false;
      setBusy(false);
      setBusyLabel("");
      setLiveToolCalls([]);
    }
  };

  const { providers, updateProvider, toggleProvider, addProvider, removeProvider, saveProvider, fetchProviderModels } = useProviders(workspace, call);
  const createWorkspace = async ({name, rootPath, branch, description, accentHex}) => {
    const response = await call(
      isImport ? "import" : "create",
      { Text: name, Path: rootPath, Branch: branch, Description: description, AccentHex: accentHex },
      isImport ? "导入工作区" : "创建工作区",
    );
    if (!response || response.Error) return false;
    setModal("");
    setView("deliberation");
    return true;
  };

  const saveRole = async (event) => {
    event.preventDefault();
    const review = skillApproved && skillPreview?.Content === roleDraft.Skill ? skillPreview : null;
    const response = await call(
      "roles",
      { Role: roleIndex, Member: roleDraft, SkillApproval: review?.Approval || "" },
      "保存角色",
    );
    if (response && !response.Error) setModal("");
  };

  const previewRoleSkill = async (fromFile) => {
    setSkillPreview(null);
    setSkillApproved(false);
    try {
      const Path = fromFile ? await invoke("pick_skill_file") : "";
      if (fromFile && !Path) return;
      const response = await call("skill-preview", { Role: roleIndex, Path, Member: roleDraft }, "读取 Skill 预览");
      if (!response || response.Error) return;
      const preview = JSON.parse(response.Preview);
      setRoleDraft((draft) => ({ ...draft, Skill: preview.Content }));
      setSkillPreview(preview);
    } catch (cause) {
      notifyError(cause?.message || String(cause));
    }
  };

  const saveGateway = async (event) => {
    event.preventDefault();
    const response = await call("gateway", gateway, "保存模型网关");
    if (response && !response.Error) {
      setGateway({ Base: "", Key: "" });
      setModal("");
    }
  };

  const toggleProxy = async () => {
    setTokenCopied(false);
    const response = await call(proxyAddress ? "proxy-stop" : "proxy-start");
    if (response && !response.Error) setProxyToken(response.Preview || "");
  };

  const createTask = async (event) => {
    event.preventDefault();
    if (!taskTitle.trim()) return false;
    if (!roles[taskRole]?.Read) {
      notifyError("所选角色没有方案读取权限");
      return false;
    }
    if (!roles[taskRole]?.Write) {
      notifyError("所选角色尚未获准写入独立工作树");
      return false;
    }
    if (!roles[taskRole]?.Run) {
      notifyError("所选角色尚未获准运行隔离任务");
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
    setSkillPreview(null);
    setSkillApproved(false);
    setRoleIndex(index);
    setRoleDraft(
      index < 0
        ? { ...emptyRole, Model: snapshot?.Models?.[0] ?? "deepseek-chat" }
        : { ...roles[index] },
    );
    setModal("role");
  };

  useEffect(() => {
    if (busy || relayingRef.current || !queue.length || !workspace) return;
    const next = queue.find((item) => item.session === activeSession?.ID && item.workspace === workspace.Path);
    if (!next) return;
    setQueue((items) => items.filter((item) => item !== next));
    void submitPrompt(next);
  }, [busy, relayProgress, queue, workspace, activeSession]);

  if (!snapshot)
    return (
      <div className="welcome">
        <CouncilBrandIcon className="size-10" />
        <p>{startupError || "正在连接本地引擎…"}</p>
        {startupError && (
          <button className="outline-button" onClick={() => window.location.reload()}>
            重试连接
          </button>
        )}
      </div>
    );
  const w = workspace,
    localEvents = events.filter((e) => e.Issue === activeSession?.ID);
  const workspaceSessions = (space) => (space?.Sessions ?? [])
    .filter((session) => !session.Direct)
    .sort((a, b) =>
      (b.UpdatedAt || b.CreatedAt || "").localeCompare(
        a.UpdatedAt || a.CreatedAt || "",
      ),
    )
    .map((session) => ({
      id: session.ID,
      topic: session.Topic,
      updatedAt: sessionTimestamp(session.UpdatedAt || session.CreatedAt),
    }));
  const nav = (v, id, url) => {
    if (id != null) selectAgent(id);
    if (v === "browser") {
      setBrowserOpened(true);
      if (url) setBrowserRequest((prev) => ({ url, nonce: (prev?.nonce ?? 0) + 1 }));
    }
    setView(v);
    showDrawer(false);
  };
  const mention = (handle) => {
    if (activeSession?.Direct) {
      if (busy) return;
      pendingMention.current = handle + " ";
      void backToCouncil();
      return;
    }
    setText((t) => `${t} ${handle} `.trimStart());
    nav("deliberation");
  };
  const setPermission = async (id, permission) => {
    const index = Number(id);
    const role = roles[index];
    if (!role) {
      notifyError("找不到要更新权限的角色");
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
    topic:
      space.Sessions?.find((session) => !session.Direct && session.ID === space.ActiveSessionID)
        ?.Topic || "输入议题或使用 @ 指定角色",
    activePhase,
    locked: busy,
    isUserWorkspace: true,
    workspaceId: space.Path,
  }));
  const channel = activeSession?.Direct ? {
    id: "dm-" + directRole, agentId: String(directRole), isDirect: true,
    name: roles[directRole].Name, topic: activeSession.Topic, activePhase,
  } : channels[snapshot.Current];
  const userWorkspaces = (snapshot.Spaces || []).map((space) => ({
    id: space.Path,
    name: space.Name,
    description: space.Description || "本地 Council 工作区",
    rootPath: space.Path,
    branch: space.Branch || "—",
    primaryChannelId: space.Path,
    accentHex: space.AccentHex || "#00C29F",
    createdAt: space.CreatedAt || "",
    sessions: workspaceSessions(space),
  }));
  const reviewItems = tasks.map((t, i) => {
    const diffs = parseDiff(t.Diff),
      [action, label] = actions[t.Status] || [null, t.Status];
    return {
      source: "local",
      taskStatus: t.Status,
      repo: w.Name,
      headSha: t.Commit?.slice(0, 10),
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
        `任务 ${t.ID} · ${t.Name} · ${t.Model}`,
        t.Decision && `议事裁决 SHA-256 ${t.Decision}`,
        t.Dir && `工作树 ${t.Dir}`,
        t.Commit && `提交 ${t.Commit}`,
        t.Tree && `Git 树 ${t.Tree}`,
        t.Provenance?.TestedEvent && `隔离测试 ${t.Test}\n输出摘要 ${t.Provenance.TestOutputDigest}`,
        t.Provenance?.DiffDigest && `审查差异 SHA-256 ${t.Provenance.DiffDigest}`,
        t.GitHub && `GitHub @${t.GitHub.Login} · ${t.GitHub.Repo} · ${t.Branch} → ${t.Target}${t.GitHub.Number ? ` · PR #${t.GitHub.Number}` : ""}`,
        ...(t.Provenance?.Blocks || []).map((b) =>
          `${b.File} ${b.Lines} · ${b.MatchesGeneration ? "与角色生成一致" : "测试快照中的变更"}\nSHA-256 ${b.Digest}`),
        ...localEvents.filter((e) => e.Hash === t.Provenance?.DecisionEvent || e.Detail === t.ID || e.Detail.startsWith(t.ID + " / ") ||
          e.Detail === `${t.Name} / ${t.Branch}` || (t.Commit && e.Detail === t.Commit))
          .map((e) => `${minutes(e.At)} ${e.Action} · ${e.Detail}`),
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
  const connected = (workspace?.Providers ?? []).filter((p) => p.connected);
  const taskOwnerSeat = (t) => t.OwnerSeat ?? roles.findIndex((r) => r.Name === t.Name);
  const githubTask = activePr?.source === "local"
    ? tasks.find((t) => t.ID === activePr.id)
    : tasks.find((t) => t.GitHub?.Number === activePr?.number &&
      t.GitHub?.Repo?.toLowerCase() === activePr?.repo?.toLowerCase() && t.GitHub?.Number > 0);
  const githubReceipt = githubTask?.GitHub;
  const githubReview = githubTask && reviewItems.find((p) => p.id === githubTask.ID);
  const githubTarget = githubReceipt
    ? Object.fromEntries(["Repo", "Login", "Branch", "Base", "Head", "Number"].map((key) => [key, githubReceipt[key]]))
    : { Repo: github.config.repo, Login: github.account?.login, Branch: githubTask?.Branch,
      Base: githubTask?.Target, Head: githubTask?.Commit, Number: 0 };
  const githubContextMatches = githubTarget.Repo?.toLowerCase() === github.config.repo?.toLowerCase() &&
    githubTarget.Login?.toLowerCase() === github.account?.login?.toLowerCase() &&
    Boolean(githubTarget.Repo && githubTarget.Login);
  const githubOp = !githubReceipt ? "github-push" : !githubReceipt.Number ? "github-pr" :
    !githubReceipt.MergeEvent ? "github-merge" : null;
  const sourceComplete = githubTask?.Provenance && ["DecisionEvent", "CreatedEvent", "GeneratedEvent", "GeneratedDigest", "TestedEvent", "ReviewedEvent", "CommittedEvent"]
    .every((key) => Boolean(githubTask.Provenance[key]));
  const githubLabels = { "github-push": "授权推送", "github-pr": "授权创建 PR", "github-merge": "授权 GitHub 合并" };
  const confirmedGitHub = async () => {
    const { Op, ID, Target } = githubApproval;
    const response = await call(Op, { ID, GitHub: Target }, githubLabels[Op]);
    if (!response || response.Error) return;
    setGitHubApproval(null);
    setGitHubVerified(null);
    setModal("");
    void github.sync();
  };
  const verifyGitHub = async () => {
    setGitHubVerified(null);
    const response = await call("github-verify", { ID: githubTask.ID, GitHub: githubTarget }, "核验 PR 来源");
    if (response && !response.Error) setGitHubVerified({
      task: githubTask.ID, remoteHead: activePr?.headSha, text: response.Preview, at: new Date().toLocaleTimeString("zh-CN"),
    });
  };
  const agents = roles.map((r, i) => {
    const exact = connected.find((p) => p.defaultModel === r.Model || p.availableModels?.includes(r.Model));
    const provider = exact || connected.find((p) => !p.isCustom && p.modelKey.toLowerCase() === r.Name.toLowerCase());
    const list = tasks.filter(
        (t) => taskOwnerSeat(t) === i && t.Status !== "discarded",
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
      model: provider && !exact ? provider.defaultModel : r.Model,
      provider: provider?.name || (snapshot.Base ? "Gateway" : "离线演练"),
      modelRoute: provider?.apiBaseUrl || snapshot.Base || "离线演练",
      accentHex: ["#4D6BFE", "#00C29F", "#FF8D28", "#BA88FF"][i % 4],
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
    actor = agents.find((a) => a.id === agentId) || enabled[0],
    task = actor?.task;
  const participants = activeSession?.Seats?.length
    ? enabled.filter((a) => activeSession.Seats.includes(Number(a.id))) : enabled;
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
  const references = new Map(messages.map((m) => [m.At, {
    id: m.At,
    senderHandle: m.Who === "我" ? "You" : "@" + m.Who.toLowerCase(),
    preview: m.Text.slice(0, 160),
  }]));
  const retrySeat = (m) => m.RetryRole;
  const canRetry = (m) => m?.Failed && m.Retryable && !m.Retried && m.Issue === activeSession?.ID &&
    (m.Attempts || 1) <= w.MaxRetries && roles[retrySeat(m)]?.Read &&
    (!activeSession.Seats?.length || activeSession.Seats.includes(retrySeat(m))) &&
    (!w.MaxCalls || activeSession.Calls < w.MaxCalls) && (!w.MaxTokens || activeSession.Tokens < w.MaxTokens) &&
    (!w.MaxRounds || activeSession.Round <= w.MaxRounds);
  const lastFailure = messages.findLast(canRetry);
  const retryMessage = (m) => {
    if (!canRetry(m) || pending.current) return;
    const Role = retrySeat(m);
    speak(roles[Role].Name);
    void call("again", { Role, ID: m.At });
  };
  const displayMessages = messages
    .map((m) => ({
      id: m.At,
      replyTo: references.get(m.ReplyTo),
      channelId: activeSession.ID,
      senderType: m.Who === "我" ? "human" : "agent",
      senderName: m.Who,
      senderHandle: m.Who === "我" ? "@Lead" : "@" + m.Who.toLowerCase(),
      model: m.Model,
      readReceipt: m.Who === "我" ? "sent" : undefined,
      timestamp: minutes(m.At),
      phase: phases[stages.indexOf(m.Stage)] || "proposal",
      ...toReplyPreview(m, settings.inlineCodeDiff),
      liveMeta: m.Mode && m.Model ? {
        mode: m.Mode,
        modelUsed: m.Model,
        errorReason: m.Error || undefined,
        attempts: m.Attempts || undefined,
        maxRetries: canRetry(m) ? w.MaxRetries : m.Attempts ? (m.MaxRetries ?? 0) : undefined,
        retryable: Boolean(canRetry(m)),
      } : undefined,
      reaction: messageReactions[m.At],
    }));
  const outgoing = sendingPrompt?.workspace === w?.Path && sendingPrompt?.session === activeSession?.ID
    ? sendingPrompt : null;
  if (outgoing)
    displayMessages.push({
      id: "sending-prompt",
      channelId: outgoing.session,
      senderType: "human",
      senderName: "我",
      senderHandle: "@Lead",
      timestamp: minutes(outgoing.at),
      phase: activePhase,
      content: outgoing.value,
      replyTo: outgoing.reply,
      pending: true,
    });
  const streaming = busy && ["step", "mention", "relay", "again"].includes(busyLabel);
  const speaker = agents.find((a) => a.name === speaking);
  if (streaming && (stream || liveToolCalls.length > 0))
    displayMessages.push({
      id: "stream",
      channelId: activeSession.ID,
      model: speaker?.model,
      senderType: "agent",
      senderName: speaking,
      senderHandle: "@" + speaking.toLowerCase(),
      phase: activePhase,
      content: stream,
      toolCalls: liveToolCalls,
      timestamp: "…",
      liveStreaming: true,
    });
  const send = (value) => {
    if (pending.current && !streaming && !relayingRef.current) {
      queueMicrotask(() => setText(value));
      notifyError("请等待当前操作完成后再发送");
      return;
    }
    const item = { value, model, reply, queued: pending.current || relayingRef.current, session: activeSession?.ID, workspace: w.Path };
    quote(null);
    if (item.queued) setQueue((items) => [...items, item]);
    else void submitPrompt(item);
  };
  const sessionSeatsFromState = (stateSnapshot, workspacePath, sessionId) => {
    const space = stateSnapshot?.Spaces?.find((s) => s.Path === workspacePath);
    const sess = space?.Sessions?.find((s) => s.ID === sessionId);
    if (!space || !sess) return { space, sess, seatIndices: [] };
    const seatIndices = sess.Seats?.length
      ? sess.Seats.filter((idx) => space.Roles?.[idx]?.Read)
      : (space.Roles || []).map((r, idx) => (r.Read ? idx : -1)).filter((idx) => idx >= 0);
    return { space, sess, seatIndices };
  };
  async function submitPrompt({ value, model, reply }) {
    const fresh = !activeSession?.Topic;
    const candidates = fresh ? enabled : participants;
    const first = value.match(/(?:^|\s)@([^\s，,：:]+)/)?.[1];
    const skill = value.match(/^\/([^\s]+)/)?.[1];
    const target = activeSession?.Direct
      ? candidates.find((a) => a.id === String(directRole))
      : first
      ? candidates.find((a) => a.name.toLowerCase() === first.toLowerCase())
      : candidates.find((a) => a.name === skill && roles[a.id].SkillReview) || candidates.find((a) => a.id === model);
    if ((first || activeSession?.Direct) && !target) {
      notifyError("该角色未加入当前会话，或没有读取权限");
      quote(reply);
      queueMicrotask(() => setText(value));
      return;
    }
    if (target) speak(target.name);
    setSendingPrompt({ value, reply, session: activeSession?.ID, workspace: w.Path, at: new Date() });
    const fields = { Text: value, ReplyTo: reply?.id };
    const res = fresh
      ? await call("start", { Text: value, Seats: target ? [Number(target.id)] : undefined })
      : target
        ? await call("mention", { ...fields, Role: Number(target.id) })
        : await call("chat", fields);
    if (!res || res.Error) {
      setText((draft) => [draft, value].filter(Boolean).join("\n"));
      if (reply) quote(reply);
      return;
    }

    // Targeted fresh topic (@Agent or single selected model): run that seat immediately
    if (fresh && target) {
      speak(target.name);
      await call("step", { Role: -1 });
      return;
    }

    // Default sequential AI chain when user did not @mention anyone (and not in DM)
    if (!target && !activeSession?.Direct) {
      const targetSpacePath = res.State?.Spaces?.[res.State?.Current]?.Path ?? w.Path;
      const targetSessionId = res.State?.Spaces?.[res.State?.Current]?.ActiveSessionID ?? activeSession?.ID;
      const { space, sess, seatIndices } = sessionSeatsFromState(res.State, targetSpacePath, targetSessionId);
      if (!space || !sess || seatIndices.length === 0) return;

      stopRelayRef.current = false;
      relayingRef.current = true;
      try {
        if (fresh) {
          const totalStages = Math.max(0, 4 - (sess.Step ?? 0));
          for (let i = 0; i < totalStages; i++) {
            if (stopRelayRef.current) break;
            const seatIdx = seatIndices[(sess.Step + i) % seatIndices.length];
            const seatRole = space.Roles?.[seatIdx];
            if (!seatRole) break;
            speak(seatRole.Name);
            setRelayProgress({
              current: i + 1,
              total: totalStages,
              agentHandle: "@" + seatRole.Name.toLowerCase(),
              agentName: seatRole.Name,
            });
            const stepRes = await call("step", { Role: -1 });
            if (!stepRes || stepRes.Error) break;
            const latest = sessionSeatsFromState(stepRes.State, targetSpacePath, targetSessionId);
            const lastMsg = latest.sess?.Messages?.at(-1);
            if (!lastMsg || lastMsg.Failed || latest.sess?.Step >= 4) break;
          }
        } else {
          for (let i = 0; i < seatIndices.length; i++) {
            if (stopRelayRef.current) break;
            const seatIdx = seatIndices[i];
            const seatRole = space.Roles?.[seatIdx];
            if (!seatRole) continue;
            speak(seatRole.Name);
            setRelayProgress({
              current: i + 1,
              total: seatIndices.length,
              agentHandle: "@" + seatRole.Name.toLowerCase(),
              agentName: seatRole.Name,
            });
            const relayRes = await call("relay", { Role: seatIdx, Text: value });
            if (!relayRes || relayRes.Error) break;
            const latest = sessionSeatsFromState(relayRes.State, targetSpacePath, targetSessionId);
            const lastMsg = latest.sess?.Messages?.at(-1);
            if (!lastMsg || lastMsg.Failed) break;
          }
        }
      } finally {
        relayingRef.current = false;
        stopRelayRef.current = false;
        setRelayProgress(null);
      }
    }
  }
  const startTask = (id) => {
    if (!activeSession?.Approved) {
      notifyError("请先完成议事并裁决方案");
      return;
    }
    if (!roles[Number(id)]) {
      notifyError("请选择有效的任务角色");
      return;
    }
    setTaskTitle("");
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
  const manage = () => setModal("roles");
  const direct = async (id) => {
    if (busy || !agents[id]) return;
    const response = await call("direct", { Role: Number(id) }, "打开私聊");
    if (response && !response.Error) nav("deliberation", id);
  };
  const backToCouncil = async () => {
    const response = await call("council", {}, "返回议事");
    if (response && !response.Error) nav("deliberation");
    else pendingMention.current = "";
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
    notifyError("当前引擎没有自动应用评审建议的协议。请审查差异并通过已授权的任务流程操作。");
  };
  const runSandboxTest = async () => {
    if (!task || !activeSession?.Approved || activeSession.Direct || task.Status !== "written" || !roles[Number(actor?.id)]?.Run) return "当前任务无法运行测试";
    const result = await call("test", { ID: task.ID }, "运行隔离测试");
    return result?.Error || (result ? "" : "运行请求未完成");
  };
  const act = async (t) => {
    if (!t) return startTask(actor.id);
    const op = actions[t.Status]?.[0];
    setSelectedTask(t.ID);
    setSelectedReviewId(t.ID);
    if (t.Status === "written") {
      nav("sandbox", agents[taskOwnerSeat(t)]?.id);
      return;
    }
    if (!op || (["commit", "merge"].includes(op) && view !== "review")) {
      nav("review");
      return;
    }
    speak(agents[taskOwnerSeat(t)]?.name || t.Name);
    const res = await call(op, { ID: t.ID });
    if (res && !res.Error && op === "inspect") nav("review");
  };
  const openWorkspace = (imp) => {
    setIsImport(imp);
    setModal("workspace");
  };
  const gatewayForm = () => {
    setTokenCopied(false);
    setGateway({ Base: snapshot.Base || "", Key: "" });
    setModal("gateway");
  };
  const switchWorkspace = async (Path) => {
    if (busy) return;
    if (Path === w?.Path && activeSession?.Direct) return backToCouncil();
    const response = await call("switch", { Path }, "切换工作区");
    if (!response || response.Error) return;
    nav("deliberation");
  };
  const switchSession = async (ID, Path = w?.Path) => {
    if (!ID || busy) return;
    if (Path === w?.Path && ID === activeSession?.ID) return nav("deliberation");
    const response = await call("session-switch", { ID, Path }, "切换议事会话");
    if (!response || response.Error) return;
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
        nav("sandbox", agents[taskOwnerSeat(f.task)]?.id);
      }}
      onSelectView={nav}
      onApplyRecommendation={applyRecommendation}
      account={account}
      density={settings.density}
      expandedWidth={sizes.right}
      isResizing={resizing === "right"}
      collapsed={!drawer && rightPanelCollapsed}
      onToggleCollapse={() => drawer ? showDrawer(false) : setRightPanelCollapsed((collapsed) => !collapsed)}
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
    <I18nProvider locale={resolveUiLocale(settings.replyLanguage)}>
    <div data-density={settings.density} className={`h-dvh flex flex-col overflow-hidden bg-[var(--surface-canvas)] text-[var(--text-primary)] ${settings.tabularNums ? "tabular-nums" : ""}`}>
      {showIntro && <OpeningSplash onFinish={finishIntro} />}
      <TopBar
        activeView={view}
        theme={theme}
        onSelectView={nav}
        onOpenSummonModal={() =>
          w ? setModal("summon") : openWorkspace(false)
        }
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
      />
      <div className="toast-viewport" aria-live="assertive">
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </div>
      {!w && view === "browser" ? (
        <div className="flex-1 min-h-0 flex p-1.5 overflow-hidden">
          <main className="flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col rounded-[24px] bg-[var(--surface-card)] border border-[var(--border-hairline)]">
            <Suspense fallback={loadingView}>
              <BrowserView
                agents={[]}
                openUrlRequest={browserRequest}
                aiBrowserActive={aiBrowserActive}
                aiBrowserSteps={aiBrowserSteps}
                browserPaused={browserPaused} onBrowserControl={changeBrowserControl}
                covered={Boolean(modal || drawer || settingsOpen || commandPaletteOpen || profileOpen || showIntro)}
                onSendToChat={(url, title) => {
                  setText((draft) => `${draft}${draft ? " " : ""}[${title}](${url}) `);
                  openWorkspace(false);
                }}
                onOpenSandbox={() => openWorkspace(false)}
              />
            </Suspense>
          </main>
        </div>
      ) : !w ? (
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
      ) : (
        <>
          {view === "worktrees" && (
            <Suspense fallback={loadingView}>
            <WorktreeView tasks={tasks} events={localEvents} agents={agents}
              waitWasteThresholdSec={settings.waitWasteThresholdSec}
              onOpenSandbox={(id, taskId) => {setSelectedTask(taskId); nav("sandbox", id);}} onInspectAgent={inspect}
              onSelectTask={(item) => {
              setSelectedTask(item.ID);
              setSelectedReviewId(item.ID);
              nav("review");
            }} />
            </Suspense>
          )}
          <div className={view === "worktrees" ? "hidden" : "flex-1 min-h-0 flex p-1.5 gap-1.5 overflow-hidden"}>
          {w ? (
            <LeftSidebar
              density={settings.density}
              isResizing={resizing === "left"}
              onImportWorkspace={() => openWorkspace(true)}
              sessions={userWorkspaces[snapshot.Current]?.sessions}
              activeSessionId={activeSession?.ID ?? ""}
              onSelectSession={switchSession}
              onCreateSession={() => setModal("summon")}
              userWorkspaces={userWorkspaces}
              activeWorkspaceId={w.Path}
              onSelectWorkspace={switchWorkspace}
              onOpenCreateUserWorkspace={() => openWorkspace(false)}
              channels={channels}
              activeChannelId={channel.id}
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
              onOpenRoleManagerModal={manage}
              onOpenCommandPalette={() => setCommandPaletteOpen(true)}
              theme={theme}
              onToggleTheme={flip}
              account={account}
              connectedProviderCount={connected.length + Number(Boolean(snapshot.Base))}
              totalProviderCount={providers.length + Number(Boolean(snapshot.Base))}
              onOpenProfile={openProfile}
              onOpenSettings={openSettings}
              onClearProfile={clearProfile}
              collapsed={sidebarCollapsed}
              onToggleCollapse={() => setSidebarCollapsed((collapsed) => !collapsed)}
              collapsible
              expandedWidth={sizes.left}
            />
          ) : null}
          {w && !sidebarCollapsed && <PaneSeparator pane="left" size={sizes.left} resize={resizePane} onDragEnd={stopResizing} />}
          <main className="flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col rounded-[24px] bg-[var(--surface-card)] border border-[var(--border-hairline)]">
            <div className="tools">
              {w && (
                <>
                  <span>
                    {activeSession && !activeSession.Direct && `${activeSession.Round}/${w.MaxRounds || "∞"} 轮 · `}
                    {connected.length ? connected.map((p) => p.name).join(" · ") : snapshot.Base ? "Gateway" : "离线演练"} · {activeSession?.Calls ?? 0}/
                    {w.MaxCalls === 0 ? "∞" : w.MaxCalls} ·{" "}
                    {!activeSession ? `0/${w.MaxTokens === 0 ? "∞" : w.MaxTokens}` : activeSession.UsageKnown
                      ? `${activeSession.Tokens}/${w.MaxTokens === 0 ? "∞" : w.MaxTokens}`
                      : `总量未知（已记录 ${activeSession.Tokens}，上限 ${w.MaxTokens === 0 ? "∞" : w.MaxTokens}）`} tokens
                  </span>
                  <button onClick={() => setModal("audit")}>审计</button>
                  <button
                    onClick={() => {
                      setContextModeDraft(w.ContextMode || "summary");
                      setModal("settings");
                    }}
                  >
                    {tokenBudgetUsed ? "调整 Token 预算" : `预算 · ${w.ContextMode === "last_only" ? "极简接力" : w.ContextMode === "full" ? "完整上下文" : "摘要接力"}`}
                  </button>
                  {lastFailure && (
                      <button disabled={busy}
                        onClick={() => retryMessage(lastFailure)}
                      >
                        重试席位
                      </button>
                    )}
                  <button
                    className={view === "review" ? "xl:hidden" : ""}
                    onClick={() => showDrawer(true)}
                  >
                    文件与评审
                  </button>
                  {view === "deliberation" &&
                    !activeSession?.Direct &&
                    activeSession?.Topic &&
                    (activeSession.Approved ? (
                      <button onClick={() => startTask(agentId)}>
                        ＋ 创建任务
                      </button>
                    ) : currentStage < 4 ? (
                      <button
                        disabled={busy}
                        onClick={() => {
                          speak(
                            activeSession.Seats?.length
                              ? roles[activeSession.Seats[currentStage % activeSession.Seats.length]]
                                  ?.Name
                              : enabled[currentStage % enabled.length]?.name ||
                                  "Council",
                          );
                          call("step", { Role: -1 });
                        }}
                      >
                        {busy ? "处理中…" : "继续 · " + stages[currentStage]}
                      </button>
                    ) : !activeSession.Decision ? (
                      <button disabled={busy} onClick={() => call("step", { Role: -1 })}>
                        {busy ? "处理中…" : "继续 · 方案合并"}
                      </button>
                    ) : (
                      <button
                        disabled={busy}
                        onClick={() => call("approve")}
                      >
                        裁决通过
                      </button>
                    ))}
                </>
              )}
            </div>
            <div className={"flex-1 min-h-0 " + (resizing ? "select-none [&_iframe]:pointer-events-none" : "")}>
              <Suspense fallback={loadingView}>
              {view === "deliberation" && (
                <DeliberationView
                  key={activeSession?.ID ?? "empty-session"}
                  channel={channel}
                  activeWorkspace={userWorkspaces[snapshot.Current] ?? null}
                  onOpenCreateUserWorkspace={() => openWorkspace(false)}
                  messages={displayMessages}
                  documents={documents}
                  onReadDocument={async (ID, Path) => {
                    const result = await call("document", { ID, Path }, "读取文档");
                    if (!result || result.Error) throw Error(result?.Error || "请在当前操作完成后重试");
                    return result.Preview;
                  }}
                  account={account}
                  density={settings.density}
                  sendOnEnter={settings.sendOnEnter}
                  inlineCodeDiff={settings.inlineCodeDiff}
                  readReceipts={settings.readReceipts}
                  streamImplicitSteps={settings.streamImplicitSteps}
                  fontSize={settings.fontSize}
                  agents={activeSession?.Seats?.length ? agents.filter((a) => activeSession.Seats.includes(Number(a.id))) : agents}
                  skills={participants
                    .filter((a) => roles[a.id].SkillReview)
                    .map((a) => ({
                      command: "/" + a.name,
                      title: a.name,
                      description: roles[a.id].Skill,
                      category: "Role",
                    }))}
                  composerDraft={text}
                  composerHeight={sizes.composer}
                  resizePane={resizePane}
                  stopResizing={stopResizing}
                  onComposerDraftChange={setText}
                  selectedModel={model}
                  onSelectModel={pick}
                  isStreaming={streaming}
                  streamingAgentId={speaker?.id}
                  streamingStepIndex={0}
                  liveToolCalls={liveToolCalls}
                  relayProgress={relayProgress}
                  onStopRelay={() => {
                    stopRelayRef.current = true;
                  }}
                  queuedPrompts={queue.filter((q) => q.session === activeSession?.ID && q.workspace === w.Path).map((q) => q.value)}
                  onDelegateAgent={!activeSession?.Direct && currentStage < 4 && !activeSession?.Approved ? ({ fromHandle, targetAgentId, task }) => {
                    const target = participants.find((a) => a.id === targetAgentId);
                    if (!target || pending.current) return;
                    const value = `@${target.name} 请协助 ${fromHandle} · ${task}`;
                    speak(target.name);
                    setSendingPrompt({ value, session: activeSession?.ID, workspace: w.Path, at: new Date() });
                    void call("mention", { Role: Number(target.id), Text: value });
                  } : undefined}
                  onRetrySeat={!busy ? (id) => retryMessage(messages.find((m) => m.At === id)) : undefined}
                  replyingTo={reply}
                  onSetReplyingTo={quote}
                  onToggleReaction={toggleReaction}
                  onSendMessage={send}
                  onApprovalDecision={handleApprovalDecision}
                  onNavigateView={nav}
                  onOpenBrowser={(url) => nav("browser", undefined, url)}
                  onInspectAgent={inspect}
                  onBackToCouncil={activeSession?.Direct ? backToCouncil : undefined}
                />
              )}
              {view === "sandbox" &&
                (actor ? (
                  <SandboxView
                    key={`${w.Path}:${activeSession?.ID}:${actor.id}:${task?.ID}`}
                    terminalHeight={sizes.terminal}
                    resizePane={resizePane}
                    stopResizing={stopResizing}
                    busy={busy}
                    actionLabel={task && task.Status !== "written" ? ["review", "committed", "merged"].includes(task.Status) ? "查看评审" : actions[task.Status]?.[1] : undefined}
                    onTaskAction={task ? () => act(task) : undefined}
                    testCommand={task?.Test}
                    runDisabledReason={!task ? "请先创建隔离任务" : !roles[Number(actor.id)]?.Run ? "角色没有运行权限" : !activeSession?.Approved || activeSession.Direct ? "请先完成议事裁决" : task.Status !== "written" ? "任务尚未写入，或已进入后续环节" : !task.Test?.trim() ? "任务没有提供可运行的测试" : undefined}
                    onRunTests={runSandboxTest}
                    terminalHistoryLimit={settings.terminalHistoryLimit}
                    agents={agents}
                    activeAgentId={actor.id}
                    onSelectAgent={selectAgent}
                    onChangePermission={setPermission}
                    onInspectAgent={inspect}
                    onSwitchWorkspace={(_, b) =>
                      setSelectedTask(tasks.find((t) => t.Branch === b)?.ID)
                    }
                    onOpenCreateWorkspace={activeSession?.Approved && !activeSession.Direct ? (id) => startTask(id) : undefined}
                    onOpenSettings={openSettings}
                  />
                ) : (
                  blank("请在角色管理中启用角色")
                ))}
              {view === "review" && (
                  <ReviewView
                    key={activePr?.id ?? "github-sync"}
                    pullRequest={activePr ?? null}
                    actionLabel={activePr?.label}
                    theme={theme}
                    onApprovePr={() => {
                      const selected = tasks.find((t) => t.ID === activePr?.id);
                      if (selected) act(selected);
                    }}
                    provenancePanel={githubTask && ["committed", "merged"].includes(githubTask.Status) ? (
                      <section className="p-4 rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] space-y-2 [overflow-wrap:anywhere]">
                        <h2 className="font-semibold text-sm">GitHub 交付与来源核验</h2>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {githubReceipt?.MergeEvent ? `GitHub 已记录合并 · ${githubReceipt.MergeSHA}` :
                            githubReceipt?.Number ? `已关联 ${githubReceipt.Repo} #${githubReceipt.Number}` :
                            githubReceipt?.PushEvent ? `分支已推送至 ${githubReceipt.Repo}` :
                            "任务尚未推送到 GitHub。"}
                        </p>
                        {!sourceComplete && <p className="text-xs">此任务缺少完整来源记录。请新建任务并完成生成、测试、审查和提交。</p>}
                        {activePr?.source === "github" && <details className="text-xs">
                          <summary className="cursor-pointer">关联任务 · {githubTask.Name} · {githubTask.Model}</summary>
                          <pre className="whitespace-pre-wrap break-all">{githubReview?.audit}</pre>
                        </details>}
                        {githubOp && !githubContextMatches && <p className="text-xs">请连接任务对应的 GitHub 仓库与账号。</p>}
                        {githubOp && !roles[taskOwnerSeat(githubTask)]?.Share && <p className="text-xs">任务角色尚未获准向远端分享。</p>}
                        {githubReceipt?.URL && <a className="text-xs underline" href={githubReceipt.URL} target="_blank" rel="noreferrer">在 GitHub 查看 PR</a>}
                        <div className="flex flex-wrap gap-2">
                          {githubOp && <button type="button" className="outline-button"
                            disabled={busy || !githubContextMatches || !roles[taskOwnerSeat(githubTask)]?.Share || !sourceComplete}
                            onClick={() => { setGitHubApproval({ Op: githubOp, ID: githubTask.ID, Target: githubTarget, Title: githubTask.Title }); setModal("github-approval"); }}>
                            {githubLabels[githubOp]}
                          </button>}
                          {githubReceipt?.Number > 0 && <button type="button" className="outline-button"
                            disabled={busy || !githubContextMatches} onClick={verifyGitHub}>核验 PR 来源</button>}
                        </div>
                        {githubVerified?.task === githubTask.ID && githubVerified.remoteHead === activePr?.headSha &&
                          <p role="status" className="text-xs">{githubVerified.at} · {githubVerified.text}</p>}
                      </section>
                    ) : activePr?.source === "github" ? (
                      <p className="text-xs text-[var(--text-secondary)]">当前议事没有与此 PR 关联的 Council 来源记录。</p>
                    ) : null}
                    onApplyRecommendation={applyRecommendation}
                    onNavigateView={(v) => {
                      const currentAgentId = currentTask
                        ? agents.find((a) => a.name === currentTask.Name)?.id
                        : undefined;
                      nav(v, currentAgentId);
                    }}
                    githubAccount={github.account}
                    githubAccountBusy={github.accountBusy}
                    githubAccountError={github.accountError}
                    githubDeviceCode={github.deviceCode}
                    onGitHubLogin={github.login}
                    onRefreshGitHubAccount={github.refreshAccount}
                    onOpenGitHubAuthorization={github.openAuthorizationPage}
                    githubConfig={github.config}
                    githubSyncing={github.syncing}
                    githubLastSynced={github.syncedAt}
                    githubError={github.syncError}
                    githubPrCount={githubPrs.length}
                    onConnectGitHubRepo={github.connect}
                    onDisconnectGitHubRepo={github.disconnect}
                    onToggleGitHubAutoSync={github.setAutoSync}
                    onManualGitHubSync={github.sync}
                  />
              )}
              {(browserOpened || view === "browser") && (
                <div className={view === "browser" ? "h-full flex flex-col" : "hidden"}>
                  <BrowserView
                    agents={agents}
                    openUrlRequest={browserRequest}
                    aiBrowserActive={aiBrowserActive}
                    aiBrowserSteps={aiBrowserSteps}
                    browserPaused={browserPaused} onBrowserControl={changeBrowserControl}
                    covered={view !== "browser" || Boolean(modal || drawer || settingsOpen || commandPaletteOpen || profileOpen || showIntro)}
                    onSendToChat={(url, title) => {
                      setText((draft) => `${draft}${draft ? " " : ""}[${title}](${url}) `);
                      nav("deliberation");
                    }}
                    onOpenSandbox={(id) => nav("sandbox", id)}
                  />
                </div>
              )}
              </Suspense>
            </div>
          </main>
          {view === "review" && !rightPanelCollapsed && <PaneSeparator pane="right" size={sizes.right} resize={resizePane} onDragEnd={stopResizing} className="hidden xl:grid" />}
          {view === "review" && <div className="hidden xl:block min-h-0 overflow-hidden shrink-0">{right}</div>}
          </div>
        </>
      )}
      {modal === "github-approval" && githubApproval && (
        <Modal title={githubLabels[githubApproval.Op]} onClose={() => { if (!busy) setModal(""); }}>
          <form className="dialog-form" onSubmit={(event) => { event.preventDefault(); void confirmedGitHub(); }}>
            <p>{githubApproval.Title}</p>
            <dl className="grid gap-1 text-xs [overflow-wrap:anywhere]">
              <div>账号 <strong>{githubApproval.Target.Login}</strong></div>
              <div>仓库 <strong>{githubApproval.Target.Repo}</strong></div>
              <div>分支 <strong>{githubApproval.Target.Branch} → {githubApproval.Target.Base}</strong></div>
              <div>提交 <code>{githubApproval.Target.Head}</code></div>
              {githubApproval.Target.Number > 0 && <div>PR <strong>#{githubApproval.Target.Number}</strong></div>}
            </dl>
            <p>{githubApproval.Op === "github-push" ? "允许将经审查的提交及其 Git 对象推送到指定仓库。" :
              githubApproval.Op === "github-pr" ? "允许发布任务标题和脱敏来源摘要并创建 PR。" :
              "允许 GitHub 在仓库规则允许时创建合并提交。本地工作区保持不变。"}</p>
            <div className="dialog-actions">
              <button type="button" className="outline-button" disabled={busy} onClick={() => setModal("")}>取消</button>
              <button className="approve-button" disabled={busy}>确认{githubLabels[githubApproval.Op]}</button>
            </div>
          </form>
        </Modal>
      )}
      {drawer && (
        <div
          className="fixed inset-0 bg-black/50 z-40 flex justify-end"
          onClick={() => showDrawer(false)}
        >
          <div className="h-full" onClick={(e) => e.stopPropagation()}>{right}</div>
        </div>
      )}
      {modal === "settings" && (
        <Modal title="议事预算与上下文模式" onClose={() => setModal("")}>
          <form
            className="dialog-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const res = await call("settings", {
                MaxCalls: Number(data.get("MaxCalls")),
                MaxTokens: Number(data.get("MaxTokens")),
                MaxRounds: Number(data.get("MaxRounds")),
                MaxRetries: Number(data.get("MaxRetries")),
                AutoRetry: data.get("AutoRetry") === "on",
                ContextMode: contextModeDraft,
                Text: w.Exclude,
              });
              if (res && !res.Error) setModal("");
            }}
          >
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                连续接力上下文模式（优化输入 Token）
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {[
                  ["summary", "摘要接力（默认省 Token）", "保留议题与上一席关键结论，更早 AI 回答自动压缩为要点，并跳过重复提问"],
                  ["last_only", "极简接力（仅看上席）", "仅携带初始议题与紧邻上一位 AI 的回答，线性 Token 成本"],
                  ["full", "完整上下文", "保留全部历史回答原文（仅做去重），适合高保真长讨论"],
                ].map(([value, title, desc]) => {
                  const active = contextModeDraft === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setContextModeDraft(value)}
                      className={`text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                        active
                          ? "bg-teal-500/12 border-teal-500/45 text-[var(--text-primary)]"
                          : "bg-[var(--surface-panel)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                        <span>{title}</span>
                        {active && <span className="text-[10.5px] text-teal-700 dark:text-[#00C29F]">当前选择</span>}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              每个会话单独累计输入、回复和工具往返的 token。当前会话已记录 {activeSession?.Tokens ?? 0}。
              {tokenBudgetUsed && "上限已到，调高或取消上限后可以继续当前会话。"}
            </p>
            {[
              ["MaxCalls", "请求数（0 表示无限制）", 0, undefined],
              ["MaxTokens", "Token 上限（0 表示无限制，自定义需 ≥ 128）", 0, undefined],
              ["MaxRounds", "轮次（首次议事与每组接力各计 1 轮，0 表示无限制）", 0, undefined],
              ["MaxRetries", "最大重试次数（自动与手动共用）", 0, 5],
            ].map(([k, label, minVal, maxVal]) => (
              <label key={k}>
                {label}
                <input
                  name={k}
                  required
                  type="number"
                  min={minVal}
                  max={maxVal}
                  defaultValue={k === "MaxRetries" ? (w.MaxRetries ?? 1) : w[k]}
                />
              </label>
            ))}
            <label className="permission-toggle">
              <input
                name="AutoRetry"
                type="checkbox"
                defaultChecked={Boolean(w.AutoRetry)}
              />
              <span>上游报错或超时时先自动重试（最多按最大重试次数执行）</span>
            </label>
            <button className="approve-button">保存</button>
          </form>
        </Modal>
      )}
      {modal === "audit" && (
        <Modal title="工作区审计" onClose={() => setModal("")}>
          <AuditSummaryPanel
            workspaceName={w.Name}
            sessions={w.Sessions ?? []}
            tasks={w.Tasks ?? []}
            events={events}
            maxCalls={w.MaxCalls}
            maxTokens={w.MaxTokens}
            maxRounds={w.MaxRounds}
          />
        </Modal>
      )}
      {modal === "summon" && (
        <NewSessionModal
          isOpen
          leadOnly={settings.defaultQuorumMode === "lead-only"}
          agents={agents}
          onClose={() => setModal("")}
          onCreateSession={async ({ topic, selectedAgentIds }) => {
            if (!selectedAgentIds.length) {
              notifyError("请启用角色");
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
      <RoleManagerModal
        isOpen={modal === "roles"}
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
      <CreateUserWorkspaceModal
        isOpen={modal === "workspace"}
        isImport={isImport}
        busy={busy}
        onCreateWorkspace={createWorkspace}
        onClose={() => setModal("")}
      />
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
              <textarea
                aria-label="Skill"
                value={roleDraft.Skill}
                rows={4}
                disabled={busy}
                onChange={(event) => {
                  setSkillPreview(null);
                  setSkillApproved(false);
                  setRoleDraft({ ...roleDraft, Skill: event.target.value });
                }}
                placeholder="可选的技能说明"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="outline-button" disabled={busy || !roleDraft.Skill?.trim()}
                onClick={() => previewRoleSkill(false)}>审阅手写 Skill</button>
              <button type="button" className="outline-button" disabled={busy}
                onClick={() => previewRoleSkill(true)}>选择 SKILL.md</button>
            </div>
            {skillPreview ? (
              <section className="space-y-2 [overflow-wrap:anywhere]" aria-label="Skill 审阅预览">
                <p>来源 {skillPreview.Source}</p>
                <p>SHA-256 <code>{skillPreview.Digest}</code></p>
                <pre className="max-h-44 overflow-auto whitespace-pre-wrap text-xs select-text">{skillPreview.Content}</pre>
                <label className="permission-toggle">
                  <input type="checkbox" checked={skillApproved} onChange={(event) => setSkillApproved(event.target.checked)} />
                  我已审阅来源与完整内容，允许此角色使用该 Skill
                </label>
              </section>
            ) : roleDraft.Skill && roleDraft.Skill === roles[roleIndex]?.Skill ? (
              <p>{roles[roleIndex]?.SkillReview ? `已审阅 · ${roles[roleIndex].SkillReview.Source}` : "此 Skill 尚未审阅，当前不会发送给模型。"}</p>
            ) : null}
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
              <button className="approve-button" disabled={busy || (skillPreview && !skillApproved) ||
                (Boolean(roleDraft.Skill) && roleDraft.Skill !== roles[roleIndex]?.Skill && !skillApproved)}>
                保存角色
              </button>
            </div>
          </form>
        </Modal>
      )}
      {modal === "gateway" && (
        <Modal title="模型网关" onClose={() => { setGateway({ Base: "", Key: "" }); setModal(""); }}>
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
            <p>可填自定义反代地址，支持 HTTPS 和本机 HTTP。清空地址关闭网关。已连接的供应商优先按模型匹配。更换上游或密钥会停止本机反代。</p>
            <div className="dialog-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => call("models", {}, "获取模型列表")}
              >
                刷新已保存网关的模型
              </button>
              <button className="approve-button" disabled={busy}>
                保存网关
              </button>
            </div>
            <fieldset className="rounded-lg border border-[var(--border-hairline)] p-3 space-y-2">
              <legend>本机反代</legend>
              <p>仅供本机客户端使用。转发至已保存的默认网关，不附加工作区内容。外部请求使用上游额度，不计入议事预算。</p>
              {proxyAddress && <>
                <label>本机 API 地址<input readOnly value={proxyAddress} onFocus={e => e.target.select()} /></label>
                {proxyToken ? <label>本次访问令牌<input type="password" autoComplete="off" readOnly value={proxyToken} onFocus={e => e.target.select()} /></label> : <p>请先停止再启动，以生成新令牌。</p>}
                {proxyToken && <button type="button" className="outline-button" onClick={async () => {
                  const copied = await copyTextToClipboard(proxyToken);
                  setTokenCopied(copied);
                  if (!copied) notifyError("无法复制本次访问令牌，请检查剪贴板权限");
                }}>{tokenCopied ? "已复制令牌" : "复制访问令牌"}</button>}
                <p>复制令牌作为客户端 API Key。停止反代或退出应用后失效。</p>
              </>}
              <button type="button" className="outline-button" onClick={toggleProxy}
                disabled={busy || (!proxyAddress && (!snapshot.Base || snapshot.Base !== gateway.Base.trim() || !!gateway.Key))}>
                {proxyAddress ? "停止本机反代" : "启动本机反代"}
              </button>
            </fieldset>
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
                    disabled={!role.Read || !role.Write || !role.Run}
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
                    !roles[taskRole]?.Read ||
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
        channels={[...channels, ...enabled.map((agent) => ({
          id: "dm-" + agent.id, isDirect: true, agentId: agent.id,
          name: agent.handle, topic: agent.role, activePhase,
        }))]}
        agents={agents}
        pullRequests={allPullRequests}
        skills={roles
          .filter((role) => role.SkillReview)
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
          w ? setModal("summon") : openWorkspace(false);
        }}
        onOpenRoleManagerModal={() => {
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
      {profileOpen && <ProfileModal account={account} onClose={() => setProfileOpen(false)} onSave={saveProfile} />}
      {settingsOpen && <Suspense fallback={null}><SettingsModal
        key={workspace?.Path}
        onSaveProvider={saveProvider}
        onFetchProviderModels={fetchProviderModels}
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
        onOpenProfile={openProfile}
        onClearProfile={clearProfile}
      /></Suspense>}
    </div>
    </I18nProvider>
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
