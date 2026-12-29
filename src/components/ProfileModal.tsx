import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { UserAccount } from '../types/settings';
import { useI18n } from '../utils/i18n';

interface ProfileModalProps {
  account: UserAccount | null;
  onClose: () => void;
  onSave: (profile: UserAccount) => void;
}

export function ProfileModal({ account, onClose, onSave }: ProfileModalProps) {
  const { t } = useI18n();
  const [name, setName] = useState(account?.name ?? '');
  const [email, setEmail] = useState(account?.email ?? '');
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [onClose]);

  function save(event: React.FormEvent) {
    event.preventDefault();
    const displayName = name.trim();
    if (!displayName) return;
    const slug = displayName.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 24);
    onSave({
      id: account?.id ?? `usr-${crypto.randomUUID()}`,
      createdAt: account?.createdAt ?? new Date().toISOString(),
      name: displayName,
      email: email.trim(),
      handle: displayName === account?.name ? account.handle : `@${slug || 'lead'}`,
      role: 'Local profile',
    });
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="profile-title"
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" onClick={onClose}>
      <form className="animate-modal-in w-full max-w-[420px] rounded-[24px] p-6 space-y-4 bg-[var(--surface-card)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)]"
        onClick={event => event.stopPropagation()} onSubmit={save}>
        <div className="flex items-center justify-between">
          <h2 id="profile-title" className="font-semibold">{t('本地个人资料', 'Local profile')}</h2>
          <button type="button" aria-label={t('关闭个人资料', 'Close profile')} onClick={onClose}><X className="size-4" /></button>
        </div>
        <p className="text-xs text-[var(--text-secondary)]">{t('仅保存在这台设备上，供所有本地工作区显示。GitHub 账号由 gh 单独管理。', 'Saved on this device for all local workspaces. gh manages GitHub accounts separately.')}</p>
        <label className="block">{t('显示名称', 'Display name')}
          <input autoFocus required maxLength={64} value={name} onChange={event => setName(event.target.value)} className="block mt-1 w-full px-3 py-2 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)]" />
        </label>
        <label className="block">{t('邮箱（选填）', 'Email (optional)')}
          <input type="email" maxLength={254} value={email} onChange={event => setEmail(event.target.value)} className="block mt-1 w-full px-3 py-2 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)]" />
        </label>
        <button type="submit" disabled={!name.trim()} className="w-full rounded-lg py-2 font-medium bg-teal-700 text-white disabled:opacity-50">{t('保存个人资料', 'Save profile')}</button>
      </form>
    </div>
  );
}
