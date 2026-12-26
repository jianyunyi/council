import React, { useEffect, useId, useRef, useState } from 'react';
import { isAppReducedMotion } from '../utils/motion';
import { useI18n } from '../utils/i18n';

export type GooQuickActionId = 'camera' | 'photo' | 'code' | 'voice';

interface GooQuickMenuProps {
  onSelectAction: (action: GooQuickActionId) => void;
}

interface SpringState {
  x: number;
  v: number;
  t: number;
  k: number;
  c: number;
}

const makeS = (x: number, k = 400, c = 30): SpringState => ({
  x,
  v: 0,
  t: x,
  k,
  c,
});

const tuneS = (s: SpringState, k: number, c: number, reduce: boolean) => {
  s.k = k;
  s.c = reduce ? 2 * Math.sqrt(k) : c;
};

const stepS = (s: SpringState, dt: number) => {
  const a = -s.k * (s.x - s.t) - s.c * s.v;
  s.v += a * dt;
  s.x += s.v * dt;
};

const isSettled = (s: SpringState) =>
  Math.abs(s.x - s.t) < 0.02 && Math.abs(s.v) < 0.02;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

const ACTIONS: {
  id: GooQuickActionId;
  name: string;
  nameEn: string;
  toast: string;
  toastEn: string;
  path: string;
}[] = [
  {
    id: 'camera',
    name: '屏幕上下文',
    nameEn: 'Screen Context',
    toast: '已附加窗口上下文',
    toastEn: 'Window context attached',
    path: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.5" r="3.5"/>',
  },
  {
    id: 'photo',
    name: '参考图片',
    nameEn: 'Reference Image',
    toast: '已插入参考图',
    toastEn: 'Image reference added',
    path: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m20 15-4.5-4.5L6 19"/>',
  },
  {
    id: 'code',
    name: '代码上下文',
    nameEn: 'Code Context',
    toast: '已挂载沙盒代码',
    toastEn: 'Sandbox code mounted',
    path: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  },
  {
    id: 'voice',
    name: '语音转写',
    nameEn: 'Voice Input',
    toast: '语音输入就绪',
    toastEn: 'Voice input ready',
    path: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>',
  },
];

// Fan bubbles upward in a clean arc above the composer toolbar
const RADIUS = 82;
const BUBBLE_SIZE = 38;
const MAIN_SIZE = 34;
const STAGE_W = 260;
const STAGE_H = 156;
const OX = 130;
const OY = 134;

const HOME_POS = [-142, -108, -72, -38].map((deg) => {
  const rad = (deg * Math.PI) / 180;
  return { x: Math.cos(rad) * RADIUS, y: Math.sin(rad) * RADIUS };
});

export const GooQuickMenu: React.FC<GooQuickMenuProps> = ({ onSelectAction }) => {
  const { locale, t } = useI18n();
  const rawFilterId = useId().replace(/:/g, '');
  const filterId = `goo-menu-${rawFilterId}`;

  const [isOpen, setIsOpen] = useState(false);
  const [toastingIdx, setToastingIdx] = useState<number | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const mainBlobRef = useRef<HTMLDivElement | null>(null);
  const mainBtnRef = useRef<HTMLButtonElement | null>(null);
  const plusRef = useRef<HTMLSpanElement | null>(null);
  const toastRef = useRef<HTMLSpanElement | null>(null);
  const bubbleBlobRefs = useRef<(HTMLDivElement | null)[]>([]);
  const bubbleBtnRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const simRef = useRef<{
    open: boolean;
    toasting: boolean;
    clock: number;
    rafId: number | null;
    lastTime: number;
    timers: number[];
    main: { sc: SpringState; w: SpringState; rot: SpringState };
    bubs: {
      x: SpringState;
      y: SpringState;
      s: SpringState;
      pending: { t: number; pos: { x: number; y: number }; k: number; c: number } | null;
      drag: { id: number; x0: number; y0: number; live: boolean } | null;
    }[];
    ensureLoop: () => void;
    setOpenState: (next: boolean) => void;
    triggerToast: (idx: number) => void;
    endToast: () => void;
  } | null>(null);

  useEffect(() => {
    const reduce = isAppReducedMotion();
    const timers: number[] = [];

    const main = {
      sc: makeS(1, 520, reduce ? 45 : 16),
      w: makeS(MAIN_SIZE, 300, reduce ? 34 : 20),
      rot: makeS(0, 320, reduce ? 35 : 20),
    };

    const bubs = ACTIONS.map(() => ({
      x: makeS(0),
      y: makeS(0),
      s: makeS(0.5, 420, reduce ? 40 : 22),
      pending: null as { t: number; pos: { x: number; y: number }; k: number; c: number } | null,
      drag: null as { id: number; x0: number; y0: number; live: boolean } | null,
    }));

    let toastTimerId: number | null = null;

    const applyRender = () => {
      const w = main.w.x;
      const sc = main.sc.x;
      // Anchor left edge cleanly at OX - MAIN_SIZE/2 when expanding into a toast pill
      const leftShift = (w - MAIN_SIZE) / 2;
      const mt = `translate(${(OX - w / 2 + leftShift).toFixed(2)}px, ${(
        OY -
        MAIN_SIZE / 2
      ).toFixed(2)}px) scale(${sc.toFixed(4)})`;

      if (mainBlobRef.current) {
        mainBlobRef.current.style.width = `${w.toFixed(2)}px`;
        mainBlobRef.current.style.transform = mt;
      }
      if (mainBtnRef.current) {
        mainBtnRef.current.style.width = `${w.toFixed(2)}px`;
        mainBtnRef.current.style.transform = mt;
      }
      if (plusRef.current) {
        plusRef.current.style.transform = `rotate(${main.rot.x.toFixed(2)}deg)`;
      }

      bubs.forEach((b, i) => {
        const x = OX + b.x.x - BUBBLE_SIZE / 2;
        const y = OY + b.y.x - BUBBLE_SIZE / 2;
        const bsc = b.s.x;
        const sp = Math.hypot(b.x.v, b.y.v);
        const st = 1 + Math.min(sp / 2400, 0.3);
        const ang = Math.atan2(b.y.v, b.x.v);
        const dist = Math.hypot(b.x.x, b.y.x);
        const op = clamp01((dist - 14) / 32);

        const blob = bubbleBlobRefs.current[i];
        const btn = bubbleBtnRefs.current[i];
        if (blob) {
          blob.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(
            2
          )}px) rotate(${ang.toFixed(3)}rad) scale(${(bsc * st).toFixed(4)}, ${(
            bsc / st
          ).toFixed(4)})`;
          blob.style.opacity = dist < 2 && !state.open ? '0' : '1';
        }
        if (btn) {
          btn.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(
            2
          )}px) scale(${bsc.toFixed(4)})`;
          btn.style.opacity = op.toFixed(3);
          btn.style.pointerEvents = state.open ? 'auto' : 'none';
        }
      });
    };

    const state = {
      open: false,
      toasting: false,
      clock: 0,
      rafId: null as number | null,
      lastTime: performance.now(),
      timers,
      main,
      bubs,
      ensureLoop: () => {
        if (state.rafId !== null) return;
        state.lastTime = performance.now();

        const tick = (now: number) => {
          const dt = Math.min((now - state.lastTime) / 1000, 1 / 30);
          state.lastTime = now;
          state.clock += dt;

          const sub = 4;
          for (let s = 0; s < sub; s++) {
            const subDt = dt / sub;
            state.bubs.forEach((b) => {
              if (b.pending && (b.pending.t -= subDt) <= 0) {
                const p = b.pending;
                b.pending = null;
                tuneS(b.x, p.k, p.c, reduce);
                tuneS(b.y, p.k, p.c, reduce);
                b.x.t = p.pos.x;
                b.y.t = p.pos.y;
              }
              stepS(b.x, subDt);
              stepS(b.y, subDt);
              stepS(b.s, subDt);
            });
            stepS(state.main.sc, subDt);
            stepS(state.main.w, subDt);
            stepS(state.main.rot, subDt);
          }

          applyRender();

          const anyPending = state.bubs.some((b) => b.pending !== null || b.drag !== null);
          const allIdle =
            !anyPending &&
            isSettled(state.main.sc) &&
            isSettled(state.main.w) &&
            isSettled(state.main.rot) &&
            state.bubs.every(
              (b) => isSettled(b.x) && isSettled(b.y) && isSettled(b.s)
            );

          if (allIdle) {
            state.rafId = null;
          } else {
            state.rafId = requestAnimationFrame(tick);
          }
        };

        state.rafId = requestAnimationFrame(tick);
      },
      setOpenState: (v: boolean) => {
        if (v === state.open) return;
        state.open = v;
        setIsOpen(v);
        state.main.rot.t = v ? 135 : 0;
        state.main.sc.v -= v ? 2.8 : 1.5;

        state.bubs.forEach((b, i) => {
          if (v) {
            b.pending = {
              t: reduce ? 0 : i * 0.045,
              pos: HOME_POS[i],
              k: 230,
              c: 15,
            };
            b.s.t = 1;
            tuneS(b.s, 300, 14, reduce);
          } else {
            b.pending = {
              t: reduce ? 0 : (state.bubs.length - 1 - i) * 0.03,
              pos: { x: 0, y: 0 },
              k: 520,
              c: 34,
            };
            b.s.t = 0.5;
            tuneS(b.s, 420, 30, reduce);
          }
        });
        state.ensureLoop();
      },
      endToast: () => {
        toastTimerId = null;
        state.toasting = false;
        setToastingIdx(null);
        tuneS(state.main.w, 320, 22, reduce);
        state.main.w.t = MAIN_SIZE;
        state.main.sc.v -= 1.4;
        state.ensureLoop();
      },
      triggerToast: (idx: number) => {
        state.toasting = true;
        setToastingIdx(idx);
        onSelectAction(ACTIONS[idx].id);

        window.requestAnimationFrame(() => {
          const tw = toastRef.current ? toastRef.current.scrollWidth : 100;
          tuneS(state.main.w, 260, 17, reduce);
          state.main.w.t = Math.max(124, tw + 26);
          state.main.sc.v -= 1.8;
          state.ensureLoop();
        });

        if (toastTimerId !== null) window.clearTimeout(toastTimerId);
        toastTimerId = window.setTimeout(() => {
          state.endToast();
        }, 2100);
        timers.push(toastTimerId);
      },
    };

    simRef.current = state;
    applyRender();

    const onOutside = (e: MouseEvent) => {
      if (state.open && rootRef.current && !rootRef.current.contains(e.target as Node)) {
        state.setOpenState(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && state.open) {
        state.setOpenState(false);
      }
    };

    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);

    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
      timers.forEach((id) => window.clearTimeout(id));
      if (state.rafId !== null) cancelAnimationFrame(state.rafId);
      simRef.current = null;
    };
  }, [onSelectAction]);

  const band = (r: number, d = 54) => d * (1 - 1 / ((r * 0.55) / d + 1));

  return (
    <div
      ref={rootRef}
      className="relative shrink-0"
      style={{ width: `${MAIN_SIZE}px`, height: `${MAIN_SIZE}px` }}
    >
      {/* Hidden SVG Goo Filter */}
      <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden="true">
        <defs>
          <filter id={filterId} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="7.5" result="b" />
            <feColorMatrix
              in="b"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10"
              result="g"
            />
            <feComposite in="SourceGraphic" in2="g" operator="atop" />
          </filter>
        </defs>
      </svg>

      {/* Positioned overlay canvas centered on the + anchor */}
      <div
        className="absolute pointer-events-none"
        style={{
          width: `${STAGE_W}px`,
          height: `${STAGE_H}px`,
          left: `${-(OX - MAIN_SIZE / 2)}px`,
          top: `${-(OY - MAIN_SIZE / 2)}px`,
          zIndex: 40,
        }}
      >
        {/* Liquid Goo Layer */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ filter: `url(#${filterId})` }}
        >
          {ACTIONS.map((act, i) => (
            <div
              key={act.id}
              ref={(el) => {
                bubbleBlobRefs.current[i] = el;
              }}
              className="absolute left-0 top-0 rounded-full bg-zinc-200 dark:bg-[#2c2c30] will-change-transform"
              style={{ width: `${BUBBLE_SIZE}px`, height: `${BUBBLE_SIZE}px` }}
            />
          ))}
          <div
            ref={mainBlobRef}
            className="absolute left-0 top-0 rounded-full bg-zinc-200 dark:bg-[#2c2c30] will-change-transform"
            style={{ height: `${MAIN_SIZE}px` }}
          />
        </div>

        {/* Interactive UI Layer */}
        <div className="absolute inset-0 pointer-events-none">
          {ACTIONS.map((act, i) => (
            <button
              key={act.id}
              ref={(el) => {
                bubbleBtnRefs.current[i] = el;
              }}
              type="button"
              tabIndex={isOpen ? 0 : -1}
              aria-label={t(act.name, act.nameEn)}
              onPointerEnter={() => {
                const sim = simRef.current;
                if (!sim || !sim.open) return;
                setHoveredIdx(i);
                const b = sim.bubs[i];
                b.s.t = 1.14;
                tuneS(b.s, 500, 18, isAppReducedMotion());
                sim.ensureLoop();
              }}
              onPointerLeave={() => {
                setHoveredIdx((prev) => (prev === i ? null : prev));
                const sim = simRef.current;
                if (!sim) return;
                const b = sim.bubs[i];
                if (sim.open && !b.drag) {
                  b.s.t = 1;
                  sim.ensureLoop();
                }
              }}
              onPointerDown={(e) => {
                const sim = simRef.current;
                if (!sim || !sim.open) return;
                const b = sim.bubs[i];
                b.drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, live: false };
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // Ignore
                }
                b.s.t = 0.92;
                sim.ensureLoop();
              }}
              onPointerMove={(e) => {
                const sim = simRef.current;
                if (!sim) return;
                const b = sim.bubs[i];
                const d = b.drag;
                if (!d || d.id !== e.pointerId) return;
                const dx = e.clientX - d.x0;
                const dy = e.clientY - d.y0;
                const r = Math.hypot(dx, dy);
                if (!d.live && r > 4) {
                  d.live = true;
                  b.s.t = 1.08;
                  setHoveredIdx(null);
                }
                if (!d.live) return;
                const k = band(r) / (r || 1);
                b.pending = null;
                tuneS(b.x, 900, 50, isAppReducedMotion());
                tuneS(b.y, 900, 50, isAppReducedMotion());
                b.x.t = HOME_POS[i].x + dx * k;
                b.y.t = HOME_POS[i].y + dy * k;
                sim.ensureLoop();
              }}
              onPointerUp={(e) => {
                const sim = simRef.current;
                if (!sim) return;
                const b = sim.bubs[i];
                const d = b.drag;
                if (!d || d.id !== e.pointerId) return;
                b.drag = null;
                if (d.live) {
                  tuneS(b.x, 300, 12, isAppReducedMotion());
                  tuneS(b.y, 300, 12, isAppReducedMotion());
                  b.x.t = HOME_POS[i].x;
                  b.y.t = HOME_POS[i].y;
                  b.s.t = 1;
                  sim.ensureLoop();
                } else {
                  b.s.t = 1;
                  b.s.v += 4;
                  sim.ensureLoop();
                  const t1 = window.setTimeout(() => sim.setOpenState(false), 60);
                  const t2 = window.setTimeout(() => sim.triggerToast(i), 260);
                  sim.timers.push(t1, t2);
                }
              }}
              onPointerCancel={() => {
                const sim = simRef.current;
                if (!sim) return;
                const b = sim.bubs[i];
                b.drag = null;
                b.x.t = HOME_POS[i].x;
                b.y.t = HOME_POS[i].y;
                b.s.t = 1;
                sim.ensureLoop();
              }}
              onClick={(e) => e.stopPropagation()}
              className="absolute left-0 top-0 rounded-full grid place-items-center text-[var(--text-primary)] cursor-pointer outline-none touch-none border-0 bg-transparent"
              style={{ width: `${BUBBLE_SIZE}px`, height: `${BUBBLE_SIZE}px` }}
            >
              <span
                className="w-4 h-4 flex items-center justify-center"
                dangerouslySetInnerHTML={{
                  __html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4">${act.path}</svg>`,
                }}
              />
              <span
                className={`pointer-events-none absolute left-1/2 bottom-[calc(100%+7px)] px-2 py-0.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[10.5px] font-medium text-[var(--text-primary)] whitespace-nowrap shadow-md transition-all duration-150 ${
                  hoveredIdx === i && isOpen
                    ? 'opacity-100 -translate-x-1/2 translate-y-0 scale-100'
                    : 'opacity-0 -translate-x-1/2 translate-y-1 scale-90'
                }`}
              >
                {act.name && (locale === 'en-US' ? act.nameEn : act.name)}
              </span>
            </button>
          ))}

          {/* Main + Morph Pill Button */}
          <button
            ref={mainBtnRef}
            type="button"
            aria-label={t('快捷附加动作', 'Quick attach actions')}
            aria-expanded={isOpen}
            onClick={(e) => {
              e.stopPropagation();
              const sim = simRef.current;
              if (!sim) return;
              if (sim.toasting) {
                sim.endToast();
              }
              sim.setOpenState(!sim.open);
            }}
            className="absolute left-0 top-0 rounded-full grid place-items-center text-[var(--text-primary)] cursor-pointer pointer-events-auto outline-none overflow-hidden border border-[var(--border-hairline)] bg-transparent"
            style={{ height: `${MAIN_SIZE}px` }}
          >
            <span
              ref={plusRef}
              className={`absolute inset-0 grid place-items-center transition-opacity duration-150 ${
                toastingIdx !== null ? 'opacity-0' : 'opacity-100'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                className="w-4 h-4"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
            </span>

            <span
              ref={toastRef}
              className={`inline-flex items-center gap-1.5 px-3 whitespace-nowrap text-[11.5px] font-medium text-teal-700 dark:text-[#00C29F] transition-all duration-200 ${
                toastingIdx !== null
                  ? 'opacity-100 translate-y-0'
                  : 'opacity-0 translate-y-1.5 pointer-events-none'
              }`}
            >
              {toastingIdx !== null && (
                <>
                  <span
                    className="w-3.5 h-3.5 shrink-0"
                    dangerouslySetInnerHTML={{
                      __html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5">${ACTIONS[toastingIdx].path}</svg>`,
                    }}
                  />
                  <span>
                    {locale === 'en-US'
                      ? ACTIONS[toastingIdx].toastEn
                      : ACTIONS[toastingIdx].toast}
                  </span>
                </>
              )}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
