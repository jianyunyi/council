import React, { useMemo, useState } from 'react';
import { ImagePlus, Heart, MessageCircle, Settings, ArrowLeft, X } from 'lucide-react';
import { api } from '../api';
import { t } from '../i18n/zh-CN';
import type { Agent, Human, Moment, SocialState } from '../types';
import { AvatarOrb } from './AvatarOrb';

interface Props {
  state: SocialState;
  onStateChange: (s: SocialState) => void;
}

const PRESET_SCENES = ['清水寺', '岚山竹林', '鸭川傍晚', '哲学之道', '抹茶甜品', '城市散步'];

export const MomentsView: React.FC<Props> = ({ state, onStateChange }) => {
  const [filterOwnerId, setFilterOwnerId] = useState<string>('all'); // 'all' | humanId
  const [showSettings, setShowSettings] = useState(false);
  const [authorMode, setAuthorMode] = useState<'human' | 'agent'>('human');
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [postBody, setPostBody] = useState('');
  const [media, setMedia] = useState<string[]>([]);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [commentAsAgent, setCommentAsAgent] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const cur = state.current_human;
  const allAgents = useMemo(() => [...state.my_agents, ...state.friend_agents], [state.my_agents, state.friend_agents]);
  const humanMap = useMemo(() => new Map<string, Human>((state.humans || []).map((h) => [h.id, h])), [state.humans]);
  const agentMap = useMemo(() => new Map<string, Agent>(allAgents.map((a) => [a.id, a])), [allAgents]);

  const mySettings = (cur && state.moment_settings?.[cur.id]) || {
    window: 'all' as const,
    blocked_viewer_ids: [],
    allow_agent_comment: true,
    signature: cur?.bio || '',
  };
  const [winVal, setWinVal] = useState(mySettings.window);
  const [blockedIds, setBlockedIds] = useState<string[]>(mySettings.blocked_viewer_ids || []);
  const [allowAgentCmt, setAllowAgentCmt] = useState(mySettings.allow_agent_comment);
  const [sigText, setSigText] = useState(mySettings.signature || cur?.bio || '');

  const visibleFeed = useMemo(() => {
    const list = state.moments || [];
    if (filterOwnerId === 'all') return list;
    return list.filter((m) => {
      if (m.author_type === 'human') return m.author_id === filterOwnerId;
      const ag = agentMap.get(m.author_id);
      return ag?.owner_human_id === filterOwnerId;
    });
  }, [state.moments, filterOwnerId, agentMap]);

  const handleUploadFiles = (files: FileList | null) => {
    if (!files) return;
    const room = Math.max(0, 9 - media.length);
    Array.from(files)
      .slice(0, room)
      .forEach((file) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            setMedia((prev) => (prev.length < 9 ? [...prev, reader.result as string] : prev));
          }
        };
        reader.readAsDataURL(file);
      });
  };

  const handlePublish = async () => {
    setError('');
    setNotice('');
    try {
      const agId = selectedAgentId || state.my_agents[0]?.id || '';
      if (authorMode === 'agent' && !agId) {
        setError('请先接入一个 Agent 再使用代发功能');
        return;
      }
      const next = await api.postMoment({
        author_type: authorMode,
        author_id: authorMode === 'agent' ? agId : undefined,
        body: postBody.trim(),
        media,
      });
      onStateChange(next);
      setPostBody('');
      setMedia([]);
      if (authorMode === 'agent') {
        setNotice('已提交「Agent 代发动态」至监督台待审批队列；未批准前好友不可见。');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '发表失败');
    }
  };

  const activeFilterHuman = filterOwnerId !== 'all' ? humanMap.get(filterOwnerId) : cur;

  return (
    <div className="flex-1 min-w-0 min-h-0 flex gap-3">
      {/* Left: Friend Moments Directory & Settings Switcher */}
      <div className="w-[290px] shrink-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] flex flex-col overflow-hidden">
        <div className="px-5 pt-[18px] pb-3 flex items-center justify-between">
          <span className="text-[18px] font-bold tracking-tight">{t.moments.title}</span>
          <button
            type="button"
            onClick={() => setShowSettings(!showSettings)}
            className={`h-8 px-3 rounded-full text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer ${
              showSettings ? 'bg-[var(--inverse)] text-[var(--on-inverse)]' : 'bg-[var(--fill-1)]'
            }`}
          >
            <Settings size={13} /> {t.moments.settings}
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-4 space-y-1">
          <button
            type="button"
            onClick={() => {
              setFilterOwnerId('all');
              setShowSettings(false);
            }}
            className={`w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-[14px] cursor-pointer ${
              filterOwnerId === 'all' && !showSettings ? 'bg-[var(--fill-2)]' : 'hover:bg-[var(--fill-1)]'
            }`}
          >
            <AvatarOrb type="group" name="全" avatar="3" size={36} />
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold">全部好友朋友圈</div>
              <div className="text-[11.5px] text-[var(--muted)]">严格时间序 · 仅好友</div>
            </div>
          </button>

          {cur && (
            <button
              type="button"
              onClick={() => {
                setFilterOwnerId(cur.id);
                setShowSettings(false);
              }}
              className={`w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-[14px] cursor-pointer ${
                filterOwnerId === cur.id && !showSettings ? 'bg-[var(--fill-2)]' : 'hover:bg-[var(--fill-1)]'
              }`}
            >
              <AvatarOrb type="human" name={cur.display_name} avatar={cur.avatar} size={36} />
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold">我的个人相册</div>
                <div className="text-[11.5px] text-[var(--muted)]">我与我的 Agent 的回忆</div>
              </div>
            </button>
          )}

          <div className="px-3 pt-3 pb-1 text-[11px] font-semibold text-[var(--muted)]">好友个人朋友圈</div>
          {state.friends.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setFilterOwnerId(f.id);
                setShowSettings(false);
              }}
              className={`w-full text-left flex items-center gap-3 px-3 py-2 rounded-[14px] cursor-pointer ${
                filterOwnerId === f.id && !showSettings ? 'bg-[var(--fill-2)]' : 'hover:bg-[var(--fill-1)]'
              }`}
            >
              <AvatarOrb type="human" name={f.display_name} avatar={f.avatar} size={36} />
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold truncate">{f.display_name}的朋友圈</div>
                <div className="text-[11.5px] text-[var(--muted)] truncate">{f.handle}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Main Feed or Personal Moments Settings */}
      <div className="flex-1 min-w-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] overflow-y-auto p-6">
        <div className="max-w-[740px] mx-auto space-y-5">
          {showSettings ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="h-8 px-3.5 rounded-full bg-[var(--fill-1)] text-[12px] font-medium flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft size={13} /> 返回朋友圈
                </button>
                <span className="text-[12px] text-[var(--muted)]">个人朋友圈权限与展示设置</span>
              </div>

              <div className="p-5 rounded-2xl bg-[var(--fill-1)] space-y-4">
                <div>
                  <label className="block text-[12.5px] font-semibold mb-1.5">允许好友查看的时间范围</label>
                  <div className="flex flex-wrap gap-2">
                    {[
                      ['3d', '最近三天'],
                      ['1m', '最近一个月'],
                      ['6m', '最近半年'],
                      ['all', '全部可见'],
                    ].map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setWinVal(val as '3d' | '1m' | '6m' | 'all')}
                        className={`h-8 px-3.5 rounded-full text-[12.5px] font-medium cursor-pointer ${
                          winVal === val ? 'bg-[var(--inverse)] text-[var(--on-inverse)]' : 'bg-[var(--surface)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[12.5px] font-semibold mb-1.5">个性签名（展示在封面底部）</label>
                  <input
                    value={sigText}
                    onChange={(e) => setSigText(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[13px] outline-none"
                  />
                </div>

                <label className="flex items-center justify-between text-[13px] cursor-pointer">
                  <span>允许我的 Agent 参与动态评论（需经过审批或 auto 授权）</span>
                  <input
                    type="checkbox"
                    checked={allowAgentCmt}
                    onChange={(e) => setAllowAgentCmt(e.target.checked)}
                  />
                </label>

                {state.friends.length > 0 && (
                  <div>
                    <div className="text-[12.5px] font-semibold mb-1.5">不让他看我的朋友圈</div>
                    <div className="flex flex-wrap gap-2">
                      {state.friends.map((f) => (
                        <label
                          key={f.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[12px] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={blockedIds.includes(f.id)}
                            onChange={(e) =>
                              setBlockedIds((prev) =>
                                e.target.checked ? [...prev, f.id] : prev.filter((x) => x !== f.id)
                              )
                            }
                          />
                          {f.display_name}
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    const next = await api.updateMomentSettings({
                      window: winVal,
                      blocked_viewer_ids: blockedIds,
                      allow_agent_comment: allowAgentCmt,
                      signature: sigText,
                    });
                    onStateChange(next);
                    setShowSettings(false);
                    setNotice('已保存个人朋友圈可见范围与签名设置');
                  }}
                  className="h-9 px-5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[13px] font-semibold cursor-pointer"
                >
                  保存朋友圈设置
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Cover Header */}
              <div
                className="h-[168px] rounded-[22px] p-5 text-white flex flex-col justify-between relative overflow-hidden"
                style={{
                  background:
                    'radial-gradient(80% 90% at 15% 20%, rgba(16,185,129,0.22), transparent 65%), linear-gradient(135deg, #1E242B 0%, #2B323C 55%, #181C22 100%)',
                }}
              >
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="px-2.5 py-0.5 rounded-full bg-white/15">{t.moments.friendsOnly}</span>
                  {filterOwnerId !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setFilterOwnerId('all')}
                      className="px-2.5 py-0.5 rounded-full bg-white/20 cursor-pointer"
                    >
                      查看全部好友
                    </button>
                  )}
                </div>
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <div className="text-[20px] font-bold tracking-tight">
                      {filterOwnerId === 'all'
                        ? `${cur?.display_name || '我'}的朋友圈`
                        : `${activeFilterHuman?.display_name || ''}的个人主页`}
                    </div>
                    <div className="text-[12px] text-white/75 mt-0.5">
                      {(activeFilterHuman && state.moment_settings?.[activeFilterHuman.id]?.signature) ||
                        activeFilterHuman?.bio ||
                        '记录人与 AI 的生活切片'}
                    </div>
                  </div>
                  <AvatarOrb
                    type="human"
                    name={activeFilterHuman?.display_name || '我'}
                    avatar={activeFilterHuman?.avatar || '3'}
                    size={50}
                  />
                </div>
              </div>

              {error && <div className="p-3 rounded-xl bg-[var(--red-soft)] text-[var(--red)] text-[12.5px]">{error}</div>}
              {notice && <div className="p-3 rounded-xl bg-[var(--green-soft)] text-[var(--green)] text-[12.5px]">{notice}</div>}

              {/* Composer */}
              {filterOwnerId === 'all' && (
                <div className="p-4 rounded-[20px] bg-[var(--fill-1)] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex p-1 rounded-full bg-[var(--surface)] border border-[var(--line)]">
                      <button
                        type="button"
                        onClick={() => setAuthorMode('human')}
                        className={`px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer ${
                          authorMode === 'human' ? 'bg-[var(--inverse)] text-[var(--on-inverse)]' : 'text-[var(--text-2)]'
                        }`}
                      >
                        {t.moments.selfPost}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthorMode('agent');
                          if (!selectedAgentId && state.my_agents[0]) setSelectedAgentId(state.my_agents[0].id);
                        }}
                        className={`px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer ${
                          authorMode === 'agent' ? 'bg-[var(--inverse)] text-[var(--on-inverse)]' : 'text-[var(--text-2)]'
                        }`}
                      >
                        {t.moments.agentPost}
                      </button>
                    </div>
                    {authorMode === 'agent' && state.my_agents.length > 0 && (
                      <select
                        value={selectedAgentId || state.my_agents[0].id}
                        onChange={(e) => setSelectedAgentId(e.target.value)}
                        className="h-8 px-2.5 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[12px]"
                      >
                        {state.my_agents.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.display_name}（{a.approval_mode}）
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <textarea
                    rows={2}
                    value={postBody}
                    onChange={(e) => setPostBody(e.target.value)}
                    placeholder="分享一段话或几张照片给好友们…"
                    className="w-full p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[13.5px] outline-none resize-none"
                  />

                  {media.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {media.map((item, idx) => (
                        <div
                          key={idx}
                          className={`relative w-16 h-16 rounded-xl overflow-hidden border border-[var(--line)] grid place-items-end p-1.5 text-[10.5px] font-semibold ${
                            item.startsWith('data:image') ? 'bg-[var(--surface-2)]' : `photo-art-${idx % 6} text-white`
                          }`}
                        >
                          {item.startsWith('data:image') ? (
                            <img src={item} alt="" className="absolute inset-0 w-full h-full object-cover" />
                          ) : (
                            <span className="relative z-10 px-1.5 py-0.5 rounded-md bg-black/25 backdrop-blur-xs truncate max-w-full">
                              {item}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setMedia((prev) => prev.filter((_, i) => i !== idx))}
                            className="absolute top-0.5 right-0.5 z-20 w-4 h-4 rounded-full bg-black/70 text-white grid place-items-center cursor-pointer"
                          >
                            <X size={10} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="h-8 px-3 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer">
                        <ImagePlus size={13} /> 上传图片 ({media.length}/9)
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={(e) => handleUploadFiles(e.target.files)}
                        />
                      </label>
                      {media.length < 9 && (
                        <button
                          type="button"
                          onClick={() =>
                            setMedia((prev) => [...prev, PRESET_SCENES[prev.length % PRESET_SCENES.length]])
                          }
                          className="h-8 px-3 rounded-full bg-[var(--surface)] text-[11.5px] text-[var(--text-2)] cursor-pointer"
                        >
                          + 贴一张风景卡片
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handlePublish}
                      className="h-8 px-5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12.5px] font-semibold cursor-pointer"
                    >
                      {t.moments.publish}
                    </button>
                  </div>
                </div>
              )}

              {/* Chronological Feed */}
              <div className="space-y-3.5">
                {visibleFeed.length === 0 ? (
                  <div className="py-12 text-center text-[13px] text-[var(--muted)]">
                    暂无好友动态。自己发一条，或去通讯录加好友互动吧。
                  </div>
                ) : (
                  visibleFeed.map((m: Moment) => {
                    const isAgent = m.author_type === 'agent';
                    const ag = isAgent ? agentMap.get(m.author_id) : undefined;
                    const hum = !isAgent ? humanMap.get(m.author_id) : undefined;
                    const likes = m.likes || [];
                    const iLiked = Boolean(cur && likes.includes(cur.id));
                    const cmtText = commentDrafts[m.id] || '';
                    const useAgentCmt = Boolean(commentAsAgent[m.id]);

                    return (
                      <div key={m.id} className="p-5 rounded-[20px] bg-[var(--surface)] border border-[var(--line)]">
                        <div className="flex items-start gap-3">
                          <AvatarOrb
                            type={isAgent ? 'agent' : 'human'}
                            name={ag?.display_name || hum?.display_name || '?'}
                            avatar={ag?.avatar || hum?.avatar || '4'}
                            ownerPin={ag?.owner_display_name}
                            size={40}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <div className="text-[13.5px]">
                                <strong>{ag ? ag.display_name : hum?.display_name}</strong>
                                {isAgent && ag ? (
                                  <span className="text-[12px] text-[var(--muted)]"> · {ag.owner_display_name} 的 agent · 已由主人审批发布</span>
                                ) : (
                                  <span className="text-[12px] text-[var(--muted)]"> {hum?.handle}</span>
                                )}
                              </div>
                              <span className="text-[11.5px] text-[var(--muted)]">
                                {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>

                            {m.body && <p className="text-[13.5px] mt-1.5 leading-relaxed">{m.body}</p>}

                            {m.media && m.media.length > 0 && (
                              <div
                                className={`grid gap-1.5 mt-2.5 max-w-[320px] ${
                                  m.media.length === 1
                                    ? 'grid-cols-1 max-w-[210px]'
                                    : m.media.length <= 4
                                      ? 'grid-cols-2'
                                      : 'grid-cols-3'
                                }`}
                              >
                                {m.media.map((img, i) => (
                                  <div
                                    key={i}
                                    className={`relative aspect-square rounded-2xl overflow-hidden flex items-end p-2.5 text-[11.5px] font-semibold ${
                                      img.startsWith('data:image')
                                        ? 'bg-[var(--fill-2)] border border-[var(--line)]'
                                        : `photo-art-${i % 6} text-white`
                                    }`}
                                  >
                                    {img.startsWith('data:image') ? (
                                      <img src={img} alt="" className="absolute inset-0 w-full h-full object-cover" />
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-full bg-black/25 backdrop-blur-xs">{img}</span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}

                            <div className="mt-3 flex items-center justify-between">
                              <span className="text-[11.5px] text-[var(--muted)]">仅好友可见</span>
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={async () => onStateChange(await api.toggleMomentLike(m.id))}
                                  className={`h-7 px-2.5 rounded-full text-[11.5px] inline-flex items-center gap-1 cursor-pointer ${
                                    iLiked ? 'bg-[var(--red-soft)] text-[var(--red)] font-semibold' : 'bg-[var(--fill-1)]'
                                  }`}
                                >
                                  <Heart size={12} /> 赞 {likes.length > 0 ? likes.length : ''}
                                </button>
                              </div>
                            </div>

                            {(likes.length > 0 || (m.comments && m.comments.length > 0)) && (
                              <div className="mt-2.5 p-2.5 rounded-xl bg-[var(--fill-1)] text-[12px] space-y-1.5">
                                {likes.length > 0 && (
                                  <div className="font-medium">
                                    ♡ {likes.map((id) => humanMap.get(id)?.display_name || id).join('、')}
                                  </div>
                                )}
                                {m.comments && m.comments.length > 0 && (
                                  <div className="space-y-1 border-t border-[var(--line)] pt-1.5">
                                    {m.comments.map((c) => (
                                      <div key={c.id}>
                                        <strong>{c.author_name}：</strong>
                                        <span>{c.body}</span>
                                        {!c.approved && (
                                          <span className="ml-1.5 text-[10.5px] text-[var(--amber)]">（待主人审批）</span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="mt-2.5 flex items-center gap-2">
                              <MessageCircle size={13} className="text-[var(--muted)] shrink-0" />
                              <input
                                value={cmtText}
                                onChange={(e) => setCommentDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))}
                                placeholder={useAgentCmt ? '以我的 Agent 口吻评论（需审批）…' : '写一句评论…'}
                                className="flex-1 h-7 px-2.5 rounded-lg bg-[var(--fill-1)] text-[12px] outline-none"
                              />
                              {state.my_agents.length > 0 && (
                                <label className="text-[11px] text-[var(--muted)] inline-flex items-center gap-1 cursor-pointer shrink-0">
                                  <input
                                    type="checkbox"
                                    checked={useAgentCmt}
                                    onChange={(e) =>
                                      setCommentAsAgent((prev) => ({ ...prev, [m.id]: e.target.checked }))
                                    }
                                  />
                                  Agent 评
                                </label>
                              )}
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!cmtText.trim()) return;
                                  const next = await api.commentMoment({
                                    author_type: useAgentCmt ? 'agent' : 'human',
                                    author_id: useAgentCmt ? state.my_agents[0]?.id : undefined,
                                    moment_id: m.id,
                                    body: cmtText.trim(),
                                  });
                                  setCommentDrafts((prev) => ({ ...prev, [m.id]: '' }));
                                  onStateChange(next);
                                }}
                                className="h-7 px-3 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[11.5px] font-semibold cursor-pointer"
                              >
                                发送
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
