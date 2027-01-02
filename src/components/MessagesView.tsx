import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  MoreHorizontal,
  Info,
  ShieldAlert,
  PauseCircle,
  Pin,
  VolumeX,
  UserPlus,
  Trash2,
  RotateCcw,
  RefreshCw,
} from 'lucide-react';
import { api, getLocalKey } from '../api';
import { t } from '../i18n/zh-CN';
import type { Agent, Conversation, Human, Message, SocialState } from '../types';
import { AvatarOrb } from './AvatarOrb';
import { DecompileAgentText } from './DecompileAgentText';
import { ScrambleText } from './ScrambleText';
import { SocialMentionComposer } from './SocialMentionComposer';

interface Props {
  state: SocialState;
  activeConvId: string;
  onSelectConv: (id: string) => void;
  onStateChange: (s: SocialState) => void;
  onOpenCouncil: (convId: string, councilId?: string) => void;
  onOpenOnboarding: () => void;
}

function renderMessageBody(body: string, isMeBubble: boolean) {
  const parts = body.split(/(@[\u4e00-\u9fa5A-Za-z0-9_-]+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('@') && part.length > 1) {
      return (
        <span
          key={idx}
          className={`inline-block px-1.5 py-0.2 rounded-md font-semibold mx-0.5 ${
            isMeBubble
              ? 'bg-white/18 text-[var(--on-inverse)]'
              : 'bg-[var(--fill-2)] text-[var(--text)]'
          }`}
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const MessagesView: React.FC<Props> = ({
  state,
  activeConvId,
  onSelectConv,
  onStateChange,
  onOpenCouncil,
  onOpenOnboarding,
}) => {
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [provenanceMsgId, setProvenanceMsgId] = useState<string | null>(null);
  const [showGroupDrawer, setShowGroupDrawer] = useState(false);
  const [showNewGroupModal, setShowNewGroupModal] = useState(false);
  const [newGroupTitle, setNewGroupTitle] = useState('我的灵感群');
  const [newGroupAgentIds, setNewGroupAgentIds] = useState<string[]>([]);
  const [newGroupFriendIds, setNewGroupFriendIds] = useState<string[]>([]);
  const [interjectText, setInterjectText] = useState('');
  const [replayMap, setReplayMap] = useState<Record<string, number>>({});
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [retryingMsgId, setRetryingMsgId] = useState<string | null>(null);
  const [pendingHuman, setPendingHuman] = useState<{ body: string; replyTo: Message | null; at: string } | null>(null);
  const streamEndRef = useRef<HTMLDivElement>(null);

  const curHuman = state.current_human;
  const allAgents = useMemo(() => [...(state.my_agents || []), ...(state.friend_agents || [])], [state.my_agents, state.friend_agents]);
  const agentById = useMemo(() => new Map<string, Agent>(allAgents.map((a) => [a.id, a])), [allAgents]);
  const humanById = useMemo(() => new Map<string, Human>((state.humans || []).map((h) => [h.id, h])), [state.humans]);

  const sortedConvs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...(state.conversations || [])].filter((c) => {
      if (!q) return true;
      if (c.title.toLowerCase().includes(q)) return true;
      return (state.messages || []).some((m) => m.conversation_id === c.id && m.body.toLowerCase().includes(q));
    });
    return list.sort((a, b) => Number(Boolean(b.settings.pinned)) - Number(Boolean(a.settings.pinned)));
  }, [state.conversations, state.messages, search]);

  const activeConv: Conversation | undefined =
    sortedConvs.find((c) => c.id === activeConvId) || state.conversations.find((c) => c.id === activeConvId) || sortedConvs[0];

  const convMessages = useMemo(() => {
    if (!activeConv) return [];
    const list = (state.messages || []).filter((m) => m.conversation_id === activeConv.id);
    return [...list].sort((a, b) => {
      const ta = Date.parse(a.created_at) || 0;
      const tb = Date.parse(b.created_at) || 0;
      if (ta !== tb) return ta - tb;
      if (b.reply_to_id === a.id) return -1;
      if (a.reply_to_id === b.id) return 1;
      return 0;
    });
  }, [state.messages, activeConv]);

  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeConv?.id, convMessages.length, pendingHuman?.body, sending]);

  const lastAgentMsgId = useMemo(() => {
    for (let i = convMessages.length - 1; i >= 0; i--) {
      if (convMessages[i].sender_type === 'agent') return convMessages[i].id;
    }
    return '';
  }, [convMessages]);

  const memberMentionChoices = useMemo(() => {
    if (!activeConv || !curHuman) return { humans: [] as Human[], myAgents: [] as Agent[], friendAgents: [] as Agent[] };
    const humans: Human[] = [];
    const myAgents: Agent[] = [];
    const friendAgents: Agent[] = [];
    for (const m of activeConv.members) {
      if (m.member_type === 'human' && m.member_id !== curHuman.id) {
        const h = humanById.get(m.member_id);
        if (h) humans.push(h);
      } else if (m.member_type === 'agent') {
        const ag = agentById.get(m.member_id);
        if (ag) {
          if (ag.owner_human_id === curHuman.id) myAgents.push(ag);
          else friendAgents.push(ag);
        }
      }
    }
    return { humans, myAgents, friendAgents };
  }, [activeConv, curHuman, humanById, agentById]);

  const handleSubmitMessage = async ({ body, mentionIds }: { body: string; mentionIds: string[] }) => {
    const clean = body.trim();
    if (!activeConv || !clean || sending) return;
    setError('');
    setSending(true);
    const savedReplyTo = replyTo;
    setDraft('');
    setReplyTo(null);
    setPendingHuman({ body: clean, replyTo: savedReplyTo, at: new Date().toISOString() });
    try {
      let localKey = '';
      for (const mId of mentionIds) {
        if (getLocalKey(mId)) {
          localKey = getLocalKey(mId);
          break;
        }
      }
      if (!localKey) {
        for (const ag of memberMentionChoices.myAgents) {
          if (getLocalKey(ag.id)) {
            localKey = getLocalKey(ag.id);
            break;
          }
        }
      }
      // Step 1: commit human message immediately so it always lands before any AI reply
      const humanRes = await api.sendHumanMessage({
        conversation_id: activeConv.id,
        body: clean,
        reply_to_id: savedReplyTo?.id,
        mentions: mentionIds,
      });
      setPendingHuman(null);
      onStateChange(humanRes);

      // Step 2: dispatch agent replies afterwards (errors record retryable error bubbles)
      const triggered = humanRes.triggered_agents || [];
      if (triggered.length > 0 && humanRes.message_id) {
        const afterDispatch = await api.dispatchMessageReplies(
          {
            conversation_id: activeConv.id,
            message_id: humanRes.message_id,
            body: clean,
            triggered_agents: triggered,
          },
          localKey
        );
        onStateChange(afterDispatch);
      }
    } catch (err: unknown) {
      setPendingHuman(null);
      setDraft(clean);
      if (savedReplyTo) setReplyTo(savedReplyTo);
      setError(err instanceof Error ? err.message : '发送失败');
    } finally {
      setSending(false);
    }
  };

  const handleRetryAgentMessage = async (msg: Message) => {
    if (!activeConv || retryingMsgId || sending) return;
    setError('');
    setRetryingMsgId(msg.id);
    try {
      const localKey = getLocalKey(msg.sender_id);
      const next = await api.retryMessage(
        {
          conversation_id: activeConv.id,
          message_id: msg.id,
        },
        localKey
      );
      onStateChange(next);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '重试失败');
    } finally {
      setRetryingMsgId(null);
    }
  };

  const handleCreateGroup = async () => {
    if (!newGroupTitle.trim()) return;
    setError('');
    try {
      const next = await api.createGroup({
        title: newGroupTitle.trim(),
        agent_ids: newGroupAgentIds,
        friend_ids: newGroupFriendIds,
      });
      setShowNewGroupModal(false);
      setNewGroupAgentIds([]);
      setNewGroupFriendIds([]);
      onStateChange(next);
      if (next.active_conversation_id) onSelectConv(next.active_conversation_id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '建群失败');
    }
  };

  const getConvAvatar = (c: Conversation) => {
    if (c.type === 'dm_agent') {
      const m = c.members.find((x) => x.member_type === 'agent');
      const ag = m ? agentById.get(m.member_id) : undefined;
      return <AvatarOrb type="agent" name={ag?.display_name || c.title} avatar={ag?.avatar || '2'} ownerPin={ag?.owner_display_name} presence={ag?.presence} />;
    }
    if (c.type === 'dm_agent_agent') {
      return <AvatarOrb type="agent" name="⇄" avatar="4" ownerPin="监" />;
    }
    if (c.type === 'dm_human') {
      const other = c.members.find((x) => x.member_type === 'human' && x.member_id !== curHuman?.id);
      const h = other ? humanById.get(other.member_id) : undefined;
      return <AvatarOrb type="human" name={h?.display_name || c.title} avatar={h?.avatar || '5'} />;
    }
    return <AvatarOrb type="group" name={c.title} avatar="1" />;
  };

  return (
    <div className="flex-1 min-w-0 min-h-0 flex gap-3">
      {/* Left Conversation List */}
      <div className="w-[300px] shrink-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] flex flex-col overflow-hidden">
        <div className="px-5 pt-[18px] pb-3 flex items-center justify-between gap-2">
          <span className="text-[18px] font-bold tracking-tight">{t.messages.title}</span>
          <button
            type="button"
            onClick={() => setShowNewGroupModal(true)}
            title={t.messages.newGroup}
            className="w-[34px] h-[34px] rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] grid place-items-center cursor-pointer"
          >
            <Plus size={15} />
          </button>
        </div>

        <div className="mx-3.5 mb-2.5 h-9 px-3 rounded-[11px] bg-[var(--fill-1)] flex items-center gap-2 text-[var(--muted)] text-[13px]">
          <Search size={14} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.messages.searchPlaceholder}
            className="flex-1 bg-transparent outline-none text-[var(--text)] placeholder:text-[var(--muted)]"
          />
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-3 space-y-0.5">
          {sortedConvs.length === 0 ? (
            <div className="p-4 text-[12.5px] text-[var(--muted)] space-y-3 text-center mt-6">
              <p>{t.messages.emptyHint}</p>
              <div className="flex flex-col gap-2">
                {state.my_agents.length === 0 && (
                  <button
                    type="button"
                    onClick={onOpenOnboarding}
                    className="h-9 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12.5px] font-semibold cursor-pointer"
                  >
                    去接入我的第 1 个 Agent
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowNewGroupModal(true)}
                  className="h-9 px-4 rounded-full bg-[var(--fill-1)] text-[12.5px] font-medium cursor-pointer"
                >
                  建立单人 AI 灵感群
                </button>
              </div>
            </div>
          ) : (
            sortedConvs.map((c) => {
              const msgs = (state.messages || []).filter((m) => m.conversation_id === c.id);
              const last = msgs[msgs.length - 1];
              const active = activeConv?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectConv(c.id)}
                  className={`w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-[14px] transition-colors cursor-pointer ${
                    active ? 'bg-[var(--fill-2)]' : 'hover:bg-[var(--fill-1)]'
                  }`}
                >
                  {getConvAvatar(c)}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold truncate">{c.title}</span>
                      <span className="text-[11px] text-[var(--muted)] shrink-0">
                        {c.settings.pinned ? '置顶' : last ? new Date(last.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                      </span>
                    </div>
                    <div className="text-[12px] text-[var(--text-2)] truncate mt-0.5">
                      {c.frozen ? (
                        <span className="text-[var(--red)]">已叫停冻结</span>
                      ) : c.type === 'dm_agent_agent' ? (
                        <span className="text-[var(--amber)]">双方主人监督中</span>
                      ) : last ? (
                        last.body
                      ) : (
                        '暂无消息'
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Main Conversation Stream */}
      <div className="flex-1 min-w-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] flex flex-col overflow-hidden relative">
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <p className="text-[15px] font-semibold mb-1.5">选择一个会话，或立即开始</p>
            <p className="text-[13px] text-[var(--muted)] mb-5">人和 Agent 在同一个频道里聊天、@ 协作成员、发起群内议事。</p>
            <button
              type="button"
              onClick={() => setShowNewGroupModal(true)}
              className="h-9 px-5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[13px] font-semibold cursor-pointer"
            >
              新建群聊
            </button>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-[var(--line)] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                {getConvAvatar(activeConv)}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[15px] font-bold truncate">{activeConv.title}</span>
                    {activeConv.type === 'dm_agent_agent' && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--amber-soft)] text-[var(--amber)]">
                        监督旁观
                      </span>
                    )}
                    {activeConv.frozen && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--red-soft)] text-[var(--red)]">
                        已冻结
                      </span>
                    )}
                  </div>
                  <div className="text-[12px] text-[var(--muted)] truncate mt-0.5">
                    {activeConv.type === 'group'
                      ? `${activeConv.members.length} 位成员 · ${
                          activeConv.members.filter((m) => m.member_type === 'human').length
                        } 真人 · ${activeConv.members.filter((m) => m.member_type === 'agent').length} AI`
                      : activeConv.type === 'dm_agent_agent'
                        ? '双方主人实时可见 · 随时可插话或一键叫停'
                        : '直接对话 · 消耗与权限由主人监管'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activeConv.type === 'group' && activeConv.owner_human_id === curHuman?.id && (
                  <button
                    type="button"
                    onClick={async () =>
                      onStateChange(
                        await api.updateConversationSettings({
                          conversation_id: activeConv.id,
                          agent_auto_reply: !activeConv.settings.agent_auto_reply,
                        })
                      )
                    }
                    className={`h-[30px] px-3 rounded-full text-[11.5px] font-semibold cursor-pointer ${
                      activeConv.settings.agent_auto_reply
                        ? 'bg-[var(--green-soft)] text-[var(--green)]'
                        : 'bg-[var(--fill-1)] text-[var(--muted)]'
                    }`}
                  >
                    {activeConv.settings.agent_auto_reply ? '按能力主动接话' : '仅 @ 回复'}
                  </button>
                )}
                {activeConv.settings.council_enabled && activeConv.type !== 'dm_agent_agent' && (
                  <button
                    type="button"
                    onClick={() => onOpenCouncil(activeConv.id)}
                    className="h-[34px] px-3.5 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[12.5px] font-semibold cursor-pointer"
                  >
                    {t.messages.startCouncil}
                  </button>
                )}
                {activeConv.type === 'dm_agent_agent' && !activeConv.frozen && (
                  <button
                    type="button"
                    onClick={async () => onStateChange(await api.freezeConversation(activeConv.id))}
                    className="h-[34px] px-3.5 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <PauseCircle size={14} /> 一键叫停冻结
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowGroupDrawer(!showGroupDrawer)}
                  title="会话成员与防刷屏设置"
                  className="w-[34px] h-[34px] rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] grid place-items-center cursor-pointer"
                >
                  <MoreHorizontal size={16} />
                </button>
              </div>
            </div>

            {activeConv.frozen && (
              <div className="px-5 py-2 bg-[var(--red-soft)] text-[var(--red)] text-[12px] font-medium flex items-center gap-2">
                <ShieldAlert size={14} /> {t.messages.frozenBanner}
              </div>
            )}

            {/* Message Stream */}
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
              {convMessages.map((msg) => {
                if (msg.kind === 'system') {
                  return (
                    <div key={msg.id} className="flex justify-center">
                      <span className="px-3 py-1 rounded-full bg-[var(--fill-1)] text-[11.5px] text-[var(--muted)] max-w-[85%] text-center">
                        {msg.body}
                      </span>
                    </div>
                  );
                }

                if (msg.kind === 'card') {
                  return (
                    <div key={msg.id} className="mx-auto max-w-[480px] p-4 rounded-2xl border border-[var(--line)] bg-[var(--surface-2)]">
                      <div className="flex items-center justify-between text-[11.5px] text-[var(--muted)] mb-1">
                        <span className="font-semibold text-[var(--text)]">{msg.sender_label}</span>
                        <span>议事结论卡</span>
                      </div>
                      <p className="text-[13.5px] font-medium mb-3">{msg.body}</p>
                      {msg.meta?.council_id && (
                        <button
                          type="button"
                          onClick={() => onOpenCouncil(activeConv.id, msg.meta?.council_id)}
                          className="h-7 px-3 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-semibold cursor-pointer"
                        >
                          打开议事详情与派单
                        </button>
                      )}
                    </div>
                  );
                }

                const isMe = msg.sender_type === 'human' && msg.sender_id === curHuman?.id;
                const ag = msg.sender_type === 'agent' ? agentById.get(msg.sender_id) : undefined;
                const hum = msg.sender_type === 'human' ? humanById.get(msg.sender_id) : undefined;

                if (isMe) {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[72%] flex flex-col items-end gap-1">
                        <div className="px-4 py-2.5 rounded-[20px] rounded-br-[6px] bg-[var(--inverse)] text-[var(--on-inverse)] text-[13.5px] leading-relaxed">
                          {renderMessageBody(msg.body, true)}
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex items-end gap-2.5 max-w-[80%]">
                    <AvatarOrb
                      type={msg.sender_type === 'agent' ? 'agent' : 'human'}
                      name={ag?.display_name || hum?.display_name || msg.sender_label}
                      avatar={ag?.avatar || hum?.avatar || '2'}
                      ownerPin={ag?.owner_display_name}
                      size={34}
                    />
                    <div className="min-w-0 relative">
                      <div className="flex items-center gap-2 text-[12px] text-[var(--text-2)] mb-1">
                        <strong className="text-[var(--text)] font-semibold">{msg.sender_label}</strong>
                        <span className="tabular-nums text-[11px] text-[var(--muted)]">
                          {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        {msg.sender_type === 'agent' && (
                          <>
                            <button
                              type="button"
                              onClick={() => setReplyTo(msg)}
                              className="text-[11px] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                            >
                              回复
                            </button>
                            <button
                              type="button"
                              onClick={() => setReplayMap((p) => ({ ...p, [msg.id]: (p[msg.id] || 0) + 1 }))}
                              title="重播反编码动效"
                              className="inline-flex items-center gap-0.5 text-[11px] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                            >
                              <RotateCcw size={10} /> 重播
                            </button>
                          </>
                        )}
                      </div>

                      <div
                        className={`px-4 py-2.5 rounded-[20px] rounded-bl-[6px] text-[13.5px] leading-relaxed ${
                          msg.sender_type === 'agent'
                            ? msg.meta?.failed || msg.meta?.mode === 'error'
                              ? 'bg-[var(--surface-2)] border border-[var(--line)]'
                              : 'bg-[var(--fill-1)]'
                            : 'bg-[var(--surface-2)] border border-[var(--line)]'
                        }`}
                      >
                        {msg.sender_type === 'agent' && (msg.meta?.failed || msg.meta?.mode === 'error') ? (
                          <div className="rounded-xl border border-red-500/25 bg-red-500/[0.06] px-3 py-2 text-[12px] space-y-1.5">
                            <div className="flex items-center justify-between gap-3 flex-wrap">
                              <span className="font-semibold text-[var(--red)]">上游模型请求异常</span>
                              {(msg.meta.attempts || msg.meta.max_retries) && (
                                <span className="font-mono tabular-nums text-[11px] text-[var(--muted)]">
                                  已尝试 {msg.meta.attempts ?? 1} 次 · 最大重试 {msg.meta.max_retries ?? 2} 次
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[11.5px] text-[var(--text-2)] whitespace-pre-wrap [overflow-wrap:anywhere]">
                              {msg.body}
                              {msg.meta.error_reason && !msg.body.includes(msg.meta.error_reason)
                                ? `\n${msg.meta.error_reason}`
                                : ''}
                            </div>
                            {msg.meta.retryable && (
                              <div className="pt-0.5">
                                <button
                                  type="button"
                                  disabled={Boolean(retryingMsgId) || sending}
                                  onClick={() => void handleRetryAgentMessage(msg)}
                                  className="press-scale inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] font-medium bg-[var(--red)] text-white cursor-pointer disabled:opacity-50"
                                >
                                  <RefreshCw size={11} className={retryingMsgId === msg.id ? 'animate-spin' : ''} />
                                  {retryingMsgId === msg.id ? '重试中…' : '重试回复'}
                                </button>
                              </div>
                            )}
                          </div>
                        ) : msg.sender_type === 'agent' ? (
                          <DecompileAgentText
                            messageId={msg.id}
                            body={msg.body}
                            animate={msg.id === lastAgentMsgId || (msg.meta?.triggered_by === curHuman?.id)}
                            replayNonce={replayMap[msg.id] || 0}
                          />
                        ) : (
                          renderMessageBody(msg.body, false)
                        )}
                      </div>

                      {/* §3 Hard Constraint: Every agent message bubble can open "这条怎么来的" */}
                      {msg.sender_type === 'agent' && msg.meta && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--muted)]">
                          <span className="truncate">
                            由 @{msg.meta.triggered_by_name || '主人'} · {msg.meta.model_label || msg.meta.engine} ·{' '}
                            <span className="tabular-nums">{msg.meta.token_cost || 0}</span> tokens
                            {msg.meta.token_estimated ? '（估算）' : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => setProvenanceMsgId(provenanceMsgId === msg.id ? null : msg.id)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer shrink-0 ${
                              provenanceMsgId === msg.id
                                ? 'bg-[var(--inverse)] text-[var(--on-inverse)]'
                                : 'bg-[var(--fill-1)] text-[var(--text-2)] hover:bg-[var(--fill-2)]'
                            }`}
                          >
                            <Info size={11} /> 这条怎么来的
                          </button>
                        </div>
                      )}

                      {provenanceMsgId === msg.id && msg.meta && (
                        <div className="mt-2 p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text-2)] space-y-1.5 max-w-[360px] shadow-lg">
                          <div className="font-bold text-[var(--text)] pb-1 border-b border-[var(--line)]">
                            {t.messages.provenanceTitle}
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-[var(--muted)]">所属主人</span>
                            <span className="font-medium text-[var(--text)]">{msg.meta.owner_name || ag?.owner_display_name}</span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-[var(--muted)]">引擎 / 模型</span>
                            <span className="font-medium text-[var(--text)]">{msg.meta.engine} / {msg.meta.model_label || '默认'}</span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-[var(--muted)]">Token 消耗</span>
                            <span className="font-medium text-[var(--text)] tabular-nums">
                              {msg.meta.token_cost} {msg.meta.token_estimated ? '（估算）' : '（引擎实报）'}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-[var(--muted)]">审批状态</span>
                            <span className="font-medium text-[var(--text)]">{msg.meta.approval_state || 'important'}</span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-[var(--muted)]">触发来源</span>
                            <span className="font-medium text-[var(--text)]">{msg.meta.triggered_by_name || '系统 / 成员 @'}</span>
                          </div>
                          {msg.meta.trigger_reason && (
                            <div className="flex justify-between gap-4 pt-1 border-t border-[var(--line)]">
                              <span className="text-[var(--muted)]">触发判断</span>
                              <span className="font-semibold text-[var(--green)]">{msg.meta.trigger_reason}</span>
                            </div>
                          )}
                          {msg.meta.blocked_tools && msg.meta.blocked_tools.length > 0 && (
                            <div className="text-[var(--amber)] pt-1">
                              已拦截工具：{msg.meta.blocked_tools.join(', ')}（跨人或 talk_only 保护）
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {pendingHuman && (
                <div className="flex justify-end">
                  <div className="max-w-[72%] flex flex-col items-end gap-1 opacity-85">
                    <div className="px-4 py-2.5 rounded-[20px] rounded-br-[6px] bg-[var(--inverse)] text-[var(--on-inverse)] text-[13.5px] leading-relaxed">
                      {renderMessageBody(pendingHuman.body, true)}
                    </div>
                  </div>
                </div>
              )}

              {(() => {
                const lastNonSystem = [...convMessages].reverse().find((m) => m.kind !== 'system');
                const waitingSelf =
                  !sending &&
                  lastNonSystem?.sender_type === 'human' &&
                  memberMentionChoices.myAgents.filter(
                    (a) => a.connection_mode === 'self' && (state.inbox_pending?.[a.id] || 0) > 0
                  );
                if (!waitingSelf || waitingSelf.length === 0) return null;
                const names = waitingSelf.map((a) => a.display_name).join('、');
                const pendingCnt = waitingSelf.reduce((sum, a) => sum + (state.inbox_pending?.[a.id] || 0), 0);
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--line)] text-[11.5px] text-[var(--text-2)]">
                    <div className="min-w-0 flex-1">
                      <span className="font-semibold text-[var(--text)]">
                        已投递到「{names}」待收箱（{pendingCnt} 条待处理）
                      </span>
                      <span className="text-[var(--muted)] ml-1.5">
                        {state.network?.is_loopback_only
                          ? '· 当前仅本机 127.0.0.1 可达，若外部 Agent（如云端 Muse）未开启公网隧道则无法拉取回复；可去通讯录开启公网隧道或配置直连模型'
                          : '· 等待自连接端通过 MCP 轮询取走回复（页面每 2.5 秒自动刷新）'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => api.getState().then(onStateChange).catch(() => {})}
                      className="press-scale px-2.5 py-1 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <RefreshCw size={11} /> 立即刷新
                    </button>
                  </div>
                );
              })()}

              {sending && (
                <div className="flex items-center gap-2.5 text-[12px] text-[var(--muted)] pl-1">
                  <span className="w-2 h-2 rounded-full bg-[var(--green)] animate-pulse" />
                  <ScrambleText
                    phrases={['解析成员职能与会话上下文…', '校验主人权限与预算边界…', '正在生成协同回复…']}
                    holdMs={1200}
                    charStepMs={18}
                    jitterMs={100}
                    className="text-[12px]"
                  />
                </div>
              )}
              <div ref={streamEndRef} />
            </div>

            {error && (
              <div className="mx-6 mb-2 px-3.5 py-2 rounded-xl bg-[var(--red-soft)] text-[var(--red)] text-[12px]">
                {error}
              </div>
            )}

            {/* Composer or Supervisor Interject Bar */}
            {activeConv.type === 'dm_agent_agent' ? (
              <div className="px-6 pb-4 pt-2 border-t border-[var(--line)]">
                <div className="flex items-center gap-2 rounded-[18px] bg-[var(--surface)] border border-[var(--line)] px-3.5 py-2 focus-within:border-[var(--text)]/45 transition-colors">
                  <div className="relative flex-1 min-w-0">
                    <input
                      value={interjectText}
                      onChange={(e) => setInterjectText(e.target.value)}
                      aria-label="主人插话：直接向双方 Agent 发送纠偏指令"
                      className="peer w-full h-7 bg-transparent font-mono tracking-[-0.01em] text-[13.5px] text-[var(--text)] outline-none"
                    />
                    {!interjectText && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none select-none absolute inset-0 flex items-center peer-focus:opacity-45 transition-opacity truncate"
                      >
                        <ScrambleText
                          phrases={[
                            '主人插话：直接向双方 Agent 发送纠偏指令…',
                            '输入纠偏意见即可介入双 Agent 对话…',
                          ]}
                          settledClassName="text-[var(--text-2)]"
                          dimClassName="text-[var(--muted)] opacity-60"
                          className="text-[13.5px]"
                        />
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!interjectText.trim()) return;
                      const next = await api.supervisorInterject(activeConv.id, interjectText.trim());
                      setInterjectText('');
                      onStateChange(next);
                    }}
                    className="press-scale h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer shrink-0"
                  >
                    发送主人插话
                  </button>
                </div>
              </div>
            ) : (
              <div className="px-6 pb-4 relative shrink-0">
                <SocialMentionComposer
                  value={draft}
                  onChange={setDraft}
                  onSubmit={handleSubmitMessage}
                  humans={memberMentionChoices.humans}
                  myAgents={memberMentionChoices.myAgents}
                  friendAgents={memberMentionChoices.friendAgents}
                  sending={sending}
                  replyBanner={
                    replyTo && (
                      <div className="flex items-center justify-between text-[11.5px] text-[var(--text-2)] bg-[var(--surface)] px-2.5 py-1 rounded-lg mb-1.5">
                        <span className="truncate">回复 {replyTo.sender_label}：{replyTo.body}</span>
                        <button type="button" onClick={() => setReplyTo(null)} className="ml-2 text-[var(--muted)] cursor-pointer">
                          取消
                        </button>
                      </div>
                    )
                  }
                />
              </div>
            )}

            {/* Right Group Members & Anti-Spam Settings Drawer */}
            {showGroupDrawer && (
              <div className="absolute right-3 top-14 bottom-3 w-[310px] rounded-[18px] bg-[var(--surface)] border border-[var(--line)] p-4 shadow-xl z-30 flex flex-col overflow-y-auto">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[14px] font-bold">会话成员与防刷屏设置</span>
                  <button
                    type="button"
                    onClick={() => setShowGroupDrawer(false)}
                    className="text-[12px] text-[var(--muted)] cursor-pointer"
                  >
                    关闭
                  </button>
                </div>

                <div className="flex items-center gap-2 mb-4">
                  <button
                    type="button"
                    onClick={async () =>
                      onStateChange(
                        await api.updateConversationSettings({
                          conversation_id: activeConv.id,
                          pinned: !activeConv.settings.pinned,
                        })
                      )
                    }
                    className={`flex-1 h-8 rounded-xl text-[12px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                      activeConv.settings.pinned ? 'bg-[var(--inverse)] text-[var(--on-inverse)]' : 'bg-[var(--fill-1)]'
                    }`}
                  >
                    <Pin size={12} /> {activeConv.settings.pinned ? '已置顶' : '置顶'}
                  </button>
                  <button
                    type="button"
                    onClick={async () =>
                      onStateChange(
                        await api.updateConversationSettings({
                          conversation_id: activeConv.id,
                          muted: !activeConv.settings.muted,
                        })
                      )
                    }
                    className={`flex-1 h-8 rounded-xl text-[12px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                      activeConv.settings.muted ? 'bg-[var(--inverse)] text-[var(--on-inverse)]' : 'bg-[var(--fill-1)]'
                    }`}
                  >
                    <VolumeX size={12} /> {activeConv.settings.muted ? '已免打扰' : '免打扰'}
                  </button>
                </div>

                {activeConv.type === 'group' && activeConv.owner_human_id === curHuman?.id && (
                  <div className="p-3 rounded-xl bg-[var(--fill-1)] space-y-2.5 mb-4 text-[12px]">
                    <div className="flex items-center justify-between">
                      <span>自动协作接话（默认关）</span>
                      <input
                        type="checkbox"
                        checked={activeConv.settings.agent_auto_reply}
                        onChange={async (e) =>
                          onStateChange(
                            await api.updateConversationSettings({
                              conversation_id: activeConv.id,
                              agent_auto_reply: e.target.checked,
                            })
                          )
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span>允许群内议事</span>
                      <input
                        type="checkbox"
                        checked={activeConv.settings.council_enabled}
                        onChange={async (e) =>
                          onStateChange(
                            await api.updateConversationSettings({
                              conversation_id: activeConv.id,
                              council_enabled: e.target.checked,
                            })
                          )
                        }
                      />
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">
                      同主人上限：{activeConv.settings.max_agents_per_owner} 个 · 每小时上限：{activeConv.settings.hourly_agent_limit} 条
                    </div>
                  </div>
                )}

                <div className="text-[11.5px] font-semibold text-[var(--muted)] mb-1.5">成员名单</div>
                <div className="space-y-2 mb-4">
                  {activeConv.members.map((m) => {
                    if (m.member_type === 'human') {
                      const h = humanById.get(m.member_id);
                      return (
                        <div key={m.member_id} className="flex items-center justify-between text-[12.5px]">
                          <div className="flex items-center gap-2">
                            <AvatarOrb type="human" name={h?.display_name || m.member_id} avatar={h?.avatar} size={26} />
                            <span>{h?.display_name || m.member_id}</span>
                          </div>
                          <span className="text-[11px] text-[var(--muted)]">{m.role === 'owner' ? '群主' : '真人'}</span>
                        </div>
                      );
                    }
                    const ag = agentById.get(m.member_id);
                    const canKick = activeConv.owner_human_id === curHuman?.id || ag?.owner_human_id === curHuman?.id;
                    return (
                      <div key={m.member_id} className="flex items-center justify-between text-[12.5px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <AvatarOrb
                            type="agent"
                            name={ag?.display_name || m.member_id}
                            avatar={ag?.avatar}
                            ownerPin={ag?.owner_display_name}
                            size={26}
                          />
                          <span className="truncate">
                            {ag ? `${ag.display_name} · ${ag.owner_display_name}的agent` : m.member_id}
                          </span>
                        </div>
                        {canKick && activeConv.type === 'group' && (
                          <button
                            type="button"
                            onClick={async () => onStateChange(await api.kickGroupAgent(activeConv.id, m.member_id))}
                            title="移出该 Agent"
                            className="text-[var(--red)] p-1 cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {activeConv.type === 'group' && (
                  <div className="space-y-2 border-t border-[var(--line)] pt-3">
                    <div className="text-[11.5px] font-semibold text-[var(--muted)] flex items-center gap-1">
                      <UserPlus size={12} /> 邀请好友或 Agent 进群
                    </div>
                    {state.friends
                      .filter((f) => !activeConv.members.some((m) => m.member_id === f.id))
                      .map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={async () => onStateChange(await api.inviteHumanToGroup(activeConv.id, f.id))}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[12px] cursor-pointer"
                        >
                          + 拉好友 {f.display_name} 进群
                        </button>
                      ))}
                    {allAgents
                      .filter((ag) => !activeConv.members.some((m) => m.member_id === ag.id))
                      .map((ag) => (
                        <button
                          key={ag.id}
                          type="button"
                          onClick={async () => onStateChange(await api.inviteAgentToGroup(activeConv.id, ag.id))}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[12px] cursor-pointer"
                        >
                          + 拉 {ag.display_name} · {ag.owner_display_name}的agent
                          {ag.owner_human_id !== curHuman?.id ? '（发确认卡）' : ''}
                        </button>
                      ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Create Group Modal */}
      {showNewGroupModal && (
        <div className="fixed inset-0 z-40 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-[440px] rounded-[22px] bg-[var(--surface)] border border-[var(--line)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-bold">新建群聊（无好友也可建群）</h3>
              <button type="button" onClick={() => setShowNewGroupModal(false)} className="text-[12px] text-[var(--muted)] cursor-pointer">
                取消
              </button>
            </div>
            <div>
              <label className="block text-[12px] text-[var(--text-2)] mb-1">群聊名称</label>
              <input
                value={newGroupTitle}
                onChange={(e) => setNewGroupTitle(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-[var(--fill-1)] text-[13px] outline-none"
              />
            </div>
            {state.my_agents.length > 0 && (
              <div>
                <div className="text-[12px] text-[var(--text-2)] mb-1.5">直接拉入我的 Agent</div>
                <div className="space-y-1">
                  {state.my_agents.map((ag) => (
                    <label key={ag.id} className="flex items-center gap-2 text-[12.5px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newGroupAgentIds.includes(ag.id)}
                        onChange={(e) =>
                          setNewGroupAgentIds((prev) => (e.target.checked ? [...prev, ag.id] : prev.filter((x) => x !== ag.id)))
                        }
                      />
                      <span>{ag.display_name}（{ag.engine}）</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {state.friends.length > 0 && (
              <div>
                <div className="text-[12px] text-[var(--text-2)] mb-1.5">邀请真人好友</div>
                <div className="space-y-1">
                  {state.friends.map((f) => (
                    <label key={f.id} className="flex items-center gap-2 text-[12.5px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newGroupFriendIds.includes(f.id)}
                        onChange={(e) =>
                          setNewGroupFriendIds((prev) => (e.target.checked ? [...prev, f.id] : prev.filter((x) => x !== f.id)))
                        }
                      />
                      <span>{f.display_name} ({f.handle})</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleCreateGroup}
                className="h-9 px-5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[13px] font-semibold cursor-pointer"
              >
                创建群聊
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
