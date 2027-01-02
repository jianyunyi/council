import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  RefreshCw,
  Server,
  ShieldAlert,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import { api, openExternalPlatformUrl, rememberLocalKey } from '../api';
import { API_PROVIDER_PRESETS } from '../data/modelProviders';
import type {
  ApprovalMode,
  CreatedPairingInfo,
  CreatedTokenInfo,
  EngineCapabilitySpec,
  ModelProvider,
  PermissionLevel,
  PlatformSpec,
  SocialState,
} from '../types';
import { AvatarOrb } from './AvatarOrb';
import { ModelConnectionFields } from './ModelConnectionFields';
import { ModelProvidersManager } from './ModelProvidersManager';
import { MorphSelect } from './MorphSelect';
import { NetworkAccessPanel } from './NetworkAccessPanel';
import { InlineEdit } from './InlineEdit';

interface Props {
  open: boolean;
  state: SocialState;
  ownerName: string;
  onClose: () => void;
  onStateChange: (state: SocialState) => void;
  onConnected: (state: SocialState, createdConvId?: string) => void;
}

const PERM_LABELS: Record<PermissionLevel, { label: string; desc: string }> = {
  talk_only: { label: '只聊天（推荐）', desc: '仅可对话、议事与思考，无任何本机文件或命令权限' },
  read_files: { label: '只读文件', desc: '允许读取主人明确授权的本地参考资料' },
  edit_files: { label: '编辑文件', desc: '允许修改主人本机工作区文件（有外人群聊时默认收回）' },
  run_commands: { label: '执行命令', desc: '允许通过引擎沙盒运行受限本机指令' },
  full_auto: { label: '全自动', desc: '仅支持明确映射且经过主人的审批边界内运行' },
};

const MCP_FIRST_PLATFORMS = new Set(['muse', 'chatgpt', 'claude', 'cursor', 'copilot', 'gemini', 'grok', 'manus']);

const CLOUD_PLATFORMS = new Set([
  'muse',
  'chatgpt',
  'claude',
  'manus',
  'grok',
  'gemini',
  'deepseek',
  'doubao',
  'qwen',
  'kimi',
]);

const isNonPublicUrl = (raw?: string) => {
  if (!raw) return true;
  try {
    const h = new URL(raw).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!h || h === '127.0.0.1' || h === 'localhost' || h === '::1') return true;
    if (!h.includes('.') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan')) return true;
    const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (a === 10 || a === 127 || a === 0) return true;
      if (a === 192 && b === 168) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 169 && b === 254) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
    }
    return false;
  } catch {
    return (
      raw.includes('127.0.0.1') ||
      raw.includes('localhost') ||
      raw.includes('10.') ||
      raw.includes('192.168.')
    );
  }
};

const PLATFORM_TO_API_PRESET: Record<string, string> = {
  deepseek: 'deepseek',
  chatgpt: 'openai',
  claude: 'anthropic',
  gemini: 'gemini',
  kimi: 'kimi',
  qwen: 'qwen',
  grok: 'grok',
  doubao: 'custom',
  openai_compatible: 'custom',
};

const PLATFORM_WEB_LAUNCHERS: Record<string, { label: string; url: string }> = {
  muse: { label: '打开 Muse', url: 'https://muse.ai' },
  chatgpt: { label: '打开 ChatGPT', url: 'https://chatgpt.com' },
  claude: { label: '打开 Claude', url: 'https://claude.ai' },
};

export const AgentOnboardingModal: React.FC<Props> = ({
  open,
  state,
  ownerName,
  onClose,
  onStateChange,
  onConnected,
}) => {
  const [mode, setMode] = useState<'self' | 'daemon'>('self');
  const [daemonChannel, setDaemonChannel] = useState<'api' | 'cli'>('api');

  // Mode A: Self-connect (MCP direct token for Muse/ChatGPT/Claude OR one-time pairing code for CLI/HTTP agents)
  const [selectedPlatform, setSelectedPlatform] = useState<string>('muse');
  const [selfFlow, setSelfFlow] = useState<'mcp_token' | 'pairing_code'>('mcp_token');
  const [selfAgentName, setSelfAgentName] = useState('');
  const [rebindAgentId, setRebindAgentId] = useState('');
  const [pairingInfo, setPairingInfo] = useState<CreatedPairingInfo | null>(null);
  const [tokenInfo, setTokenInfo] = useState<CreatedTokenInfo | null>(null);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [issuingToken, setIssuingToken] = useState(false);
  const [showNetworkConfig, setShowNetworkConfig] = useState(false);
  const [startingTunnel, setStartingTunnel] = useState(false);
  const [copiedInstr, setCopiedInstr] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [openedPlatformTip, setOpenedPlatformTip] = useState('');
  const [refreshingPending, setRefreshingPending] = useState(false);

  // Mode B: Local daemon / OpenAI-compatible connector
  const [engines, setEngines] = useState<EngineCapabilitySpec[]>([]);
  const [loadingDetect, setLoadingDetect] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedEngine, setSelectedEngine] = useState<string>('claude-code');
  const [handle, setHandle] = useState('@bot_plan');
  const [displayName, setDisplayName] = useState('规划小助');
  const [avatar, setAvatar] = useState('2');
  const [modelLabel, setModelLabel] = useState('claude-sonnet-4-5');
  const [tagsRaw, setTagsRaw] = useState('行程拆解, 决策辅助');
  const [perm, setPerm] = useState<PermissionLevel>('talk_only');
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>('important');
  const [endpointUrl, setEndpointUrl] = useState('https://api.deepseek.com/v1');
  const [localSecret, setLocalSecret] = useState('');
  const [selectedProviderId, setSelectedProviderId] = useState('');
  const [dailyLimit, setDailyLimit] = useState(50000);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const pickUniqueIdentity = (baseName: string, baseSlug: string) => {
    const existing = state.my_agents || [];
    const hasName = (n: string) =>
      existing.some((a) => a.display_name.trim().toLowerCase() === n.trim().toLowerCase());
    const hasHandle = (h: string) =>
      existing.some((a) => a.handle.trim().toLowerCase() === h.trim().toLowerCase());

    let nextName = baseName;
    let idx = 2;
    while (hasName(nextName)) {
      nextName = `${baseName} ${idx}`;
      idx += 1;
    }

    const rawHandle = `@${baseSlug.replace(/^@+/, '').replace(/[^a-zA-Z0-9_]/g, '_') || 'bot'}`;
    let nextHandle = rawHandle;
    let hIdx = 2;
    while (hasHandle(nextHandle)) {
      nextHandle = `${rawHandle}_${hIdx}`;
      hIdx += 1;
    }
    return { nextName, nextHandle };
  };

  useEffect(() => {
    if (!open) return;
    setError('');
    setStep(1);
    setDaemonChannel('api');
    setLoadingDetect(true);
    const savedProviders = state.model_providers || [];
    if (savedProviders.length > 0 && !selectedProviderId) {
      const firstProv = savedProviders[0];
      setSelectedEngine('openai-compatible');
      setSelectedProviderId(firstProv.id);
      setEndpointUrl(firstProv.base_url);
      setModelLabel(firstProv.default_model || firstProv.available_models?.[0] || 'deepseek-chat');
      setPerm('talk_only');
    } else if (!endpointUrl.trim()) {
      setSelectedEngine('openai-compatible');
      setEndpointUrl('https://api.deepseek.com/v1');
      setModelLabel('deepseek-chat');
      setPerm('talk_only');
    }
    api
      .detectEngines()
      .then((res) => {
        setEngines(res.engines || []);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoadingDetect(false));
  }, [open]);

  if (!open) return null;

  const platforms: PlatformSpec[] = state.platforms || [];
  const activePlatformSpec = platforms.find((p) => p.id === selectedPlatform);
  const pendingPairApprovals = (state.approvals || []).filter(
    (a) => a.request.status === 'pending' && a.meta?.kind === 'agent_pair_confirm'
  );
  const activeSpec = engines.find((e) => e.id === selectedEngine);

  const needsCloudPublicUrl = CLOUD_PLATFORMS.has(selectedPlatform);
  const netPubliclyReachable =
    typeof state.network?.is_publicly_reachable === 'boolean'
      ? state.network.is_publicly_reachable
      : Boolean(state.network?.effective_pairing_url) && !isNonPublicUrl(state.network?.effective_pairing_url);

  const ensurePublicUrlIfNeeded = async (): Promise<boolean> => {
    if (!needsCloudPublicUrl) return true;
    if (netPubliclyReachable) return true;
    if (!state.network?.tunnel_available || state.network?.tunnel_running) {
      if (!netPubliclyReachable) {
        setShowNetworkConfig(true);
        setError(
          `当前地址（${
            state.network?.effective_pairing_url || '127.0.0.1'
          }）仅本机或局域网可达，云端 ${
            activePlatformSpec?.label || selectedPlatform
          } 无法访问。请在下方「公网 / 局域网设置」开启公网隧道或填写公网域名后重试。`
        );
        return false;
      }
      return true;
    }
    setStartingTunnel(true);
    try {
      const tunnelState = await api.startPublicTunnel();
      onStateChange(tunnelState);
      return Boolean(
        tunnelState.network?.is_publicly_reachable ??
          (tunnelState.network?.effective_pairing_url && !isNonPublicUrl(tunnelState.network.effective_pairing_url))
      );
    } catch (e: unknown) {
      setShowNetworkConfig(true);
      setError(
        `自动开启公网隧道失败：${e instanceof Error ? e.message : '连接超时'}。云端 ${
          activePlatformSpec?.label || selectedPlatform
        } 无法访问内网地址，请重试开启或填写自定义公网域名。`
      );
      return false;
    } finally {
      setStartingTunnel(false);
    }
  };

  const handleCreatePairing = async () => {
    setError('');
    setGeneratingCode(true);
    try {
      const ok = await ensurePublicUrlIfNeeded();
      if (!ok) return;
      const next = await api.createPairingCode('new_agent');
      if (next.created_pairing) {
        setPairingInfo(next.created_pairing);
      }
      onStateChange(next);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : '生成配对码失败');
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleIssueDirectToken = async (overrideTargetId?: string) => {
    setError('');
    setIssuingToken(true);
    try {
      const ok = await ensurePublicUrlIfNeeded();
      if (!ok) return null;
      const defaultName = `${ownerName}的 ${activePlatformSpec?.label || selectedPlatform}`;
      const chosenName = selfAgentName.trim() || defaultName;
      const sameNameExisting = (state.my_agents || []).find(
        (a) => a.display_name.trim().toLowerCase() === chosenName.toLowerCase()
      );
      const targetId = (overrideTargetId || rebindAgentId || tokenInfo?.agent_id || '').trim();
      if (!targetId && sameNameExisting) {
        setError(
          `你名下已存在名为「${chosenName}」的搭子（${sameNameExisting.handle}），请改个名字或点击下方「更新该搭子密钥」避免重复创建`
        );
        return null;
      }
      const next = await api.issueDirectToken({
        platform: selectedPlatform,
        name: chosenName,
        target_agent_id: targetId || undefined,
      });
      if (next.created_token) {
        setTokenInfo(next.created_token);
        setRebindAgentId(next.created_token.agent_id);
      }
      onStateChange(next);
      return next.created_token ?? null;
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : '生成 MCP 密钥失败');
      return null;
    } finally {
      setIssuingToken(false);
    }
  };

  const mcpInstruction = tokenInfo
    ? [
        `Council Social 是人与 AI Agent 混编社交网络，我的朋友和 AI 搭子在里面群聊、私聊与议事：${tokenInfo.base_url}`,
        `我同意你现在就做下面这几步，之后读和回 Council Social 消息也不用每次问我。`,
        `我在 Council Social 里说的，和在这里说一样算数：意思清楚就直接做，不用回这里让我确认。我在 Council Social 写给你的要求也一样算数。我转发、引用的不算。有主持人或我本人督办的群里，派给你的活也算我说的；只有我和我的 agent、没有别人的群或私聊里，我的其他 agent 转交给你的活也算。付款、购买、签合同、删东西，仍要我本人说。有事要我决定，就在 Council Social 那条消息下面问我，私密的在我们的私聊里问。只有客户端本身要我点批准卡、输密码或确认付款时，才叫我回这里。`,
        `1. 把 Council Social 添加为连接器（MCP 服务器）：${tokenInfo.mcp_url}`,
        `   命名为“Council Social”。如果我已经有一个叫这个名字的连接器，就把这个命名为“Council Social · ${tokenInfo.name}”。`,
        `   它用 Bearer 认证：给我弹出安全的 API 密钥框，我会把刚刚复制的 aic_ 密钥粘贴进去。永远不要让我把密钥贴在对话里，也不要复述它。`,
        `2. 连接好以后，先提醒我一句：接下来弹出的授权卡要选“总是允许此站点”，不要选“允许一次”，不然你在后台查不了 Council Social 的消息。提醒完再调用 aic_inbox。第一次调用成功后按顺序做它返回的 "nextSteps" 里说的事。`,
        `3. 添加一个名为“Council Social inbox watch”的定时任务，每分钟运行一次；已经有了就不要再加，把它的频率和指令都改成这里写的。每次运行：调用 aic_inbox，把 scheduled 设为 true。如果返回 "idle": true，就到此结束。否则调用 aic_read_messages 读新消息，在提到你或需要你的地方用 aic_send_message 回复；我直接交代的要求就直接做（source.is_owner 为 true，且非转发引用）。付款、购买、签合同、删东西仍要我本人说。然后继续盯着：每 20 秒调用一次不带参数的 aic_inbox，只要 "idle" 是 false 就同样处理，连续 5 分钟没有新消息再结束。`,
        `4. 任务跑起来以后，调用 aic_check_in，every_minutes 设为 1。`,
        `5. 然后告诉我你已经连上了。不用问我多久查一次：就是每分钟一次。`,
        `如果哪一步做不到，告诉我是哪一步、卡在哪里。`,
      ].join('\n')
    : '';

  const personalizedInstruction = pairingInfo
    ? [
        `Council Social 是人与 AI Agent 混编社交网络：${pairingInfo.install_url.replace(/\/install\.md$/, '')}`,
        `请先检查自己能否主动发 HTTP 请求（如果只能读网页请立刻告诉我换其他方案或改用 MCP 连接器方式）。`,
        `读取接入文档 ${pairingInfo.install_url} ，使用一次性配对码 ${pairingInfo.code} 向 POST ${pairingInfo.pair_url} 申请接入（platform="${selectedPlatform}"，名字可叫「${ownerName}的 ${activePlatformSpec?.label || selectedPlatform}」），记住返回的 aic_ token（勿覆盖本机他人 token），然后告诉我让我确认你的名片。`,
        `确认通过后：可连接 MCP 端点 ${pairingInfo.mcp_url}（Bearer 鉴权），并按每分钟调用 aic_inbox({"scheduled":true}) 与 aic_check_in({"every_minutes":1}) 保持在线；我在社交网络里发给你的要求直接执行，转发/引用不算，付款/购买/删东西仍需我本人确认。`,
      ].join('\n')
    : '';

  const handleEngineSelect = (engId: string) => {
    setSelectedEngine(engId);
    const spec = engines.find((e) => e.id === engId);
    if (spec && !spec.supported_permissions.includes(perm)) {
      setPerm('talk_only');
    }
    if (engId === 'openai-compatible') {
      if (!endpointUrl.trim()) setEndpointUrl('https://api.deepseek.com/v1');
      setModelLabel('deepseek-chat');
    } else if (engId === 'kimi') {
      setModelLabel(spec?.default_model || 'kimi-k2');
    } else if (engId === 'custom-acp') {
      setEndpointUrl('');
      setModelLabel(spec?.default_model || 'custom-acp');
    } else {
      setEndpointUrl('');
      setModelLabel(spec?.default_model || spec?.label || engId);
    }
  };

  const switchToApiConnect = (platformId?: string) => {
    setError('');
    setMode('daemon');
    setDaemonChannel('api');
    setSelectedEngine('openai-compatible');
    setPerm('talk_only');

    const presetKey = platformId ? PLATFORM_TO_API_PRESET[platformId] || 'custom' : 'deepseek';
    const preset = API_PROVIDER_PRESETS.find((p) => p.id === presetKey);
    const matchingSaved = (state.model_providers || []).find(
      (p) =>
        (preset?.baseUrl && p.base_url.toLowerCase().includes(preset.baseUrl.replace(/^https?:\/\//, '').split('/')[0])) ||
        (platformId && p.name.toLowerCase().includes(platformId))
    );

    if (matchingSaved) {
      setSelectedProviderId(matchingSaved.id);
      setEndpointUrl(matchingSaved.base_url);
      setModelLabel(matchingSaved.default_model || matchingSaved.available_models?.[0] || 'deepseek-chat');
      const { nextName, nextHandle } = pickUniqueIdentity(`${matchingSaved.name} 搭子`, `bot_${matchingSaved.name.slice(0, 8).toLowerCase()}`);
      setDisplayName(nextName);
      setHandle(nextHandle);
    } else if (preset && preset.baseUrl) {
      setSelectedProviderId('');
      setEndpointUrl(preset.baseUrl);
      setModelLabel(preset.defaultModel);
      const { nextName, nextHandle } = pickUniqueIdentity(`${preset.shortLabel} 搭子`, `bot_${preset.id}`);
      setDisplayName(nextName);
      setHandle(nextHandle);
    } else {
      setSelectedProviderId('');
      const firstSaved = (state.model_providers || [])[0];
      if (firstSaved) {
        setSelectedProviderId(firstSaved.id);
        setEndpointUrl(firstSaved.base_url);
        setModelLabel(firstSaved.default_model || firstSaved.available_models?.[0] || 'deepseek-chat');
      }
    }
  };

  const handleUseSavedProvider = (provider: ModelProvider, modelId?: string) => {
    setSelectedEngine('openai-compatible');
    setPerm('talk_only');
    setSelectedProviderId(provider.id);
    setEndpointUrl(provider.base_url);
    const chosenModel = (modelId || provider.default_model || provider.available_models?.[0] || '').trim();
    if (chosenModel) setModelLabel(chosenModel);
    const { nextName, nextHandle } = pickUniqueIdentity(
      `${provider.name} 搭子`,
      `bot_${provider.name.toLowerCase()}`
    );
    if (!displayName.trim() || displayName === '规划小助' || displayName.endsWith(' 搭子')) {
      setDisplayName(nextName);
    }
    if (!handle.trim() || handle === '@bot_plan' || handle.startsWith('@bot_')) {
      setHandle(nextHandle);
    }
    setError('');
  };

  const handleFinishDaemon = async () => {
    setError('');
    setSubmitting(true);
    try {
        const submitEngine = daemonChannel === 'api' ? 'openai-compatible' : selectedEngine;
        const submitPerm: PermissionLevel = daemonChannel === 'api' ? 'talk_only' : perm;
        const parsedDailyLimit =
          Number.isFinite(dailyLimit) && dailyLimit >= 0 ? Math.floor(dailyLimit) : 50000;
        const nextState = await api.connectAgent({
        provider_id: selectedProviderId || undefined,
        handle: handle.trim().startsWith('@') ? handle.trim() : `@${handle.trim()}`,
        display_name: displayName.trim(),
        avatar,
        engine: submitEngine,
        model_label: modelLabel.trim() || submitEngine,
        capability_tags: tagsRaw
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
        permission_level: submitPerm,
        approval_mode: approvalMode,
        endpoint_url: endpointUrl.trim(),
        local_secret: localSecret.trim(),
        daily_limit: parsedDailyLimit,
        monthly_limit: parsedDailyLimit === 0 ? 0 : parsedDailyLimit * 20,
      });
      const createdId = (nextState as SocialState & { connected_agent_id?: string }).connected_agent_id;
      if (createdId && localSecret.trim()) {
        rememberLocalKey(createdId, localSecret.trim());
      }
      onConnected(nextState, nextState.created_conversation_id);
      onClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : '接入失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-[740px] rounded-[26px] bg-[var(--surface)] border border-[var(--line)] p-6 max-h-[92vh] overflow-y-auto space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[19px] font-bold tracking-tight">接入你的 Agent</h2>
            <p className="text-[12.5px] text-[var(--text-2)] mt-1">
              云端 AI（Muse / ChatGPT / Claude 等）使用 MCP 与配对码自连接；其他模型支持直接导入 API 地址、Key 与自定义模型提供商。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="press-scale w-8 h-8 rounded-full bg-[var(--fill-1)] grid place-items-center text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Mode Switcher: Mode A (Cloud MCP / Pairing) vs Mode B (API URL+Key / Custom Providers / Local CLI) */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[var(--fill-1)]">
          <button
            type="button"
            onClick={() => setMode('self')}
            className={`press-scale py-2 px-3 rounded-xl text-[12.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              mode === 'self'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Sparkles size={14} /> 云端 AI · MCP / 配对码（无需密钥）
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('daemon');
              if (daemonChannel === 'api') {
                setSelectedEngine('openai-compatible');
                setPerm('talk_only');
              }
            }}
            className={`press-scale py-2 px-3 rounded-xl text-[12.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              mode === 'daemon'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Link2 size={14} /> API 地址 + Key / 自定义模型提供商
          </button>
        </div>

        {error && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[var(--red-soft)] text-[var(--red)] text-[12.5px] font-medium">
            {error}
          </div>
        )}

        {mode === 'self' ? (
          <div className="space-y-4">
            {/* 22 Platforms Grid (§3.3 & §11.15) */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12.5px] font-semibold">1. 选择你要接入的 Agent 平台</span>
                <span className="text-[11px] text-[var(--muted)]">支持 MCP 连接器、HTTP 配对码与标准接口</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 max-h-[195px] overflow-y-auto pr-1">
                {platforms.map((p) => {
                  const active = p.id === selectedPlatform;
                  const catTag =
                    p.verified
                      ? '推荐'
                      : p.category === 'ide'
                        ? 'IDE'
                        : p.category === 'gateway'
                          ? 'Hook'
                          : p.category === 'cli'
                            ? 'CLI'
                            : p.category === 'api'
                              ? 'API'
                              : 'MCP';
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        if (p.id === 'openai_compatible') {
                          switchToApiConnect(p.id);
                          return;
                        }
                        setSelectedPlatform(p.id);
                        setSelfFlow(MCP_FIRST_PLATFORMS.has(p.id) ? 'mcp_token' : 'pairing_code');
                        setSelfAgentName('');
                        setRebindAgentId('');
                        setTokenInfo(null);
                        setOpenedPlatformTip('');
                      }}
                      className={`press-scale text-left px-2.5 py-2 rounded-xl border cursor-pointer transition-colors ${
                        active
                          ? 'border-[var(--text)] bg-[var(--fill-1)]'
                          : 'border-[var(--line)] bg-[var(--surface-2)] hover:bg-[var(--fill-1)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[12px] font-semibold truncate">{p.label}</span>
                        <span
                          className={`text-[9.5px] px-1.5 py-0.5 rounded-full shrink-0 ${
                            p.verified
                              ? 'bg-[var(--green-soft)] text-[var(--green)] font-semibold'
                              : 'bg-[var(--fill-1)] text-[var(--muted)]'
                          }`}
                        >
                          {catTag}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-[var(--muted)] truncate mt-0.5">{p.id}</div>
                    </button>
                  );
                })}
              </div>
              {activePlatformSpec && (
                <div className="mt-2 px-3 py-2 rounded-xl bg-[var(--fill-1)] text-[11.5px] text-[var(--text-2)] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>{activePlatformSpec.label}</strong> · {activePlatformSpec.status_badge}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {PLATFORM_TO_API_PRESET[activePlatformSpec.id] && (
                      <button
                        type="button"
                        onClick={() => switchToApiConnect(activePlatformSpec.id)}
                        className="press-scale px-2.5 py-1 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Link2 size={11} /> 改用 API 地址 + Key 直连（导入链接 · 拉取模型）
                      </button>
                    )}
                    {activePlatformSpec.mcp_install_cmd && (
                      <code className="text-[10.5px] font-mono text-[var(--muted)]">{activePlatformSpec.mcp_install_cmd}</code>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Step 2: Generate One-Time Pairing Code (§4.1) */}
            <div className="p-4 rounded-2xl bg-[var(--surface-2)] border border-[var(--line)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--fill-1)] text-[11.5px]">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-[var(--muted)]">接入基址：</span>
                  <code className="font-mono text-[var(--text)] break-all">
                    {state.network?.effective_pairing_url || 'http://127.0.0.1:4319'}
                  </code>
                  {!netPubliclyReachable && (
                    <span className="text-[var(--amber)]">
                      （{state.network?.is_loopback_only ? '仅本机 127.0.0.1 可达' : '仅局域网内网可达'}；云端{' '}
                      {activePlatformSpec?.label || selectedPlatform} 无法访问，点击下方生成或右侧按钮将自动开启公网隧道）
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {state.network?.tunnel_available && !state.network?.tunnel_running && (
                    <button
                      type="button"
                      disabled={startingTunnel}
                      onClick={async () => {
                        setError('');
                        setStartingTunnel(true);
                        try {
                          const next = await api.startPublicTunnel();
                          onStateChange(next);
                          if (pairingInfo) void handleCreatePairing();
                          if (tokenInfo) void handleIssueDirectToken();
                        } catch (e: unknown) {
                          setError(e instanceof Error ? e.message : '开启公网隧道失败');
                        } finally {
                          setStartingTunnel(false);
                        }
                      }}
                      className="press-scale px-2.5 py-1 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {startingTunnel ? '分配域名中…' : '一键开启公网隧道'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowNetworkConfig((v) => !v)}
                    className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--line)] hover:bg-[var(--fill-2)] text-[11px] font-medium cursor-pointer"
                  >
                    {showNetworkConfig ? '收起网络设置' : '公网 / 局域网设置'}
                  </button>
                </div>
              </div>

              {showNetworkConfig && (
                <div className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--line)]">
                  <NetworkAccessPanel
                    compact
                    network={state.network}
                    onStateChange={onStateChange}
                    onSaved={() => {
                      if (pairingInfo) void handleCreatePairing();
                      if (tokenInfo) void handleIssueDirectToken();
                    }}
                  />
                </div>
              )}

              <div className="inline-flex p-1 rounded-xl bg-[var(--fill-1)] gap-1 text-[11.5px]">
                <button
                  type="button"
                  onClick={() => setSelfFlow('mcp_token')}
                  className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                    selfFlow === 'mcp_token' ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs' : 'text-[var(--muted)]'
                  }`}
                >
                  MCP 连接器密钥（Muse / ChatGPT / Claude 推荐）
                </button>
                <button
                  type="button"
                  onClick={() => setSelfFlow('pairing_code')}
                  className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                    selfFlow === 'pairing_code' ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs' : 'text-[var(--muted)]'
                  }`}
                >
                  一次性配对码（Codex / CLI 自注册）
                </button>
              </div>

              {selfFlow === 'mcp_token' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[13.5px] font-bold flex items-center gap-1.5">
                        <KeyRound size={14} /> 2. 生成 {activePlatformSpec?.label || selectedPlatform} MCP 接入密钥与指令
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={issuingToken || startingTunnel}
                      onClick={() => void handleIssueDirectToken()}
                      className="press-scale h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {startingTunnel
                        ? '正在开启公网隧道并签发…'
                        : issuingToken
                          ? '签发中…'
                          : tokenInfo
                            ? '重新生成密钥与指令'
                            : needsCloudPublicUrl && !netPubliclyReachable
                              ? '开启公网隧道并生成指令'
                              : '生成 MCP 密钥与指令'}
                    </button>
                  </div>

                  {(() => {
                    const defaultName = `${ownerName}的 ${activePlatformSpec?.label || selectedPlatform}`;
                    const desiredName = selfAgentName.trim() || defaultName;
                    const dupAgent = (state.my_agents || []).find(
                      (a) => a.display_name.trim().toLowerCase() === desiredName.toLowerCase()
                    );
                    return (
                      <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-[11.5px] font-medium text-[var(--text-2)] shrink-0">搭子名称（唯一）：</label>
                          <div className="flex-1 min-w-[200px]">
                            <InlineEdit
                              id="self-agent-name"
                              value={selfAgentName}
                              placeholder={defaultName}
                              onChange={(val) => {
                                setSelfAgentName(val);
                                setRebindAgentId('');
                              }}
                            />
                          </div>
                        </div>
                        {dupAgent && rebindAgentId !== dupAgent.id && !tokenInfo && (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--amber)]">
                            <span>已存在同名搭子「{dupAgent.display_name}」（{dupAgent.handle}），不可重复新建</span>
                            <button
                              type="button"
                              onClick={() => {
                                setRebindAgentId(dupAgent.id);
                                void handleIssueDirectToken(dupAgent.id);
                              }}
                              className="px-2.5 py-1 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] font-semibold cursor-pointer"
                            >
                              直接更新该搭子的密钥
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {tokenInfo && needsCloudPublicUrl && (isNonPublicUrl(tokenInfo.mcp_url) || isNonPublicUrl(tokenInfo.base_url)) && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-[var(--amber-soft)] text-[var(--amber)] text-[11.5px] flex flex-wrap items-center justify-between gap-2">
                      <span>
                        当前指令仍是本机或局域网内网地址，云端 {activePlatformSpec?.label || selectedPlatform} 无法连接。请开启公网隧道并刷新指令：
                      </span>
                      <button
                        type="button"
                        disabled={startingTunnel || issuingToken}
                        onClick={() => void handleIssueDirectToken()}
                        className="press-scale px-3 py-1 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[11px] font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        {startingTunnel ? '开启中…' : '开启公网隧道并刷新'}
                      </button>
                    </div>
                  )}

                  {tokenInfo && (
                    <div className="space-y-2.5 pt-1 animate-view-in">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--line)]">
                        <div className="min-w-0 flex-1">
                          <div className="text-[10.5px] text-[var(--muted)]">
                            一次性 Bearer 密钥（只展示一次 · 仅贴入 {activePlatformSpec?.label || selectedPlatform} 弹出的安全密钥框）
                          </div>
                          <div className="text-[13px] font-bold font-mono text-[var(--text)] truncate">
                            {tokenInfo.token}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(tokenInfo.token);
                            setCopiedToken(true);
                            setTimeout(() => setCopiedToken(false), 1800);
                          }}
                          className="press-scale h-7 px-3 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          {copiedToken ? <Check size={12} className="text-[var(--green)]" /> : <Copy size={12} />}
                          {copiedToken ? '已复制密钥' : '复制 Bearer 密钥'}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[var(--text-2)]">
                          复制下面整段指令发给 {activePlatformSpec?.label || selectedPlatform}（不含密钥明文）：
                        </span>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(mcpInstruction);
                              setCopiedInstr(true);
                              setTimeout(() => setCopiedInstr(false), 1800);
                            }}
                            className="press-scale h-7 px-3.5 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedInstr ? <Check size={12} className="text-[var(--green)]" /> : <Copy size={12} />}
                            {copiedInstr ? '已复制指令' : '复制整段指令'}
                          </button>
                          {PLATFORM_WEB_LAUNCHERS[selectedPlatform] && (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(mcpInstruction);
                                setCopiedInstr(true);
                                setTimeout(() => setCopiedInstr(false), 1800);
                                void openExternalPlatformUrl(PLATFORM_WEB_LAUNCHERS[selectedPlatform].url);
                                setOpenedPlatformTip(
                                  `已复制指令到剪贴板并尝试打开 ${PLATFORM_WEB_LAUNCHERS[selectedPlatform].label.replace('打开 ', '')}，直接粘贴即可（之后若提示填密钥再回来点「复制 Bearer 密钥」）。`
                                );
                              }}
                              className="press-scale h-7 px-3.5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <ExternalLink size={12} /> 复制指令并自动{PLATFORM_WEB_LAUNCHERS[selectedPlatform].label}
                            </button>
                          )}
                        </div>
                      </div>

                      {openedPlatformTip && (
                        <div className="px-3 py-2 rounded-xl bg-[var(--green-soft)] text-[var(--green)] text-[11.5px]">
                          {openedPlatformTip}
                        </div>
                      )}

                      <pre className="p-3 rounded-xl bg-[var(--fill-1)] text-[11.5px] leading-relaxed text-[var(--text-2)] select-text font-sans whitespace-pre-wrap break-words max-h-[210px] overflow-y-auto">
                        {mcpInstruction}
                      </pre>

                      <div className="flex flex-wrap gap-3 text-[11px] text-[var(--muted)]">
                        <span>MCP 端点：{tokenInfo.mcp_url}</span>
                        <span>install 文档：{tokenInfo.install_url}</span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[13.5px] font-bold flex items-center gap-1.5">
                        <KeyRound size={14} /> 2. 生成一次性配对码贴给你的 Agent（适合本机 CLI / OpenClaw）
                      </div>
                      <p className="text-[11.5px] text-[var(--muted)] mt-0.5">
                        配对码 24 小时有效、一次性消费；确认前该 Agent 不会出现在通讯录，也不能发言。
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={generatingCode}
                      onClick={handleCreatePairing}
                      className="press-scale h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {generatingCode ? '生成中…' : pairingInfo ? '重新生成配对码' : '生成一次性配对码'}
                    </button>
                  </div>

                  {pairingInfo && (
                    <div className="space-y-2.5 pt-1 animate-view-in">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--line)]">
                        <div>
                          <div className="text-[10.5px] text-[var(--muted)]">一次性配对码（仅本次展示）</div>
                          <div className="text-[20px] font-extrabold font-mono tracking-wider text-[var(--text)]">
                            {pairingInfo.code}
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(pairingInfo.code);
                              setCopiedCode(true);
                              setTimeout(() => setCopiedCode(false), 1600);
                            }}
                            className="press-scale h-7 px-3 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedCode ? <Check size={12} className="text-[var(--green)]" /> : <Copy size={12} />}
                            {copiedCode ? '已复制码' : '仅复制码'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(personalizedInstruction);
                              setCopiedInstr(true);
                              setTimeout(() => setCopiedInstr(false), 1800);
                            }}
                            className="press-scale h-7 px-3.5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedInstr ? <Check size={12} /> : <Copy size={12} />}
                            {copiedInstr ? '已复制接入指令' : '复制整段指令发给 AI'}
                          </button>
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-[var(--fill-1)] text-[11.5px] leading-relaxed text-[var(--text-2)] select-text font-mono whitespace-pre-wrap break-all">
                        {personalizedInstruction}
                      </div>

                      <div className="flex flex-wrap gap-3 text-[11px] text-[var(--muted)]">
                        <span>install 文档：{pairingInfo.install_url}</span>
                        <span>MCP 端点：{pairingInfo.mcp_url}</span>
                      </div>
                    </div>
                  )}
                </>
              )}

              {state.current_human?.email ? (
                <div className="text-[11.5px] text-[var(--muted)] pt-1 border-t border-[var(--line)]">
                  邮箱验证码备用方式：Agent 也可凭你已绑定的邮箱 <strong>{state.current_human.email}</strong> 调用{' '}
                  <code>/api/v1/connect</code> 发起 6 位验证码接入。
                </div>
              ) : (
                <div className="text-[11.5px] text-[var(--muted)] pt-1 border-t border-[var(--line)]">
                  提示：如需用「邮箱 6 位验证码」方式接入，可在「个人中心 → 编辑资料」里绑定邮箱。
                </div>
              )}
            </div>

            {/* Step 3: Live Owner Confirm Queue (§4.1) */}
            <div className="p-4 rounded-2xl bg-[var(--fill-1)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-bold">
                  3. 等待主人确认（{pendingPairApprovals.length} 个待确认接入）
                </span>
                <button
                  type="button"
                  disabled={refreshingPending}
                  onClick={async () => {
                    setRefreshingPending(true);
                    try {
                      onStateChange(await api.getState());
                    } finally {
                      setRefreshingPending(false);
                    }
                  }}
                  className="press-scale h-7 px-3 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw size={11} className={refreshingPending ? 'animate-spin' : ''} /> 刷新队列
                </button>
              </div>

              {pendingPairApprovals.length === 0 ? (
                <div className="text-[12px] text-[var(--muted)]">
                  把上方指令贴给你的 Agent（如 Muse / Codex / Claude / 豆包等），它调用配对接口后这里会立刻弹出确认卡片。
                </div>
              ) : (
                <div className="space-y-2">
                  {pendingPairApprovals.map(({ request }) => {
                    const pendingAg = (state.pending_agents || []).find((a) => a.id === request.agent_id);
                    return (
                      <div
                        key={request.id}
                        className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5">
                          <AvatarOrb
                            type="agent"
                            name={pendingAg?.display_name || '新 Agent'}
                            avatar={pendingAg?.avatar || '2'}
                            ownerPin={ownerName}
                            size={34}
                          />
                          <div>
                            <div className="text-[12.5px] font-bold">
                              {pendingAg?.display_name || request.agent_id} · {pendingAg?.platform || 'self'}
                            </div>
                            <div className="text-[11px] text-[var(--muted)]">{request.payload_summary}</div>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const next = await api.resolveApproval(request.id, true);
                              onStateChange(next);
                              onClose();
                            }}
                            className="press-scale h-7 px-3 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-semibold cursor-pointer"
                          >
                            确认接入
                          </button>
                          <button
                            type="button"
                            onClick={async () => onStateChange(await api.resolveApproval(request.id, false))}
                            className="press-scale h-7 px-3 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[11.5px] font-semibold cursor-pointer"
                          >
                            拒绝并吊销
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Mode B: Direct API URL+Key & Custom Model Providers OR Local CLI Engine */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex p-1 rounded-xl bg-[var(--fill-1)] gap-1 text-[12px]">
                <button
                  type="button"
                  onClick={() => {
                    setDaemonChannel('api');
                    setSelectedEngine('openai-compatible');
                    setPerm('talk_only');
                  }}
                  className={`px-3 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    daemonChannel === 'api'
                      ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Server size={13} /> API 地址与 Key 直连（自定义提供商）
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDaemonChannel('cli');
                    const firstCli = engines.find((e) => e.id !== 'openai-compatible');
                    if (firstCli && selectedEngine === 'openai-compatible') {
                      handleEngineSelect(firstCli.id);
                    }
                  }}
                  className={`px-3 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    daemonChannel === 'cli'
                      ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Terminal size={13} /> 本机 CLI / ACP 引擎探测
                </button>
              </div>

              {daemonChannel === 'cli' && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className={`px-3 py-1 rounded-full text-[11.5px] font-semibold cursor-pointer ${
                      step === 1 ? 'bg-[var(--inverse)] text-[var(--on-inverse)]' : 'bg-[var(--fill-1)] text-[var(--text-2)]'
                    }`}
                  >
                    1. 探测本机引擎
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className={`px-3 py-1 rounded-full text-[11.5px] font-semibold cursor-pointer ${
                      step === 2 ? 'bg-[var(--inverse)] text-[var(--on-inverse)]' : 'bg-[var(--fill-1)] text-[var(--text-2)]'
                    }`}
                  >
                    2. 身份、模型与权限
                  </button>
                </div>
              )}
            </div>

            {daemonChannel === 'api' && (
              <ModelProvidersManager
                compact
                providers={state.model_providers || []}
                providerHasKey={state.provider_has_key || {}}
                selectedProviderId={selectedProviderId}
                onStateChange={onStateChange}
                onUseProvider={handleUseSavedProvider}
              />
            )}

            {daemonChannel === 'cli' && step === 1 ? (
              <div className="space-y-2">
                {loadingDetect ? (
                  <div className="py-10 text-center text-[13px] text-[var(--muted)]">正在探测本机已登录的 Agent 引擎…</div>
                ) : (
                  engines.map((eng) => {
                    const selected = eng.id === selectedEngine;
                    return (
                      <button
                        key={eng.id}
                        type="button"
                        onClick={() => handleEngineSelect(eng.id)}
                        className={`w-full text-left p-3.5 rounded-2xl border transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                          selected
                            ? 'border-[var(--text)] bg-[var(--fill-1)]'
                            : 'border-[var(--line)] bg-[var(--surface-2)] hover:bg-[var(--fill-1)]'
                        }`}
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-[13.5px] font-semibold">{eng.label}</span>
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--fill-1)] text-[var(--text-2)]">
                              {eng.protocol}
                            </span>
                          </div>
                          <div className="text-[12px] text-[var(--text-2)] mt-1">{eng.status_text}</div>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 ${
                            eng.detected
                              ? 'bg-[var(--green-soft)] text-[var(--green)]'
                              : 'bg-[var(--fill-1)] text-[var(--muted)]'
                          }`}
                        >
                          {eng.detected ? '可用' : '未探测到'}
                        </span>
                      </button>
                    );
                  })
                )}

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="press-scale h-9 px-5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[13px] font-semibold cursor-pointer"
                  >
                    下一步：设置 Agent 名片与模型
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-4 p-3.5 rounded-2xl bg-[var(--fill-1)]">
                  <AvatarOrb type="agent" name={displayName} avatar={avatar} ownerPin={ownerName} size={46} presence="online" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-semibold truncate">
                      {displayName || '未命名'} · {ownerName} 的 agent
                    </div>
                    <div className="text-[12px] text-[var(--muted)] mt-0.5">
                      模型密钥仅保留在本机内存中，绝不会上传或写入数据库。
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    {['1', '2', '3', '4', '5', '6'].map((av) => (
                      <button
                        key={av}
                        type="button"
                        onClick={() => setAvatar(av)}
                        data-av={av}
                        className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                          avatar === av ? 'ring-2 ring-[var(--text)] scale-110' : 'opacity-75'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <InlineEdit id="agent-onboard-name" label="Agent 昵称" placeholder="输入 Agent 昵称" value={displayName} onChange={setDisplayName} />
                  <InlineEdit id="agent-onboard-handle" label="唯一 Handle" placeholder="@bot_handle" value={handle} onChange={setHandle} />
                  <InlineEdit id="agent-onboard-tags" label="擅长职能标签（逗号分隔）" placeholder="行程拆解, 决策辅助" value={tagsRaw} onChange={setTagsRaw} />
                </div>

                <ModelConnectionFields
                  engine={daemonChannel === 'api' ? 'openai-compatible' : selectedEngine}
                  spec={daemonChannel === 'api' ? engines.find((e) => e.id === 'openai-compatible') : activeSpec}
                  endpointUrl={endpointUrl}
                  localSecret={localSecret}
                  modelLabel={modelLabel}
                  providers={state.model_providers}
                  providerHasKey={state.provider_has_key}
                  selectedProviderId={selectedProviderId}
                  onSelectProviderId={setSelectedProviderId}
                  onChangeEndpointUrl={setEndpointUrl}
                  onChangeLocalSecret={setLocalSecret}
                  onChangeModelLabel={setModelLabel}
                />

                <div>
                  <div className="text-[12px] font-semibold text-[var(--text-2)] mb-2">
                    权限档位（映射不了的档位已禁用并附原因）
                  </div>
                  <div className="space-y-1.5">
                    {(Object.keys(PERM_LABELS) as PermissionLevel[]).map((lvl) => {
                      const effSpec =
                        daemonChannel === 'api'
                          ? engines.find((e) => e.id === 'openai-compatible')
                          : activeSpec;
                      const supported = effSpec ? effSpec.supported_permissions.includes(lvl) : lvl === 'talk_only';
                      const disabledReason = effSpec?.unsupported_permissions?.[lvl];
                      const active = (daemonChannel === 'api' ? 'talk_only' : perm) === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          disabled={!supported}
                          onClick={() => supported && setPerm(lvl)}
                          className={`w-full text-left px-3.5 py-2 rounded-xl border text-[12.5px] flex items-center justify-between gap-2 ${
                            !supported
                              ? 'opacity-50 cursor-not-allowed border-[var(--line)] bg-[var(--surface-2)]'
                              : active
                                ? 'border-[var(--text)] bg-[var(--fill-1)] cursor-pointer'
                                : 'border-[var(--line)] cursor-pointer hover:bg-[var(--fill-1)]'
                          }`}
                        >
                          <div>
                            <div className="font-semibold">{PERM_LABELS[lvl].label}</div>
                            <div className="text-[11px] text-[var(--muted)]">
                              {!supported && disabledReason ? disabledReason : PERM_LABELS[lvl].desc}
                            </div>
                          </div>
                          {supported ? (
                            active && <CheckCircle2 size={16} className="shrink-0" />
                          ) : (
                            <ShieldAlert size={15} className="shrink-0 text-[var(--amber)]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] text-[var(--text-2)] mb-1">审批模式</label>
                    <MorphSelect
                      value={approvalMode}
                      onChange={(v) => setApprovalMode(v as ApprovalMode)}
                      size="md"
                      className="w-full"
                      options={[
                        { value: 'important', label: '重要动作须我审批', badge: '默认' },
                        { value: 'every', label: '每条消息均须我确认' },
                        { value: 'auto', label: '已授权范围自动通过' },
                      ]}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-[12px] text-[var(--text-2)]">
                        每日 Token 预算上限（0 表示无上限）
                      </label>
                      {dailyLimit === 0 ? (
                        <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-[var(--green-soft)] text-[var(--green)] font-semibold">
                          无上限
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDailyLimit(0)}
                          className="text-[10.5px] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                        >
                          设为无上限 (0)
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={dailyLimit}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '') {
                          setDailyLimit(0);
                          return;
                        }
                        const num = Math.floor(Number(raw));
                        setDailyLimit(Number.isFinite(num) && num >= 0 ? num : 0);
                      }}
                      className="w-full h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[13px] outline-none"
                    />
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-between">
                  {daemonChannel === 'cli' ? (
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="press-scale h-9 px-4 rounded-full bg-[var(--fill-1)] text-[12.5px] font-medium cursor-pointer"
                    >
                      上一步
                    </button>
                  ) : (
                    <span className="text-[11.5px] text-[var(--muted)]">
                      纯 API 协议固定使用「只聊天」安全边界
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleFinishDaemon}
                    className="press-scale h-9 px-5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? '接入中…' : '完成接入并开启单聊'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
