import React, { useEffect, useState } from 'react';
import { Minus, Square, Copy, X } from 'lucide-react';
import { LdLetterJump } from './LdLetterJump';

interface TauriInternalsWindow {
  __TAURI_INTERNALS__?: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && Boolean((window as unknown as TauriInternalsWindow).__TAURI_INTERNALS__?.invoke);
}

async function tauriInvoke<T = unknown>(cmd: string): Promise<T | undefined> {
  const internals = (window as unknown as TauriInternalsWindow).__TAURI_INTERNALS__;
  if (!internals?.invoke) return undefined;
  return internals.invoke<T>(cmd);
}

export const BrandMark: React.FC<{ size?: number; className?: string }> = ({ size = 20, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    aria-hidden="true"
    className={`shrink-0 ${className}`}
  >
    <rect x="0" y="0" width="32" height="32" rx="9" fill="var(--inverse)" />
    <path
      d="M 21.6 11.5 A 6.5 6.5 0 1 0 21.6 20.5"
      fill="none"
      stroke="var(--on-inverse)"
      strokeWidth="3.8"
      strokeLinecap="round"
    />
  </svg>
);

interface DesktopTitleBarProps {
  subtitle?: string;
}

export const DesktopTitleBar: React.FC<DesktopTitleBarProps> = ({ subtitle }) => {
  const [desktop] = useState(() => isTauriDesktop());
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!desktop) return;
    let cancelled = false;
    const syncMax = async () => {
      try {
        const res = await tauriInvoke<boolean>('window_is_maximized');
        if (!cancelled && typeof res === 'boolean') setMaximized(res);
      } catch {
        // ignore outside Tauri main window
      }
    };
    syncMax();
    window.addEventListener('resize', syncMax);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', syncMax);
    };
  }, [desktop]);

  const handleToggleMaximize = async () => {
    if (!desktop) return;
    try {
      const next = await tauriInvoke<boolean>('window_toggle_maximize');
      if (typeof next === 'boolean') setMaximized(next);
    } catch {
      // ignore
    }
  };

  return (
    <header
      className="min-h-[48px] shrink-0 flex items-center justify-between bg-[var(--stage)] text-[var(--text)] border-b border-[var(--line)] select-none z-50 overflow-visible"
      aria-label="应用标题栏"
    >
      <div
        {...(desktop ? { 'data-tauri-drag-region': true } : {})}
        onDoubleClick={desktop ? handleToggleMaximize : undefined}
        className="flex-1 min-h-[48px] flex items-center gap-2.5 pl-3.5 pr-3 min-w-0 cursor-default overflow-visible"
      >
        <BrandMark size={22} className="pointer-events-none shrink-0" />
        <LdLetterJump text="Council Social" size={12} speed={1} mainColor="#ffd60a" secondaryColor="#ff2d55" compact className="pointer-events-none" />
        {subtitle && (
          <span className="text-[11px] text-[var(--muted)] pointer-events-none truncate hidden md:inline">
            · {subtitle}
          </span>
        )}
      </div>

      {desktop && (
        <div className="flex items-center h-[48px] shrink-0">
          <button
            type="button"
            title="最小化"
            aria-label="最小化"
            onClick={() => void tauriInvoke('window_minimize')}
            className="w-[44px] h-full grid place-items-center text-[var(--muted)] hover:bg-[var(--fill-2)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            <Minus size={14} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            title={maximized ? '向下还原' : '最大化'}
            aria-label={maximized ? '还原' : '最大化'}
            onClick={handleToggleMaximize}
            className="w-[44px] h-full grid place-items-center text-[var(--muted)] hover:bg-[var(--fill-2)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            {maximized ? <Copy size={12} strokeWidth={1.9} /> : <Square size={12} strokeWidth={1.9} />}
          </button>
          <button
            type="button"
            title="关闭"
            aria-label="关闭"
            onClick={() => void tauriInvoke('window_close')}
            className="w-[44px] h-full grid place-items-center text-[var(--muted)] hover:bg-[#e81123] hover:text-white transition-colors cursor-pointer"
          >
            <X size={14} strokeWidth={1.9} />
          </button>
        </div>
      )}
    </header>
  );
};
