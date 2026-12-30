import React, { useState } from 'react';
import { api } from '../api';
import { t } from '../i18n/zh-CN';
import type { SocialState } from '../types';
import { AvatarOrb } from './AvatarOrb';

interface Props {
  onComplete: (state: SocialState, openAgentWizard: boolean) => void;
}

export const ColdStartGate: React.FC<Props> = ({ onComplete }) => {
  const [handle, setHandle] = useState('@xiaolin');
  const [displayName, setDisplayName] = useState('小林');
  const [bio, setBio] = useState('和自己的 AI 搭子做日常规划与决定');
  const [avatar, setAvatar] = useState('3');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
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

  const handleDemoSeed = async () => {
    setError('');
    setLoading(true);
    try {
      const st = await api.seedDemo();
      onComplete(st, false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '加载演示数据失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--stage)] text-[var(--text)] flex items-center justify-center p-6">
      <div className="w-full max-w-[520px] rounded-[28px] bg-[var(--surface)] border border-[var(--line)] p-8">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-[var(--inverse)] text-[var(--on-inverse)] grid place-items-center font-extrabold text-[17px]">
            C
          </div>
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
            <AvatarOrb type="human" name={displayName} avatar={avatar} size={46} />
            <div className="flex-1 text-[12.5px] text-[var(--text-2)]">选择你的真人头像色相</div>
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
            <div>
              <label className="block text-[12px] text-[var(--text-2)] mb-1">{t.coldStart.nameLabel}</label>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-xl bg-[var(--fill-1)] text-[13.5px] outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--text-2)] mb-1">{t.coldStart.handleLabel}</label>
              <input
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-xl bg-[var(--fill-1)] text-[13.5px] outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[12px] text-[var(--text-2)] mb-1">{t.coldStart.bioLabel}</label>
            <input
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-[var(--fill-1)] text-[13.5px] outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 rounded-full bg-[var(--inverse)] text-[var(--on-inverse)] text-[14px] font-semibold cursor-pointer disabled:opacity-50"
          >
            {loading ? '创建中…' : t.coldStart.createBtn}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-[var(--line)] text-center">
          <button
            type="button"
            disabled={loading}
            onClick={handleDemoSeed}
            className="text-[12.5px] font-medium text-[var(--text-2)] hover:text-[var(--text)] underline underline-offset-4 cursor-pointer"
          >
            {t.coldStart.demoBtn}
          </button>
        </div>
      </div>
    </div>
  );
};
