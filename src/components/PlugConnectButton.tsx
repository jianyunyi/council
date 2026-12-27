import React, { useLayoutEffect, useRef } from 'react';
import { isAppReducedMotion } from '../utils/motion';
import { useI18n } from '../utils/i18n';

interface SpringState {
  x: number;
  v: number;
  t: number;
  k: number;
  c: number;
}

const PRESETS: Record<'follow' | 'settle' | 'soft', [number, number]> = {
  follow: [900, 50],
  settle: [280, 22],
  soft: [260, 24],
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const unit = (n: number) => clamp(n, 0, 1);
const smooth = (t: number) => {
  const u = unit(t);
  return u * u * (3 - 2 * u);
};

const makeSpring = (x: number, preset: keyof typeof PRESETS, reduced: boolean): SpringState => {
  const [k, c] = PRESETS[preset];
  return { x, v: 0, t: x, k, c: reduced ? 2 * Math.sqrt(k) : c };
};

const tuneSpring = (s: SpringState, preset: keyof typeof PRESETS, reduced: boolean) => {
  const [k, c] = PRESETS[preset];
  s.k = k;
  s.c = reduced ? 2 * Math.sqrt(k) : c;
};

const stepSpring = (s: SpringState, dt: number) => {
  const a = -s.k * (s.x - s.t) - s.c * s.v;
  s.v += a * dt;
  s.x += s.v * dt;
};

export interface PlugConnectButtonProps {
  connected: boolean;
  onChange: (connected: boolean) => void;
  offLabel?: string;
  onLabel?: string;
  ariaLabel?: string;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
}

/** Only the plug follows a drag. The saved connection drives the label and LED. */
export const PlugConnectButton: React.FC<PlugConnectButtonProps> = ({
  connected,
  onChange,
  offLabel,
  onLabel,
  ariaLabel = 'Connect AI provider',
  disabled = false,
  compact = false,
  className = '',
}) => {
  const { t } = useI18n();
  const resolvedOffLabel = offLabel ?? t('连接', 'Connect');
  const resolvedOnLabel = onLabel ?? t('已连接', 'Connected');
  const wireLRef = useRef<SVGPathElement>(null);
  const wireRRef = useRef<SVGPathElement>(null);
  const jackRef = useRef<SVGGElement>(null);
  const socketRef = useRef<SVGGElement>(null);
  const pinsRef = useRef<SVGRectElement>(null);
  const notchesRef = useRef<SVGPathElement>(null);
  const drag = useRef<{ pointerId: number; x: number; start: number; moved: boolean } | null>(null);
  const pull = useRef(makeSpring(Number(connected), 'settle', isAppReducedMotion())).current;
  const arm = useRef(makeSpring(Number(connected), 'soft', isAppReducedMotion())).current;
  const wake = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    let rafId = 0;
    let last = performance.now();
    const renderFrame = () => {
      const p = clamp(pull.x, -0.23, 1.18);
      const q = unit(p);
      const a = arm.x;
      const xr = 82 - 21 * q + 3 * (p - q);
      const yr = 32;
      const xl = xr - 43 * (1 - Math.min(1, p));
      const yl = yr + 3 * (1 - q);
      const tilt = (q - 1) * 9;

      jackRef.current?.setAttribute(
        'transform',
        `translate(${xl} ${yl}) rotate(${tilt})`
      );
      socketRef.current?.setAttribute(
        'transform',
        `translate(${xr} ${yr}) rotate(${(1 - a) * 6} 0 0)`
      );

      const pin = unit(((1 - q) * 43) / 13);
      pinsRef.current?.setAttribute('width', String(3 + 13 * pin));
      if (notchesRef.current) {
        notchesRef.current.style.opacity = String(smooth((pin - 0.56) * 5));
      }

      wireLRef.current?.setAttribute(
        'd',
        `M-6 32 C7 32 ${xl - 41} ${yl + 12 * (1 - a)} ${xl - 26} ${yl - tilt * 0.44}`
      );
      wireRRef.current?.setAttribute(
        'd',
        `M${xr + 25} ${yr + 2.4 * (1 - a)} Q${xr + 34} ${yr + 6 * (1 - a)} 115 32`
      );
    };

    const isSettled = (s: SpringState) =>
      Math.abs(s.x - s.t) < 0.002 && Math.abs(s.v) < 0.002;

    const tick = (now: number) => {
      const dt = Math.max(0, Math.min((now - last) / 1000, 1 / 30));
      last = now;
      for (let k = 0; k < 4; k++) {
        arm.t = unit(pull.x);
        stepSpring(pull, dt / 4);
        stepSpring(arm, dt / 4);
      }
      renderFrame();
      rafId = isSettled(pull) && isSettled(arm) ? 0 : requestAnimationFrame(tick);
    };

    wake.current = () => {
      if (isAppReducedMotion()) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        arm.x = arm.t = pull.x = pull.t;
        arm.v = pull.v = 0;
        renderFrame();
      } else if (!rafId) {
        last = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };
    renderFrame();
    return () => cancelAnimationFrame(rafId);
  }, [arm, pull]);

  useLayoutEffect(() => {
    drag.current = null;
    tuneSpring(pull, 'settle', isAppReducedMotion());
    pull.t = Number(connected);
    wake.current();
  }, [connected, disabled, pull]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || e.button !== 0 || drag.current) return;
    drag.current = { pointerId: e.pointerId, x: e.clientX, start: pull.x, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
    tuneSpring(pull, 'follow', isAppReducedMotion());
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== e.pointerId) return;
    const dx = e.clientX - current.x;
    if (!current.moved && Math.abs(dx) < 4) return;
    current.moved = true;
    pull.t = unit(current.start + dx / 51);
    wake.current();
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== e.pointerId) return;
    drag.current = null;
    const next = current.moved ? pull.t > 0.48 : !connected;
    tuneSpring(pull, 'settle', isAppReducedMotion());
    pull.t = Number(connected);
    wake.current();
    if (!disabled && e.type === 'pointerup' && next !== connected) onChange(next);
  };

  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={connected}
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={handlePointerEnd}
      onClick={(event) => {
        if (!disabled && event.detail === 0) onChange(!connected);
      }}
      className={`plug-connect-btn relative inline-flex items-center overflow-hidden rounded-full select-none touch-pan-y cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface-card)] ${
        compact ? 'h-10 w-[166px] gap-1.5 pr-2.5 text-xs' : 'h-12 w-[196px] gap-2 pr-3 text-[13px]'
      } font-semibold tracking-tight ${className}`}
    >
      <svg
        viewBox="0 0 120 64"
        aria-hidden="true"
        className={`${compact ? 'w-[92px] h-10' : 'w-[106px] h-12'} overflow-visible shrink-0 cursor-grab active:cursor-grabbing`}
      >
        <path ref={wireLRef} className="plug-wire" />
        <path ref={wireRRef} className="plug-wire" />
        <g ref={socketRef}>
          <rect className="plug-boot" x="22" y="-5" width="8" height="10" rx="3" />
          <path
            className="plug-housing"
            d="M1-12h12q11 0 11 11v2q0 11-11 11H1q-2 0-2-2v-20q0-2 2-2"
          />
          <rect className="plug-band" x="2" y="-12" width="3" height="24" rx="1" />
          <circle fill={connected ? '#00C29F' : 'var(--plug-muted-2)'} cx="13" r="2.6" style={{ transition: 'fill 150ms ease' }} />
        </g>
        <g ref={jackRef}>
          <rect
            ref={pinsRef}
            className="plug-pins"
            x="-3"
            y="-7"
            width="16"
            height="14"
            rx="2.8"
          />
          <path ref={notchesRef} className="plug-notches" d="M5-3h3m-3 6h3" />
          <rect className="plug-boot" x="-30" y="-5" width="8" height="10" rx="3" />
          <path
            className="plug-housing"
            d="M-2-12h-11q-11 0-11 11v2q0 11 11 11h11q2 0 2-2v-20q0-2-2-2"
          />
          <rect className="plug-band" x="-6" y="-12" width="3" height="24" rx="1" />
        </g>
      </svg>
      <span className={connected ? 'flex-1 truncate text-left text-teal-700 dark:text-[#00C29F]' : 'flex-1 truncate text-left'}>
        {connected ? resolvedOnLabel : resolvedOffLabel}
      </span>
    </button>
  );
};
