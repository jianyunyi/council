import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  Edit3,
  Moon,
  Plus,
  Shield,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import { api, rememberLocalKey } from '../api';
import { t } from '../i18n/zh-CN';
import type { Agent, AgentVisibility, EngineCapabilitySpec, SocialState } from '../types';
import { AvatarOrb } from './AvatarOrb';
import { ModelConnectionFields } from './ModelConnectionFields';
import { ModelProvidersManager } from './ModelProvidersManager';
import { MorphSelect } from './MorphSelect';
import { NetworkAccessPanel } from './NetworkAccessPanel';
import { SpringyInput } from './SpringyInput';

interface Props {
  state: SocialState;
  dark: boolean;
  onToggleDark: () => void;
  onStateChange: (s: SocialState) => void;
  onOpenOnboarding: () => void;
  onJumpTab: (tab: 'contacts' | 'moments' | 'supervision') => void;
}

const PillSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className={`press-scale relative inline-flex h-[24px] w-[42px] shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer ${
      checked ? 'bg-[var(--inverse)]' : 'bg-[var(--fill-2)]'
    }`}
  >
    <span
      className={`inline-block h-[18px] w-[18px] rounded-full transition-transform duration-200 ease-out ${
        checked
          ? 'translate-x-[21px] bg-[var(--on-inverse)]'
          : 'translate-x-[3px] bg-[var(--surface)] shadow-xs'
      }`}
    />
  </button>
);

export const MeView: React.FC<Props> = ({
  state,
  dark,
  onToggleDark,
  onStateChange,
  onOpenOnboarding,
  onJumpTab,
}) => {
  const cur = state.current_human;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(cur?.display_name || '');
  const [bio, setBio] = useState(cur?.bio || '');
  const [email, setEmail] = useState(cur?.email || '');
  const [avatar, setAvatar] = useState(cur?.avatar || '3');
  const [copiedHandle, setCopiedHandle] = useState(false);
  const [showStorageInfo, setShowStorageInfo] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState('');
  const [engines, setEngines] = useState<EngineCapabilitySpec[]>([]);
  const [editingModelAgentId, setEditingModelAgentId] = useState<string | null>(null);
  const [draftEngine, setDraftEngine] = useState('');
  const [draftModel, setDraftModel] = useState('');
  const [draftEndpoint, setDraftEndpoint] = useState('');
  const [draftSecret, setDraftSecret] = useState('');
  const [draftProviderId, setDraftProviderId] = useState('');
  const [draftTags, setDraftTags] = useState('');
  const [savingConn, setSavingConn] = useState(false);
  const [confirmDeleteAgentId, setConfirmDeleteAgentId] = useState<string | null>(null);
  const [deletingAgentId, setDeletingAgentId] = useState<string | null>(null);

  useEffect(() => {
    api.detectEngines().then((r) => setEngines(r.engines || [])).catch(() => {});
  }, []);

  const openAgentModelEditor = (ag: Agent) => {
    if (editingModelAgentId === ag.id) {
      setEditingModelAgentId(null);
      return;
    }
    setEditingModelAgentId(ag.id);
    setDraftEngine(ag.engine);
    setDraftModel(ag.model_label);
    setDraftEndpoint(ag.endpoint_url || '');
    setDraftSecret('');
    setDraftProviderId('');
    setDraftTags((ag.capability_tags || []).join(', '));
  };

  useEffect(() => {
    if (!cur) return;
    setName(cur.display_name);
    setBio(cur.bio || '');
    setEmail(cur.email || '');
    setAvatar(cur.avatar || '3');
    setEditing(false);
    setConfirmDelete(false);
  }, [cur?.id]);

  if (!cur) return null;

  const myMomentsCount = (state.moments || []).filter(
    (m) => m.author_type === 'human' && m.author_id === cur.id
  ).length;
  const momentSettings = state.moment_settings?.[cur.id];

  const handleCopyInvite = () => {
    navigator.clipboard?.writeText(`council://invite/${cur.handle}`);
    setCopiedHandle(true);
    setTimeout(() => setCopiedHandle(false), 1800);
  };

  const handleExport = async (kind: 'json' | 'md') => {
    const res = await api.exportData();
    const content = kind === 'json' ? res.json : res.markdown;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `council-social-${cur.handle.replace('@', '')}.${kind === 'json' ? 'json' : 'md'}`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice(`已为你下载${kind === 'json' ? '完整存档 (.json)' : '阅读版回忆录 (.md)'}`);
  };

  return (
    <div className="flex-1 min-w-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] overflow-y-auto p-6 md:p-8">
      <div className="max-w-[960px] mx-auto space-y-6">
        {/* Top Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-bold tracking-tight">{t.me.title}</h1>
            <p className="text-[12.5px] text-[var(--muted)] mt-0.5">管理你的个人名片、AI 搭子边界与聊天偏好</p>
          </div>
        </div>

        {notice && (
          <div className="animate-message-in px-4 py-2.5 rounded-2xl bg-[var(--green-soft)] text-[var(--green)] text-[12.5px] font-medium flex items-center justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="text-[11px] opacity-75 hover:opacity-100 cursor-pointer">
              知道了
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-5 items-start">
          {/* Left: Human Social Identity Card */}
          <div className="rounded-[24px] bg-[var(--surface-2)] border border-[var(--line)] overflow-hidden">
            {/* Soft Cover Banner */}
            <div
              className="h-24 p-4 flex items-start justify-end"
              style={{
                background:
                  'radial-gradient(85% 95% at 15% 20%, rgba(16,185,129,0.22), transparent 65%), linear-gradient(135deg, #20262E 0%, #2D3540 60%, #181C22 100%)',
              }}
            >
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="press-scale h-7 px-3 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11.5px] font-medium inline-flex items-center gap-1 backdrop-blur-xs cursor-pointer"
              >
                <Edit3 size={12} /> {editing ? '收起编辑' : '编辑资料'}
              </button>
            </div>

            <div className="px-5 pb-5 -mt-8 space-y-4">
              <div className="flex items-end justify-between gap-3">
                <div className="p-1 rounded-full bg-[var(--surface-2)]">
                  <AvatarOrb type="human" name={name || cur.display_name} avatar={avatar} size={64} />
                </div>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="press-scale h-7 px-3 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedHandle ? <Check size={12} className="text-[var(--green)]" /> : <Copy size={12} />}
                  {copiedHandle ? '已复制好友邀请' : '分享我的名片'}
                </button>
              </div>

              {!editing ? (
                <div>
                  <div className="flex items-baseline gap-2">
                    <h2 className="text-[19px] font-bold tracking-tight">{cur.display_name}</h2>
                    <span className="text-[12.5px] text-[var(--muted)]">{cur.handle}</span>
                  </div>
                  <p className="text-[13px] text-[var(--text-2)] mt-1.5 leading-relaxed">
                    {cur.bio || '还没有写个人签名，点击右上角「编辑资料」补充一点自我介绍。'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3 pt-1 animate-view-in">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] text-[var(--muted)]">头像色相</span>
                    <div className="flex gap-1.5">
                      {['1', '2', '3', '4', '5', '6'].map((av) => (
                        <button
                          key={av}
                          type="button"
                          data-av={av}
                          onClick={() => setAvatar(av)}
                          className={`press-scale w-5 h-5 rounded-full cursor-pointer ${
                            avatar === av ? 'ring-2 ring-[var(--text)] scale-110' : 'opacity-70'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  <SpringyInput id="me-display-name" label="我的昵称" value={name} onChange={setName} />
                  <input
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="个性签名 / 介绍一下你自己…"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[13px] outline-none"
                  />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="绑定邮箱（可选 · 用于 Agent 邮箱验证码接入）"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[13px] outline-none"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        let next = await api.updateProfile({ display_name: name, avatar, bio });
                        if (email.trim() !== (cur.email || '')) {
                          next = await api.updateEmail(email.trim());
                        }
                        onStateChange(next);
                        setEditing(false);
                        setNotice('个人资料已更新');
                      }}
                      className="press-scale flex-1 h-9 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12.5px] font-semibold cursor-pointer"
                    >
                      保存资料
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setName(cur.display_name);
                        setBio(cur.bio || '');
                        setAvatar(cur.avatar || '3');
                        setEditing(false);
                      }}
                      className="press-scale h-9 px-4 rounded-full bg-[var(--fill-1)] text-[12.5px] cursor-pointer"
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}

              {/* Warm Life Stats */}
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--line)]">
                <button
                  type="button"
                  onClick={() => onJumpTab('contacts')}
                  className="press-scale p-2.5 rounded-2xl bg-[var(--surface)] hover:bg-[var(--fill-1)] text-center cursor-pointer"
                >
                  <div className="text-[17px] font-bold tabular-nums">{state.friends.length}</div>
                  <div className="text-[11px] text-[var(--muted)]">位好友</div>
                </button>
                <button
                  type="button"
                  onClick={() => onJumpTab('supervision')}
                  className="press-scale p-2.5 rounded-2xl bg-[var(--surface)] hover:bg-[var(--fill-1)] text-center cursor-pointer"
                >
                  <div className="text-[17px] font-bold tabular-nums">{state.my_agents.length}</div>
                  <div className="text-[11px] text-[var(--muted)]">个 AI 搭子</div>
                </button>
                <button
                  type="button"
                  onClick={() => onJumpTab('moments')}
                  className="press-scale p-2.5 rounded-2xl bg-[var(--surface)] hover:bg-[var(--fill-1)] text-center cursor-pointer"
                >
                  <div className="text-[17px] font-bold tabular-nums">{myMomentsCount}</div>
                  <div className="text-[11px] text-[var(--muted)]">条动态</div>
                </button>
              </div>
            </div>
          </div>

          {/* Right: Grouped Preferences & Agent Companions */}
          <div className="space-y-5">
            <ModelProvidersManager
              providers={state.model_providers || []}
              providerHasKey={state.provider_has_key || {}}
              onStateChange={onStateChange}
              onNotice={setNotice}
            />

            {/* Group 1: My AI Companions & Social Boundaries */}
            <div className="rounded-[24px] bg-[var(--surface-2)] border border-[var(--line)] p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-[15px] font-bold flex items-center gap-1.5">
                    <Sparkles size={15} className="text-[var(--muted)]" /> {t.me.privacyTitle}
                  </h3>
                  <p className="text-[12px] text-[var(--muted)] mt-0.5">
                    设定你的 AI 搭子是否对好友露面，以及别人能否在群里 @ 它帮忙
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenOnboarding}
                  className="press-scale h-8 px-3.5 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus size={13} /> 接入新搭子
                </button>
              </div>

              {state.my_agents.length === 0 ? (
                <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--line)] text-center space-y-2.5">
                  <div className="text-[13px] font-medium">你还没有绑定自己的 AI 搭子</div>
                  <p className="text-[12px] text-[var(--muted)]">连上你平时用的 Claude / Codex / 接口，它就能陪你和朋友们一起聊天、出主意。</p>
                  <button
                    type="button"
                    onClick={onOpenOnboarding}
                    className="press-scale h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer"
                  >
                    现在接入一个
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {state.my_agents.map((ag) => (
                    <div
                      key={ag.id}
                      className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line)] space-y-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <AvatarOrb
                            type="agent"
                            name={ag.display_name}
                            avatar={ag.avatar}
                            ownerPin={cur.display_name}
                            size={40}
                            presence={ag.paused ? 'offline' : ag.presence}
                          />
                          <div className="min-w-0">
                            <div className="text-[14px] font-bold truncate">
                              {ag.display_name}{' '}
                              <span className="text-[11.5px] font-normal text-[var(--muted)]">
                                · {ag.model_label || ag.engine}
                              </span>
                            </div>
                            <div className="text-[11.5px] text-[var(--muted)] mt-0.5">
                              {ag.paused ? '已休息（暂停回复）' : '在线待命'} · {ag.handle}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openAgentModelEditor(ag)}
                            className={`press-scale h-7 px-2.5 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                              editingModelAgentId === ag.id
                                ? 'bg-[var(--inverse)] text-[var(--on-inverse)]'
                                : 'bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[var(--text-2)]'
                            }`}
                          >
                            <Cpu size={12} /> 模型配置
                          </button>
                          <MorphSelect
                            value={ag.visibility}
                            onChange={async (v) =>
                              onStateChange(
                                await api.updateAgent({ agent_id: ag.id, visibility: v as AgentVisibility })
                              )
                            }
                            size="xs"
                            variant="pill"
                            align="right"
                            options={[
                              { value: 'self', label: '仅自己可见' },
                              { value: 'friends', label: '仅好友可见', badge: '默认' },
                              { value: 'public', label: '公开名片' },
                            ]}
                          />
                          <button
                            type="button"
                            onClick={async () =>
                              onStateChange(await api.updateAgent({ agent_id: ag.id, paused: !ag.paused }))
                            }
                            className={`press-scale h-7 px-3 rounded-full text-[11.5px] font-semibold cursor-pointer ${
                              ag.paused
                                ? 'bg-[var(--green-soft)] text-[var(--green)]'
                                : 'bg-[var(--fill-1)] text-[var(--text-2)] hover:bg-[var(--fill-2)]'
                            }`}
                          >
                            {ag.paused ? '唤醒上班' : '让它休息'}
                          </button>
                          {confirmDeleteAgentId === ag.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingAgentId === ag.id}
                                onClick={async () => {
                                  setDeletingAgentId(ag.id);
                                  try {
                                    const next = await api.deleteAgent(ag.id);
                                    onStateChange(next);
                                    setConfirmDeleteAgentId(null);
                                    setNotice(`已删除 AI 搭子「${ag.display_name}」`);
                                  } catch (e: unknown) {
                                    setNotice(e instanceof Error ? e.message : '删除失败');
                                  } finally {
                                    setDeletingAgentId(null);
                                  }
                                }}
                                className="press-scale h-7 px-2.5 rounded-full bg-[var(--red)] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {deletingAgentId === ag.id ? '删除中…' : '确认删除'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAgentId(null)}
                                className="h-7 px-2 rounded-full bg-[var(--fill-1)] text-[11px] cursor-pointer"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAgentId(ag.id)}
                              title="删除该 AI 搭子"
                              className="press-scale h-7 px-2.5 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 size={12} /> 删除
                            </button>
                          )}
                        </div>
                      </div>

                      {editingModelAgentId === ag.id && (
                        <div className="space-y-3 pt-2 animate-view-in">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] text-[var(--muted)] mb-1">运行引擎</label>
                              <MorphSelect
                                value={draftEngine}
                                onChange={(nextEng) => {
                                  setDraftEngine(nextEng);
                                  const sp = engines.find((e) => e.id === nextEng);
                                  if (nextEng === 'openai-compatible' && !draftEndpoint) {
                                    setDraftEndpoint('https://api.deepseek.com/v1');
                                  }
                                  if (sp?.default_model) setDraftModel(sp.default_model);
                                }}
                                size="sm"
                                className="w-full"
                                options={
                                  engines.length > 0
                                    ? [
                                        ...(!engines.some((e) => e.id === ag.engine)
                                          ? [{ value: ag.engine, label: `${ag.engine}（自连接平台）` }]
                                          : []),
                                        ...engines.map((e) => ({
                                          value: e.id,
                                          label: e.label,
                                          badge: e.detected ? '就绪' : undefined,
                                        })),
                                      ]
                                    : [{ value: ag.engine, label: ag.engine }]
                                }
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-[var(--muted)] mb-1">擅长职能标签（逗号分隔）</label>
                              <input
                                value={draftTags}
                                onChange={(e) => setDraftTags(e.target.value)}
                                className="w-full h-8 px-3 rounded-xl bg-[var(--fill-1)] text-[12.5px] outline-none"
                              />
                            </div>
                          </div>

                          <ModelConnectionFields
                            agentId={ag.id}
                            hasSavedKey={Boolean(state.agent_has_key?.[ag.id])}
                            engine={draftEngine}
                            spec={engines.find((e) => e.id === draftEngine)}
                            endpointUrl={draftEndpoint}
                            localSecret={draftSecret}
                            modelLabel={draftModel}
                            providers={state.model_providers}
                            providerHasKey={state.provider_has_key}
                            selectedProviderId={draftProviderId}
                            onSelectProviderId={setDraftProviderId}
                            onChangeEndpointUrl={setDraftEndpoint}
                            onChangeLocalSecret={setDraftSecret}
                            onChangeModelLabel={setDraftModel}
                          />

                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingModelAgentId(null)}
                              className="press-scale h-8 px-3.5 rounded-full bg-[var(--fill-1)] text-[12px] cursor-pointer"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              disabled={savingConn}
                              onClick={async () => {
                                setSavingConn(true);
                                try {
                                  const nextState = await api.configureAgentConnection({
                                    agent_id: ag.id,
                                    provider_id: draftProviderId || undefined,
                                    engine: draftEngine,
                                    model_label: draftModel.trim() || draftEngine,
                                    endpoint_url: draftEndpoint.trim(),
                                    local_secret: draftSecret.trim(),
                                    capability_tags: draftTags
                                      .split(/[,，]/)
                                      .map((s) => s.trim())
                                      .filter(Boolean),
                                    has_capability_update: true,
                                    has_secret_update: draftSecret.trim().length > 0,
                                  });
                                  if (draftSecret.trim()) rememberLocalKey(ag.id, draftSecret.trim());
                                  onStateChange(nextState);
                                  setEditingModelAgentId(null);
                                  setNotice(`已更新「${ag.display_name}」的模型连接设置`);
                                } catch (e: unknown) {
                                  setNotice(e instanceof Error ? e.message : '保存模型设置失败');
                                } finally {
                                  setSavingConn(false);
                                }
                              }}
                              className="press-scale h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {savingConn ? '保存中…' : '保存模型设置'}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="pt-3 border-t border-[var(--line)] space-y-2.5">
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <div className="text-[13px] font-medium">允许好友 @ 它帮忙</div>
                            <div className="text-[11.5px] text-[var(--muted)]">好友在群里点名它回答时，会消耗你的日常额度</div>
                          </div>
                          <PillSwitch
                            checked={ag.allow_friend_mention}
                            ariaLabel={`允许好友 @ ${ag.display_name}`}
                            onChange={async (nextVal) =>
                              onStateChange(await api.updateAgent({ agent_id: ag.id, allow_friend_mention: nextVal }))
                            }
                          />
                        </div>

                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <div className="text-[13px] font-medium">好友拉它进群先征求我同意</div>
                            <div className="text-[11.5px] text-[var(--muted)]">开启后，任何好友邀请该搭子进新群都会发来确认卡</div>
                          </div>
                          <PillSwitch
                            checked={ag.allow_friend_invite}
                            ariaLabel={`好友拉 ${ag.display_name} 进群前确认`}
                            onChange={async (nextVal) =>
                              onStateChange(await api.updateAgent({ agent_id: ag.id, allow_friend_invite: nextVal }))
                            }
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Group 2: Appearance & Moments Habits */}
            <div className="rounded-[24px] bg-[var(--surface-2)] border border-[var(--line)] p-5 space-y-3">
              <h3 className="text-[15px] font-bold">外观与日常偏好</h3>
              <div className="rounded-2xl bg-[var(--surface)] border border-[var(--line)] divide-y divide-[var(--line)]">
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-[var(--fill-1)] grid place-items-center text-[var(--text-2)]">
                      {dark ? <Moon size={15} /> : <Sun size={15} />}
                    </div>
                    <div>
                      <div className="text-[13px] font-medium">深色模式（暗夜护眼）</div>
                      <div className="text-[11.5px] text-[var(--muted)]">随时在温润纸白与黑曜石夜色之间切换</div>
                    </div>
                  </div>
                  <PillSwitch checked={dark} ariaLabel="切换深色模式" onChange={onToggleDark} />
                </div>

                <button
                  type="button"
                  onClick={() => onJumpTab('moments')}
                  className="w-full p-4 flex items-center justify-between gap-4 text-left hover:bg-[var(--fill-1)] transition-colors rounded-b-2xl cursor-pointer"
                >
                  <div>
                    <div className="text-[13px] font-medium">朋友圈可见范围</div>
                    <div className="text-[11.5px] text-[var(--muted)]">
                      当前：
                      {momentSettings?.window === '3d'
                        ? '仅看最近三天'
                        : momentSettings?.window === '1m'
                          ? '最近一个月'
                          : momentSettings?.window === '6m'
                            ? '最近半年'
                            : '全部好友可见'}
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-[var(--muted)]" />
                </button>
              </div>
            </div>

            {/* Group 2.5: Multi-User / Production Network & Pairing Exposure */}
            <div className="rounded-[24px] bg-[var(--surface-2)] border border-[var(--line)] p-5 space-y-3">
              <div>
                <h3 className="text-[15px] font-bold">生产部署与多端接入监听</h3>
                <p className="text-[11.5px] text-[var(--muted)] mt-0.5">
                  配置面向广域用户的公网/反向代理地址，或开启局域网监听（0.0.0.0），供外部 AI 模型配对连接
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line)]">
                <NetworkAccessPanel network={state.network} onStateChange={onStateChange} />
              </div>
            </div>

            {/* Group 3: Personal Backup & Account Safety (clean, jargon-free) */}
            <div className="rounded-[24px] bg-[var(--surface-2)] border border-[var(--line)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-bold flex items-center gap-1.5">
                  <Shield size={15} className="text-[var(--muted)]" /> 个人资料备份与账号安全
                </h3>
                <button
                  type="button"
                  onClick={() => setShowStorageInfo((v) => !v)}
                  className="text-[11.5px] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  {showStorageInfo ? '收起保存位置' : '查看本机保存位置'}
                </button>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[13px] font-medium">{t.me.exportTitle}</div>
                    <div className="text-[11.5px] text-[var(--muted)]">
                      随时打包带走你的聊天、朋友圈图文、议事结论与使用记录（不含任何私人密钥）
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleExport('md')}
                      className="press-scale h-8 px-3.5 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download size={13} /> 阅读版
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport('json')}
                      className="press-scale h-8 px-3.5 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download size={13} /> 完整存档
                    </button>
                  </div>
                </div>

                {showStorageInfo && (
                  <div className="px-3 py-2 rounded-xl bg-[var(--fill-1)] text-[11px] font-mono text-[var(--muted)] break-all">
                    本机数据文件：{state.db_path}
                  </div>
                )}

                <div className="pt-3 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[13px] font-medium text-[var(--red)]">{t.me.deleteTitle}</div>
                    <div className="text-[11.5px] text-[var(--muted)]">
                      注销后名下 AI 搭子将同步下线，历史聊天中的署名将显示为「已注销用户」
                    </div>
                  </div>

                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="press-scale h-8 px-3.5 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 size={13} /> 注销账号
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          onStateChange(await api.deleteAccount());
                          setConfirmDelete(false);
                        }}
                        className="press-scale h-8 px-3.5 rounded-full bg-[var(--red)] text-white text-[12px] font-semibold cursor-pointer"
                      >
                        确认注销
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="press-scale h-8 px-3 rounded-full bg-[var(--fill-1)] text-[12px] cursor-pointer"
                      >
                        再想想
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
