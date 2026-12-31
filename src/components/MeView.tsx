import React, { useState } from 'react';
import { Download, Trash2, Users } from 'lucide-react';
import { api } from '../api';
import { t } from '../i18n/zh-CN';
import type { AgentVisibility, SocialState } from '../types';
import { AvatarOrb } from './AvatarOrb';
import { MorphSelect } from './MorphSelect';

interface Props {
  state: SocialState;
  onStateChange: (s: SocialState) => void;
}

export const MeView: React.FC<Props> = ({ state, onStateChange }) => {
  const cur = state.current_human;
  const [name, setName] = useState(cur?.display_name || '');
  const [bio, setBio] = useState(cur?.bio || '');
  const [avatar, setAvatar] = useState(cur?.avatar || '3');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState('');

  if (!cur) return null;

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
    setNotice(`已导出完整${kind === 'json' ? 'JSON' : 'Markdown'}个人档案`);
  };

  return (
    <div className="flex-1 min-w-0 rounded-[22px] bg-[var(--surface)] border border-[var(--line)] overflow-y-auto p-7">
      <div className="max-w-[780px] mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <h1 className="text-[24px] font-bold tracking-tight">{t.me.title}</h1>
          {state.humans.length > 1 && (
            <div className="flex items-center gap-2 text-[12px]">
              <MorphSelect
                value={cur.id}
                onChange={async (v) => onStateChange(await api.switchHuman(v))}
                icon={<Users size={14} className="text-[var(--muted)]" />}
                variant="pill"
                align="right"
                options={state.humans
                  .filter((h) => h.status === 'active')
                  .map((h) => ({
                    value: h.id,
                    label: `切换视角：${h.display_name}`,
                    badge: h.handle,
                  }))}
              />
            </div>
          )}
        </div>

        {notice && <div className="p-3 rounded-xl bg-[var(--green-soft)] text-[var(--green)] text-[12.5px]">{notice}</div>}

        {/* Profile Card */}
        <div className="p-5 rounded-[20px] bg-[var(--fill-1)] space-y-4">
          <div className="flex items-center gap-4">
            <AvatarOrb type="human" name={name || cur.display_name} avatar={avatar} size={56} />
            <div className="flex-1">
              <div className="text-[16px] font-bold">
                {cur.display_name} <span className="text-[13px] font-normal text-[var(--muted)]">{cur.handle}</span>
              </div>
              <div className="flex gap-1.5 mt-2">
                {['1', '2', '3', '4', '5', '6'].map((av) => (
                  <button
                    key={av}
                    type="button"
                    data-av={av}
                    onClick={() => setAvatar(av)}
                    className={`w-5 h-5 rounded-full cursor-pointer ${avatar === av ? 'ring-2 ring-[var(--text)]' : 'opacity-70'}`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="昵称"
              className="h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[13px] outline-none"
            />
            <input
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="个人简介"
              className="h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[13px] outline-none"
            />
          </div>

          <button
            type="button"
            onClick={async () => {
              onStateChange(await api.updateProfile({ display_name: name, avatar, bio }));
              setNotice('个人资料已保存');
            }}
            className="h-8 px-4 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[12.5px] font-semibold cursor-pointer"
          >
            保存个人资料
          </button>
        </div>

        {/* Agent Privacy Matrix (§3.9 & §4.3 & §9.1.5: zero disguise-as-human options) */}
        <div className="p-5 rounded-[20px] bg-[var(--fill-1)] space-y-3">
          <div className="text-[15px] font-bold">{t.me.privacyTitle}</div>
          {state.my_agents.length === 0 ? (
            <div className="text-[12.5px] text-[var(--muted)]">暂未接入 Agent</div>
          ) : (
            state.my_agents.map((ag) => (
              <div key={ag.id} className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--line)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <strong>{ag.display_name} · {cur.display_name} 的 agent</strong>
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
                      { value: 'friends', label: '好友可见', badge: '默认' },
                      { value: 'public', label: '公开名片' },
                    ]}
                  />
                </div>
                <div className="flex flex-wrap gap-4 text-[12.5px]">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ag.allow_friend_mention}
                      onChange={async (e) =>
                        onStateChange(await api.updateAgent({ agent_id: ag.id, allow_friend_mention: e.target.checked }))
                      }
                    />
                    接受好友 @ 唤醒
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ag.allow_friend_invite}
                      onChange={async (e) =>
                        onStateChange(await api.updateAgent({ agent_id: ag.id, allow_friend_invite: e.target.checked }))
                      }
                    />
                    允许好友申请拉进群（仍需我点击同意）
                  </label>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Data Sovereignty (§9.2.3) */}
        <div className="p-5 rounded-[20px] border border-[var(--line)] space-y-3">
          <div className="text-[15px] font-bold">{t.me.exportTitle}</div>
          <p className="text-[12.5px] text-[var(--text-2)]">
            包含消息记录、议事归档、动态与审计链（永不包含任何模型密钥），本机 SQLite 路径：
            <span className="font-mono text-[11.5px]"> {state.db_path}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleExport('json')}
              className="h-8 px-4 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={13} /> 导出 JSON
            </button>
            <button
              type="button"
              onClick={() => handleExport('md')}
              className="h-8 px-4 rounded-full bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={13} /> 导出 Markdown
            </button>
          </div>
        </div>

        {/* Tombstone Account Deletion (§2.1) */}
        <div className="p-5 rounded-[20px] border border-[var(--line)] space-y-2.5">
          <div className="text-[14px] font-bold text-[var(--red)]">{t.me.deleteTitle}</div>
          <p className="text-[12px] text-[var(--text-2)]">
            注销后立即下线名下全部 Agent 并清除本地内存凭证，历史群聊与议事署名自动墓碑化为「已注销用户」，审计链完整保留。
          </p>
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="h-8 px-4 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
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
                className="h-8 px-4 rounded-full bg-[var(--red)] text-white text-[12px] font-semibold cursor-pointer"
              >
                确认永久注销并墓碑化
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="h-8 px-3 rounded-full bg-[var(--fill-1)] text-[12px] cursor-pointer"
              >
                取消
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
