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
  RefreshCw,
  Eye,
  EyeOff,
  Link2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  AiProviderConfig,
  DEFAULT_SETTINGS,
  SettingsCategory,
  UserAccount,
  WorkspaceSettings,
} from '../types/settings';
import { ThemeMode, WorkspacePermission } from '../types/council';
import { ModelBadgeIcon, getProviderMeshClass } from './ModelIcons';
import { PlugConnectButton } from './PlugConnectButton';
import { UserAvatar } from './UserAvatar';
import { MorphSelect } from './MorphSelect';
import { useI18n } from '../utils/i18n';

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
  onToggleProvider: (providerId: string, connected: boolean, key: string) => Promise<void>;
  onUpdateProvider: (
    providerId: string,
    patch: Partial<AiProviderConfig>
  ) => void;
  onAddProvider: (provider: Omit<AiProviderConfig, 'id' | 'connected' | 'isCustom'>, key: string) => Promise<void>;
  onRemoveProvider: (providerId: string) => Promise<void>;
  onSaveProvider: (providerId: string, key: string) => Promise<void>;
  onFetchProviderModels: (provider: Partial<AiProviderConfig>, key: string) => Promise<string[]>;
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
  titleEn: string;
  description: string;
  descriptionEn: string;
  control:
    | { type: 'boolean' }
    | { type: 'select'; options: { value: string; label: string; labelEn: string }[] }
    | { type: 'number'; min: number; max: number; step?: number; unit?: string; unitEn?: string }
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
    titleEn: 'Interface Density',
    description: '控制频道列表、AI 角色卡片与设置项的垂直留白间距。',
    descriptionEn: 'Controls vertical spacing across channels, AI cards, and setting rows.',
    control: {
      type: 'select',
      options: [
        { value: 'comfortable', label: '舒适 (Comfortable)', labelEn: 'Comfortable' },
        { value: 'compact', label: '紧凑 (Compact)', labelEn: 'Compact' },
      ],
    },
  },
  {
    key: 'fontSize',
    section: 'appearance',
    category: 'appearance',
    commonly: true,
    title: '消息正文基准字号',
    titleEn: 'Message Font Size',
    description: '调整议事厅、私聊工作区与代码评审说明的默认字体大小。',
    descriptionEn: 'Adjust base font size for Deliberation, DMs, and review details.',
    control: { type: 'number', min: 11, max: 18, step: 1, unit: 'px', unitEn: 'px' },
  },
  {
    key: 'tabularNums',
    section: 'appearance',
    category: 'appearance',
    title: '等宽数字对齐',
    titleEn: 'Tabular Numerals',
    description: '在时间戳、PR 行数差异与甘特图耗时列中启用 tabular-nums。',
    descriptionEn: 'Enable tabular-nums alignment for timestamps, diff stats, and Gantt durations.',
    control: { type: 'boolean' },
  },
  {
    key: 'playIntroOnLaunch',
    section: 'appearance',
    category: 'appearance',
    title: '启动时播放开场动画',
    titleEn: 'Play Opening Splash on Launch',
    description: '每次打开工作区时播放 AI Council Logo 与手写签名开场动画。',
    descriptionEn: 'Play the pen-traced AI Council logo and signature splash when opening.',
    control: { type: 'boolean' },
  },
  {
    key: 'reduceMotion',
    section: 'appearance',
    category: 'appearance',
    title: '减少界面动效',
    titleEn: 'Reduce Motion',
    description: '降低抽屉、弹窗与弹簧按钮的弹性振幅，适合低耗或无障碍偏好。',
    descriptionEn: 'Minimize spring animations and transitions for low-power or accessibility.',
    control: { type: 'boolean' },
  },

  // Council Chat & @Mention
  {
    key: 'defaultQuorumMode',
    section: 'chat',
    category: 'chat',
    commonly: true,
    title: '默认议事协作模式',
    titleEn: 'Default Quorum Mode',
    description: '新发起多模型讨论时默认采用的 Magpie 路由策略。',
    descriptionEn: 'Default Magpie routing strategy when starting new multi-model sessions.',
    control: {
      type: 'select',
      options: [
        { value: 'quorum-4', label: '全员共议 (Quorum 4)', labelEn: 'Full Quorum (4 Models)' },
        { value: 'lead-only', label: '主程领航 (Lead Only)', labelEn: 'Lead Only' },
        { value: 'round-robin', label: '轮询评审 (Round Robin)', labelEn: 'Round Robin' },
      ],
    },
  },
  {
    key: 'replyLanguage',
    section: 'chat',
    category: 'chat',
    commonly: true,
    title: '界面与模型语言',
    titleEn: 'Interface & Reply Language',
    description: '切换全站工作区界面语言以及 AI 回复默认语言偏好。',
    descriptionEn: 'Switch the full workspace UI language and default AI reply language.',
    control: {
      type: 'select',
      options: [
        { value: 'zh-CN', label: '简体中文 (zh-CN)', labelEn: '简体中文 (zh-CN)' },
        { value: 'en-US', label: 'English (en-US)', labelEn: 'English (en-US)' },
        { value: 'auto', label: '跟随系统语言 (Auto)', labelEn: 'Follow System (Auto)' },
      ],
    },
  },
  {
    key: 'streamImplicitSteps',
    section: 'chat',
    category: 'chat',
    title: '流式展示执行步骤',
    titleEn: 'Stream Execution Steps',
    description: '实时展开 AI 读取上下文、调用 /skill 与跑测的步骤摘要。',
    descriptionEn: 'Show live AI execution steps and post-completion task checklists.',
    control: { type: 'boolean' },
  },
  {
    key: 'inlineCodeDiff',
    section: 'chat',
    category: 'chat',
    title: '消息内联代码 Diff 预览',
    titleEn: 'Inline Code Diff Preview',
    description: '在议事厅与私聊回复中直接显示沙盒生成的精简变更片段。',
    descriptionEn: 'Render concise sandbox code change previews inside chat bubbles.',
    control: { type: 'boolean' },
  },
  {
    key: 'sendOnEnter',
    section: 'chat',
    category: 'chat',
    title: '按 Enter 发送消息',
    titleEn: 'Send on Enter',
    description: '关闭后需使用 ⌘/Ctrl + Enter 发送，Enter 用于换行。',
    descriptionEn: 'When disabled, use ⌘/Ctrl + Enter to send and Enter for newlines.',
    control: { type: 'boolean' },
  },
  {
    key: 'readReceipts',
    section: 'chat',
    category: 'chat',
    title: '显示已读回执',
    titleEn: 'Show Read Receipts',
    description: '在人类与 AI 的对话气泡底部保留简洁的投递与已读状态。',
    descriptionEn: 'Show clean delivery and read status ticks at message footers.',
    control: { type: 'boolean' },
  },

  // Sandbox & Permissions
  {
    key: 'defaultPermission',
    section: 'sandbox',
    category: 'sandbox',
    commonly: true,
    title: '新 AI 沙盒默认权限',
    titleEn: 'Default Sandbox Permission',
    description: '接入新模型或创建新工作区时赋予的初始文件写入权限。',
    descriptionEn: 'Initial filesystem write permission granted to newly added sandboxes.',
    control: {
      type: 'select',
      options: [
        { value: 'read', label: '只读 (Read Only)', labelEn: 'Read Only' },
        { value: 'write-approved', label: '已授权写入 (Write · Approved)', labelEn: 'Write Approved' },
      ],
    },
  },
  {
    key: 'requirePrApproval',
    section: 'sandbox',
    category: 'sandbox',
    title: '合并前必须人工审批 PR',
    titleEn: 'Require Human PR Approval',
    description: '禁止任何 AI 在未经人类确认的情况下直接合并到主干工作区。',
    descriptionEn: 'Block AIs from merging into the shared workspace without user approval.',
    control: { type: 'boolean' },
  },
  {
    key: 'worktreeRoot',
    section: 'sandbox',
    category: 'sandbox',
    title: '隔离工作树根目录',
    titleEn: 'Isolated Worktree Root',
    description: '创建 Git worktree 沙盒目录时使用的相对路径前缀。',
    descriptionEn: 'Relative path prefix when creating isolated Git worktree sandboxes.',
    control: { type: 'text', placeholder: '.council-sandboxes/' },
  },
  {
    key: 'autoRunTests',
    section: 'sandbox',
    category: 'sandbox',
    title: '生成 Diff 后自动跑测',
    titleEn: 'Auto-Run Sandbox Tests',
    description: '在推送至 Shared Workspace 前自动触发沙盒单元测试检查。',
    descriptionEn: 'Automatically run sandbox unit checks before syncing to Shared Workspace.',
    control: { type: 'boolean' },
  },
  {
    key: 'terminalHistoryLimit',
    section: 'sandbox',
    category: 'sandbox',
    title: '终端日志保留行数',
    titleEn: 'Terminal History Limit',
    description: '每个 AI 沙盒终端缓冲区最多保留的历史输出行数。',
    descriptionEn: 'Maximum lines retained per AI sandbox terminal buffer.',
    control: { type: 'number', min: 200, max: 10000, step: 200, unit: '行', unitEn: 'lines' },
  },

  // Agent Gantt
  {
    key: 'waitWasteThresholdSec',
    section: 'gantt',
    category: 'gantt',
    commonly: true,
    title: '等待浪费高亮阈值',
    titleEn: 'Wait Waste Threshold',
    description: '甘特图中任务排队等待超过此秒数时，自动标记为可优化浪费。',
    descriptionEn: 'Highlight queued tasks in Agent Gantt once waiting exceeds this threshold.',
    control: { type: 'number', min: 1, max: 60, step: 1, unit: '秒', unitEn: 'sec' },
  },
  {
    key: 'autoSuggestParallel',
    section: 'gantt',
    category: 'gantt',
    title: '自动推荐无依赖并行执行',
    titleEn: 'Auto-Suggest Parallelization',
    description: '检测无数据依赖的串行步骤并提示一键改为并行调度。',
    descriptionEn: 'Detect independent serial tasks and suggest one-click parallel execution.',
    control: { type: 'boolean' },
  },
  {
    key: 'showCostDelta',
    section: 'gantt',
    category: 'gantt',
    title: '显示节省时间与费用预估',
    titleEn: 'Show Time & Cost Delta',
    description: '在并行优化对比面板中展示预计节省耗时与 Token 成本变化。',
    descriptionEn: 'Display estimated duration savings and token cost delta in preview.',
    control: { type: 'boolean' },
  },

  // Magpie Gateway
  {
    key: 'magpieBaseUrl',
    section: 'magpie',
    category: 'sandbox',
    title: 'Magpie 网关地址',
    titleEn: 'Magpie Gateway URL',
    description: '统一转发多模型 API 与工作区上下文的本地/内网网关端点。',
    descriptionEn: 'Gateway base endpoint routing multi-model API calls and workspace context.',
    control: { type: 'text', placeholder: 'http://localhost:3100/v1/magpie' },
  },
  {
    key: 'requestTimeoutSec',
    section: 'magpie',
    category: 'sandbox',
    title: '模型请求超时时间',
    titleEn: 'Model Request Timeout',
    description: '单次模型推理或工具调用等待上游响应的最大秒数。',
    descriptionEn: 'Maximum seconds to wait for an upstream model inference response.',
    control: { type: 'number', min: 10, max: 300, step: 5, unit: '秒', unitEn: 'sec' },
  },
  {
    key: 'sseBufferSize',
    section: 'magpie',
    category: 'sandbox',
    title: 'SSE 流式缓冲大小',
    titleEn: 'SSE Ring Buffer Size',
    description: 'Magpie 流式事件转发的环形缓冲区槽位上限。',
    descriptionEn: 'Slot capacity of the Magpie SSE streaming ring buffer.',
    control: { type: 'number', min: 64, max: 4096, step: 64, unit: 'slots', unitEn: 'slots' },
  },
];

const CATEGORIES: {
  id: SettingsCategory;
  label: string;
  labelEn: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'commonly', label: '常用设置', labelEn: 'General', icon: SlidersHorizontal },
  { id: 'appearance', label: '外观与动效', labelEn: 'Appearance', icon: Palette },
  { id: 'chat', label: '对话与 @ 协作', labelEn: 'Chat & @Mention', icon: MessageSquare },
  { id: 'providers', label: 'AI 模型供应商', labelEn: 'AI Providers', icon: PlugZap },
  { id: 'sandbox', label: '沙盒与权限', labelEn: 'Sandbox & Guard', icon: ShieldCheck },
  { id: 'gantt', label: '工作树与甘特图', labelEn: 'Worktree & Gantt', icon: GanttChartSquare },
  { id: 'account', label: '账户与备份', labelEn: 'Account & Backup', icon: UserRound },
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
  onSaveProvider,
  onFetchProviderModels,
  account,
  onOpenAuth,
  onSignOut,
  onReplayIntro,
}) => {
  const { locale, t } = useI18n();
  const [category, setCategory] = useState<SettingsCategory>(initialCategory);
  const [query, setQuery] = useState('');
  const [modifiedOnly, setModifiedOnly] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  // Add custom API provider form
  const [addingProvider, setAddingProvider] = useState(false);
  const [newName, setNewName] = useState('');
  const [newApiBaseUrl, setNewApiBaseUrl] = useState('https://api.openai.com/v1');
  const [newApiKey, setNewApiKey] = useState('');
  const [showNewApiKey, setShowNewApiKey] = useState(false);
  const [newDefaultModel, setNewDefaultModel] = useState('');
  const [newFetchedModels, setNewFetchedModels] = useState<string[]>([]);
  const [newSelectedModels, setNewSelectedModels] = useState<string[]>([]);
  const [fetchingNewModels, setFetchingNewModels] = useState(false);
  const [fetchNewMsg, setFetchNewMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [newDesc, setNewDesc] = useState('');
  const [providerFormError, setProviderFormError] = useState('');

  // Per-provider API drawer & fetch state
  const [expandedApiProviderId, setExpandedApiProviderId] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [pending, setPending] = useState('');
  const [feedback, setFeedback] = useState<{ id: string; error?: boolean; text: string } | null>(null);

  useEffect(() => {
    setApiKey('');
    setShowKey(false);
    setNewApiKey('');
    setShowNewApiKey(false);
    setExpandedApiProviderId(null);
    setFeedback(null);
    if (isOpen) {
      setCategory(initialCategory);
      setQuery('');
      setShowJson(false);
      setAddingProvider(false);
      setProviderFormError('');
      setFetchNewMsg(null);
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
        const hay = `${item.section}.${item.key} ${item.title} ${item.titleEn} ${item.description} ${item.descriptionEn}`.toLowerCase();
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
      `${p.name} ${p.modelKey} ${p.defaultModel} ${p.endpoint} ${p.apiBaseUrl} ${p.description}`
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
            apiBaseUrl: p.apiBaseUrl,
            hasApiKey: Boolean(p.hasApiKey),
            defaultModel: p.defaultModel,
            availableModels: p.availableModels,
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

  const handleFetchNewProviderModels = async () => {
    setFetchingNewModels(true);
    setFetchNewMsg(null);
    setProviderFormError('');
    try {
      const models = await onFetchProviderModels({ apiBaseUrl: newApiBaseUrl.trim(), modelKey: 'custom' }, newApiKey);
      setNewFetchedModels(models);
      setNewSelectedModels(models.slice(0, 6));
      if (!models.includes(newDefaultModel.trim())) setNewDefaultModel(models[0]);
      setFetchNewMsg({ type: 'ok', text: t('已获取可用模型', 'Models received') + ' · ' + models.length });
    } catch (error) {
      setFetchNewMsg({ type: 'err', text: (error as Error).message });
    } finally {
      setFetchingNewModels(false);
    }
  };

  const providerAction = async (prov: AiProviderConfig, action: 'fetch' | 'save' | 'remove' | 'connect' | 'disconnect') => {
    if (pending || fetchingNewModels) return;
    const { id } = prov;
    const key = expandedApiProviderId === id ? apiKey : '';
    setPending(action + ':' + id);
    setFeedback(null);
    try {
      if (action === 'fetch') {
        const models = await onFetchProviderModels(prov, key);
        onUpdateProvider(id, {
          availableModels: models,
          defaultModel: models.includes(prov.defaultModel) ? prov.defaultModel : models[0],
          lastFetchedAt: new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
        });
        setFeedback({ id, text: t('已获取模型，请确认默认模型后保存', 'Models loaded. Choose the default and save.') });
        return;
      }
      if (action === 'remove') await onRemoveProvider(id);
      else if (action === 'save') await onSaveProvider(id, key);
      else await onToggleProvider(id, action === 'connect', key);
      if (expandedApiProviderId === id) {
        setApiKey('');
        setShowKey(false);
      }
      setFeedback({ id, text: t('已保存供应商设置', 'Provider settings saved') });
    } catch (error) {
      setFeedback({ id, error: true, text: (error as Error).message });
    } finally {
      setPending('');
    }
  };

  const handleCreateCustomProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pending || fetchingNewModels) return;
    const name = newName.trim();
    const apiBaseUrl = newApiBaseUrl.trim();
    const manualModels = newDefaultModel.split(',').map(s => s.trim()).filter(Boolean);
    const availableModels = Array.from(new Set([...manualModels, ...newSelectedModels]));
    if (!name || !apiBaseUrl || !availableModels.length) {
      setProviderFormError(t('请填写供应商名称、API Base URL 和模型 ID', 'Enter a provider name, API base URL and model ID.'));
      return;
    }
    setPending('add');
    try {
      await onAddProvider({
        name,
        modelKey: 'custom',
        endpoint: apiBaseUrl,
        apiBaseUrl,
        defaultModel: availableModels[0],
        availableModels,
        maxConcurrency: 4,
        lastFetchedAt: newFetchedModels.length
          ? new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
          : undefined,
        description: newDesc.trim() || t('自定义模型供应商', 'Custom model provider'),
      }, newApiKey);
      setNewName('');
      setNewApiBaseUrl('https://api.openai.com/v1');
      setNewApiKey('');
      setShowNewApiKey(false);
      setNewDefaultModel('');
      setNewFetchedModels([]);
      setNewSelectedModels([]);
      setFetchNewMsg(null);
      setNewDesc('');
      setProviderFormError('');
      setAddingProvider(false);
      setQuery('');
      setCategory('providers');
    } catch (error) {
      setProviderFormError((error as Error).message);
    } finally {
      setPending('');
    }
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
            {checked ? t('已启用', 'Enabled') : t('已关闭', 'Disabled')}
          </span>
        </label>
      );
    }

    if (item.control.type === 'select') {
      return (
        <MorphSelect
          ariaLabel={locale === 'en-US' ? item.titleEn : item.title}
          size="sm"
          variant="surface"
          align="right"
          menuMinWidth={230}
          className="min-w-[210px]"
          value={String(value)}
          onChange={(nextVal) =>
            onUpdateSettings(
              item.key,
              (item.key === 'defaultPermission'
                ? (nextVal as WorkspacePermission)
                : nextVal) as WorkspaceSettings[typeof item.key]
            )
          }
          options={item.control.options.map((opt) => ({
            value: opt.value,
            label: locale === 'en-US' ? opt.labelEn : opt.label,
          }))}
        />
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
            <span className="text-xs text-[var(--text-muted)]">
              {locale === 'en-US' ? (item.control.unitEn ?? item.control.unit) : item.control.unit}
            </span>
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
              {t('设置', 'Settings')}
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
              placeholder={t(
                '搜索设置、键名或模型供应商（如：字体、甘特图、DeepSeek）',
                'Search settings, keys, or AI providers (e.g. font, language, DeepSeek)'
              )}
              aria-label={t('搜索设置', 'Search settings')}
              className="w-full h-8 pl-8 pr-7 rounded-md text-xs bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t('清空搜索', 'Clear search')}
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
              {t('已修改', 'Modified')}
              {modifiedKeys.size > 0 ? ` (${modifiedKeys.size})` : ''}
            </button>

            <button
              type="button"
              onClick={() => setShowJson((v) => !v)}
              title={t('切换 settings.json 视图', 'Toggle settings.json view')}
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
                    <span>{locale === 'en-US' ? cat.labelEn : cat.label}</span>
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
                        <span className="ml-2 font-sans text-[var(--text-secondary)]">
                          {t('主题颜色', 'Color Theme')}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-muted)] mt-1">
                        {t(
                          '切换 AI Council 工作区的浅色 (Offloop Light) 与深色 (Krellix Dark) 主题。',
                          'Switch between Offloop Light and Krellix Dark workspace themes.'
                        )}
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
                          <span>{t('浅色', 'Light')}</span>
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
                          <span>{t('深色', 'Dark')}</span>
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
                          <span>{t('重播开场动画', 'Replay Intro')}</span>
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
                          {t('AI 模型供应商', 'AI Model Providers')}
                        </h3>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                          {t(
                            `${connectedCount} / ${providers.length} 已接入工作区 · 点击或向右拖拽插头完成连接`,
                            `${connectedCount} / ${providers.length} connected · Click or drag plug right to connect`
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAddingProvider((v) => !v);
                          setProviderFormError('');
                          setNewApiKey('');
                          setShowNewApiKey(false);
                        }}
                        className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t('添加自定义供应商', 'Add Custom Provider')}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)]">
                      <Server className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F] shrink-0" />
                      <div className="space-y-1">
                        <p>{t('接入后按角色的模型 ID 匹配供应商。角色名称匹配预置供应商时可使用其默认模型，其他角色请在编辑角色时填写对应模型 ID。接入不会更改角色权限。', 'Connected providers match a role’s model ID. Roles named for a preset can use its default model. For other roles, edit the model ID. Permissions stay unchanged.')}</p>
                        <p>{t('请使用 HTTPS 或本机 HTTP。密钥由 Windows 加密保存。变更地址后请重新填写密钥。', 'Use HTTPS or local HTTP. Windows encrypts saved keys. Re-enter the key after changing the address.')}</p>
                      </div>
                    </div>

                    {addingProvider && (
                      <form
                        onSubmit={handleCreateCustomProvider}
                        className="p-4 rounded-xl bg-[var(--surface-panel)] border border-[var(--border-hairline)] space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            接入自定义 API 模型提供商
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            兼容 OpenAI / OneAPI / OpenRouter / Ollama
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="space-y-1 text-xs">
                            <span className="text-[var(--text-secondary)]">供应商名称</span>
                            <input
                              type="text"
                              value={newName}
                              onChange={(e) => setNewName(e.target.value)}
                              placeholder="例如：OpenRouter / 私有中转 / Ollama"
                              className="w-full h-8 px-2.5 rounded-md bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                            />
                          </label>

                          <label className="space-y-1 text-xs">
                            <span className="text-[var(--text-secondary)]">API Base URL</span>
                            <input
                              type="text"
                              value={newApiBaseUrl}
                              disabled={fetchingNewModels || !!pending}
                              onChange={(e) => {
                                setNewApiBaseUrl(e.target.value);
                                setNewApiKey('');
                                setNewFetchedModels([]);
                                setNewSelectedModels([]);
                                setFetchNewMsg(null);
                              }}
                              placeholder="https://api.openai.com/v1"
                              className="w-full h-8 px-2.5 rounded-md font-mono bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                            />
                          </label>

                          <div className="space-y-1 text-xs">
                            <span className="text-[var(--text-secondary)]">API Key（本地直连可选）</span>
                            <div className="relative">
                              <input
                                type={showNewApiKey ? 'text' : 'password'}
                                aria-label="API Key"
                                autoComplete="new-password"
                                spellCheck={false}
                                value={newApiKey}
                                onChange={(e) => setNewApiKey(e.target.value)}
                                placeholder="sk-...（Ollama 等本地服务可留空）"
                                className="w-full h-8 pl-2.5 pr-8 rounded-md font-mono bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                              />
                              <button
                                type="button"
                                onClick={() => setShowNewApiKey((s) => !s)}
                                aria-label={showNewApiKey ? '隐藏 API Key' : '显示 API Key'}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                {showNewApiKey ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1 text-xs">
                            <span className="text-[var(--text-secondary)]">通过 API 拉取模型列表</span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={fetchingNewModels || !!pending || !newApiBaseUrl.trim()}
                                onClick={handleFetchNewProviderModels}
                                className="press-scale inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50 cursor-pointer w-full"
                              >
                                <RefreshCw
                                  className={`w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F] ${
                                    fetchingNewModels ? 'animate-spin' : ''
                                  }`}
                                />
                                <span>{fetchingNewModels ? t('拉取中…', 'Fetching…') : t('获取可用模型', 'Fetch models')}</span>
                              </button>
                            </div>
                          </div>
                        </div>

                        {fetchNewMsg && (
                          <div
                            className={`flex items-start gap-2 px-2.5 py-2 rounded-md text-[11px] ${
                              fetchNewMsg.type === 'ok'
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-[#3ce085]'
                                : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {fetchNewMsg.type === 'ok' && (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            )}
                            <span>{fetchNewMsg.text}</span>
                          </div>
                        )}

                        {newFetchedModels.length > 0 && (
                          <div className="p-2.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] space-y-2">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-medium text-[var(--text-secondary)]">
                                勾选需要导入的模型（已选 {newSelectedModels.length}/{newFetchedModels.length}）
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setNewSelectedModels((prev) =>
                                    prev.length === newFetchedModels.length ? [] : [...newFetchedModels]
                                  )
                                }
                                className="text-teal-700 dark:text-[#00C29F] hover:underline cursor-pointer"
                              >
                                {newSelectedModels.length === newFetchedModels.length ? '清空' : '全选'}
                              </button>
                            </div>
                            <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1.5">
                              {newFetchedModels.map((modelId) => {
                                const picked = newSelectedModels.includes(modelId);
                                return (
                                  <button
                                    key={modelId}
                                    type="button"
                                    onClick={() => {
                                      setNewSelectedModels((prev) =>
                                        prev.includes(modelId)
                                          ? prev.filter((m) => m !== modelId)
                                          : [...prev, modelId]
                                      );
                                      if (!newDefaultModel.trim()) setNewDefaultModel(modelId);
                                    }}
                                    className={`px-2 py-1 rounded-md text-[11px] font-mono border cursor-pointer transition-colors ${
                                      picked
                                        ? 'bg-teal-500/15 border-teal-500/45 text-teal-700 dark:text-[#00C29F]'
                                        : 'bg-[var(--surface-panel)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {picked ? '✓ ' : ''}
                                    {modelId}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="sm:col-span-2 space-y-1 text-xs">
                            <span className="text-[var(--text-secondary)]">默认模型（支持手动输入或逗号分隔多模型）</span>
                            <input
                              type="text"
                              value={newDefaultModel}
                              onChange={(e) => setNewDefaultModel(e.target.value)}
                              placeholder="例如：gpt-4.1, o3-mini"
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
                            onClick={() => {
                              setNewApiKey('');
                              setShowNewApiKey(false);
                              setAddingProvider(false);
                            }}
                            className="px-3 py-1.5 rounded-md text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            取消
                          </button>
                          <button
                            type="submit"
                            disabled={!!pending || fetchingNewModels}
                            className="press-scale px-3 py-1.5 rounded-md text-xs font-medium bg-zinc-900 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E] cursor-pointer"
                          >
                            {t('保存并接入工作区', 'Save and connect')}
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Provider Rows */}
                    <div className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)]">
                      {filteredProviders.map((prov) => {
                        const isApiExpanded = expandedApiProviderId === prov.id;
                        const isFetching = pending === 'fetch:' + prov.id;
                        const busy = !!pending || fetchingNewModels;
                        const status = feedback?.id === prov.id ? feedback : null;

                        return (
                          <div key={prov.id} className="p-4 space-y-3">
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                              <div className="min-w-0 flex-1 space-y-2">
                                <div className="flex items-center gap-2.5">
                                  <div
                                    className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 text-white ${getProviderMeshClass(
                                      prov.modelKey
                                    )}`}
                                  >
                                    <ModelBadgeIcon
                                      modelKey={prov.modelKey}
                                      className="w-4 h-4 drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]"
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                                        {prov.name}
                                      </span>
                                      <span className="text-[11px] font-mono text-[var(--text-muted)]">
                                        {prov.apiBaseUrl || prov.endpoint}
                                      </span>
                                      {prov.lastFetchedAt && (
                                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/12 text-emerald-700 dark:text-[#3ce085]">
                                          {prov.availableModels.length} models · {prov.lastFetchedAt}
                                        </span>
                                      )}
                                      {prov.isCustom && (
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() => providerAction(prov, 'remove')}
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
                                  <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                                    <span>{t('模型', 'Model')}</span>
                                    <MorphSelect
                                      ariaLabel={`${prov.name} model`}
                                      size="xs"
                                      variant="card"
                                      menuMinWidth={220}
                                      className="max-w-[210px]"
                                      disabled={busy}
                                      value={prov.defaultModel}
                                      onChange={(nextModel) =>
                                        onUpdateProvider(prov.id, { defaultModel: nextModel })
                                      }
                                      options={Array.from(new Set([prov.defaultModel, ...prov.availableModels])).filter(Boolean).map((m) => ({
                                        value: m,
                                        label: m,
                                      }))}
                                    />
                                  </div>

                                  <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                                    <span>{t('并发上限', 'Concurrency')}</span>
                                    <input
                                      type="number"
                                      min={1}
                                      max={16}
                                      disabled={busy}
                                      value={prov.maxConcurrency}
                                      onChange={(e) => {
                                        const n = Math.max(
                                          1,
                                          Math.min(16, Number(e.target.value) || 1)
                                        );
                                        onUpdateProvider(prov.id, { maxConcurrency: n });
                                      }}
                                      className="h-7 w-14 px-2 rounded text-xs font-mono tabular-nums bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                                    />
                                  </label>

                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setApiKey('');
                                      setShowKey(false);
                                      setExpandedApiProviderId(isApiExpanded ? null : prov.id);
                                    }}
                                    className="inline-flex items-center gap-1 h-7 px-2 rounded text-[11px] font-medium text-teal-700 dark:text-[#00C29F] hover:bg-[var(--surface-card)] border border-transparent hover:border-[var(--border-hairline)] cursor-pointer transition-colors"
                                  >
                                    <Link2 className="w-3 h-3" />
                                    <span>{t('API / 拉取模型', 'API / Fetch Models')}</span>
                                    {isApiExpanded ? (
                                      <ChevronUp className="w-3 h-3" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3" />
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => providerAction(prov, 'save')}
                                    className="px-2 h-7 rounded text-[11px] font-medium bg-[var(--surface-card)] border border-[var(--border-hairline)] cursor-pointer disabled:opacity-50"
                                  >
                                    {t('保存供应商', 'Save provider')}
                                  </button>
                                </div>
                              </div>

                              <div className="shrink-0 flex items-center justify-end">
                                <PlugConnectButton
                                  key={status?.error ? 'failed' : 'ready'}
                                  compact
                                  disabled={busy}
                                  connected={prov.connected}
                                  onChange={(next) => providerAction(prov, next ? 'connect' : 'disconnect')}
                                  offLabel={t('接入', 'Connect')}
                                  onLabel={t('已接入', 'Connected')}
                                  ariaLabel={`Toggle ${prov.name}`}
                                />
                              </div>
                            </div>

                            {isApiExpanded && (
                              <div className="sm:ml-10 p-3 rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] space-y-2.5">
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                                  <label className="sm:col-span-5 space-y-1 text-[11px]">
                                    <span className="text-[var(--text-secondary)]">API Base URL</span>
                                    <input
                                      type="text"
                                      value={prov.apiBaseUrl ?? ''}
                                      disabled={busy}
                                      onChange={(e) => {
                                        setApiKey('');
                                        setFeedback(null);
                                        onUpdateProvider(prov.id, { apiBaseUrl: e.target.value,
                                          ...(prov.isCustom ? { endpoint: e.target.value } : {}) });
                                      }}
                                      placeholder="https://api.openai.com/v1"
                                      className="w-full h-8 px-2.5 rounded-md font-mono text-xs bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                                    />
                                  </label>

                                  <div className="sm:col-span-4 space-y-1 text-[11px]">
                                    <span className="text-[var(--text-secondary)]">
                                      {prov.hasApiKey ? t('API Key（已加密保存）', 'API Key (saved)') : 'API Key'}
                                    </span>
                                    <div className="relative">
                                      <input
                                        type={showKey ? 'text' : 'password'}
                                        aria-label={prov.name + ' API Key'}
                                        autoComplete="new-password"
                                        spellCheck={false}
                                        disabled={busy}
                                        value={apiKey}
                                        onChange={(e) => setApiKey(e.target.value)}
                                        placeholder={prov.hasApiKey ? t('留空保留密钥', 'Blank keeps saved key') : t('按需填写密钥', 'Key if required')}
                                        className="w-full h-8 pl-2.5 pr-8 rounded-md font-mono text-xs bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => setShowKey(!showKey)}
                                        aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                                      >
                                        {showKey ? (
                                          <EyeOff className="w-3.5 h-3.5" />
                                        ) : (
                                          <Eye className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                    </div>
                                  </div>

                                  <div className="sm:col-span-3">
                                    <button
                                      type="button"
                                      disabled={busy || !(prov.apiBaseUrl ?? '').trim()}
                                      onClick={() => providerAction(prov, 'fetch')}
                                      className="press-scale w-full h-8 px-2.5 rounded-md inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                    >
                                      <RefreshCw
                                        className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`}
                                      />
                                      <span>{isFetching ? t('拉取中…', 'Fetching…') : t('获取可用模型', 'Fetch models')}</span>
                                    </button>
                                  </div>
                                </div>

                                <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                                  <span>{t('默认模型 ID', 'Default model ID')}</span>
                                  <input
                                    type="text"
                                    disabled={busy}
                                    value={prov.defaultModel}
                                    onChange={e => onUpdateProvider(prov.id, { defaultModel: e.target.value })}
                                    className="flex-1 min-w-0 h-8 px-2.5 rounded-md font-mono text-xs bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                                  />
                                </label>
                              </div>
                            )}
                            {status && (
                              <div
                                role={status.error ? 'alert' : 'status'}
                                className={status.error ? 'text-xs text-rose-600 dark:text-rose-400' : 'text-xs text-emerald-700 dark:text-[#3ce085]'}
                              >
                                {status.text}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Account & Backup Section */}
                {showAccountSection && (
                  <div className="space-y-6">
                    <div className="p-4 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar account={account} size="lg" rounded="squircle" showStatusDot />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                            {account ? account.name : t('未登录 · 默认工作区', 'Guest · Default Workspace')}
                          </div>
                          <div className="text-xs text-[var(--text-muted)] truncate">
                            {account
                              ? `${account.email} · ${account.handle} · ${account.role}`
                              : t('登录后将在工作区左下角显示你的账户身份', 'Sign in to display your workspace identity')}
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
                            <span>{t('退出登录', 'Sign Out')}</span>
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
                              <span>{t('登录', 'Sign In')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenAuth('register');
                              }}
                              className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-zinc-900 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E] cursor-pointer"
                            >
                              <span>{t('注册账户', 'Create Account')}</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="space-y-3">
                      <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                        {t('配置导出与重置', 'Export & Reset')}
                      </h4>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={handleExportJson}
                          className="press-scale inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{t('导出 settings.json', 'Export settings.json')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={onResetSettings}
                          className="press-scale inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-rose-600 dark:text-rose-400 hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{t('恢复全部默认设置', 'Reset All Settings')}</span>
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
                                  {locale === 'en-US' ? item.titleEn : item.title}
                                </span>
                                {isModified && (
                                  <span className="text-[11px] font-medium text-teal-700 dark:text-[#00C29F]">
                                    · {t('已修改', 'Modified')}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
                                {locale === 'en-US' ? item.descriptionEn : item.description}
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
                                title={t('重置为默认值', 'Reset to default')}
                                className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>{t('重置', 'Reset')}</span>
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
