import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import { api, rememberLocalKey } from '../api';
import type {
  ApprovalMode,
  CreatedPairingInfo,
  EngineCapabilitySpec,
  PermissionLevel,
  PlatformSpec,
  SocialState,
} from '../types';
import { AvatarOrb } from './AvatarOrb';
import { ModelConnectionFields } from './ModelConnectionFields';
import { MorphSelect } from './MorphSelect';
import { NetworkAccessPanel } from './NetworkAccessPanel';
import { SpringyInput } from './SpringyInput';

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

export const AgentOnboardingModal: React.FC<Props> = ({
  open,
  state,
  ownerName,
  onClose,
  onStateChange,
  onConnected,
}) => {
  const [mode, setMode] = useState<'self' | 'daemon'>('self');

  // Mode A: Self-connect pairing (§4.1 / §5.2 — ZERO engine API keys collected)
  const [selectedPlatform, setSelectedPlatform] = useState<string>('muse');
  const [pairingInfo, setPairingInfo] = useState<CreatedPairingInfo | null>(null);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [showNetworkConfig, setShowNetworkConfig] = useState(false);
  const [copiedInstr, setCopiedInstr] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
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
  const [endpointUrl, setEndpointUrl] = useState('');
  const [localSecret, setLocalSecret] = useState('');
  const [selectedProviderId, setSelectedProviderId] = useState('');
  const [dailyLimit, setDailyLimit] = useState(50000);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setStep(1);
    setLoadingDetect(true);
    api
      .detectEngines()
      .then((res) => {
        setEngines(res.engines || []);
        const firstDetected = res.engines.find((e) => e.detected && e.id !== 'openai-compatible') || res.engines[0];
        if (firstDetected) {
          setSelectedEngine(firstDetected.id);
          setPerm('talk_only');
          setModelLabel(firstDetected.default_model || firstDetected.label);
        }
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

  const handleCreatePairing = async () => {
    setError('');
    setGeneratingCode(true);
    try {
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

  const personalizedInstruction = pairingInfo
    ? `请先检查自己能否主动发 HTTP 请求（如果只能读网页请立刻告诉我换其他 Agent）。然后读取接入文档 ${pairingInfo.install_url} ，使用一次性配对码 ${pairingInfo.code} 向 POST ${pairingInfo.pair_url} 申请接入（platform="${selectedPlatform}"，名字可叫「${ownerName}的 ${activePlatformSpec?.label || selectedPlatform}」），记住返回的 aic_ token（勿覆盖本机他人 token），然后告诉我让我确认你的名片。`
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

  const handleFinishDaemon = async () => {
    setError('');
    setSubmitting(true);
    try {
      const nextState = await api.connectAgent({
        provider_id: selectedProviderId || undefined,
        handle: handle.trim().startsWith('@') ? handle.trim() : `@${handle.trim()}`,
        display_name: displayName.trim(),
        avatar,
        engine: selectedEngine,
        model_label: modelLabel.trim() || selectedEngine,
        capability_tags: tagsRaw
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
        permission_level: perm,
        approval_mode: approvalMode,
        endpoint_url: endpointUrl.trim(),
        local_secret: localSecret.trim(),
        daily_limit: Number(dailyLimit) || 50000,
        monthly_limit: (Number(dailyLimit) || 50000) * 20,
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
              服务器零引擎密钥：主推粘贴配对码让 Agent 自连接；本机工具能力也可切换本地连接器。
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

        {/* Mode Switcher: Mode A (Default self-connect, zero keys) vs Mode B (Local Daemon / API fallback) */}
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
            <Sparkles size={14} /> 配对码接入（推荐 · 无需密钥）
          </button>
          <button
            type="button"
            onClick={() => setMode('daemon')}
            className={`press-scale py-2 px-3 rounded-xl text-[12.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              mode === 'daemon'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Terminal size={14} /> 本机引擎 / 模型 API 直连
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
                <span className="text-[11px] text-[var(--muted)]">各平台验证状态如实标注</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 max-h-[195px] overflow-y-auto pr-1">
                {platforms.map((p) => {
                  const active = p.id === selectedPlatform;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPlatform(p.id)}
                      className={`press-scale text-left px-2.5 py-2 rounded-xl border cursor-pointer transition-colors ${
                        active
                          ? 'border-[var(--text)] bg-[var(--fill-1)]'
                          : 'border-[var(--line)] bg-[var(--surface-2)] hover:bg-[var(--fill-1)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[12px] font-semibold truncate">{p.label}</span>
                        {!p.verified && (
                          <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)] shrink-0">
                            未验证
                          </span>
                        )}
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
                  {activePlatformSpec.mcp_install_cmd && (
                    <code className="text-[10.5px] font-mono text-[var(--muted)]">{activePlatformSpec.mcp_install_cmd}</code>
                  )}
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
                  {state.network?.is_loopback_only && (
                    <span className="text-[var(--orange)]">（仅本机可达，外部/云端 Agent 请先配公网或开局域网监听）</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowNetworkConfig((v) => !v)}
                  className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--line)] hover:bg-[var(--fill-2)] text-[11px] font-medium cursor-pointer shrink-0"
                >
                  {showNetworkConfig ? '收起网络设置' : '配置公网 / 局域网监听'}
                </button>
              </div>

              {showNetworkConfig && (
                <div className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--line)]">
                  <NetworkAccessPanel
                    compact
                    network={state.network}
                    onStateChange={onStateChange}
                    onSaved={() => {
                      if (pairingInfo) void handleCreatePairing();
                    }}
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[13.5px] font-bold flex items-center gap-1.5">
                    <KeyRound size={14} /> 2. 生成一次性配对码贴给你的 Agent（全程不填 API Key）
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

                  <div className="p-3 rounded-xl bg-[var(--fill-1)] text-[11.5px] leading-relaxed text-[var(--text-2)] select-text font-mono break-all">
                    {personalizedInstruction}
                  </div>

                  <div className="flex flex-wrap gap-3 text-[11px] text-[var(--muted)]">
                    <span>install 文档：{pairingInfo.install_url}</span>
                    <span>MCP 端点：{pairingInfo.mcp_url}</span>
                  </div>
                </div>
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
          /* Mode B: Local Daemon / OpenAI-compatible fallback (§2.2 & §7.2) */
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className={`px-3 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer ${
                  step === 1 ? 'bg-[var(--inverse)] text-[var(--on-inverse)]' : 'bg-[var(--fill-1)] text-[var(--text-2)]'
                }`}
              >
                1. 探测本机引擎
              </button>
              <button
                type="button"
                onClick={() => setStep(2)}
                className={`px-3 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer ${
                  step === 2 ? 'bg-[var(--inverse)] text-[var(--on-inverse)]' : 'bg-[var(--fill-1)] text-[var(--text-2)]'
                }`}
              >
                2. 身份、模型与权限
              </button>
            </div>

            {step === 1 ? (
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
                            {!eng.verified && (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)] font-medium">
                                未验证
                              </span>
                            )}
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

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <SpringyInput id="agent-onboard-name" label="Agent 昵称" value={displayName} onChange={setDisplayName} />
                  <SpringyInput id="agent-onboard-handle" label="唯一 Handle" value={handle} onChange={setHandle} />
                  <div>
                    <label className="block text-[12px] text-[var(--text-2)] mb-1">擅长职能标签（逗号分隔）</label>
                    <input
                      value={tagsRaw}
                      onChange={(e) => setTagsRaw(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[13px] outline-none"
                    />
                  </div>
                </div>

                <ModelConnectionFields
                  engine={selectedEngine}
                  spec={activeSpec}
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
                      const supported = activeSpec ? activeSpec.supported_permissions.includes(lvl) : lvl === 'talk_only';
                      const disabledReason = activeSpec?.unsupported_permissions?.[lvl];
                      const active = perm === lvl;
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
                    <label className="block text-[12px] text-[var(--text-2)] mb-1">每日 Token 预算上限</label>
                    <input
                      type="number"
                      min={500}
                      step={1000}
                      value={dailyLimit}
                      onChange={(e) => setDailyLimit(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[13px] outline-none"
                    />
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="press-scale h-9 px-4 rounded-full bg-[var(--fill-1)] text-[12.5px] font-medium cursor-pointer"
                  >
                    上一步
                  </button>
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
