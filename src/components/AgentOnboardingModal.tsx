import React, { useEffect, useState } from 'react';
import { X, ShieldAlert, CheckCircle2, Lock } from 'lucide-react';
import { api, rememberLocalKey } from '../api';
import type { ApprovalMode, EngineCapabilitySpec, PermissionLevel, SocialState } from '../types';
import { AvatarOrb } from './AvatarOrb';

interface Props {
  open: boolean;
  onClose: () => void;
  onConnected: (state: SocialState, createdConvId?: string) => void;
  ownerName: string;
}

const PERM_LABELS: Record<PermissionLevel, { label: string; desc: string }> = {
  talk_only: { label: 'talk_only · 只聊天（推荐）', desc: '仅可对话、议事与思考，无任何本机文件或命令权限' },
  read_files: { label: 'read_files · 只读文件', desc: '允许读取主人明确授权的本地参考资料' },
  edit_files: { label: 'edit_files · 编辑文件', desc: '允许修改主人本机工作区文件（有外人群聊时默认收回）' },
  run_commands: { label: 'run_commands · 执行命令', desc: '允许通过引擎沙盒运行受限本机指令' },
  full_auto: { label: 'full_auto · 全自动', desc: '仅支持明确映射且经过主人的审批边界内运行' },
};

export const AgentOnboardingModal: React.FC<Props> = ({ open, onClose, onConnected, ownerName }) => {
  const [engines, setEngines] = useState<EngineCapabilitySpec[]>([]);
  const [loadingDetect, setLoadingDetect] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedEngine, setSelectedEngine] = useState<string>('claude-code');
  const [handle, setHandle] = useState('@bot_plan');
  const [displayName, setDisplayName] = useState('规划小助');
  const [avatar, setAvatar] = useState('2');
  const [modelLabel, setModelLabel] = useState('Claude Sonnet');
  const [tagsRaw, setTagsRaw] = useState('行程拆解, 决策辅助');
  const [perm, setPerm] = useState<PermissionLevel>('talk_only');
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>('important');
  const [endpointUrl, setEndpointUrl] = useState('https://api.openai.com/v1');
  const [localSecret, setLocalSecret] = useState('');
  const [dailyLimit, setDailyLimit] = useState(50000);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setError('');
    setLoadingDetect(true);
    api
      .detectEngines()
      .then((res) => {
        setEngines(res.engines || []);
        const firstDetected = res.engines.find((e) => e.detected && e.id !== 'openai-compatible') || res.engines[0];
        if (firstDetected) {
          setSelectedEngine(firstDetected.id);
          setPerm('talk_only');
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoadingDetect(false));
  }, [open]);

  if (!open) return null;

  const activeSpec = engines.find((e) => e.id === selectedEngine);

  const handleEngineSelect = (engId: string) => {
    setSelectedEngine(engId);
    const spec = engines.find((e) => e.id === engId);
    if (spec && !spec.supported_permissions.includes(perm)) {
      setPerm('talk_only');
    }
    if (engId === 'openai-compatible') {
      setModelLabel('gpt-4o-mini');
    } else if (engId === 'codex') {
      setModelLabel('GPT-5.2');
    } else if (engId === 'claude-code') {
      setModelLabel('Claude Sonnet');
    } else {
      setModelLabel(spec?.label || engId);
    }
  };

  const handleFinish = async () => {
    setError('');
    setSubmitting(true);
    try {
      const state = await api.connectAgent({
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
        endpoint_url: selectedEngine === 'openai-compatible' ? endpointUrl.trim() : '',
        local_secret: selectedEngine === 'openai-compatible' ? localSecret.trim() : '',
        daily_limit: Number(dailyLimit) || 50000,
        monthly_limit: (Number(dailyLimit) || 50000) * 20,
      });
      const createdId = (state as SocialState & { connected_agent_id?: string }).connected_agent_id;
      if (createdId && localSecret.trim()) {
        rememberLocalKey(createdId, localSecret.trim());
      }
      onConnected(state, state.created_conversation_id);
      onClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : '接入失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-[660px] rounded-[24px] bg-[var(--surface)] border border-[var(--line)] p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="text-[19px] font-bold tracking-tight">接入你的 Agent（BYOA）</h2>
            <p className="text-[12.5px] text-[var(--text-2)] mt-1">
              密钥与本机登录态只保留在你自己的设备与本地连接器中，服务端零密钥保存。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[var(--fill-1)] grid place-items-center text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex items-center gap-2 mb-5">
          <button
            type="button"
            onClick={() => setStep(1)}
            className={`px-3 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer ${
              step === 1 ? 'bg-[var(--inverse)] text-[var(--on-inverse)]' : 'bg-[var(--fill-1)] text-[var(--text-2)]'
            }`}
          >
            1. 探测本地引擎
          </button>
          <button
            type="button"
            onClick={() => setStep(2)}
            className={`px-3 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer ${
              step === 2 ? 'bg-[var(--inverse)] text-[var(--on-inverse)]' : 'bg-[var(--fill-1)] text-[var(--text-2)]'
            }`}
          >
            2. 身份、权限与预算
          </button>
        </div>

        {error && (
          <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[var(--red-soft)] text-[var(--red)] text-[12.5px] font-medium">
            {error}
          </div>
        )}

        {step === 1 ? (
          <div className="space-y-2.5">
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
                    className={`w-full text-left p-4 rounded-2xl border transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                      selected
                        ? 'border-[var(--text)] bg-[var(--fill-1)]'
                        : 'border-[var(--line)] bg-[var(--surface-2)] hover:bg-[var(--fill-1)]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-semibold">{eng.label}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--fill-1)] text-[var(--text-2)]">
                          {eng.protocol}
                        </span>
                        {!eng.verified && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)] font-medium">
                            规划中 / 未实测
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

            <div className="pt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="h-9 px-5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[13px] font-semibold cursor-pointer"
              >
                下一步：设置 Agent 名片与权限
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
                  头像与角标在任何会话、动态与议事中均永久绑定主人署名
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
                    title={`配色 ${av}`}
                  />
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] text-[var(--text-2)] mb-1">Agent 昵称</label>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[13px] outline-none"
                  placeholder="例如：规划小助"
                />
              </div>
              <div>
                <label className="block text-[12px] text-[var(--text-2)] mb-1">唯一 Handle</label>
                <input
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[13px] outline-none"
                  placeholder="@bot_plan"
                />
              </div>
              <div>
                <label className="block text-[12px] text-[var(--text-2)] mb-1">展示模型名（主人自填）</label>
                <input
                  value={modelLabel}
                  onChange={(e) => setModelLabel(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[13px] outline-none"
                />
              </div>
              <div>
                <label className="block text-[12px] text-[var(--text-2)] mb-1">能力标签（逗号分隔）</label>
                <input
                  value={tagsRaw}
                  onChange={(e) => setTagsRaw(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[13px] outline-none"
                />
              </div>
            </div>

            {selectedEngine === 'openai-compatible' && (
              <div className="p-3.5 rounded-2xl border border-[var(--line)] bg-[var(--surface-2)] space-y-2.5">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                  <Lock size={13} /> OpenAI 兼容接口（纯对话 talk_only · 无本机文件能力）
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    value={endpointUrl}
                    onChange={(e) => setEndpointUrl(e.target.value)}
                    placeholder="https://api.openai.com/v1"
                    className="h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[12.5px] outline-none"
                  />
                  <input
                    type="password"
                    value={localSecret}
                    onChange={(e) => setLocalSecret(e.target.value)}
                    placeholder="API Key（仅留存本机内存，不进数据库）"
                    className="h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[12.5px] outline-none"
                  />
                </div>
              </div>
            )}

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
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-[12.5px] flex items-center justify-between gap-2 ${
                        !supported
                          ? 'opacity-50 cursor-not-allowed border-[var(--line)] bg-[var(--surface-2)]'
                          : active
                            ? 'border-[var(--text)] bg-[var(--fill-1)] cursor-pointer'
                            : 'border-[var(--line)] cursor-pointer hover:bg-[var(--fill-1)]'
                      }`}
                    >
                      <div>
                        <div className="font-semibold">{PERM_LABELS[lvl].label}</div>
                        <div className="text-[11.5px] text-[var(--muted)]">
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
                <select
                  value={approvalMode}
                  onChange={(e) => setApprovalMode(e.target.value as ApprovalMode)}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[13px] outline-none"
                >
                  <option value="important">important · 重要动作须审批（默认）</option>
                  <option value="every">every · 每条发言都须我审批</option>
                  <option value="auto">auto · 已授权范围自动放行</option>
                </select>
              </div>
              <div>
                <label className="block text-[12px] text-[var(--text-2)] mb-1">每日 Token 预算上限（80% 预警 · 100% 自动暂停）</label>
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
                className="h-9 px-4 rounded-full bg-[var(--fill-1)] text-[12.5px] font-medium cursor-pointer"
              >
                上一步
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleFinish}
                className="h-9 px-5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {submitting ? '接入中…' : '完成接入并开启单聊'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
