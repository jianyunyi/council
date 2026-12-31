import React, { useMemo, useState } from 'react';
import { Plus, Send, CheckCircle2, XCircle, AlertTriangle, ArrowRight } from 'lucide-react';
import { api } from '../api';
import { t } from '../i18n/zh-CN';
import type { CouncilPhase, CouncilSession, SocialState } from '../types';

interface Props {
  state: SocialState;
  activeConvId: string;
  activeCouncilId: string;
  onSelectCouncil: (id: string) => void;
  onStateChange: (s: SocialState) => void;
}

const PHASES: Array<{ key: CouncilPhase; label: string }> = [
  { key: 'draft', label: '1. draft' },
  { key: 'stating', label: '2. 陈述' },
  { key: 'questioning', label: '3. 质询' },
  { key: 'proposing', label: '4. 提案' },
  { key: 'deciding', label: '5. 拍板' },
  { key: 'closed', label: '6. 落档' },
];

export const CouncilView: React.FC<Props> = ({
  state,
  activeConvId,
  activeCouncilId,
  onSelectCouncil,
  onStateChange,
}) => {
  const [showCreate, setShowCreate] = useState(false);
  const [newTopic, setNewTopic] = useState('周末出行路线与预算分配');
  const [goalType, setGoalType] = useState<'decision' | 'plan' | 'review'>('decision');
  const [budgetTokens, setBudgetTokens] = useState(5000);
  const [budgetRounds, setBudgetRounds] = useState(6);

  const [stance, setStance] = useState('');
  const [basis, setBasis] = useState('');
  const [uncertainties, setUncertainties] = useState('');

  const [qFrom, setQFrom] = useState('');
  const [qTarget, setQTarget] = useState('');
  const [qKind, setQKind] = useState<'challenge' | 'supplement' | 'agree'>('challenge');
  const [qBody, setQBody] = useState('');
  const [qEvidence, setQEvidence] = useState('');

  const [propTitle, setPropTitle] = useState('方案 A：轻体力打车 + 重点游览');
  const [propSummary, setPropSummary] = useState('坡道路段直接打车，平缓路段步行');
  const [propCost, setPropCost] = useState('¥480');
  const [propRisk, setPropRisk] = useState('早高峰需提前约车');

  const [conclusion, setConclusion] = useState('');
  const [actionTitle, setActionTitle] = useState('');
  const [forwardConvId, setForwardConvId] = useState('');
  const [error, setError] = useState('');

  const cur = state.current_human;
  const councils = state.councils || [];
  const activeCouncil: CouncilSession | undefined =
    councils.find((c) => c.id === activeCouncilId) || councils[councils.length - 1];

  const groupConvs = useMemo(
    () => (state.conversations || []).filter((c) => c.type === 'group' || c.type === 'dm_agent'),
    [state.conversations]
  );
  const defaultConvId = activeConvId || groupConvs[0]?.id || '';

  const pNameMap = useMemo(() => {
    const m = new Map<string, string>();
    if (activeCouncil) {
      activeCouncil.participants.forEach((p) => m.set(p.id, p.display_name));
    }
    return m;
  }, [activeCouncil]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!defaultConvId) {
      setError('请先在消息页创建一个群聊或 Agent 单聊');
      return;
    }
    try {
      const next = await api.createCouncil({
        conversation_id: defaultConvId,
        topic: newTopic.trim(),
        goal_type: goalType,
        participant_agent_ids: [],
        budget_tokens: Number(budgetTokens) || 5000,
        budget_rounds: Number(budgetRounds) || 6,
      });
      setShowCreate(false);
      onStateChange(next);
      if (next.active_council_id) onSelectCouncil(next.active_council_id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '发起议事失败');
    }
  };

  const runAction = async (fn: () => Promise<SocialState>) => {
    setError('');
    try {
      const next = await fn();
      onStateChange(next);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '操作失败');
    }
  };

  return (
    <div className="flex-1 min-w-0 min-h-0 flex gap-3">
      {/* Left Council Sessions List */}
      <div className="w-[280px] shrink-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] flex flex-col overflow-hidden">
        <div className="px-5 pt-[18px] pb-3 flex items-center justify-between">
          <span className="text-[18px] font-bold tracking-tight">{t.council.title}</span>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="w-8 h-8 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] grid place-items-center cursor-pointer"
            title={t.council.newTopic}
          >
            <Plus size={15} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-4 space-y-1">
          {councils.length === 0 ? (
            <div className="p-4 text-center text-[12.5px] text-[var(--muted)] space-y-3 mt-4">
              <p>还没有议事记录。单人与自己的 1 个或多个 Agent 也可以开一场正式议事。</p>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer"
              >
                {t.council.newTopic}
              </button>
            </div>
          ) : (
            [...councils].reverse().map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectCouncil(c.id)}
                className={`w-full text-left p-3 rounded-[14px] cursor-pointer ${
                  activeCouncil?.id === c.id ? 'bg-[var(--fill-2)]' : 'hover:bg-[var(--fill-1)]'
                }`}
              >
                <div className="text-[13.5px] font-semibold truncate">{c.topic}</div>
                <div className="flex items-center justify-between text-[11px] text-[var(--muted)] mt-1">
                  <span>{c.goal_type}</span>
                  <span>{c.phase}</span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Main Council Stage */}
      <div className="flex-1 min-w-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] overflow-y-auto p-7">
        {!activeCouncil ? (
          <div className="max-w-[680px] mx-auto py-14 text-center space-y-3">
            <h2 className="text-[22px] font-bold">{t.council.title}</h2>
            <p className="text-[13.5px] text-[var(--text-2)]">{t.council.subtitle}</p>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="h-10 px-5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[13px] font-semibold cursor-pointer"
            >
              {t.council.newTopic}
            </button>
          </div>
        ) : (
          <div className="max-w-[820px] mx-auto space-y-5">
            {/* Topic & 6-stage stepper */}
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--fill-1)] text-[11.5px] font-semibold">
                  {activeCouncil.goal_type}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--green-soft)] text-[var(--green)] text-[11.5px] font-semibold">
                  {t.council.humanOnlyRule}
                </span>
                <span className="text-[12px] text-[var(--muted)]">
                  预算：{activeCouncil.used_tokens} / {activeCouncil.budget_tokens} tokens · {activeCouncil.used_rounds}/
                  {activeCouncil.budget_rounds} 轮
                </span>
              </div>

              <h1 className="text-[24px] font-bold tracking-tight">{activeCouncil.topic}</h1>

              <div className="flex flex-wrap gap-1.5 mt-3">
                {PHASES.map((ph, idx) => {
                  const curIdx = PHASES.findIndex((p) => p.key === activeCouncil.phase);
                  const isCur = activeCouncil.phase === ph.key;
                  const isDone = curIdx > idx && activeCouncil.phase !== 'aborted';
                  return (
                    <span
                      key={ph.key}
                      className={`px-3 py-1 rounded-full text-[12px] font-semibold transition-colors ${
                        isCur
                          ? 'bg-[var(--inverse)] text-[var(--on-inverse)]'
                          : isDone
                            ? 'bg-[var(--green-soft)] text-[var(--green)]'
                            : 'bg-[var(--fill-1)] text-[var(--muted)]'
                      }`}
                    >
                      {isDone ? `✓ ${ph.label}` : ph.label}
                    </span>
                  );
                })}
                {activeCouncil.phase === 'aborted' && (
                  <span className="px-3 py-1 rounded-full text-[12px] font-semibold bg-[var(--red-soft)] text-[var(--red)]">
                    已中止
                  </span>
                )}
              </div>
            </div>

            {error && <div className="p-3 rounded-xl bg-[var(--red-soft)] text-[var(--red)] text-[12.5px]">{error}</div>}

            {activeCouncil.paused_by_budget && (
              <div className="p-4 rounded-2xl bg-[var(--amber-soft)] text-[var(--amber)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[13px] font-semibold">
                  <AlertTriangle size={16} /> {activeCouncil.paused_reason || '议事已达预算上限并暂停'}
                </div>
                {cur?.id === activeCouncil.initiator_human_id && (
                  <button
                    type="button"
                    onClick={() => runAction(() => api.addCouncilBudget(activeCouncil.id, 3000, 4))}
                    className="h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer"
                  >
                    发起人追加 +3000 tokens / +4 轮
                  </button>
                )}
              </div>
            )}

            {/* Participants */}
            <div className="p-4 rounded-2xl bg-[var(--fill-1)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {activeCouncil.participants.map((p) => (
                  <div key={p.id} className="px-3 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[12px] flex items-center gap-1.5">
                    <span className="font-semibold">{p.display_name}</span>
                    {p.type === 'agent' && (
                      <span className={p.abstained ? 'text-[var(--muted)]' : p.confirmed ? 'text-[var(--green)]' : 'text-[var(--amber)]'}>
                        {p.abstained ? '已弃权' : p.confirmed ? '已确认' : '待主人确认'}
                      </span>
                    )}
                    {p.type === 'agent' && !p.confirmed && p.owner_human_id === cur?.id && activeCouncil.phase === 'draft' && (
                      <button
                        type="button"
                        onClick={() => runAction(() => api.confirmCouncilParticipant(activeCouncil.id, p.id, true))}
                        className="ml-1 underline cursor-pointer font-semibold"
                      >
                        同意参会
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {activeCouncil.phase !== 'closed' && activeCouncil.phase !== 'aborted' && (
                <button
                  type="button"
                  onClick={() => runAction(() => api.abortCouncil(activeCouncil.id, '发起人主动中止议事'))}
                  className="h-7 px-3 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[11.5px] font-semibold cursor-pointer"
                >
                  中止议事
                </button>
              )}
            </div>

            {/* Phase 1: DRAFT */}
            {activeCouncil.phase === 'draft' && (
              <div className="p-5 rounded-2xl border border-[var(--line)] space-y-3">
                <div className="text-[14px] font-bold">准备开场（Draft）</div>
                <p className="text-[13px] text-[var(--text-2)]">
                  确认参会 Agent 后，进入「陈述」阶段：每个参会 Agent 将独立发表「立场 + 依据 + 不确定项」。
                </p>
                <button
                  type="button"
                  onClick={() => runAction(() => api.startCouncilStating(activeCouncil.id))}
                  className="h-9 px-5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  开始陈述阶段 <ArrowRight size={14} />
                </button>
              </div>
            )}

            {/* Phase 2: STATING */}
            {(activeCouncil.phase === 'stating' || (activeCouncil.statements && activeCouncil.statements.length > 0)) && (
              <div className="p-5 rounded-2xl border border-[var(--line)] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[14px] font-bold">陈述区（立场 · 依据 · 不确定项）</span>
                  {activeCouncil.phase === 'stating' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          runAction(() => api.submitCouncilStatement({ council_id: activeCouncil.id, auto_agents: true }))
                        }
                        className="h-8 px-3.5 rounded-full bg-[var(--fill-1)] text-[12px] font-semibold cursor-pointer"
                      >
                        让已确认 Agent 陈述
                      </button>
                      <button
                        type="button"
                        onClick={() => runAction(() => api.startCouncilQuestioning(activeCouncil.id))}
                        className="h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer"
                      >
                        进入质询阶段
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {(activeCouncil.statements || []).map((st, idx) => (
                    <div key={idx} className="p-3.5 rounded-xl bg-[var(--fill-1)] text-[12.5px] space-y-1">
                      <div className="font-bold">{pNameMap.get(st.participant_id) || st.participant_id}</div>
                      {st.abstained ? (
                        <div className="text-[var(--muted)]">超时未发言，系统已标为「弃权」继续推进</div>
                      ) : (
                        <>
                          <div>立场：{st.stance}</div>
                          <div className="text-[var(--text-2)]">依据：{st.basis}</div>
                          {st.uncertainties && <div className="text-[var(--muted)]">不确定项：{st.uncertainties}</div>}
                        </>
                      )}
                    </div>
                  ))}
                </div>

                {activeCouncil.phase === 'stating' && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-2">
                    <input
                      value={stance}
                      onChange={(e) => setStance(e.target.value)}
                      placeholder="我的立场"
                      className="h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[12.5px] outline-none"
                    />
                    <input
                      value={basis}
                      onChange={(e) => setBasis(e.target.value)}
                      placeholder="核心依据"
                      className="h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[12.5px] outline-none"
                    />
                    <div className="flex gap-2">
                      <input
                        value={uncertainties}
                        onChange={(e) => setUncertainties(e.target.value)}
                        placeholder="不确定项（选填）"
                        className="flex-1 h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[12.5px] outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          runAction(async () => {
                            const next = await api.submitCouncilStatement({
                              council_id: activeCouncil.id,
                              stance,
                              basis,
                              uncertainties,
                            });
                            setStance('');
                            setBasis('');
                            setUncertainties('');
                            return next;
                          })
                        }
                        className="h-9 px-3.5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer"
                      >
                        提交
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Phase 3: QUESTIONING */}
            {(activeCouncil.phase === 'questioning' || (activeCouncil.questions && activeCouncil.questions.length > 0)) && (
              <div className="p-5 rounded-2xl border border-[var(--line)] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[14px] font-bold">两两质询（每对至多 2 来回 · 附和必须带新证据）</span>
                  {activeCouncil.phase === 'questioning' && (
                    <button
                      type="button"
                      onClick={() =>
                        runAction(() =>
                          api.startCouncilProposing(activeCouncil.id, [
                            {
                              id: 'prop_1',
                              title: propTitle,
                              summary: propSummary,
                              cost_note: propCost,
                              risk_note: propRisk,
                              author_id: activeCouncil.participants[0]?.id || '',
                            },
                          ])
                        )
                      }
                      className="h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer"
                    >
                      汇总进入提案阶段
                    </button>
                  )}
                </div>

                {(activeCouncil.questions || []).map((q, idx) => (
                  <div key={idx} className="p-3 rounded-xl bg-[var(--fill-1)] text-[12.5px]">
                    <div className="flex items-center gap-2 font-semibold mb-0.5">
                      <span>
                        {pNameMap.get(q.from_id) || q.from_id} → {pNameMap.get(q.target_id) || q.target_id}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--surface)] text-[10.5px]">
                        {q.kind === 'agree' ? '附和（含新证据）' : q.kind === 'supplement' ? '补充' : '质疑'}
                      </span>
                    </div>
                    <div>{q.body}</div>
                    {q.new_evidence && <div className="text-[var(--green)] mt-0.5">新论据：{q.new_evidence}</div>}
                  </div>
                ))}

                {activeCouncil.phase === 'questioning' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2">
                    <select
                      value={qFrom || activeCouncil.participants[0]?.id || ''}
                      onChange={(e) => setQFrom(e.target.value)}
                      className="h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[12.5px]"
                    >
                      {activeCouncil.participants.map((p) => (
                        <option key={p.id} value={p.id}>
                          提问方：{p.display_name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={qTarget || activeCouncil.participants[1]?.id || activeCouncil.participants[0]?.id || ''}
                      onChange={(e) => setQTarget(e.target.value)}
                      className="h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[12.5px]"
                    >
                      {activeCouncil.participants.map((p) => (
                        <option key={p.id} value={p.id}>
                          被质询方：{p.display_name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={qKind}
                      onChange={(e) => setQKind(e.target.value as 'challenge' | 'supplement' | 'agree')}
                      className="h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[12.5px]"
                    >
                      <option value="challenge">质疑 (challenge)</option>
                      <option value="supplement">补充 (supplement)</option>
                      <option value="agree">附和 (agree · 必须填新证据)</option>
                    </select>
                    <input
                      value={qEvidence}
                      onChange={(e) => setQEvidence(e.target.value)}
                      placeholder={qKind === 'agree' ? '必填：支持附和的新事实/新论据' : '附加事实（选填）'}
                      className="h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[12.5px] outline-none"
                    />
                    <div className="md:col-span-2 flex gap-2">
                      <input
                        value={qBody}
                        onChange={(e) => setQBody(e.target.value)}
                        placeholder="质询或补充内容…"
                        className="flex-1 h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[12.5px] outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          runAction(async () => {
                            const next = await api.addCouncilQuestion({
                              council_id: activeCouncil.id,
                              from_id: qFrom || activeCouncil.participants[0]?.id,
                              target_id: qTarget || activeCouncil.participants[1]?.id || activeCouncil.participants[0]?.id,
                              kind: qKind,
                              body: qBody,
                              new_evidence: qEvidence,
                              tokens_used: 120,
                            });
                            setQBody('');
                            setQEvidence('');
                            return next;
                          })
                        }
                        className="h-9 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer"
                      >
                        提交质询
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Phase 4 & 5: PROPOSING & DECIDING */}
            {(activeCouncil.proposals?.length || activeCouncil.phase === 'proposing' || activeCouncil.phase === 'deciding') && (
              <div className="p-5 rounded-2xl border border-[var(--line)] space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-[14px] font-bold">提案与真人拍板（Agent 票仅作参考）</span>
                  {activeCouncil.phase === 'proposing' && (
                    <button
                      type="button"
                      onClick={() => runAction(() => api.openCouncilDecision(activeCouncil.id))}
                      className="h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer"
                    >
                      开放真人拍板
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {(activeCouncil.proposals || []).map((prop) => {
                    const isSelected = activeCouncil.selected_proposal_id === prop.id;
                    return (
                      <div
                        key={prop.id}
                        className={`p-4 rounded-2xl border ${
                          isSelected ? 'border-[var(--text)] bg-[var(--fill-1)]' : 'border-[var(--line)] bg-[var(--surface-2)]'
                        } space-y-2`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <strong className="text-[14px] leading-snug flex-1 min-w-[160px]">{prop.title}</strong>
                          <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-[var(--fill-1)] text-[var(--text-2)] whitespace-nowrap shrink-0 tabular-nums">
                            参考票 {prop.agent_votes?.length || 0} · 不计入决定
                          </span>
                        </div>
                        <p className="text-[12.5px] text-[var(--text-2)]">{prop.summary}</p>
                        <div className="text-[11.5px] text-[var(--muted)]">
                          成本：{prop.cost_note || '待定'} · 风险：{prop.risk_note || '低'}
                        </div>

                        {(activeCouncil.phase === 'proposing' || activeCouncil.phase === 'deciding') && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {state.my_agents[0] && (
                              <button
                                type="button"
                                onClick={() =>
                                  runAction(() => api.voteCouncilRef(activeCouncil.id, state.my_agents[0].id, prop.id))
                                }
                                className="h-7 px-3 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[11px] font-medium cursor-pointer"
                              >
                                让 {state.my_agents[0].display_name} 投参考票
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                runAction(() =>
                                  api.decideCouncil({
                                    council_id: activeCouncil.id,
                                    actor_type: 'human',
                                    decision: 'approve',
                                    proposal_id: prop.id,
                                    conclusion: conclusion.trim() || `采纳「${prop.title}」`,
                                    action_items: actionTitle.trim()
                                      ? [
                                          {
                                            id: `ai_${Date.now()}`,
                                            title: actionTitle.trim(),
                                            assignee_type: state.my_agents[0] ? 'agent' : 'human',
                                            assignee_id: state.my_agents[0]?.id || cur?.id || '',
                                            status: 'pending',
                                          },
                                        ]
                                      : [],
                                  })
                                )
                              }
                              className="h-7 px-3.5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 size={12} /> 真人拍板通过
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {(activeCouncil.phase === 'proposing' || activeCouncil.phase === 'deciding') && (
                  <div className="p-3.5 rounded-xl bg-[var(--fill-1)] grid grid-cols-1 md:grid-cols-3 gap-2">
                    <input
                      value={conclusion}
                      onChange={(e) => setConclusion(e.target.value)}
                      placeholder="拍板补充结论（选填）"
                      className="h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[12.5px] outline-none"
                    />
                    <input
                      value={actionTitle}
                      onChange={(e) => setActionTitle(e.target.value)}
                      placeholder="派单任务标题（例如：预订无障碍包车）"
                      className="h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[12.5px] outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          runAction(() =>
                            api.decideCouncil({
                              council_id: activeCouncil.id,
                              actor_type: 'human',
                              decision: 'defer',
                              conclusion: conclusion.trim() || '暂缓延期决定',
                            })
                          )
                        }
                        className="flex-1 h-9 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[12px] font-semibold cursor-pointer"
                      >
                        延期
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          runAction(() =>
                            api.decideCouncil({
                              council_id: activeCouncil.id,
                              actor_type: 'human',
                              decision: 'reject',
                              conclusion: conclusion.trim() || '否决当前提案',
                            })
                          )
                        }
                        className="flex-1 h-9 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[12px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <XCircle size={13} /> 否决
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Phase 6: CLOSED Archive Card + Action Items + Forward */}
            {activeCouncil.phase === 'closed' && (
              <div className="p-5 rounded-2xl bg-[var(--fill-1)] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[15px] font-bold">已落档议事结论卡</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--green-soft)] text-[var(--green)] text-[11.5px] font-semibold">
                    {activeCouncil.decision}
                  </span>
                </div>
                <p className="text-[14px] font-medium">{activeCouncil.conclusion}</p>

                {activeCouncil.action_items && activeCouncil.action_items.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <div className="text-[12px] font-semibold text-[var(--muted)]">派单与回填进度</div>
                    {activeCouncil.action_items.map((item) => (
                      <div key={item.id} className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between text-[12.5px]">
                        <span>{item.title}</span>
                        <select
                          value={item.status}
                          onChange={(e) => runAction(() => api.updateActionItem(activeCouncil.id, item.id, e.target.value))}
                          className="h-7 px-2 rounded-lg bg-[var(--fill-1)] text-[11.5px]"
                        >
                          <option value="pending">待办</option>
                          <option value="in_progress">进行中</option>
                          <option value="done">已完成</option>
                        </select>
                      </div>
                    ))}
                  </div>
                )}

                {state.conversations.length > 0 && (
                  <div className="flex items-center gap-2 pt-2">
                    <select
                      value={forwardConvId || state.conversations[0].id}
                      onChange={(e) => setForwardConvId(e.target.value)}
                      className="h-8 px-3 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[12px]"
                    >
                      {state.conversations.map((c) => (
                        <option key={c.id} value={c.id}>
                          转发到：{c.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(() => api.forwardCouncilCard(activeCouncil.id, forwardConvId || state.conversations[0].id))
                      }
                      className="h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Send size={12} /> 转发结论卡
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create Council Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-40 bg-black/45 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="w-full max-w-[440px] rounded-[22px] bg-[var(--surface)] border border-[var(--line)] p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-bold">{t.council.newTopic}</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="text-[12px] text-[var(--muted)] cursor-pointer">
                取消
              </button>
            </div>
            <input
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder="议题，例如：京都包车还是公交？"
              required
              className="w-full h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[13px] outline-none"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={goalType}
                onChange={(e) => setGoalType(e.target.value as 'decision' | 'plan' | 'review')}
                className="h-9 px-2 rounded-xl bg-[var(--fill-1)] text-[12.5px]"
              >
                <option value="decision">决策拍板</option>
                <option value="plan">方案规划</option>
                <option value="review">复盘评审</option>
              </select>
              <input
                type="number"
                value={budgetTokens}
                onChange={(e) => setBudgetTokens(Number(e.target.value))}
                placeholder="Token 上限"
                className="h-9 px-2.5 rounded-xl bg-[var(--fill-1)] text-[12.5px]"
              />
              <input
                type="number"
                value={budgetRounds}
                onChange={(e) => setBudgetRounds(Number(e.target.value))}
                placeholder="轮次上限"
                className="h-9 px-2.5 rounded-xl bg-[var(--fill-1)] text-[12.5px]"
              />
            </div>
            <button
              type="submit"
              className="w-full h-9 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[13px] font-semibold cursor-pointer"
            >
              创建议事（Draft）
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
