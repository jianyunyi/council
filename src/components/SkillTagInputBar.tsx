import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SkillCommand } from '../types/council';
import { isAppReducedMotion } from '../utils/motion';
import { useI18n } from '../utils/i18n';

interface SkillTagInputBarProps {
  skills: string[];
  skillCatalog: SkillCommand[];
  onRemoveSkill: (command: string) => void;
  submitClearToken?: number;
}

interface SpringState {
  x: number;
  v: number;
  t: number;
  k: number;
  c: number;
}

interface ChipRuntime {
  command: string;
  full: number;
  dead: boolean;
  w: SpringState;
  s: SpringState;
  o: SpringState;
}

const makeSpring = (x: number, k: number, c: number, reduced: boolean): SpringState => ({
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
  Math.abs(s.x - s.t) < 0.01 && Math.abs(s.v) < 0.01;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// Flex container uses gap: 6px so closing chips compensate with -6px margin-right
const FLEX_GAP_PX = 6;

export const SkillTagInputBar: React.FC<SkillTagInputBarProps> = ({
  skills,
  skillCatalog,
  onRemoveSkill,
  submitClearToken = 0,
}) => {
  const { t } = useI18n();
  const [renderedCommands, setRenderedCommands] = useState<string[]>(skills);
  const runtimesRef = useRef<Map<string, ChipRuntime>>(new Map());
  const chipElRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const innerElRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const prevSubmitTokenRef = useRef<number>(submitClearToken);

  const catalogMap = React.useMemo(() => {
    const map = new Map<string, SkillCommand>();
    skillCatalog.forEach((sk) => map.set(sk.command.toLowerCase(), sk));
    return map;
  }, [skillCatalog]);

  const applyFrameStyles = useCallback(() => {
    runtimesRef.current.forEach((rt, cmd) => {
      const el = chipElRefs.current.get(cmd);
      if (!el) return;
      const wVal = Math.max(0, rt.w.x);
      el.style.width = `${wVal.toFixed(2)}px`;
      if (rt.dead && rt.full > 0) {
        const progress = 1 - clamp01(wVal / rt.full);
        el.style.marginRight = `${(-FLEX_GAP_PX * progress).toFixed(2)}px`;
      } else {
        el.style.marginRight = '';
      }
      el.style.opacity = clamp01(rt.o.x).toFixed(3);
      el.style.transform = `scale(${rt.s.x.toFixed(4)})`;
    });
  }, []);

  const ensureLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    lastTimeRef.current = performance.now();

    const tick = (now: number) => {
      const dt = Math.min((now - lastTimeRef.current) / 1000, 1 / 30);
      lastTimeRef.current = now;

      const subSteps = 4;
      const subDt = dt / subSteps;
      let anyActive = false;
      const finishedDead: string[] = [];

      runtimesRef.current.forEach((rt, cmd) => {
        for (let i = 0; i < subSteps; i += 1) {
          stepSpring(rt.w, subDt);
          stepSpring(rt.s, subDt);
          stepSpring(rt.o, subDt);
        }
        const settled = isSettled(rt.w) && isSettled(rt.s) && isSettled(rt.o);
        if (rt.dead && (settled || (rt.w.x <= 0.35 && rt.o.x <= 0.03))) {
          finishedDead.push(cmd);
        } else if (!settled) {
          anyActive = true;
        }
      });

      applyFrameStyles();

      if (finishedDead.length > 0) {
        finishedDead.forEach((cmd) => {
          runtimesRef.current.delete(cmd);
        });
        setRenderedCommands((prev) => prev.filter((cmd) => !finishedDead.includes(cmd)));
      }

      if (anyActive) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [applyFrameStyles]);

  // Clear immediately on form submission instead of lingering after send
  useEffect(() => {
    if (submitClearToken !== prevSubmitTokenRef.current) {
      prevSubmitTokenRef.current = submitClearToken;
      if (skills.length === 0) {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        runtimesRef.current.clear();
        setRenderedCommands([]);
      }
    }
  }, [submitClearToken, skills.length]);

  // Reconcile desired `skills` prop against mounted + exiting chip runtimes
  useLayoutEffect(() => {
    const reduced = isAppReducedMotion();
    const activeSet = new Set(skills);
    let needsAnim = false;

    // 1. Ensure newly added or revived skills exist in renderedCommands
    setRenderedCommands((prev) => {
      const next = prev.filter((cmd) => activeSet.has(cmd) || runtimesRef.current.get(cmd)?.dead);
      skills.forEach((cmd) => {
        if (!next.includes(cmd)) {
          next.push(cmd);
        }
      });
      if (
        next.length === prev.length &&
        next.every((c, idx) => c === prev[idx])
      ) {
        return prev;
      }
      return next;
    });

    // 2. Mark removed skills as dead to run shrink-out spring
    runtimesRef.current.forEach((rt) => {
      if (!activeSet.has(rt.command) && !rt.dead) {
        rt.dead = true;
        rt.w.t = 0;
        rt.o.t = 0;
        rt.s.t = 0.6;
        if (reduced) {
          rt.w.x = 0;
          rt.w.v = 0;
          rt.o.x = 0;
          rt.o.v = 0;
          rt.s.x = 0.6;
          rt.s.v = 0;
        }
        needsAnim = true;
      } else if (activeSet.has(rt.command) && rt.dead) {
        // Re-added before exit completed
        rt.dead = false;
        rt.w.t = rt.full;
        rt.o.t = 1;
        rt.s.t = 1;
        needsAnim = true;
      }
    });

    if (needsAnim) {
      ensureLoop();
    }
  }, [skills, ensureLoop]);

  // Measure newly mounted inner widths and launch enter springs
  useLayoutEffect(() => {
    const reduced = isAppReducedMotion();
    const activeSet = new Set(skills);
    let needsAnim = false;

    renderedCommands.forEach((cmd) => {
      const inn = innerElRefs.current.get(cmd);
      if (!inn) return;

      const measuredWidth = Math.ceil(inn.offsetWidth);
      let rt = runtimesRef.current.get(cmd);

      if (!rt) {
        // Brand-new chip: Tag Input springs (w: 340/26, s: 420/16, o: 300/26)
        rt = {
          command: cmd,
          full: measuredWidth,
          dead: !activeSet.has(cmd),
          w: makeSpring(reduced ? measuredWidth : 0, 340, 26, reduced),
          s: makeSpring(reduced ? 1 : 0.5, 420, 16, reduced),
          o: makeSpring(reduced ? 1 : 0, 300, 26, reduced),
        };
        rt.w.t = rt.dead ? 0 : measuredWidth;
        rt.s.t = rt.dead ? 0.6 : 1;
        rt.o.t = rt.dead ? 0 : 1;
        runtimesRef.current.set(cmd, rt);
        needsAnim = !reduced;
      } else if (!rt.dead && measuredWidth > 0 && Math.abs(rt.full - measuredWidth) > 1) {
        rt.full = measuredWidth;
        rt.w.t = measuredWidth;
        needsAnim = true;
      }
    });

    applyFrameStyles();

    if (needsAnim) {
      ensureLoop();
    } else if (reduced) {
      const deadList: string[] = [];
      runtimesRef.current.forEach((rt, cmd) => {
        if (rt.dead) deadList.push(cmd);
      });
      if (deadList.length > 0) {
        deadList.forEach((cmd) => runtimesRef.current.delete(cmd));
        setRenderedCommands((prev) => prev.filter((c) => !deadList.includes(c)));
      }
    }
  }, [renderedCommands, skills, applyFrameStyles, ensureLoop]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  if (renderedCommands.length === 0) return null;

  return (
    <div
      className="flex flex-wrap items-center gap-[6px] mb-2"
      role="list"
      aria-label={t('已添加技能标签', 'Attached skill tags')}
    >
      {renderedCommands.map((cmd) => {
        const meta = catalogMap.get(cmd.toLowerCase());
        return (
          <span
            key={cmd}
            role="listitem"
            title={meta?.description || cmd}
            ref={(el) => {
              if (el) chipElRefs.current.set(cmd, el);
              else chipElRefs.current.delete(cmd);
            }}
            className="inline-flex items-center h-[30px] rounded-[10px] bg-black/[0.055] dark:bg-white/[0.09] text-[var(--text-primary)] text-[13px] font-medium whitespace-nowrap overflow-hidden select-none will-change-[transform,opacity,width]"
          >
            <span
              ref={(el) => {
                if (el) innerElRefs.current.set(cmd, el);
                else innerElRefs.current.delete(cmd);
              }}
              className="inline-flex items-center gap-[4px] pl-[11px] pr-[6px] shrink-0 w-max"
            >
              <span className="font-mono text-[12.5px] font-medium text-violet-700 dark:text-[#C8A2FF]">
                {cmd}
              </span>
              <button
                type="button"
                aria-label={t(`移除 ${cmd}`, `Remove ${cmd}`)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveSkill(cmd);
                }}
                className="w-5 h-5 p-0 border-0 rounded-[6px] bg-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-black/[0.07] dark:hover:bg-white/[0.12] cursor-pointer grid place-items-center transition-colors"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="w-[14px] h-[14px] fill-none stroke-current stroke-[2.2]"
                  strokeLinecap="round"
                >
                  <path d="M7 7l10 10M17 7 7 17" />
                </svg>
              </button>
            </span>
          </span>
        );
      })}
    </div>
  );
};
