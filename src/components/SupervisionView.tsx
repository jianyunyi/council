import React, { useState } from 'react';
import { ShieldCheck, PauseCircle, PlayCircle, Download, Check, X, Edit3 } from 'lucide-react';
import { api } from '../api';
import { t } from '../i18n/zh-CN';
import type { SocialState } from '../types';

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

        {/* Owned Agents Status & Budget Bars */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {state.my_agents.map((ag) => {
            const pct =
              ag.budget.daily_limit_tokens > 0
                ? Math.min(100, Math.round((ag.budget.daily_used_tokens / ag.budget.daily_limit_tokens) * 100))
                : 0;
            const offlineQueue = state.offline_queues?.[ag.id] || [];
            return (
              <div key={ag.id} className="p-4 rounded-[20px] bg-[var(--surface-2)] border border-[var(--line)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <strong className="text-[14px]">{ag.display_name}</strong>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      ag.paused
                        ? 'bg-[var(--red-soft)] text-[var(--red)]'
                        : pct >= 80
                          ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                          : 'bg-[var(--green-soft)] text-[var(--green)]'
                    }`}
                  >
                    {ag.paused ? '已暂停' : `${pct}%`}
                  </span>
                </div>

                <div className="text-[20px] font-bold tracking-tight tabular-nums">
                  {ag.budget.daily_used_tokens.toLocaleString()}{' '}
                  <span className="text-[12px] font-normal text-[var(--muted)]">
                    / {ag.budget.daily_limit_tokens.toLocaleString()}
                    {ag.budget.used_estimated ? ' 估算' : ''}
                  </span>
                </div>

                <div className="h-1.5 rounded-full bg-[var(--fill-2)] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      pct >= 100 ? 'bg-[var(--red)]' : pct >= 80 ? 'bg-[var(--amber)]' : 'bg-[var(--text)]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11.5px] text-[var(--muted)] pt-1">
                  <span>{ag.permission_level} · {ag.approval_mode}</span>
                  <button
                    type="button"
                    onClick={async () => onStateChange(await api.updateAgent({ agent_id: ag.id, paused: !ag.paused }))}
                    className="font-semibold text-[var(--text)] cursor-pointer"
                  >
                    {ag.paused ? '恢复' : '暂停'}
                  </button>
                </div>

                {offlineQueue.length > 0 && (
                  <div className="text-[11px] text-[var(--amber)]">离线待补答留言：{offlineQueue.length} 条</div>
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
