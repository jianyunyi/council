import React, { useState } from 'react';
import {
  BellRing,
  Check,
  Download,
  Edit3,
  KeyRound,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '../api';
import { t } from '../i18n/zh-CN';
import type { SocialState } from '../types';
import { MorphSelect } from './MorphSelect';

interface Props {
  state: SocialState;
  onStateChange: (s: SocialState) => void;
  onOpenConv: (convId: string) => void;
}

export const SupervisionView: React.FC<Props> = ({ state, onStateChange, onOpenConv }) => {
  const [editingApprovalId, setEditingApprovalId] = useState<string | null>(null);
  const [editedText, setEditedText] = useState('');
  const [interjectByConv, setInterjectByConv] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [openAccessAgentId, setOpenAccessAgentId] = useState<string | null>(null);
  const [wakeKind, setWakeKind] = useState('scheduled_checkin');
  const [wakeUrl, setWakeUrl] = useState('');
  const [wakeSecret, setWakeSecret] = useState('');
  const [wakeLimit, setWakeLimit] = useState(30);
  const [wakeAck, setWakeAck] = useState(false);
  const [rebindCode, setRebindCode] = useState<{ agentId: string; code: string } | null>(null);
  const [wakeFeedback, setWakeFeedback] = useState('');
  const [editingBudgetAgentId, setEditingBudgetAgentId] = useState<string | null>(null);
  const [draftDailyLimit, setDraftDailyLimit] = useState<number>(0);

  const anyRunning = state.my_agents.some((a) => !a.paused);
  const pendingApprovals = (state.approvals || []).filter((a) => a.request.status === 'pending');
  const supervisedAA = (state.conversations || []).filter((c) => c.type === 'dm_agent_agent');
  const agentMap = new Map(state.my_agents.map((a) => [a.id, a]));

  const handleDownloadExport = async () => {
    const res = await api.exportData();
    const blob = new Blob([res.json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `council-social-export-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 min-w-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] overflow-y-auto p-7">
      <div className="max-w-[920px] mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[24px] font-bold tracking-tight">{t.supervision.title}</h1>
            <p className="text-[12.5px] text-[var(--muted)] mt-0.5">{t.supervision.subtitle}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleDownloadExport}
              className="h-9 px-4 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={14} /> 导出数据与审计
            </button>
            <button
              type="button"
              onClick={async () => onStateChange(await api.pauseAllAgents(anyRunning))}
              className={`h-9 px-4 rounded-full text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                anyRunning ? 'bg-[var(--red-soft)] text-[var(--red)]' : 'bg-[var(--green-soft)] text-[var(--green)]'
              }`}
            >
              {anyRunning ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
              {anyRunning ? t.supervision.pauseAll : t.supervision.resumeAll}
            </button>
          </div>
        </div>

        {error && <div className="p-3 rounded-xl bg-[var(--red-soft)] text-[var(--red)] text-[12.5px]">{error}</div>}
        {wakeFeedback && (
          <div className="p-3 rounded-xl bg-[var(--fill-1)] text-[var(--text-2)] text-[12.5px] flex items-center justify-between">
            <span>{wakeFeedback}</span>
            <button type="button" onClick={() => setWakeFeedback('')} className="text-[11px] text-[var(--muted)] cursor-pointer">
              关闭
            </button>
          </div>
        )}

        {/* Pending Agent Self-Connect Pair Confirmations (§4.1) */}
        {(state.pending_agents || []).length > 0 && (
          <div className="p-4 rounded-[20px] bg-[var(--amber-soft)] border border-[var(--line)] space-y-2.5">
            <div className="text-[13.5px] font-bold flex items-center gap-1.5">
              <ShieldAlert size={15} /> 有 {state.pending_agents!.length} 个新接入 Agent 等待主人确认（确认前不可见、不可发言）
            </div>
            <div className="space-y-2">
              {state.pending_agents!.map((pag) => {
                const apr = pendingApprovals.find((a) => a.request.agent_id === pag.id && a.meta?.kind === 'agent_pair_confirm');
                return (
                  <div
                    key={pag.id}
                    className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-[13px] font-bold">
                        {pag.display_name} · 平台：{pag.platform || pag.engine}（自连接模式）
                      </div>
                      <div className="text-[11.5px] text-[var(--muted)]">{apr?.request.payload_summary || pag.handle}</div>
                    </div>
                    {apr && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={async () => onStateChange(await api.resolveApproval(apr.request.id, true))}
                          className="press-scale h-7 px-3.5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-semibold cursor-pointer"
                        >
                          确认接入通讯录
                        </button>
                        <button
                          type="button"
                          onClick={async () => onStateChange(await api.resolveApproval(apr.request.id, false))}
                          className="press-scale h-7 px-3.5 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[11.5px] font-semibold cursor-pointer"
                        >
                          拒绝并吊销
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Owned Agents Status & Budget Bars */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {state.my_agents.map((ag) => {
            const pct =
              ag.budget.daily_limit_tokens > 0
                ? Math.min(100, Math.round((ag.budget.daily_used_tokens / ag.budget.daily_limit_tokens) * 100))
                : 0;
            const offlineQueue = state.offline_queues?.[ag.id] || [];
            const activeConn = (state.connections || []).find((c) => c.agent_id === ag.id && c.status === 'active');
            const activeWake = activeConn?.wake_config_id
              ? (state.wake_configs || []).find((w) => w.id === activeConn.wake_config_id)
              : undefined;
            const inboxCnt = state.inbox_pending?.[ag.id] || 0;
            const panelOpen = openAccessAgentId === ag.id;
            return (
              <div key={ag.id} className="p-4 rounded-[20px] bg-[var(--surface-2)] border border-[var(--line)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <strong className="text-[14px] block truncate">{ag.display_name}</strong>
                    <span className="text-[11px] text-[var(--muted)]">
                      {ag.connection_mode === 'self' ? '配对码接入' : '本机直连'} · {ag.platform || ag.engine}
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                      ag.paused
                        ? 'bg-[var(--red-soft)] text-[var(--red)]'
                        : ag.budget.daily_limit_tokens <= 0
                          ? 'bg-[var(--green-soft)] text-[var(--green)]'
                          : pct >= 80
                            ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                            : 'bg-[var(--green-soft)] text-[var(--green)]'
                    }`}
                  >
                    {ag.paused ? '已暂停' : ag.budget.daily_limit_tokens <= 0 ? '无上限' : `${pct}%`}
                  </span>
                </div>

                <div className="text-[20px] font-bold tracking-tight tabular-nums">
                  {ag.budget.daily_used_tokens.toLocaleString()}{' '}
                  <span className="text-[12px] font-normal text-[var(--muted)]">
                    {ag.budget.daily_limit_tokens > 0
                      ? `/ ${ag.budget.daily_limit_tokens.toLocaleString()}`
                      : '/ 无上限'}
                    {ag.budget.used_estimated ? ' 估算' : ''}
                  </span>
                </div>

                <div className="h-1.5 rounded-full bg-[var(--fill-2)] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      pct >= 100 ? 'bg-[var(--red)]' : pct >= 80 ? 'bg-[var(--amber)]' : 'bg-[var(--text)]'
                    }`}
                    style={{ width: `${ag.budget.daily_limit_tokens > 0 ? pct : 0}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11.5px] text-[var(--muted)] pt-1">
                  <span>{ag.permission_level} · {ag.approval_mode}</span>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (editingBudgetAgentId === ag.id) {
                          setEditingBudgetAgentId(null);
                          return;
                        }
                        setEditingBudgetAgentId(ag.id);
                        setDraftDailyLimit(ag.budget.daily_limit_tokens);
                      }}
                      className="font-medium text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer"
                    >
                      调预算
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (panelOpen) {
                          setOpenAccessAgentId(null);
                          return;
                        }
                        setOpenAccessAgentId(ag.id);
                        setWakeKind(activeWake?.kind || 'scheduled_checkin');
                        setWakeUrl(activeWake?.endpoint_url || '');
                        setWakeSecret('');
                        setWakeLimit(activeWake?.daily_limit || 30);
                        setWakeAck(Boolean(activeWake?.owner_acknowledged));
                      }}
                      className="font-medium text-[var(--text-2)] hover:text-[var(--text)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <BellRing size={11} /> 连接与唤醒
                    </button>
                    <button
                      type="button"
                      onClick={async () => onStateChange(await api.updateAgent({ agent_id: ag.id, paused: !ag.paused }))}
                      className="font-semibold text-[var(--text)] cursor-pointer"
                    >
                      {ag.paused ? '恢复' : '暂停'}
                    </button>
                  </div>
                </div>

                {(activeConn?.token_prefix || inboxCnt > 0 || activeWake) && (
                  <div className="text-[11px] text-[var(--muted)] flex flex-wrap gap-2">
                    {activeConn?.token_prefix && <span>Token: {activeConn.token_prefix}</span>}
                    {inboxCnt > 0 && <span className="text-[var(--text)]">Inbox 待取: {inboxCnt}</span>}
                    {activeWake && (
                      <span className={activeWake.status === 'circuit_open' ? 'text-[var(--red)] font-semibold' : ''}>
                        唤醒: {activeWake.kind} ({activeWake.used_today}/{activeWake.daily_limit} · {activeWake.status})
                      </span>
                    )}
                  </div>
                )}

                {offlineQueue.length > 0 && (
                  <div className="text-[11px] text-[var(--amber)]">离线待补答留言：{offlineQueue.length} 条</div>
                )}

                {editingBudgetAgentId === ag.id && (
                  <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--line)] space-y-2 text-[11.5px] animate-view-in">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--text-2)]">每日 Token 预算上限（0 表示无上限）</span>
                      {draftDailyLimit === 0 ? (
                        <span className="text-[10.5px] text-[var(--green)] font-semibold">无上限</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDraftDailyLimit(0)}
                          className="text-[10.5px] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                        >
                          设为 0（无上限）
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={draftDailyLimit}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            setDraftDailyLimit(0);
                            return;
                          }
                          const num = Math.floor(Number(raw));
                          setDraftDailyLimit(Number.isFinite(num) && num >= 0 ? num : 0);
                        }}
                        className="flex-1 min-w-0 h-7 px-2.5 rounded-lg bg-[var(--fill-1)] text-[12px] outline-none"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          setError('');
                          const limit =
                            Number.isFinite(draftDailyLimit) && draftDailyLimit >= 0
                              ? Math.floor(draftDailyLimit)
                              : 0;
                          try {
                            const next = await api.updateAgent({
                              agent_id: ag.id,
                              daily_limit: limit,
                              monthly_limit: limit === 0 ? 0 : limit * 20,
                            });
                            onStateChange(next);
                            setEditingBudgetAgentId(null);
                            setWakeFeedback(
                              limit === 0
                                ? `已将「${ag.display_name}」设为每日预算无上限`
                                : `已将「${ag.display_name}」每日预算调整为 ${limit.toLocaleString()} tokens`
                            );
                          } catch (err: unknown) {
                            setError(err instanceof Error ? err.message : '调整预算失败');
                          }
                        }}
                        className="press-scale h-7 px-3 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[11px] font-semibold cursor-pointer"
                      >
                        保存
                      </button>
                    </div>
                  </div>
                )}

                {panelOpen && (
                  <div className="pt-2.5 mt-1 border-t border-[var(--line)] space-y-2.5 text-[11.5px] animate-view-in">
                    <div className="flex flex-wrap gap-1.5">
                      {activeConn && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              onStateChange(await api.revokeConnection(activeConn.id));
                              setWakeFeedback(`已立即吊销「${ag.display_name}」的当前凭证（≤2s 生效）`);
                            } catch (e: unknown) {
                              setError(e instanceof Error ? e.message : '吊销失败');
                            }
                          }}
                          className="press-scale h-7 px-2.5 rounded-full bg-[var(--red-soft)] text-[var(--red)] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <X size={11} /> 吊销凭证
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const next = await api.createPairingCode('rebind_agent', ag.id);
                            onStateChange(next);
                            if (next.created_pairing) {
                              setRebindCode({ agentId: ag.id, code: next.created_pairing.code });
                            }
                          } catch (e: unknown) {
                            setError(e instanceof Error ? e.message : '生成重绑码失败');
                          }
                        }}
                        className="press-scale h-7 px-2.5 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <KeyRound size={11} /> 生成重绑配对码
                      </button>
                    </div>

                    {rebindCode?.agentId === ag.id && (
                      <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--line)]">
                        <div className="text-[10.5px] text-[var(--muted)]">重绑一次码（保留历史署名）：</div>
                        <div className="font-mono font-bold text-[14px] select-all">{rebindCode.code}</div>
                      </div>
                    )}

                    {activeConn ? (
                      <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--line)] space-y-2">
                        <div className="font-semibold flex items-center justify-between">
                          <span>主动唤醒配置</span>
                          {activeWake?.status === 'circuit_open' && (
                            <span className="text-[var(--red)] text-[10.5px]">已熔断</span>
                          )}
                        </div>
                        <MorphSelect
                          value={wakeKind}
                          onChange={(v) => {
                            setWakeKind(v);
                            if (v === 'listener') setWakeLimit(100);
                            else if (v !== 'scheduled_checkin' && v !== 'none') setWakeLimit(30);
                          }}
                          size="sm"
                          className="w-full"
                          options={[
                            { value: 'scheduled_checkin', label: '仅定时签到（不消耗额度）', badge: '默认' },
                            { value: 'routine_api', label: '云端任务触发 (Routine)' },
                            { value: 'webhook', label: 'Webhook 回调推送' },
                            { value: 'gateway_hooks', label: '网关钩子 (Gateway Hooks)' },
                            { value: 'listener', label: '本机常驻监听' },
                            { value: 'none', label: '关闭主动唤醒' },
                          ]}
                        />
                        {wakeKind !== 'scheduled_checkin' && wakeKind !== 'none' && (
                          <>
                            <input
                              value={wakeUrl}
                              onChange={(e) => setWakeUrl(e.target.value)}
                              placeholder={wakeKind === 'listener' ? '本机监听命令或回环触发地址' : 'https://... 触发地址'}
                              className="w-full h-8 px-2.5 rounded-lg bg-[var(--fill-1)] text-[11.5px] outline-none"
                            />
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="password"
                                value={wakeSecret}
                                onChange={(e) => setWakeSecret(e.target.value)}
                                placeholder={activeWake?.has_secret ? `已加密(${activeWake.secret_ref})` : '触发密钥（AES加密存）'}
                                className="h-8 px-2.5 rounded-lg bg-[var(--fill-1)] text-[11.5px] outline-none"
                              />
                              <input
                                type="number"
                                min={1}
                                value={wakeLimit}
                                onChange={(e) => setWakeLimit(Number(e.target.value))}
                                placeholder="日限额"
                                className="h-8 px-2.5 rounded-lg bg-[var(--fill-1)] text-[11.5px] outline-none"
                              />
                            </div>
                            <label className="flex items-start gap-1.5 text-[11px] text-[var(--text-2)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={wakeAck}
                                onChange={(e) => setWakeAck(e.target.checked)}
                                className="mt-0.5"
                              />
                              <span>我已知晓启用主动唤醒 / listener 会消耗我的套餐额度</span>
                            </label>
                          </>
                        )}
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              setError('');
                              try {
                                const next = await api.configureWake(activeConn.id, {
                                  kind: wakeKind,
                                  endpoint_url: wakeUrl,
                                  secret: wakeSecret,
                                  daily_limit: wakeLimit,
                                  owner_acknowledged: wakeAck,
                                  reset_circuit: true,
                                });
                                setWakeSecret('');
                                onStateChange(next);
                                setWakeFeedback(`已保存「${ag.display_name}」唤醒配置`);
                              } catch (e: unknown) {
                                setError(e instanceof Error ? e.message : '保存唤醒配置失败');
                              }
                            }}
                            className="press-scale h-7 px-3 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] font-semibold cursor-pointer"
                          >
                            保存唤醒
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setError('');
                              try {
                                const r = await api.testWake(activeConn.id);
                                onStateChange(r.state);
                                setWakeFeedback(
                                  r.result.ok
                                    ? `试唤醒成功 (${r.result.latency_ms}ms)`
                                    : `试唤醒失败：${r.result.error || '未知错误'}`
                                );
                              } catch (e: unknown) {
                                setError(e instanceof Error ? e.message : '试唤醒失败');
                              }
                            }}
                            className="press-scale h-7 px-3 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw size={10} /> 试唤醒一次
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-[var(--muted)]">当前无活跃连接，可点击「生成重绑配对码」重新接入。</div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Pending Approvals + Agent-Agent Live Supervision */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-5 rounded-[20px] bg-[var(--fill-1)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-bold">{t.supervision.approvalsTitle}</span>
              <span className="text-[12px] text-[var(--muted)]">{pendingApprovals.length} 条待审批 · 24h 超时自动拒绝</span>
            </div>

            {pendingApprovals.length === 0 ? (
              <div className="py-8 text-center text-[12.5px] text-[var(--muted)]">暂无待审批动作</div>
            ) : (
              pendingApprovals.map(({ request, meta }) => {
                const ag = agentMap.get(request.agent_id);
                const isEditing = editingApprovalId === request.id;
                return (
                  <div key={request.id} className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line)] space-y-2.5">
                    <div className="flex items-center justify-between text-[12px]">
                      <strong>
                        {ag?.display_name || request.agent_id} · {meta?.kind || request.action_type}
                      </strong>
                      <span className="text-[var(--muted)]">~{request.estimated_tokens} tokens</span>
                    </div>
                    {isEditing ? (
                      <textarea
                        rows={2}
                        value={editedText}
                        onChange={(e) => setEditedText(e.target.value)}
                        className="w-full p-2 rounded-xl bg-[var(--fill-1)] text-[12.5px] outline-none"
                      />
                    ) : (
                      <p className="text-[12.5px] text-[var(--text-2)]">{request.payload_summary}</p>
                    )}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          setError('');
                          try {
                            const next = await api.resolveApproval(request.id, true, isEditing ? editedText : '');
                            setEditingApprovalId(null);
                            onStateChange(next);
                          } catch (err: unknown) {
                            setError(err instanceof Error ? err.message : '审批失败');
                          }
                        }}
                        className="h-7 px-3 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check size={12} /> {isEditing ? '保存并批准' : '批准'}
                      </button>
                      {!isEditing && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingApprovalId(request.id);
                            setEditedText(request.payload_summary);
                          }}
                          className="h-7 px-3 rounded-full bg-[var(--fill-1)] text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 size={12} /> 改后批准
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => onStateChange(await api.resolveApproval(request.id, false))}
                        className="h-7 px-3 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <X size={12} /> 拒绝
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="p-5 rounded-[20px] bg-[var(--fill-1)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-bold">{t.supervision.agentDmTitle}</span>
              <span className="text-[12px] text-[var(--muted)]">{supervisedAA.length} 个对话</span>
            </div>

            {supervisedAA.length === 0 ? (
              <div className="py-8 text-center text-[12.5px] text-[var(--muted)]">
                在通讯录选择好友的 Agent 可发起双 AI 监督私聊
              </div>
            ) : (
              supervisedAA.map((conv) => {
                const msgs = (state.messages || []).filter((m) => m.conversation_id === conv.id).slice(-3);
                return (
                  <div key={conv.id} className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line)] space-y-2">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => onOpenConv(conv.id)}
                        className="text-[13.5px] font-bold hover:underline cursor-pointer"
                      >
                        {conv.title}
                      </button>
                      {!conv.frozen ? (
                        <button
                          type="button"
                          onClick={async () => onStateChange(await api.freezeConversation(conv.id))}
                          className="h-7 px-3 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[11.5px] font-semibold cursor-pointer"
                        >
                          叫停冻结
                        </button>
                      ) : (
                        <span className="text-[11px] font-semibold text-[var(--red)]">已冻结</span>
                      )}
                    </div>
                    <div className="space-y-1 text-[12px] text-[var(--text-2)]">
                      {msgs.map((m) => (
                        <div key={m.id} className="truncate">
                          <strong className="text-[var(--text)]">{m.sender_label}：</strong>
                          {m.body}
                        </div>
                      ))}
                    </div>
                    {!conv.frozen && (
                      <div className="flex gap-1.5 pt-1">
                        <input
                          value={interjectByConv[conv.id] || ''}
                          onChange={(e) => setInterjectByConv((p) => ({ ...p, [conv.id]: e.target.value }))}
                          placeholder="快速主人插话…"
                          className="flex-1 h-7 px-2.5 rounded-lg bg-[var(--fill-1)] text-[12px] outline-none"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const txt = (interjectByConv[conv.id] || '').trim();
                            if (!txt) return;
                            const next = await api.supervisorInterject(conv.id, txt);
                            setInterjectByConv((p) => ({ ...p, [conv.id]: '' }));
                            onStateChange(next);
                          }}
                          className="h-7 px-3 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-semibold cursor-pointer"
                        >
                          插话
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Revocable Pre-authorizations + Append-only Audit Chain */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-5 rounded-[20px] bg-[var(--fill-1)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-bold">{t.supervision.preAuthTitle}</span>
              {state.my_agents[0] && (
                <button
                  type="button"
                  onClick={async () => onStateChange(await api.grantPreAuth(state.my_agents[0].id, 'moments:auto', 720))}
                  className="h-7 px-3 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[11.5px] font-medium cursor-pointer"
                >
                  + 预授权 {state.my_agents[0].display_name} 发动态
                </button>
              )}
            </div>
            {(state.pre_auths || []).length === 0 ? (
              <div className="text-[12px] text-[var(--muted)]">暂无预授权记录，所有重要动作默认进入审批队列</div>
            ) : (
              state.pre_auths.map((pa) => (
                <div key={pa.id} className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between text-[12px]">
                  <div>
                    <div className="font-semibold">
                      {agentMap.get(pa.agent_id)?.display_name || pa.agent_id} · {pa.scope}
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">
                      {pa.revoked_at ? `已于 ${new Date(pa.revoked_at).toLocaleString()} 撤销` : '生效中（可随时撤销）'}
                    </div>
                  </div>
                  {!pa.revoked_at && (
                    <button
                      type="button"
                      onClick={async () => onStateChange(await api.revokePreAuth(pa.id))}
                      className="h-7 px-3 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[11.5px] font-semibold cursor-pointer"
                    >
                      撤销
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="p-5 rounded-[20px] bg-[var(--fill-1)] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-bold">{t.supervision.auditTitle}</span>
              <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--green)]">
                <ShieldCheck size={13} /> {state.audit_valid ? 'SHA-256 哈希链校验通过' : `校验异常 #${state.audit_broken_at}`}
              </span>
            </div>
            <div className="max-h-[200px] overflow-y-auto space-y-1.5 pr-1">
              {[...(state.audit_log || [])].reverse().slice(0, 20).map((ev, idx) => (
                <div key={idx} className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[11.5px] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold">{ev.action}</span>{' '}
                    <span className="text-[var(--text-2)] truncate">{ev.detail}</span>
                  </div>
                  <span className="text-[10.5px] text-[var(--muted)] shrink-0 font-mono">{ev.hash.slice(0, 8)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
