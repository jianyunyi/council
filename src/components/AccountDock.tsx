import React, { useEffect, useRef, useState } from 'react';
import {
  Settings,
  LogIn,
  UserPlus,
  LogOut,
  PlugZap,
  ChevronUp,
  Sun,
  Moon,
  Palette,
} from 'lucide-react';
import { ThemeMode } from '../types/council';
import { SettingsCategory, UserAccount } from '../types/settings';
import { UserAvatar } from './UserAvatar';
import { useI18n } from '../utils/i18n';

interface AccountDockProps {
  variant: 'sidebar-footer' | 'floating';
  collapsed?: boolean;
  account: UserAccount | null;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
  connectedProviderCount: number;
  totalProviderCount: number;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenSettings: (category?: SettingsCategory) => void;
  onSignOut: () => void;
}

export const AccountDock: React.FC<AccountDockProps> = ({
  variant,
  collapsed = false,
  account,
  theme,
  onToggleTheme,
  connectedProviderCount,
  totalProviderCount,
  onOpenAuth,
  onOpenSettings,
  onSignOut,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { t } = useI18n();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const popover = open && (
    <div
      role="menu"
      aria-label={t('账户与设置菜单', 'Account & settings menu')}
      className={`animate-popover-in absolute w-60 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden z-50 ${
        variant === 'floating'
          ? 'bottom-full mb-2 left-0'
          : collapsed
          ? 'left-full bottom-0 ml-2.5'
          : 'bottom-full mb-2 inset-x-2.5 w-auto'
      }`}
    >
      <div className="px-3.5 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-panel)]">
        <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
          {account ? account.name : t('未登录 · 默认工作区', 'Guest · Default Workspace')}
        </div>
        <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
          {account ? account.email : t('登录以同步显示工作区负责人身份', 'Sign in to sync your workspace profile')}
        </div>
      </div>

      <div className="p-1.5 space-y-0.5">
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpen(false);
            onOpenSettings('commonly');
          }}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Settings className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>{t('设置', 'Settings')}</span>
          </span>
          <kbd className="text-[10px] font-mono text-[var(--text-muted)]">⌘,</kbd>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpen(false);
            onOpenSettings('providers');
          }}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <PlugZap className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
            <span>{t('AI 模型供应商', 'AI Providers')}</span>
          </span>
          <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
            {connectedProviderCount}/{totalProviderCount}
          </span>
        </button>

        {account && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onOpenSettings('appearance');
            }}
            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Palette className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span>{t('外观与主题色', 'Appearance & Theme')}</span>
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {theme === 'light' ? t('浅色', 'Light') : t('深色', 'Dark')}
            </span>
          </button>
        )}
      </div>

      <div className="p-1.5 border-t border-[var(--border-hairline)] space-y-0.5">
        {account ? (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('退出登录', 'Sign Out')}</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenAuth('login');
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span>{t('登录', 'Sign In')}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenAuth('register');
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-teal-700 dark:text-[#00C29F] hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{t('注册账户', 'Create Account')}</span>
            </button>
          </>
        )}
      </div>
    </div>
  );

  if (variant === 'floating') {
    return (
      <div ref={containerRef} className="fixed bottom-4 left-4 z-30">
        {popover}
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="press-scale inline-flex items-center gap-2 h-9 px-3 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
        >
          <UserAvatar account={account} size="xs" rounded="full" showStatusDot />
          <span className="text-xs font-medium max-w-[104px] truncate">
            {account ? account.name : t('账户与设置', 'Account')}
          </span>
          <Settings className="w-3.5 h-3.5 text-[var(--text-muted)]" />
        </button>
      </div>
    );
  }

  if (collapsed) {
    return (
      <div
        ref={containerRef}
        className="relative shrink-0 pt-2 mt-1 border-t border-[var(--border-hairline)] flex flex-col items-center gap-1.5"
      >
        {popover}
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          title={account ? `${account.name} (${account.handle})` : t('账户 · 登录 / 注册', 'Account · Sign In / Register')}
          aria-label={t('账户菜单', 'Account menu')}
          className="press-scale w-10 h-10 rounded-[13px] bg-[var(--fill-1)] hover:bg-[var(--fill-2)] flex items-center justify-center text-xs font-semibold text-[var(--text-primary)] cursor-pointer transition-colors"
        >
          <UserAvatar account={account} size="md" rounded="squircle" showStatusDot />
        </button>
        <button
          type="button"
          onClick={() => onOpenSettings('commonly')}
          title={t('打开设置 (⌘,)', 'Open settings (⌘,)')}
          aria-label={t('打开设置', 'Open settings')}
          className="press-scale w-10 h-9 rounded-[12px] inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)] cursor-pointer transition-colors"
        >
          <Settings className="w-[18px] h-[18px]" />
        </button>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="relative shrink-0 border-t border-[var(--border-hairline)] pt-2 mt-1"
    >
      {popover}
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex-1 min-w-0 flex items-center gap-2.5 px-2 py-1.5 rounded-[14px] hover:bg-[var(--fill-2)] text-left cursor-pointer transition-colors"
        >
          <UserAvatar account={account} size="md" rounded="squircle" showStatusDot />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
              {account ? account.name : t('登录 / 注册', 'Sign In / Register')}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] truncate tabular-nums">
              {account
                ? `${account.handle} · ${connectedProviderCount} ${t('供应商已接入', 'providers active')}`
                : `${connectedProviderCount}/${totalProviderCount} ${t('供应商 · 偏好设置', 'providers · settings')}`}
            </div>
          </div>
          <ChevronUp
            className={`w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </button>

        {!account && onToggleTheme && (
          <button
            type="button"
            onClick={onToggleTheme}
            title={
              theme === 'dark'
                ? t('切换为浅色主题（登录后请在设置中调整）', 'Switch to light theme')
                : t('切换为深色主题（登录后请在设置中调整）', 'Switch to dark theme')
            }
            aria-label={
              theme === 'dark'
                ? t('切换为浅色主题', 'Switch to light theme')
                : t('切换为深色主题', 'Switch to dark theme')
            }
            className="press-scale w-8 h-8 shrink-0 rounded-[12px] inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)] cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#FF8D28]" />
            ) : (
              <Moon className="w-4 h-4 text-violet-600" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => onOpenSettings('commonly')}
          title={t('打开设置 (⌘,)', 'Open settings (⌘,)')}
          aria-label={t('打开设置', 'Open settings')}
          className="press-scale w-8 h-8 shrink-0 rounded-[12px] inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)] cursor-pointer"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
