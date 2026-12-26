import React, { useState, useEffect, useMemo } from 'react';
import {
  Search,
  X,
  SlidersHorizontal,
  Palette,
  MessageSquare,
  PlugZap,
  ShieldCheck,
  GanttChartSquare,
  UserRound,
  FileJson,
  Copy,
  Check,
  RotateCcw,
  Plus,
  Trash2,
  Download,
  LogIn,
  LogOut,
  Play,
  Sun,
  Moon,
  Server,
} from 'lucide-react';
import {
  AiProviderConfig,
  DEFAULT_SETTINGS,
  SettingsCategory,
  UserAccount,
  WorkspaceSettings,
} from '../types/settings';
import { ThemeMode, WorkspacePermission } from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';
import { PlugConnectButton } from './PlugConnectButton';

interface SettingsModalProps {
  isOpen: boolean;
  initialCategory?: SettingsCategory;
  onClose: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  settings: WorkspaceSettings;
  onUpdateSettings: <K extends keyof WorkspaceSettings>(
    key: K,
    value: WorkspaceSettings[K]
  ) => void;
  onResetSettings: () => void;
  providers: AiProviderConfig[];
  onToggleProvider: (providerId: string, connected: boolean) => void;
  onUpdateProvider: (
    providerId: string,
    patch: Partial<AiProviderConfig>
  ) => void;
  onAddProvider: (provider: Omit<AiProviderConfig, 'id' | 'connected' | 'isCustom'>) => void;
  onRemoveProvider: (providerId: string) => void;
  account: UserAccount | null;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onSignOut: () => void;
  onReplayIntro: () => void;
}

interface SettingMeta {
  key: keyof WorkspaceSettings;
  section: string;
  category: Exclude<SettingsCategory, 'commonly' | 'providers' | 'account'>;
  commonly?: boolean;
  title: string;
  description: string;
  control:
    | { type: 'boolean' }
    | { type: 'select'; options: { value: string; label: string }[] }
    | { type: 'number'; min: number; max: number; step?: number; unit?: string }
    | { type: 'text'; placeholder?: string };
}

const SETTING_ITEMS: SettingMeta[] = [
  // Appearance & Motion
  {
    key: 'density',
    section: 'appearance',
    category: 'appearance',
    commonly: true,
    title: '界面密度',
    description: '控制频道列表、AI 角色卡片与设置项的垂直留白间距。',
    control: {
      type: 'select',
      options: [
        { value: 'comfortable', label: '舒适 (Comfortable)' },
        { value: 'compact', label: '紧凑 (Compact)' },
      ],
    },
  },
  {
    key: 'fontSize',
    section: 'appearance',
    category: 'appearance',
    commonly: true,
    title: '消息正文基准字号',
    description: '调整议事厅、私聊工作区与代码评审说明的默认字体大小。',
    control: { type: 'number', min: 11, max: 18, step: 1, unit: 'px' },
  },
  {
    key: 'tabularNums',
    section: 'appearance',
    category: 'appearance',
    title: '等宽数字对齐',
    description: '在时间戳、PR 行数差异与甘特图耗时列中启用 tabular-nums。',
    control: { type: 'boolean' },
  },
  {
    key: 'playIntroOnLaunch',
    section: 'appearance',
    category: 'appearance',
    title: '启动时播放开场动画',
    description: '每次打开工作区时播放 AI Council Logo 与手写签名开场动画。',
    control: { type: 'boolean' },
  },
  {
    key: 'reduceMotion',
    section: 'appearance',
    category: 'appearance',
    title: '减少界面动效',
    description: '降低抽屉、弹窗与弹簧按钮的弹性振幅，适合低耗或无障碍偏好。',
    control: { type: 'boolean' },
  },

  // Council Chat & @Mention
  {
    key: 'defaultQuorumMode',
    section: 'chat',
    category: 'chat',
    commonly: true,
    title: '默认议事协作模式',
    description: '新发起多模型讨论时默认采用的 Magpie 路由策略。',
    control: {
      type: 'select',
      options: [
        { value: 'quorum-4', label: '全员共议 (Quorum 4)' },
        { value: 'lead-only', label: '主程领航 (Lead Only)' },
        { value: 'round-robin', label: '轮询评审 (Round Robin)' },
      ],
    },
  },
  {
    key: 'replyLanguage',
    section: 'chat',
    category: 'chat',
    commonly: true,
    title: '模型默认回复语言',
    description: '向各 AI 角色下发提示词时附带的回复语言偏好。',
    control: {
      type: 'select',
      options: [
        { value: 'zh-CN', label: '简体中文 (zh-CN)' },
        { value: 'en-US', label: 'English (en-US)' },
        { value: 'auto', label: '跟随输入语言 (Auto)' },
      ],
    },
  },
  {
    key: 'streamImplicitSteps',
    section: 'chat',
    category: 'chat',
    title: '流式展示执行步骤',
    description: '实时展开 AI 读取上下文、调用 /skill 与跑测的步骤摘要。',
    control: { type: 'boolean' },
  },
  {
    key: 'inlineCodeDiff',
    section: 'chat',
    category: 'chat',
    title: '消息内联代码 Diff 预览',
    description: '在议事厅与私聊回复中直接显示沙盒生成的精简变更片段。',
    control: { type: 'boolean' },
  },
  {
    key: 'sendOnEnter',
    section: 'chat',
    category: 'chat',
    title: '按 Enter 发送消息',
    description: '关闭后需使用 ⌘/Ctrl + Enter 发送，Enter 用于换行。',
    control: { type: 'boolean' },
  },
  {
    key: 'readReceipts',
    section: 'chat',
    category: 'chat',
    title: '显示已读回执',
    description: '在人类与 AI 的对话气泡底部保留简洁的投递与已读状态。',
    control: { type: 'boolean' },
  },

  // Sandbox & Permissions
  {
    key: 'defaultPermission',
    section: 'sandbox',
    category: 'sandbox',
    commonly: true,
    title: '新 AI 沙盒默认权限',
    description: '接入新模型或创建新工作区时赋予的初始文件写入权限。',
    control: {
      type: 'select',
      options: [
        { value: 'read', label: '只读 (Read Only)' },
        { value: 'write-approved', label: '已授权写入 (Write · Approved)' },
      ],
    },
  },
  {
    key: 'requirePrApproval',
    section: 'sandbox',
    category: 'sandbox',
    title: '合并前必须人工审批 PR',
    description: '禁止任何 AI 在未经人类确认的情况下直接合并到主干工作区。',
    control: { type: 'boolean' },
  },
  {
    key: 'worktreeRoot',
    section: 'sandbox',
    category: 'sandbox',
    title: '隔离工作树根目录',
    description: '创建 Git worktree 沙盒目录时使用的相对路径前缀。',
    control: { type: 'text', placeholder: '.council-sandboxes/' },
  },
  {
    key: 'autoRunTests',
    section: 'sandbox',
    category: 'sandbox',
    title: '生成 Diff 后自动跑测',
    description: '在推送至 Shared Workspace 前自动触发沙盒单元测试检查。',
    control: { type: 'boolean' },
  },
  {
    key: 'terminalHistoryLimit',
    section: 'sandbox',
    category: 'sandbox',
    title: '终端日志保留行数',
    description: '每个 AI 沙盒终端缓冲区最多保留的历史输出行数。',
    control: { type: 'number', min: 200, max: 10000, step: 200, unit: '行' },
  },

  // Agent Gantt
  {
    key: 'waitWasteThresholdSec',
    section: 'gantt',
    category: 'gantt',
    commonly: true,
    title: '等待浪费高亮阈值',
    description: '甘特图中任务排队等待超过此秒数时，自动标记为可优化浪费。',
    control: { type: 'number', min: 1, max: 60, step: 1, unit: '秒' },
  },
  {
    key: 'autoSuggestParallel',
    section: 'gantt',
    category: 'gantt',
    title: '自动推荐无依赖并行执行',
    description: '检测无数据依赖的串行步骤并提示一键改为并行调度。',
    control: { type: 'boolean' },
  },
  {
    key: 'showCostDelta',
    section: 'gantt',
    category: 'gantt',
    title: '显示节省时间与费用预估',
    description: '在并行优化对比面板中展示预计节省耗时与 Token 成本变化。',
    control: { type: 'boolean' },
  },

  // Magpie Gateway
  {
    key: 'magpieBaseUrl',
    section: 'magpie',
    category: 'sandbox',
    title: 'Magpie 网关地址',
    description: '统一转发多模型 API 与工作区上下文的本地/内网网关端点。',
    control: { type: 'text', placeholder: 'http://localhost:3100/v1/magpie' },
  },
  {
    key: 'requestTimeoutSec',
    section: 'magpie',
    category: 'sandbox',
    title: '模型请求超时时间',
    description: '单次模型推理或工具调用等待上游响应的最大秒数。',
    control: { type: 'number', min: 10, max: 300, step: 5, unit: '秒' },
  },
  {
    key: 'sseBufferSize',
    section: 'magpie',
    category: 'sandbox',
    title: 'SSE 流式缓冲大小',
    description: 'Magpie 流式事件转发的环形缓冲区槽位上限。',
    control: { type: 'number', min: 64, max: 4096, step: 64, unit: 'slots' },
  },
];

const CATEGORIES: {
  id: SettingsCategory;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'commonly', label: '常用设置', icon: SlidersHorizontal },
  { id: 'appearance', label: '外观与动效', icon: Palette },
  { id: 'chat', label: '对话与 @ 协作', icon: MessageSquare },
  { id: 'providers', label: 'AI 模型供应商', icon: PlugZap },
  { id: 'sandbox', label: '沙盒与权限', icon: ShieldCheck },
  { id: 'gantt', label: '工作树与甘特图', icon: GanttChartSquare },
  { id: 'account', label: '账户与备份', icon: UserRound },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialCategory = 'commonly',
  onClose,
  theme,
  onToggleTheme,
  settings,
  onUpdateSettings,
  onResetSettings,
  providers,
  onToggleProvider,
  onUpdateProvider,
  onAddProvider,
  onRemoveProvider,
  account,
  onOpenAuth,
  onSignOut,
  onReplayIntro,
}) => {
  const [category, setCategory] = useState<SettingsCategory>(initialCategory);
  const [query, setQuery] = useState('');
  const [modifiedOnly, setModifiedOnly] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  // Add custom provider form (no raw secret API key inputs!)
  const [addingProvider, setAddingProvider] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEndpoint, setNewEndpoint] = useState('magpie://custom-openai');
  const [newEnvRef, setNewEnvRef] = useState('MAGPIE_CUSTOM_KEY');
  const [newDefaultModel, setNewDefaultModel] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [providerFormError, setProviderFormError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setCategory(initialCategory);
      setQuery('');
      setShowJson(false);
      setAddingProvider(false);
      setProviderFormError('');
    }
  }, [isOpen, initialCategory]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const modifiedKeys = useMemo(() => {
    const keys = new Set<keyof WorkspaceSettings>();
    (Object.keys(DEFAULT_SETTINGS) as (keyof WorkspaceSettings)[]).forEach((k) => {
      if (settings[k] !== DEFAULT_SETTINGS[k]) keys.add(k);
    });
    return keys;
  }, [settings]);

  const connectedCount = providers.filter((p) => p.connected).length;

  const filteredSettings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SETTING_ITEMS.filter((item) => {
      if (modifiedOnly && !modifiedKeys.has(item.key)) return false;
      if (q) {
        const hay = `${item.section}.${item.key} ${item.title} ${item.description}`.toLowerCase();
        return hay.includes(q);
      }
      if (category === 'commonly') return Boolean(item.commonly);
      if (category === 'providers' || category === 'account') return false;
      return item.category === category;
    });
  }, [category, query, modifiedOnly, modifiedKeys]);

  const filteredProviders = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return providers;
    return providers.filter((p) =>
      `${p.name} ${p.modelKey} ${p.defaultModel} ${p.endpoint} ${p.envRef} ${p.description}`
        .toLowerCase()
        .includes(q)
    );
  }, [providers, query]);

  const settingsJsonString = useMemo(
    () =>
      JSON.stringify(
        {
          theme,
          account: account ? { name: account.name, email: account.email, handle: account.handle } : null,
          settings,
          providers: providers.map((p) => ({
            id: p.id,
            name: p.name,
            endpoint: p.endpoint,
            envRef: p.envRef,
            defaultModel: p.defaultModel,
            maxConcurrency: p.maxConcurrency,
            connected: p.connected,
          })),
        },
        null,
        2
      ),
    [theme, account, settings, providers]
  );

  if (!isOpen) return null;

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(settingsJsonString);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Fallback no-op when clipboard is restricted
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([settingsJsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ai-council-settings.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateCustomProvider = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    const endpoint = newEndpoint.trim();
    const envRef = newEnvRef.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const defaultModel = newDefaultModel.trim();

    if (!name || !endpoint || !defaultModel) {
      setProviderFormError('请填写供应商名称、网关路由和默认模型标识');
      return;
    }

    onAddProvider({
      name,
      modelKey: name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'custom',
      endpoint,
      envRef: envRef || 'MAGPIE_CUSTOM_KEY',
      defaultModel,
      availableModels: [defaultModel],
      maxConcurrency: 3,
      description: newDesc.trim() || '通过 Magpie 网关接入的自定义模型供应商',
    });

    setNewName('');
    setNewEndpoint('magpie://custom-openai');
    setNewEnvRef('MAGPIE_CUSTOM_KEY');
    setNewDefaultModel('');
    setNewDesc('');
    setProviderFormError('');
    setAddingProvider(false);
  };

  const renderSettingControl = (item: SettingMeta) => {
    const value = settings[item.key];

    if (item.control.type === 'boolean') {
      const checked = Boolean(value);
      return (
        <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) =>
              onUpdateSettings(
                item.key,
                e.target.checked as WorkspaceSettings[typeof item.key]
              )
            }
            className="w-4 h-4 rounded border-[var(--border-hairline)] accent-teal-600 dark:accent-[#00C29F] cursor-pointer"
          />
          <span className="text-xs text-[var(--text-secondary)]">
            {checked ? '已启用' : '已关闭'}
          </span>
        </label>
      );
    }

    if (item.control.type === 'select') {
      return (
        <select
          value={String(value)}
          onChange={(e) =>
            onUpdateSettings(
              item.key,
              (item.key === 'defaultPermission'
                ? (e.target.value as WorkspacePermission)
                : e.target.value) as WorkspaceSettings[typeof item.key]
            )
          }
          className="h-8 min-w-[210px] px-2.5 rounded-md text-xs bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40 cursor-pointer"
        >
          {item.control.options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      );
    }

    if (item.control.type === 'number') {
      return (
        <div className="inline-flex items-center gap-2">
          <input
            type="number"
            min={item.control.min}
            max={item.control.max}
            step={item.control.step ?? 1}
            value={Number(value)}
            onChange={(e) => {
              const parsed = Number(e.target.value);
              if (!Number.isNaN(parsed)) {
                const clamped = Math.max(
                  item.control.type === 'number' ? item.control.min : 0,
                  Math.min(
                    item.control.type === 'number' ? item.control.max : 99999,
                    parsed
                  )
                );
                onUpdateSettings(
                  item.key,
                  clamped as WorkspaceSettings[typeof item.key]
                );
              }
            }}
            className="h-8 w-28 px-2.5 rounded-md text-xs font-mono tabular-nums bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
          />
          {item.control.unit && (
            <span className="text-xs text-[var(--text-muted)]">{item.control.unit}</span>
          )}
        </div>
      );
    }

    return (
      <input
        type="text"
        value={String(value)}
        placeholder={item.control.placeholder}
        onChange={(e) =>
          onUpdateSettings(
            item.key,
            e.target.value as WorkspaceSettings[typeof item.key]
          )
        }
        className="h-8 w-full max-w-[360px] px-2.5 rounded-md text-xs font-mono bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
      />
    );
  };

  const isSearching = query.trim().length > 0;
  const themeMatchesSearch =
    'appearance.colortheme 主题颜色 深色 浅色 dark light 外观 theme'.includes(
      query.trim().toLowerCase()
    );
  const showThemeRow =
    !showJson &&
    (!modifiedOnly || theme !== 'dark') &&
    ((!isSearching && (category === 'appearance' || category === 'commonly')) ||
      (isSearching && themeMatchesSearch));
  const showProvidersSection =
    !showJson && (category === 'providers' || (isSearching && filteredProviders.length > 0));
  const showAccountSection = !showJson && !isSearching && category === 'account';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="设置"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-2 sm:p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-[980px] h-[min(88vh,740px)] flex flex-col rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden"
      >
        {/* VS Code-style Top Search & Action Bar */}
        <div className="shrink-0 px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-panel)] flex flex-wrap sm:flex-nowrap items-center gap-2.5">
          <div className="flex items-center gap-2 shrink-0 pr-1">
            <SlidersHorizontal className="w-4 h-4 text-teal-600 dark:text-[#00C29F]" />
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              设置
            </span>
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded text-[10px] font-mono text-[var(--text-muted)] bg-[var(--surface-card)] border border-[var(--border-hairline)]">
              ⌘,
            </kbd>
          </div>

          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索设置、键名或模型供应商（如：字体、甘特图、DeepSeek）"
              aria-label="搜索设置"
              className="w-full h-8 pl-8 pr-7 rounded-md text-xs bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="清空搜索"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setModifiedOnly((v) => !v)}
              className={`h-8 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                modifiedOnly
                  ? 'bg-zinc-900 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] border border-[var(--border-hairline)]'
              }`}
            >
              已修改{modifiedKeys.size > 0 ? ` (${modifiedKeys.size})` : ''}
            </button>

            <button
              type="button"
              onClick={() => setShowJson((v) => !v)}
              title="切换 settings.json 视图"
              className={`h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                showJson
                  ? 'bg-zinc-900 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] border border-[var(--border-hairline)]'
              }`}
            >
              <FileJson className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">JSON</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭设置"
              className="h-8 w-8 inline-flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body: Left Category Rail + Right Content Pane */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* Category Sidebar */}
          <nav
            aria-label="设置分类"
            className="shrink-0 md:w-52 border-b md:border-b-0 md:border-r border-[var(--border-hairline)] bg-[var(--surface-panel)] overflow-x-auto md:overflow-y-auto p-2 flex md:flex-col gap-1"
          >
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const isActive = !showJson && !isSearching && category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setShowJson(false);
                    setQuery('');
                    setCategory(cat.id);
                  }}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer text-left ${
                    isActive
                      ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isActive
                          ? 'text-teal-600 dark:text-[#00C29F]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    />
                    <span>{cat.label}</span>
                  </span>
                  {cat.id === 'providers' && (
                    <span className="text-[11px] font-mono tabular-nums text-teal-700 dark:text-[#00C29F]">
                      {connectedCount}/{providers.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Main Content Pane */}
          <div className="flex-1 min-w-0 min-h-0 overflow-y-auto p-4 sm:p-6">
            {showJson ? (
              <div className="space-y-3 h-full flex flex-col">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      settings.json
                    </h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      当前工作区偏好与已接入供应商的只读 JSON 快照（不含任何密钥明文）。
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleCopyJson}
                      className="press-scale inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                    >
                      {copiedJson ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
                          <span>已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>复制 JSON</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="press-scale inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-zinc-900 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>导出文件</span>
                    </button>
                  </div>
                </div>
                <pre className="flex-1 min-h-[260px] p-4 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-xs font-mono leading-relaxed text-[var(--text-primary)] overflow-auto">
                  {settingsJsonString}
                </pre>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Theme & appearance quick row (shown in Commonly Used, Appearance, or theme search) */}
                {showThemeRow && (
                  <div className="pb-5 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono text-[var(--text-muted)]">
                        appearance.<span className="text-[var(--text-primary)] font-semibold">colorTheme</span>
                        <span className="ml-2 font-sans text-[var(--text-secondary)]">主题颜色</span>
                      </div>
                      <p className="text-xs text-[var(--text-muted)] mt-1">
                        切换 AI Council 工作区的浅色 (Offloop Light) 与深色 (Krellix Dark) 主题。
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)]">
                        <button
                          type="button"
                          onClick={() => {
                            if (theme !== 'light') onToggleTheme();
                          }}
                          className={`press-scale inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                            theme === 'light'
                              ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                          }`}
                        >
                          <Sun className="w-3.5 h-3.5 text-amber-500" />
                          <span>浅色</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (theme !== 'dark') onToggleTheme();
                          }}
                          className={`press-scale inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                            theme === 'dark'
                              ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                          }`}
                        >
                          <Moon className="w-3.5 h-3.5 text-violet-500 dark:text-[#BA88FF]" />
                          <span>深色</span>
                        </button>
                      </div>
                      {!isSearching && category === 'appearance' && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onReplayIntro();
                          }}
                          className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
                          <span>重播开场动画</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* AI Providers Section with "Plug to connect" */}
                {showProvidersSection && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                          AI 模型供应商
                        </h3>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                          {connectedCount} / {providers.length} 已接入工作区 · 点击或向右拖拽插头完成连接
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAddingProvider((v) => !v);
                          setProviderFormError('');
                        }}
                        className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>添加自定义供应商</span>
                      </button>
                    </div>

                    {/* Security notice for server env var references */}
                    <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)]">
                      <Server className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F] shrink-0" />
                      <span>
                        密钥由服务端环境变量统一托管（通过 Magpie 网关路由），此处仅配置端点与环境变量引用名，不保存密钥明文。
                      </span>
                    </div>

                    {addingProvider && (
                      <form
                        onSubmit={handleCreateCustomProvider}
                        className="p-4 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] space-y-3"
                      >
                        <div className="text-xs font-semibold text-[var(--text-primary)]">
                          注册新的 Magpie 模型路由
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="space-y-1 text-xs">
                            <span className="text-[var(--text-secondary)]">供应商名称</span>
                            <input
                              type="text"
                              value={newName}
                              onChange={(e) => setNewName(e.target.value)}
                              placeholder="例如：Qwen / Local Ollama"
                              className="w-full h-8 px-2.5 rounded-md bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                            />
                          </label>
                          <label className="space-y-1 text-xs">
                            <span className="text-[var(--text-secondary)]">默认模型标识</span>
                            <input
                              type="text"
                              value={newDefaultModel}
                              onChange={(e) => setNewDefaultModel(e.target.value)}
                              placeholder="例如：qwen-max / llama-3.3"
                              className="w-full h-8 px-2.5 rounded-md bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                            />
                          </label>
                          <label className="space-y-1 text-xs">
                            <span className="text-[var(--text-secondary)]">Magpie 路由端点</span>
                            <input
                              type="text"
                              value={newEndpoint}
                              onChange={(e) => setNewEndpoint(e.target.value)}
                              placeholder="magpie://custom-route"
                              className="w-full h-8 px-2.5 rounded-md font-mono bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                            />
                          </label>
                          <label className="space-y-1 text-xs">
                            <span className="text-[var(--text-secondary)]">服务端环境变量引用名</span>
                            <input
                              type="text"
                              value={newEnvRef}
                              onChange={(e) => setNewEnvRef(e.target.value)}
                              placeholder="MAGPIE_CUSTOM_KEY"
                              className="w-full h-8 px-2.5 rounded-md font-mono bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                            />
                          </label>
                        </div>
                        <label className="block space-y-1 text-xs">
                          <span className="text-[var(--text-secondary)]">职责备注（可选）</span>
                          <input
                            type="text"
                            value={newDesc}
                            onChange={(e) => setNewDesc(e.target.value)}
                            placeholder="例如：擅长本地代码补全与批量静态分析"
                            className="w-full h-8 px-2.5 rounded-md bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                          />
                        </label>
                        {providerFormError && (
                          <div className="text-xs text-rose-600 dark:text-rose-400">
                            {providerFormError}
                          </div>
                        )}
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setAddingProvider(false)}
                            className="px-3 py-1.5 rounded-md text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            取消
                          </button>
                          <button
                            type="submit"
                            className="press-scale px-3 py-1.5 rounded-md text-xs font-medium bg-zinc-900 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E] cursor-pointer"
                          >
                            保存供应商
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Provider Rows */}
                    <div className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)]">
                      {filteredProviders.map((prov) => (
                        <div
                          key={prov.id}
                          className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                        >
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
                                <ModelBadgeIcon
                                  modelKey={prov.modelKey}
                                  className="w-4 h-4 text-[var(--text-primary)]"
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                                    {prov.name}
                                  </span>
                                  <span className="text-[11px] font-mono text-[var(--text-muted)]">
                                    {prov.endpoint}
                                  </span>
                                  {prov.isCustom && (
                                    <button
                                      type="button"
                                      onClick={() => onRemoveProvider(prov.id)}
                                      aria-label={`移除 ${prov.name}`}
                                      className="p-1 rounded text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                                <div className="text-xs text-[var(--text-secondary)] truncate">
                                  {prov.description}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pl-0 sm:pl-10">
                              <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                                <span>模型</span>
                                <select
                                  value={prov.defaultModel}
                                  onChange={(e) =>
                                    onUpdateProvider(prov.id, { defaultModel: e.target.value })
                                  }
                                  className="h-7 px-2 rounded text-xs bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40 cursor-pointer"
                                >
                                  {prov.availableModels.map((m) => (
                                    <option key={m} value={m}>
                                      {m}
                                    </option>
                                  ))}
                                </select>
                              </label>

                              <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                                <span>并发上限</span>
                                <input
                                  type="number"
                                  min={1}
                                  max={16}
                                  value={prov.maxConcurrency}
                                  onChange={(e) => {
                                    const n = Math.max(1, Math.min(16, Number(e.target.value) || 1));
                                    onUpdateProvider(prov.id, { maxConcurrency: n });
                                  }}
                                  className="h-7 w-14 px-2 rounded text-xs font-mono tabular-nums bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                                />
                              </label>

                              <span className="text-[11px] text-[var(--text-muted)]">
                                密钥引用:{' '}
                                <span className="font-mono text-[var(--text-secondary)]">
                                  {prov.envRef}
                                </span>
                              </span>
                            </div>
                          </div>

                          <div className="shrink-0 flex items-center justify-end">
                            <PlugConnectButton
                              compact
                              connected={prov.connected}
                              onChange={(next) => onToggleProvider(prov.id, next)}
                              offLabel="接入"
                              onLabel="已接入"
                              ariaLabel={`切换 ${prov.name} 连接状态`}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Account & Backup Section */}
                {showAccountSection && (
                  <div className="space-y-6">
                    <div className="p-4 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] flex items-center justify-center text-sm font-semibold text-[var(--text-primary)] shrink-0">
                          {account ? account.name.slice(0, 1).toUpperCase() : <UserRound className="w-4 h-4 text-[var(--text-muted)]" />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                            {account ? account.name : '未登录 · 本地访客模式'}
                          </div>
                          <div className="text-xs text-[var(--text-muted)] truncate">
                            {account
                              ? `${account.email} · ${account.handle} · ${account.role}`
                              : '登录后将在工作区右上与右下角显示你的账户身份'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {account ? (
                          <button
                            type="button"
                            onClick={onSignOut}
                            className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--surface-card)] border border-[var(--border-hairline)] text-rose-600 dark:text-rose-400 hover:bg-[var(--surface-hover)] cursor-pointer"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                            <span>退出登录</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenAuth('login');
                              }}
                              className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                            >
                              <LogIn className="w-3.5 h-3.5" />
                              <span>登录</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenAuth('register');
                              }}
                              className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-zinc-900 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E] cursor-pointer"
                            >
                              <span>注册账户</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="space-y-3">
                      <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                        配置导出与重置
                      </h4>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={handleExportJson}
                          className="press-scale inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>导出 settings.json</span>
                        </button>
                        <button
                          type="button"
                          onClick={onResetSettings}
                          className="press-scale inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-rose-600 dark:text-rose-400 hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>恢复全部默认设置</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* VS Code-style Setting Rows */}
                {filteredSettings.length > 0 && (
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {filteredSettings.map((item) => {
                      const isModified = modifiedKeys.has(item.key);
                      return (
                        <div
                          key={item.key}
                          className="py-4 first:pt-0 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-mono text-[var(--text-muted)]">
                                  {item.section}.
                                  <span className="text-[var(--text-primary)] font-semibold">
                                    {item.key}
                                  </span>
                                </span>
                                <span className="text-xs font-medium text-[var(--text-secondary)]">
                                  {item.title}
                                </span>
                                {isModified && (
                                  <span className="text-[11px] font-medium text-teal-700 dark:text-[#00C29F]">
                                    · 已修改
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
                                {item.description}
                              </p>
                            </div>

                            {isModified && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateSettings(
                                    item.key,
                                    DEFAULT_SETTINGS[item.key] as WorkspaceSettings[typeof item.key]
                                  )
                                }
                                title="重置为默认值"
                                className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>重置</span>
                              </button>
                            )}
                          </div>

                          <div className="pt-0.5">{renderSettingControl(item)}</div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {!showThemeRow &&
                  !showProvidersSection &&
                  !showAccountSection &&
                  filteredSettings.length === 0 && (
                    <div className="py-12 text-center space-y-2">
                      <p className="text-sm font-medium text-[var(--text-primary)]">
                        未找到匹配的设置项
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">
                        尝试更换搜索关键词，或关闭「已修改」筛选条件。
                      </p>
                    </div>
                  )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
