import React, { useState, useEffect, useRef } from 'react';
import { X, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { UserAccount } from '../types/settings';
import { CouncilBrandIcon } from './ModelIcons';
import { SpringyInput, SpringyInputHandle } from './SpringyInput';
import { useI18n } from '../utils/i18n';

interface AuthModalProps {
  isOpen: boolean;
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onAuthenticated: (account: UserAccount) => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  initialMode = 'login',
  onClose,
  onAuthenticated,
}) => {
  const { t } = useI18n();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [nameError, setNameError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [emailSentHint, setEmailSentHint] = useState('');

  const nameRef = useRef<SpringyInputHandle>(null);
  const emailRef = useRef<SpringyInputHandle>(null);
  const passwordRef = useRef<SpringyInputHandle>(null);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setNameError('');
      setEmailError('');
      setPasswordError('');
      setEmailSentHint('');
    }
  }, [isOpen, initialMode]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSendEmailAction = (): boolean => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setEmailError('请先输入电子邮箱地址');
      setEmailSentHint('');
      return false;
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setEmailError('邮箱格式看起来不正确，请重新检查');
      setEmailSentHint('');
      return false;
    }
    setEmailError('');
    setEmailSentHint(
      mode === 'register'
        ? `邮箱格式已确认（${trimmedEmail}），请继续输入密码完成创建`
        : `邮箱格式已确认（${trimmedEmail}），请继续输入密码登录`
    );
    return true;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    let hasErr = false;

    if (mode === 'register' && !trimmedName) {
      setNameError('请输入工作区昵称');
      nameRef.current?.triggerError();
      hasErr = true;
    } else {
      setNameError('');
    }

    if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
      setEmailError(trimmedEmail ? '请输入有效的电子邮箱地址' : '请先输入电子邮箱地址');
      if (!hasErr) emailRef.current?.triggerError();
      hasErr = true;
    } else {
      setEmailError('');
    }

    if (password.length < 6) {
      setPasswordError('密码长度至少需要 6 位');
      if (!hasErr) passwordRef.current?.triggerError();
      hasErr = true;
    } else {
      setPasswordError('');
    }

    if (hasErr) return;

    const derivedName =
      trimmedName ||
      trimmedEmail
        .split('@')[0]
        .replace(/[._-]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase());

    const handleSlug =
      derivedName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '')
        .slice(0, 12) || 'lead';

    const account: UserAccount = {
      id: `usr-${Date.now()}`,
      name: derivedName,
      handle: `@${handleSlug}`,
      email: trimmedEmail,
      role: 'Workspace Owner',
      createdAt: new Date().toISOString(),
    };

    onAuthenticated(account);
    setPassword('');
    setNameError('');
    setEmailError('');
    setPasswordError('');
    setEmailSentHint('');
    onClose();
  };

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setNameError('');
    setEmailError('');
    setPasswordError('');
    setEmailSentHint('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-[420px] rounded-[28px] bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CouncilBrandIcon className="w-5 h-5 text-[var(--text-primary)] shrink-0" />
            <div>
              <h2
                id="auth-modal-title"
                className="text-sm font-semibold text-[var(--text-primary)]"
              >
                {mode === 'login'
                  ? t('登录 AI Council', 'Sign In to AI Council')
                  : t('创建工作区账户', 'Create Workspace Account')}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                {t('管理你的共享工作区身份与偏好设置', 'Manage your workspace profile & preferences')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭登录注册窗口"
            className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-panel)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Segmented Tabs */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 p-1 rounded-full bg-[var(--surface-panel)] border border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t('登录', 'Sign In')}
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t('注册', 'Register')}
            </button>
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-3.5">
          {/* Nickname (Register only): NO send arrow, NO send event */}
          {mode === 'register' && (
            <SpringyInput
              ref={nameRef}
              id="auth-name"
              label={t('工作区昵称', 'Workspace Name')}
              type="text"
              value={name}
              onChange={(val) => {
                setName(val);
                if (nameError) setNameError('');
              }}
              errorText={nameError}
              showSendButton={false}
            />
          )}

          {/* Email: HAS Springy send arrow & verification email morph event */}
          <div className="space-y-1">
            <SpringyInput
              ref={emailRef}
              id="auth-email"
              label={t('电子邮箱', 'Email Address')}
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(val) => {
                setEmail(val);
                if (emailError) setEmailError('');
                if (emailSentHint) setEmailSentHint('');
              }}
              errorText={emailError}
              showSendButton={true}
              sendAriaLabel={
                mode === 'register' ? '发送注册验证邮件' : '发送登录验证邮件'
              }
              successLabel="邮箱已确认"
              onSendClick={handleSendEmailAction}
            />
            {emailSentHint && !emailError && (
              <p className="px-4 text-[11px] text-emerald-600 dark:text-[#3ce085]">
                {emailSentHint}
              </p>
            )}
          </div>

          {/* Password: NO send arrow, NO send event (eye toggle only) */}
          <SpringyInput
            ref={passwordRef}
            id="auth-password"
            label={t('密码（至少 6 位）', 'Password (min 6 chars)')}
            type={showPassword ? 'text' : 'password'}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(val) => {
              setPassword(val);
              if (passwordError) setPasswordError('');
            }}
            errorText={passwordError}
            showSendButton={false}
            rightSlot={
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            }
          />

          <div className="pt-1 flex items-center gap-2 text-[11px] text-[var(--text-muted)] px-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F] shrink-0" />
            <span>{t('桌面端本地账户：资料安全保存在本地工作区存储中', 'Desktop local account: stored securely in local workspace storage')}</span>
          </div>

          <button
            type="submit"
            className="press-scale w-full h-[50px] px-4 rounded-full text-sm font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] cursor-pointer"
          >
            {mode === 'login'
              ? t('登录并进入工作区', 'Sign In & Enter Workspace')
              : t('创建账户并登录', 'Create Account & Sign In')}
          </button>
        </form>
      </div>
    </div>
  );
};
