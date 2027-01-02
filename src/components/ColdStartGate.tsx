import React, { useState } from 'react';
import { api } from '../api';
import { t } from '../i18n/zh-CN';
import type { SocialState } from '../types';
import { AvatarOrb } from './AvatarOrb';
import { BrandMark } from './DesktopTitleBar';
import { InlineEdit } from './InlineEdit';

interface Props {
  onComplete: (state: SocialState, openAgentWizard: boolean) => void;
}

export const ColdStartGate: React.FC<Props> = ({ onComplete }) => {
  const [handle, setHandle] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [avatar, setAvatar] = useState('3');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || !handle.trim()) {
      setError('请先填写昵称与唯一 Handle');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const normalizedHandle = handle.trim().startsWith('@') ? handle.trim() : `@${handle.trim()}`;
      const st = await api.registerHuman({
        handle: normalizedHandle,
        display_name: displayName.trim(),
        avatar,
        bio: bio.trim(),
      });
      onComplete(st, true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '注册失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[var(--stage)] text-[var(--text)] flex items-center justify-center p-6">
      <div className="w-full max-w-[520px] rounded-[28px] bg-[var(--surface)] border border-[var(--line)] p-8">
        <div className="flex items-center gap-3 mb-5">
          <BrandMark size={40} />
          <div>
            <h1 className="text-[22px] font-bold tracking-tight">{t.coldStart.title}</h1>
            <p className="text-[12.5px] text-[var(--text-2)]">{t.appTagline}</p>
          </div>
        </div>

        <p className="text-[13.5px] text-[var(--text-2)] leading-relaxed mb-6">{t.coldStart.subtitle}</p>

        <div className="flex items-center gap-2 text-[12px] font-semibold mb-4">
          <span className="px-2.5 py-1 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)]">{t.coldStart.step1}</span>
          <span className="px-2.5 py-1 rounded-full bg-[var(--fill-1)] text-[var(--muted)]">{t.coldStart.step2}</span>
        </div>

        {error && (
          <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[var(--red-soft)] text-[var(--red)] text-[12.5px]">
            {error}
          </div>
        )}

        <form onSubmit={handleRegister} className="space-y-4">
          <div className="flex items-center gap-4 p-3.5 rounded-2xl bg-[var(--fill-1)]">
            <AvatarOrb type="human" name={displayName || '你'} avatar={avatar} size={46} />
            <div className="flex-1 text-[12.5px] text-[var(--text-2)]">选择你的头像色相</div>
            <div className="flex gap-1.5">
              {['1', '2', '3', '4', '5', '6'].map((av) => (
                <button
                  key={av}
                  type="button"
                  data-av={av}
                  onClick={() => setAvatar(av)}
                  className={`w-6 h-6 rounded-full cursor-pointer ${avatar === av ? 'ring-2 ring-[var(--text)] scale-110' : 'opacity-75'}`}
                />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <InlineEdit
              id="coldstart-display-name"
              label={t.coldStart.nameLabel}
              placeholder="输入昵称"
              value={displayName}
              onChange={setDisplayName}
            />
            <InlineEdit
              id="coldstart-handle"
              label={t.coldStart.handleLabel}
              placeholder="@handle"
              value={handle}
              onChange={setHandle}
            />
          </div>

          <InlineEdit
            id="coldstart-bio"
            label={t.coldStart.bioLabel}
            placeholder="简单介绍一下自己（选填）"
            value={bio}
            onChange={setBio}
          />

          <button
            type="submit"
            disabled={loading || !displayName.trim() || !handle.trim()}
            className="press-scale w-full h-11 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[14px] font-semibold cursor-pointer disabled:opacity-50"
          >
            {loading ? '创建中…' : t.coldStart.createBtn}
          </button>
        </form>
      </div>
    </div>
  );
};
