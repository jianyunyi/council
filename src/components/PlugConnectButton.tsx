import React, { useEffect, useRef } from 'react';
import { isAppReducedMotion } from '../utils/motion';
import { useI18n } from '../utils/i18n';

interface SpringState {
  x: number;
  v: number;
  t: number;
  k: number;
  c: number;
}

const PRESETS: Record<'follow' | 'settle' | 'soft' | 'pop' | 'trail', [number, number]> = {
  follow: [900, 50],
  settle: [280, 22],
  soft: [260, 24],
  pop: [520, 16],
  trail: [190, 19],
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

const FLASH_ANGLES = [0, 32, -32, 148, 180, 212];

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

/**
 * Tactile spring-physics plug-and-socket toggle modeled on "Plug to connect".
 * Supports both click (with elastic wind-up) and direct horizontal pointer drag.
 */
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
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wireLRef = useRef<SVGPathElement>(null);
  const wireRRef = useRef<SVGPathElement>(null);
  const jackRef = useRef<SVGGElement>(null);
  const socketRef = useRef<SVGGElement>(null);
  const pinsRef = useRef<SVGRectElement>(null);
  const notchesRef = useRef<SVGPathElement>(null);
  const flashRef = useRef<SVGGElement>(null);
  const ledRef = useRef<SVGCircleElement>(null);
  const offRef = useRef<HTMLSpanElement>(null);
  const onRef = useRef<HTMLSpanElement>(null);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const stateRef = useRef<{
    pull: SpringState;
    force: SpringState;
    slack: SpringState;
    arm: SpringState;
    label: SpringState;
    press: SpringState;
    latched: boolean;
    goal: boolean;
    burst: number;
    wind: number;
    held: boolean;
    drag: { p: number; x: number; t: number; went: boolean } | null;
    reduced: boolean;
    setGoal: (value: boolean, notify?: boolean) => void;
    wake: (() => void) | null;
  } | null>(null);

  if (!stateRef.current) {
    const reduced = isAppReducedMotion();
    const initial = connected ? 1 : 0;
    const obj = {
      pull: makeSpring(initial, 'settle', reduced),
      force: makeSpring(0, 'pop', reduced),
      slack: makeSpring(0, 'trail', reduced),
      arm: makeSpring(initial, 'soft', reduced),
      label: makeSpring(initial, 'settle', reduced),
      press: makeSpring(1, 'settle', reduced),
      latched: connected,
      goal: connected,
      burst: 1,
      wind: 0,
      held: false,
      drag: null as { p: number; x: number; t: number; went: boolean } | null,
      reduced,
      wake: null as (() => void) | null,
      setGoal: (value: boolean, notify = false) => {
        obj.reduced = isAppReducedMotion();
        obj.goal = value;
        obj.wind = !obj.reduced && value && obj.pull.x < 0.26 ? 0.135 : 0;
        tuneSpring(obj.pull, 'settle', obj.reduced);
        obj.pull.t = obj.wind ? -0.19 : Number(value);
        if (!value) {
          if (obj.latched) {
            obj.latched = false;
            obj.label.t = 0;
            if (!obj.reduced) {
              obj.force.v = -46;
              obj.slack.v = 118;
              obj.press.v = 0.7;
            }
          }
        }
        obj.wake?.();
        if (notify) onChangeRef.current(value);
      },
    };
    stateRef.current = obj;
  }

  // Keep imperative spring state synced when parent updates `connected` externally
  useEffect(() => {
    const st = stateRef.current;
    if (!st || st.held) return;
    if (connected !== st.goal) {
      st.setGoal(connected, false);
    }
  }, [connected]);

  useEffect(() => {
    const st = stateRef.current;
    if (!st) return;

    let rafId = 0;
    let last = performance.now();

    const latch = (value: boolean, notify = true) => {
      if (st.latched === value) return;
      st.latched = value;
      st.label.t = Number(value);
      buttonRef.current?.setAttribute('aria-pressed', String(value));
      if (!st.reduced) {
        st.force.v = value ? 99 : -46;
        st.slack.v = value ? -84 : 118;
        st.press.v = value ? 1.05 : 0.7;
        if (value) st.burst = 0;
      }
      if (ledRef.current) {
        ledRef.current.style.fill = value ? '#00C29F' : 'var(--plug-muted-2)';
      }
      if (notify && value !== connected) {
        // Defer safely via microtask so state updates stay clean
        queueMicrotask(() => {
          if (stateRef.current?.goal !== value) {
            stateRef.current!.goal = value;
          }
          onChangeRef.current(value);
        });
      }
    };

    const renderFrame = () => {
      const p = clamp(st.pull.x, -0.23, 1.18);
      const q = unit(p);
      const a = st.arm.x;
      const xr = 82 - 21 * q + st.force.x + 3 * (p - q);
      const yr = 32 + st.slack.x * 0.18;
      const xl = xr - 43 * (1 - Math.min(1, p));
      const yl = yr + 3 * (1 - q) + st.slack.x * 0.52;
      const tilt = (q - 1) * 9 + st.slack.x * 0.65;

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
        `M-6 32 C7 ${32 + st.slack.x} ${xl - 41} ${yl + 12 * (1 - a) + st.slack.x} ${xl - 26} ${yl - tilt * 0.44}`
      );
      wireRRef.current?.setAttribute(
        'd',
        `M${xr + 25} ${yr + 2.4 * (1 - a)} Q${xr + 34} ${yr + 6 * (1 - a) + st.slack.x} 115 32`
      );

      const t = unit(st.burst / 0.42);
      if (flashRef.current) {
        flashRef.current.style.opacity = String(1 - smooth((t - 0.25) / 0.75));
        flashRef.current.setAttribute(
          'transform',
          `translate(${xr} ${yr}) scale(${0.67 + 0.76 * (1 - Math.pow(1 - t, 3))})`
        );
      }

      if (offRef.current) {
        offRef.current.style.transform = `translateY(${-105 * st.label.x}%)`;
      }
      if (onRef.current) {
        onRef.current.style.transform = `translateY(${105 * (1 - st.label.x)}%)`;
      }
      if (buttonRef.current) {
        buttonRef.current.style.transform = `scale(${st.press.x})`;
      }
      if (ledRef.current) {
        ledRef.current.style.fill = st.latched ? '#00C29F' : 'var(--plug-muted-2)';
      }
    };

    const isSettled = (s: SpringState) =>
      Math.abs(s.x - s.t) < 0.002 && Math.abs(s.v) < 0.002;

    const tick = (now: number) => {
      st.reduced = isAppReducedMotion();
      const dt = Math.min((now - last) / 1000, 1 / 30);
      last = now;

      const sub = 4;
      const subDt = dt / sub;
      for (let k = 0; k < sub; k++) {
        if (st.wind > 0) {
          st.wind -= subDt;
          if (st.wind <= 0) st.pull.t = 1;
        }
        if (st.pull.x > 0.956 && (st.held || st.goal)) {
          latch(true, false);
        }
        if (!st.held && !st.goal && st.pull.x < 0.69) {
          latch(false, false);
        }
        st.burst += subDt;
        st.arm.t = unit(st.pull.x);
        stepSpring(st.pull, subDt);
        stepSpring(st.force, subDt);
        stepSpring(st.slack, subDt);
        stepSpring(st.arm, subDt);
        stepSpring(st.label, subDt);
        stepSpring(st.press, subDt);
      }

      renderFrame();

      const active =
        st.held ||
        st.wind > 0 ||
        st.burst < 0.5 ||
        !isSettled(st.pull) ||
        !isSettled(st.force) ||
        !isSettled(st.slack) ||
        !isSettled(st.arm) ||
        !isSettled(st.label) ||
        !isSettled(st.press);

      if (active) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const wake = () => {
      if (!rafId) {
        last = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };
    st.wake = wake;

    renderFrame();
    wake();
    return () => {
      st.wake = null;
      cancelAnimationFrame(rafId);
    };
  }, [connected]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = stateRef.current;
    if (disabled || !st || e.button !== 0 || st.held) return;
    st.held = true;
    st.wind = 0;
    st.press.t = 0.96;
    st.drag = { p: e.pointerId, x: e.clientX, t: st.pull.x, went: false };
    e.currentTarget.setPointerCapture(e.pointerId);
    tuneSpring(st.pull, 'follow', st.reduced);
    st.pull.t = st.pull.x;
    st.wake?.();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = stateRef.current;
    if (!st || !st.held || !st.drag || st.drag.p !== e.pointerId) return;
    const dx = e.clientX - st.drag.x;
    if (!st.drag.went && Math.abs(dx) < 4) return;
    st.drag.went = true;
    const p = st.drag.t + dx / 51;
    st.pull.t = unit(p) + 0.19 * Math.tanh((p - unit(p)) * 1.9);
    st.press.t = 1;
    if (st.pull.t < 0.58 && st.latched) {
      st.latched = false;
      st.label.t = 0;
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = stateRef.current;
    if (!st || !st.held || !st.drag || st.drag.p !== e.pointerId) return;
    const wasDrag = st.drag.went;
    st.held = false;
    st.press.t = 1;
    const nextGoal =
      e.type === 'pointercancel' ? st.goal : wasDrag ? st.pull.t > 0.48 : !st.goal;
    st.drag = null;
    st.setGoal(nextGoal, true);
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    // Keyboard activation (Enter/Space) fires click with detail === 0
    if (disabled || e.detail !== 0 || !stateRef.current) return;
    stateRef.current.setGoal(!stateRef.current.goal, true);
  };

  return (
    <button
      ref={buttonRef}
      type="button"
      disabled={disabled}
      aria-pressed={connected}
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onClick={handleClick}
      className={`plug-connect-btn relative inline-flex items-center overflow-hidden rounded-full select-none touch-pan-y cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface-card)] ${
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
          <circle ref={ledRef} cx="13" r="2.6" style={{ transition: 'fill 150ms ease' }} />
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
        <g ref={flashRef} className="plug-flash">
          {FLASH_ANGLES.map((angle) => (
            <path
              key={angle}
              d="M0 0V-6"
              transform={`rotate(${angle}) translate(0 -17)`}
            />
          ))}
        </g>
      </svg>

      <span className="relative block overflow-hidden flex-1 h-5 leading-5 text-left whitespace-nowrap">
        <span
          ref={offRef}
          className="absolute inset-x-0 top-0 text-[var(--plug-text)]"
          style={{ transform: connected ? 'translateY(-105%)' : 'translateY(0%)' }}
        >
          {resolvedOffLabel}
        </span>
        <span
          ref={onRef}
          className="absolute inset-x-0 top-0 text-teal-700 dark:text-[#00C29F]"
          style={{ transform: connected ? 'translateY(0%)' : 'translateY(105%)' }}
        >
          {resolvedOnLabel}
        </span>
      </span>
    </button>
  );
};
