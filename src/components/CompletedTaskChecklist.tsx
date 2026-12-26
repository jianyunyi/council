import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StepItem } from '../types/council';
import { isAppReducedMotion } from '../utils/motion';
import { useI18n } from '../utils/i18n';

interface CompletedTaskChecklistProps {
  steps: StepItem[];
  title?: string;
  workedFor?: string;
  animateOnMount?: boolean;
  compact?: boolean;
  interactive?: boolean;
}

interface SpringState {
  x: number;
  v: number;
  t: number;
  k: number;
  c: number;
}

interface RowRuntime {
  id: string;
  on: boolean;
  f: SpringState;
  p: SpringState;
  c: SpringState;
  k: SpringState;
}

const makeSpring = (x: number, k = 400, c = 30, reduced = false): SpringState => ({
  x,
  v: 0,
  t: x,
  k,
  c: reduced ? 2 * Math.sqrt(k) : c,
});

const stepSpring = (s: SpringState, dt: number) => {
  const a = -s.k * (s.x - s.t) - s.c * s.v;
  s.v += a * dt;
  s.x += s.v * dt;
};

const isSettled = (s: SpringState) =>
  Math.abs(s.x - s.t) < 0.0008 && Math.abs(s.v) < 0.0008;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export const CompletedTaskChecklist: React.FC<CompletedTaskChecklistProps> = ({
  steps,
  title,
  workedFor,
  animateOnMount = true,
  compact = false,
  interactive = false,
}) => {
  const { t } = useI18n();
  const displayTitle = title ?? t('已完成任务清单', 'Completed Tasks');
  const reduced = isAppReducedMotion();
  const total = steps.length;

  const initialChecked = useMemo(
    () => steps.map((s) => s.status === 'done'),
    [steps]
  );

  // When animateOnMount is true and motion is enabled, start unchecked and
  // cascade-check completed items right after the AI finishes execution.
  const startAllAtOnce = !animateOnMount || reduced;

  const [checkedMap, setCheckedMap] = useState<boolean[]>(() =>
    startAllAtOnce ? initialChecked : steps.map(() => false)
  );

  const cbRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pathRefs = useRef<(SVGPathElement | null)[]>([]);
  const strikeRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const textRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const colRef = useRef<HTMLSpanElement | null>(null);

  const runtimeRef = useRef<{
    rows: RowRuntime[];
    cnt: SpringState;
    timers: number[];
    rafId: number | null;
    lastTime: number;
    ensureLoop: () => void;
  } | null>(null);

  // Initialize / re-init spring runtime when steps change
  useEffect(() => {
    const startDoneCount = startAllAtOnce
      ? initialChecked.filter(Boolean).length
      : 0;

    const rows: RowRuntime[] = steps.map((s, idx) => {
      const startOn = startAllAtOnce && s.status === 'done';
      return {
        id: s.id,
        on: startOn,
        f: makeSpring(startOn ? 1 : 0, 300, 24, reduced),
        p: makeSpring(1, 520, 13, reduced),
        c: makeSpring(startOn ? 1 : 0, 160, 20, reduced),
        k: makeSpring(startOn ? 1 : 0, 140, 22, reduced),
      };
    });

    const cnt = makeSpring(startDoneCount, 260, 22, reduced);
    const timers: number[] = [];

    const applyDom = () => {
      if (colRef.current) {
        const children = colRef.current.children;
        const offset = (-16 * cnt.x).toFixed(2);
        for (let i = 0; i < children.length; i++) {
          (children[i] as HTMLElement).style.transform = `translateY(${offset}px)`;
        }
      }

      rows.forEach((r, idx) => {
        const cb = cbRefs.current[idx];
        const path = pathRefs.current[idx];
        const strike = strikeRefs.current[idx];
        const text = textRefs.current[idx];

        const f = clamp01(r.f.x);
        if (cb) {
          cb.style.background =
            f > 0.01
              ? `color-mix(in srgb, #34d17a ${(f * 100).toFixed(1)}%, var(--fill-3))`
              : '';
          cb.style.transform = `scale(${r.p.x.toFixed(4)})`;
        }
        if (path) {
          path.style.strokeDashoffset = (18 * (1 - clamp01(r.c.x))).toFixed(2);
        }
        if (strike) {
          strike.style.width = `${(clamp01(r.k.x) * 100).toFixed(2)}%`;
        }
        if (text) {
          text.style.color = r.on ? 'var(--text-muted)' : 'var(--text-primary)';
        }
      });
    };

    const state = {
      rows,
      cnt,
      timers,
      rafId: null as number | null,
      lastTime: performance.now(),
      ensureLoop: () => {
        if (state.rafId !== null) return;
        state.lastTime = performance.now();
        const tick = (now: number) => {
          const dt = Math.min((now - state.lastTime) / 1000, 1 / 30);
          state.lastTime = now;

          const sub = 4;
          for (let s = 0; s < sub; s++) {
            const subDt = dt / sub;
            stepSpring(state.cnt, subDt);
            for (const r of state.rows) {
              stepSpring(r.f, subDt);
              stepSpring(r.p, subDt);
              stepSpring(r.c, subDt);
              stepSpring(r.k, subDt);
            }
          }

          applyDom();

          const allDone =
            isSettled(state.cnt) &&
            state.rows.every(
              (r) =>
                isSettled(r.f) &&
                isSettled(r.p) &&
                isSettled(r.c) &&
                isSettled(r.k)
            );

          if (allDone) {
            state.cnt.x = state.cnt.t;
            state.cnt.v = 0;
            for (const r of state.rows) {
              r.f.x = r.f.t;
              r.f.v = 0;
              r.p.x = r.p.t;
              r.p.v = 0;
              r.c.x = r.c.t;
              r.c.v = 0;
              r.k.x = r.k.t;
              r.k.v = 0;
            }
            applyDom();
            state.rafId = null;
          } else {
            state.rafId = requestAnimationFrame(tick);
          }
        };
        state.rafId = requestAnimationFrame(tick);
      },
    };

    runtimeRef.current = state;
    applyDom();

    // Post-completion cascade animation for completed tasks
    if (!startAllAtOnce) {
      steps.forEach((step, idx) => {
        if (step.status !== 'done') return;
        const t = window.setTimeout(() => {
          const r = state.rows[idx];
          if (!r || r.on) return;
          r.on = true;
          r.f.t = 1;
          r.p.x = 0.7;
          r.p.v = 5;
          const tCheck = window.setTimeout(() => {
            if (r.on) {
              r.c.t = 1;
              state.ensureLoop();
            }
          }, 80);
          const tStrike = window.setTimeout(() => {
            if (r.on) {
              r.k.t = 1;
              state.ensureLoop();
            }
          }, 160);
          state.timers.push(tCheck, tStrike);
          state.cnt.t = state.rows.filter((x) => x.on).length;
          setCheckedMap(state.rows.map((x) => x.on));
          state.ensureLoop();
        }, 120 + idx * 170);
        state.timers.push(t);
      });
    }

    return () => {
      state.timers.forEach((id) => window.clearTimeout(id));
      if (state.rafId !== null) cancelAnimationFrame(state.rafId);
      runtimeRef.current = null;
    };
  }, [steps, startAllAtOnce, reduced, initialChecked]);

  const handleToggleRow = (idx: number) => {
    if (!interactive) return;
    const rt = runtimeRef.current;
    if (!rt) return;
    const r = rt.rows[idx];
    if (!r) return;

    r.on = !r.on;
    r.f.t = r.on ? 1 : 0;

    if (reduced) {
      r.f.x = r.f.t;
      r.p.x = 1;
      r.c.t = r.on ? 1 : 0;
      r.c.x = r.c.t;
      r.k.t = r.on ? 1 : 0;
      r.k.x = r.k.t;
      rt.cnt.t = rt.rows.filter((x) => x.on).length;
      rt.cnt.x = rt.cnt.t;
      setCheckedMap(rt.rows.map((x) => x.on));
      rt.ensureLoop();
      return;
    }

    r.p.x = r.on ? 0.7 : 0.85;
    r.p.v = 5;

    if (r.on) {
      const t1 = window.setTimeout(() => {
        if (r.on) {
          r.c.t = 1;
          rt.ensureLoop();
        }
      }, 80);
      const t2 = window.setTimeout(() => {
        if (r.on) {
          r.k.t = 1;
          rt.ensureLoop();
        }
      }, 160);
      rt.timers.push(t1, t2);
    } else {
      r.c.t = 0;
      r.k.t = 0;
    }

    rt.cnt.t = rt.rows.filter((x) => x.on).length;
    setCheckedMap(rt.rows.map((x) => x.on));
    rt.ensureLoop();
  };

  if (total === 0) return null;

  return (
    <div
      className={`mt-3 rounded-[16px] bg-[var(--surface-card)] border border-[var(--border-hairline)] ${
        compact ? 'px-3.5 py-2.5' : 'px-4 py-3'
      } select-none`}
    >
      <div className="flex items-baseline justify-between gap-3 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[12.5px] font-semibold text-[var(--text-primary)] tracking-tight truncate">
            {displayTitle}
          </span>
          {workedFor && (
            <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums shrink-0">
              · {workedFor}
            </span>
          )}
        </div>

        <span className="inline-flex items-baseline gap-1 text-[11px] text-[var(--text-muted)] shrink-0">
          <span
            ref={colRef}
            className="inline-block h-[16px] overflow-hidden leading-[16px] text-[var(--text-primary)] font-semibold tabular-nums"
          >
            {Array.from({ length: total + 1 }, (_, i) => (
              <span key={i} className="block h-[16px] will-change-transform">
                {i}
              </span>
            ))}
          </span>
          <span>{t(`of ${total} done`, `of ${total} done`)}</span>
        </span>
      </div>

      <ul className="divide-y divide-[var(--border-hairline)]/40">
        {steps.map((step, idx) => {
          const isChecked = Boolean(checkedMap[idx]);
          return (
            <li
              key={step.id}
              onClick={interactive ? () => handleToggleRow(idx) : undefined}
              className={`flex items-center justify-between gap-3 ${
                compact ? 'min-h-[36px] py-1' : 'min-h-[40px] py-1.5'
              } ${interactive ? 'cursor-pointer' : 'cursor-default'} group/task`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <button
                  ref={(el) => {
                    cbRefs.current[idx] = el;
                  }}
                  type="button"
                  role="checkbox"
                  aria-checked={isChecked}
                  aria-readonly={!interactive}
                  disabled={!interactive}
                  aria-label={step.label}
                  onClick={
                    interactive
                      ? (e) => {
                          e.stopPropagation();
                          handleToggleRow(idx);
                        }
                      : undefined
                  }
                  className={`relative w-[20px] h-[20px] flex-none rounded-[6px] bg-[var(--fill-3)] grid place-items-center will-change-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${
                    interactive ? 'cursor-pointer' : 'cursor-default'
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="w-[13px] h-[13px] fill-none stroke-[#04140a]"
                    strokeWidth={2.8}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path
                      ref={(el) => {
                        pathRefs.current[idx] = el;
                      }}
                      d="M6 12.5l4 4L18 8"
                      strokeDasharray={18}
                      strokeDashoffset={isChecked ? 0 : 18}
                    />
                  </svg>
                </button>

                <span
                  ref={(el) => {
                    textRefs.current[idx] = el;
                  }}
                  className="relative inline-block text-[12.5px] leading-snug truncate transition-colors duration-300"
                >
                  {step.label}
                  <span
                    ref={(el) => {
                      strikeRefs.current[idx] = el;
                    }}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-0 top-1/2 h-[1.5px] -mt-[0.75px] w-0 bg-[var(--text-muted)] rounded-[1px]"
                  />
                </span>
              </div>

              <span className="text-[10.5px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                {step.duration}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
