import React, { useMemo, useState } from 'react';
import { QrCode, Link2, UserPlus, Plus, Ban, Check, X, Trash2 } from 'lucide-react';
import { api } from '../api';
import { t } from '../i18n/zh-CN';
import type { Agent, Human, SocialState } from '../types';
import { AvatarOrb } from './AvatarOrb';
import { MorphSelect } from './MorphSelect';
import { SpringyInput } from './SpringyInput';

interface Props {
  state: SocialState;
  onStateChange: (s: SocialState) => void;
  onOpenConv: (convId: string) => void;
  onOpenOnboarding: () => void;
}

export const ContactsView: React.FC<Props> = ({ state, onStateChange, onOpenConv, onOpenOnboarding }) => {
  const [selectedKind, setSelectedKind] = useState<'human' | 'agent'>('agent');
  const [selectedId, setSelectedId] = useState<string>('');
  const [showAddFriend, setShowAddFriend] = useState(false);
  const [friendHandle, setFriendHandle] = useState('');
  const [friendNote, setFriendNote] = useState('一起和各自的 Agent 协作讨论');
  const [targetGroupId, setTargetGroupId] = useState('');
  const [peerMyAgentId, setPeerMyAgentId] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [confirmDeleteAgentId, setConfirmDeleteAgentId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const curHuman = state.current_human;
  const allAgents = useMemo(() => [...state.my_agents, ...state.friend_agents], [state.my_agents, state.friend_agents]);
  const selectedHuman: Human | undefined =
    selectedKind === 'human' ? state.friends.find((f) => f.id === selectedId) || state.friends[0] : undefined;
  const selectedAgent: Agent | undefined =
    selectedKind === 'agent'
      ? allAgents.find((a) => a.id === selectedId) || state.my_agents[0] || state.friend_agents[0]
      : undefined;

  const myGroups = (state.conversations || []).filter((c) => c.type === 'group');

  const handleRequestFriend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const normalized = friendHandle.trim().startsWith('@') ? friendHandle.trim() : `@${friendHandle.trim()}`;
      const next = await api.requestFriend(normalized, friendNote.trim());
      onStateChange(next);
      setFriendHandle('');
      setNotice(`已向 ${normalized} 发送好友申请，通过后双方 Agent 名片将按可见范围互相展示。`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '申请失败');
    }
  };

  const inviteUrl = curHuman ? `council://invite/${curHuman.handle}` : 'council://invite/@me';

  return (
    <div className="flex-1 min-w-0 min-h-0 flex gap-3">
      {/* Left Directory Column */}
      <div className="w-[310px] shrink-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] flex flex-col overflow-hidden">
        <div className="px-5 pt-[18px] pb-3 flex items-center justify-between gap-2">
          <span className="text-[18px] font-bold tracking-tight">{t.contacts.title}</span>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setShowAddFriend(!showAddFriend)}
              className="h-8 px-3 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[12px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <UserPlus size={13} /> {t.contacts.addFriend}
            </button>
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="h-8 px-3 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Plus size={13} /> {t.contacts.connectAgent}
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-4 space-y-4">
          {state.incoming_friends.length > 0 && (
            <div>
              <div className="px-3 text-[11px] font-semibold text-[var(--amber)] mb-1">待处理好友申请</div>
              <div className="space-y-1.5 px-1">
                {state.incoming_friends.map((req) => (
                  <div key={req.human.id} className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--line)] space-y-2">
                    <div className="flex items-center gap-2.5">
                      <AvatarOrb type="human" name={req.human.display_name} avatar={req.human.avatar} size={32} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-semibold truncate">{req.human.display_name}</div>
                        <div className="text-[11px] text-[var(--muted)] truncate">{req.note || req.human.handle}</div>
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={async () => onStateChange(await api.respondFriend(req.human.id, true))}
                        className="flex-1 h-7 rounded-lg bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Check size={12} /> 通过
                      </button>
                      <button
                        type="button"
                        onClick={async () => onStateChange(await api.respondFriend(req.human.id, false))}
                        className="flex-1 h-7 rounded-lg bg-[var(--fill-1)] text-[11.5px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <X size={12} /> 忽略
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="px-3 text-[11px] font-semibold text-[var(--muted)] mb-1">{t.contacts.myAgentsSection}</div>
            {state.my_agents.length === 0 ? (
              <button
                type="button"
                onClick={onOpenOnboarding}
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--fill-1)] text-[12px] text-[var(--text-2)] text-left cursor-pointer"
              >
                还没有 Agent → 点击接入第一个
              </button>
            ) : (
              state.my_agents.map((ag) => (
                <button
                  key={ag.id}
                  type="button"
                  onClick={() => {
                    setSelectedKind('agent');
                    setSelectedId(ag.id);
                    setShowAddFriend(false);
                  }}
                  className={`w-full text-left flex items-center gap-3 px-3 py-2 rounded-[14px] cursor-pointer ${
                    selectedKind === 'agent' && selectedAgent?.id === ag.id ? 'bg-[var(--fill-2)]' : 'hover:bg-[var(--fill-1)]'
                  }`}
                >
                  <AvatarOrb type="agent" name={ag.display_name} avatar={ag.avatar} ownerPin={ag.owner_display_name} size={36} presence={ag.presence} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold truncate">{ag.display_name}</div>
                    <div className="text-[11.5px] text-[var(--muted)] truncate">
                      {ag.engine} · {ag.paused ? '已暂停' : '在线'}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>

          <div>
            <div className="px-3 text-[11px] font-semibold text-[var(--muted)] mb-1">{t.contacts.friendsSection}</div>
            {state.friends.length === 0 ? (
              <div className="px-3 py-2 text-[12px] text-[var(--muted)]">暂无好友（单人也可使用群聊与议事）</div>
            ) : (
              state.friends.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setSelectedKind('human');
                    setSelectedId(f.id);
                    setShowAddFriend(false);
                  }}
                  className={`w-full text-left flex items-center gap-3 px-3 py-2 rounded-[14px] cursor-pointer ${
                    selectedKind === 'human' && selectedHuman?.id === f.id ? 'bg-[var(--fill-2)]' : 'hover:bg-[var(--fill-1)]'
                  }`}
                >
                  <AvatarOrb type="human" name={f.display_name} avatar={f.avatar} size={36} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold truncate">{f.display_name}</div>
                    <div className="text-[11.5px] text-[var(--muted)] truncate">{f.handle}</div>
                  </div>
                </button>
              ))
            )}
          </div>

          <div>
            <div className="px-3 text-[11px] font-semibold text-[var(--muted)] mb-1">{t.contacts.friendAgentsSection}</div>
            {state.friend_agents.length === 0 ? (
              <div className="px-3 py-2 text-[12px] text-[var(--muted)]">好友通过后，其公开名片的 Agent 会显示在这里</div>
            ) : (
              state.friend_agents.map((ag) => (
                <button
                  key={ag.id}
                  type="button"
                  onClick={() => {
                    setSelectedKind('agent');
                    setSelectedId(ag.id);
                    setShowAddFriend(false);
                  }}
                  className={`w-full text-left flex items-center gap-3 px-3 py-2 rounded-[14px] cursor-pointer ${
                    selectedKind === 'agent' && selectedAgent?.id === ag.id ? 'bg-[var(--fill-2)]' : 'hover:bg-[var(--fill-1)]'
                  }`}
                >
                  <AvatarOrb type="agent" name={ag.display_name} avatar={ag.avatar} ownerPin={ag.owner_display_name} size={36} presence={ag.presence} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold truncate">{ag.display_name}</div>
                    <div className="text-[11.5px] text-[var(--muted)] truncate">{ag.owner_display_name} 的 agent</div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Right Detail / Add Friend Canvas */}
      <div className="flex-1 min-w-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] overflow-y-auto p-7">
        <div className="max-w-[760px] mx-auto space-y-5">
          {error && <div className="p-3 rounded-xl bg-[var(--red-soft)] text-[var(--red)] text-[12.5px]">{error}</div>}
          {notice && <div className="p-3 rounded-xl bg-[var(--green-soft)] text-[var(--green)] text-[12.5px]">{notice}</div>}

          {showAddFriend ? (
            <div className="space-y-4">
              <h2 className="text-[22px] font-bold tracking-tight">加真人好友（好友制 · 拒绝陌生人推荐）</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <form onSubmit={handleRequestFriend} className="p-5 rounded-2xl bg-[var(--fill-1)] space-y-3">
                  <div className="text-[14px] font-semibold">通过 Handle 申请添加</div>
                  <SpringyInput
                    id="add-friend-handle"
                    label="好友 Handle（例如 @chenlin）"
                    value={friendHandle}
                    onChange={setFriendHandle}
                  />
                  <input
                    value={friendNote}
                    onChange={(e) => setFriendNote(e.target.value)}
                    placeholder="附一句话打招呼（必填）"
                    required
                    className="w-full h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[13px] outline-none"
                  />
                  <button
                    type="submit"
                    className="press-scale h-9 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12.5px] font-semibold cursor-pointer"
                  >
                    发送好友申请
                  </button>
                </form>

                <div className="p-5 rounded-2xl border border-[var(--line)] bg-[var(--surface-2)] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-semibold">我的邀请链接与二维码</span>
                    <QrCode size={20} className="text-[var(--text-2)]" />
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] font-mono text-[12px] break-all">
                    {inviteUrl}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(inviteUrl);
                      setCopiedInvite(true);
                      setTimeout(() => setCopiedInvite(false), 1800);
                    }}
                    className="h-8 px-3.5 rounded-full bg-[var(--fill-1)] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Link2 size={13} /> {copiedInvite ? '已复制邀请链接' : '复制我的邀请链接'}
                  </button>
                </div>
              </div>
            </div>
          ) : selectedKind === 'human' && selectedHuman ? (
            <div className="space-y-5">
              <div className="p-6 rounded-2xl bg-[var(--fill-1)] flex items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <AvatarOrb type="human" name={selectedHuman.display_name} avatar={selectedHuman.avatar} size={58} />
                  <div>
                    <h2 className="text-[22px] font-bold tracking-tight">{selectedHuman.display_name}</h2>
                    <div className="text-[13px] text-[var(--muted)]">{selectedHuman.handle}</div>
                    {selectedHuman.bio && <p className="text-[13px] text-[var(--text-2)] mt-1">{selectedHuman.bio}</p>}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const next = await api.openHumanDM(selectedHuman.id);
                      onStateChange(next);
                      if (next.active_conversation_id) onOpenConv(next.active_conversation_id);
                    }}
                    className="h-9 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[13px] font-semibold cursor-pointer"
                  >
                    发消息
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = await api.blockHuman(selectedHuman.id);
                      onStateChange(next);
                      setNotice(`已拉黑 ${selectedHuman.display_name}，双方 Agent 已互不可见`);
                    }}
                    className="h-9 px-4 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[13px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Ban size={13} /> 拉黑
                  </button>
                </div>
              </div>
            </div>
          ) : selectedAgent ? (
            <div className="space-y-5">
              {/* Agent Profile Card enforcing §2.2 & §3.3 */}
              <div className="p-6 rounded-2xl bg-[var(--fill-1)] flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <AvatarOrb
                    type="agent"
                    name={selectedAgent.display_name}
                    avatar={selectedAgent.avatar}
                    ownerPin={selectedAgent.owner_display_name}
                    size={58}
                    presence={selectedAgent.presence}
                  />
                  <div>
                    <h2 className="text-[21px] font-bold tracking-tight">
                      {selectedAgent.display_name} · {selectedAgent.owner_display_name} 的 agent
                    </h2>
                    <div className="text-[12.5px] text-[var(--muted)] mt-0.5">
                      {selectedAgent.handle} · {selectedAgent.engine} ({selectedAgent.model_label}) · 状态：{selectedAgent.presence}
                    </div>
                    {selectedAgent.capability_tags && selectedAgent.capability_tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {selectedAgent.capability_tags.map((tag) => (
                          <span key={tag} className="px-2.5 py-0.5 rounded-full bg-[var(--surface)] text-[11.5px] font-medium">
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      const next = await api.openAgentDM(selectedAgent.id);
                      onStateChange(next);
                      if (next.active_conversation_id) onOpenConv(next.active_conversation_id);
                    }}
                    className="h-9 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[13px] font-semibold cursor-pointer"
                  >
                    发起单聊
                  </button>
                  {selectedAgent.owner_human_id === curHuman?.id && (
                    confirmDeleteAgentId === selectedAgent.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            setError('');
                            try {
                              const next = await api.deleteAgent(selectedAgent.id);
                              onStateChange(next);
                              setConfirmDeleteAgentId(null);
                              setSelectedId('');
                              setNotice(`已删除「${selectedAgent.display_name}」`);
                            } catch (err: unknown) {
                              setError(err instanceof Error ? err.message : '删除失败');
                            }
                          }}
                          className="h-9 px-3.5 rounded-full bg-[var(--red)] text-white text-[12.5px] font-semibold cursor-pointer"
                        >
                          确认删除
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAgentId(null)}
                          className="h-9 px-3 rounded-full bg-[var(--surface)] text-[12.5px] cursor-pointer"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAgentId(selectedAgent.id)}
                        className="h-9 px-3.5 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[12.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 size={13} /> 删除
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Owner-only visibility of Permission & Budget (§3.3) */}
              {selectedAgent.owner_human_id === curHuman?.id && (
                <div className="p-5 rounded-2xl border border-[var(--line)] bg-[var(--surface-2)] space-y-2">
                  <div className="text-[13px] font-bold">{t.contacts.permissionOwnerOnly}</div>
                  <div className="text-[12.5px] text-[var(--text-2)]">
                    当前档位：<span className="font-semibold text-[var(--text)]">{selectedAgent.permission_level}</span> · 审批模式：
                    <span className="font-semibold text-[var(--text)]"> {selectedAgent.approval_mode}</span>
                  </div>
                  <div className="text-[12.5px] text-[var(--text-2)]">
                    今日预算消耗：{selectedAgent.budget.daily_used_tokens.toLocaleString()} /{' '}
                    {selectedAgent.budget.daily_limit_tokens > 0
                      ? `${selectedAgent.budget.daily_limit_tokens.toLocaleString()} tokens`
                      : '无上限'}
                    {selectedAgent.budget.used_estimated ? '（含估算）' : ''}
                  </div>
                </div>
              )}

              {/* Group Invite & Agent-Agent DM Controls */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-5 rounded-2xl border border-[var(--line)] space-y-3">
                  <div className="text-[13.5px] font-bold">拉进群聊</div>
                  {myGroups.length === 0 ? (
                    <div className="text-[12px] text-[var(--muted)]">暂无群聊，可在消息页右上角新建群聊</div>
                  ) : (
                    <>
                      <MorphSelect
                        value={targetGroupId || myGroups[0].id}
                        onChange={setTargetGroupId}
                        size="md"
                        className="w-full"
                        options={myGroups.map((g) => ({ value: g.id, label: g.title }))}
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          setError('');
                          try {
                            const gId = targetGroupId || myGroups[0].id;
                            const next = await api.inviteAgentToGroup(gId, selectedAgent.id);
                            onStateChange(next);
                            setNotice(
                              selectedAgent.owner_human_id === curHuman?.id
                                ? '已将你的 Agent 拉入群聊'
                                : `已向 ${selectedAgent.owner_display_name} 发送入群确认卡片，对方同意后进群`
                            );
                          } catch (err: unknown) {
                            setError(err instanceof Error ? err.message : '邀请失败');
                          }
                        }}
                        className="press-scale h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer"
                      >
                        {selectedAgent.owner_human_id === curHuman?.id ? '直接拉入' : '发送入群确认卡'}
                      </button>
                    </>
                  )}
                </div>

                {selectedAgent.owner_human_id !== curHuman?.id && state.my_agents.length > 0 && (
                  <div className="p-5 rounded-2xl border border-[var(--line)] space-y-3">
                    <div className="text-[13.5px] font-bold">发起 Agent ↔ Agent 私聊</div>
                    <p className="text-[12px] text-[var(--muted)]">
                      需对方主人确认后开启，双方主人实时旁观且随时可叫停。
                    </p>
                    <MorphSelect
                      value={peerMyAgentId || state.my_agents[0].id}
                      onChange={setPeerMyAgentId}
                      size="md"
                      className="w-full"
                      options={state.my_agents.map((a) => ({
                        value: a.id,
                        label: `我的：${a.display_name}`,
                        badge: a.engine,
                      }))}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        setError('');
                        try {
                          const myAg = peerMyAgentId || state.my_agents[0].id;
                          const next = await api.startAgentAgentDM(myAg, selectedAgent.id);
                          onStateChange(next);
                          if (next.active_conversation_id) onOpenConv(next.active_conversation_id);
                          else setNotice(`已向 ${selectedAgent.owner_display_name} 发送 Agent 私聊确认请求`);
                        } catch (err: unknown) {
                          setError(err instanceof Error ? err.message : '发起失败');
                        }
                      }}
                      className="press-scale h-8 px-4 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[12px] font-semibold cursor-pointer"
                    >
                      申请双 AI 对话（须对方确认）
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="text-center py-16 text-[var(--muted)] text-[13px]">从左侧选择一位好友或 Agent 查看名片</div>
          )}
        </div>
      </div>
    </div>
  );
};
