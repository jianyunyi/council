import React, {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { ArrowRight } from 'lucide-react';
import { useI18n } from '../utils/i18n';

export interface SpringyInputHandle {
  focus: () => void;
  triggerError: () => void;
  triggerSuccess: (label?: string) => void;
}

interface SpringyInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'email' | 'password';
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  autoComplete?: string;
  errorText?: string;
  showSendButton?: boolean;
  sendAriaLabel?: string;
  successLabel?: string;
  onSendClick?: () => boolean | void;
  rightSlot?: React.ReactNode;
}

interface SpringState {
  x: number;
  v: number;
  t: number;
  k: number;
  c: number;
}

const makeSpring = (x: number, k: number, c: number): SpringState => ({
  x,
  v: 0,
  t: x,
  k,
  c,
});

const stepSpring = (s: SpringState, dt: number, reduced: boolean) => {
  const damping = reduced ? 2 * Math.sqrt(s.k) : s.c;
  const a = -s.k * (s.x - s.t) - damping * s.v;
  s.v += a * dt;
  s.x += s.v * dt;
};

const SCRAMBLE_GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789#%&*+=/<>';
const randomScrambleGlyph = () =>
  SCRAMBLE_GLYPHS[(Math.random() * SCRAMBLE_GLYPHS.length) | 0];

const displayGlyph = (ch: string, mask: boolean) => {
  if (ch === ' ') return '\u00A0';
  return mask ? '•' : ch;
};

interface ScrambleJob {
  el: HTMLSpanElement;
  to: string;
  at: number;
  tick: number;
}

export const SpringyInput = React.forwardRef<SpringyInputHandle, SpringyInputProps>(
  (
    {
      id,
      label,
      value,
      onChange,
      type = 'text',
      inputMode,
      autoComplete = 'off',
      errorText,
      showSendButton = false,
      sendAriaLabel,
      successLabel,
      onSendClick,
      rightSlot,
    },
    ref
  ) => {
    const { t } = useI18n();
    const resolvedSendAriaLabel = sendAriaLabel ?? t('发送验证邮件', 'Send verification email');
    const resolvedSuccessLabel = successLabel ?? t('验证邮件已发送', 'Verification email sent');
    const wrapRef = useRef<HTMLDivElement>(null);
    const fieldRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const layerRef = useRef<HTMLDivElement>(null);
    const caretRef = useRef<HTMLSpanElement>(null);
    const labelRef = useRef<HTMLLabelElement>(null);

    const spansRef = useRef<HTMLSpanElement[]>([]);
    const scrambleJobsRef = useRef<ScrambleJob[]>([]);
    const prevValueRef = useRef('');
    const prevTypeRef = useRef(type);
    const scrollRef = useRef(0);
    const lastMoveRef = useRef(0);
    const focusedRef = useRef(false);
    const composingRef = useRef(false);
    const busyRef = useRef(false);
    const timersRef = useRef<number[]>([]);
    const wakeRafRef = useRef<(() => void) | null>(null);

    const caretSpring = useRef<SpringState>(makeSpring(0, 700, 32));
    const labelSpring = useRef<SpringState>(makeSpring(value ? 1 : 0, 420, 26));
    const widthSpring = useRef<SpringState>(makeSpring(0, 300, 20));
    const shakeSpring = useRef<SpringState>(makeSpring(0, 700, 10));

    const [focused, setFocused] = useState(false);
    const [hasError, setHasError] = useState(false);
    const [isOk, setIsOk] = useState(false);
    const [activeSuccessLabel, setActiveSuccessLabel] = useState(resolvedSuccessLabel);

    const isMasked = type === 'password';

    const readReduced = () => {
      if (typeof window === 'undefined') return false;
      return (
        window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        document.documentElement.classList.contains('reduce-motion')
      );
    };

    const clearTimers = () => {
      timersRef.current.forEach((tid) => window.clearTimeout(tid));
      timersRef.current = [];
    };

    const schedule = (ms: number, fn: () => void) => {
      const tid = window.setTimeout(fn, ms);
      timersRef.current.push(tid);
    };

    useEffect(() => () => clearTimers(), []);

    // Sync error state from parent validation text
    useEffect(() => {
      if (errorText) {
        setHasError(true);
      } else {
        setHasError(false);
      }
    }, [errorText]);

    // Sync mirror characters when value or password mask changes
    useEffect(() => {
      const layer = layerRef.current;
      if (!layer) return;

      const reduced = readReduced();
      const prev = prevValueRef.current;
      const maskChanged = prevTypeRef.current !== type;
      prevTypeRef.current = type;

      if (maskChanged) {
        scrambleJobsRef.current = [];
        spansRef.current.forEach((sp, i) => {
          sp.classList.remove('is-scrambling');
          sp.textContent = displayGlyph(value[i] ?? '', isMasked);
        });
        prevValueRef.current = value;
        lastMoveRef.current = performance.now();
        wakeRafRef.current?.();
        return;
      }

      if (value === prev) return;

      let a = 0;
      while (a < prev.length && a < value.length && prev[a] === value[a]) a++;
      let b = 0;
      while (
        b < prev.length - a &&
        b < value.length - a &&
        prev[prev.length - 1 - b] === value[value.length - 1 - b]
      ) {
        b++;
      }

      const gone = spansRef.current.splice(a, prev.length - a - b);
      gone.forEach((s) => {
        const left = s.offsetLeft;
        s.classList.remove('is-in', 'is-nope', 'is-fly');
        s.style.left = `${left}px`;
        if (reduced || composingRef.current) {
          s.remove();
        } else {
          s.classList.add('is-scrambling', 'is-out');
          s.textContent = randomScrambleGlyph();
          window.setTimeout(() => s.remove(), 220);
        }
        scrambleJobsRef.current = scrambleJobsRef.current.filter((j) => j.el !== s);
      });

      const ins = value.slice(a, value.length - b);
      const refNode = spansRef.current[a] || null;
      const now = performance.now();
      const fresh = [...ins].map((ch, i) => {
        const target = displayGlyph(ch, isMasked);
        const s = document.createElement('span');
        if (reduced || ch === ' ' || composingRef.current) {
          s.className = 'springy-ch';
          s.textContent = target;
        } else {
          s.className = 'springy-ch is-scrambling';
          s.textContent = randomScrambleGlyph();
          scrambleJobsRef.current.push({
            el: s,
            to: target,
            at: now + 110 + Math.min(i, 24) * 28 + Math.random() * 140,
            tick: now + 48,
          });
        }
        layer.insertBefore(s, refNode);
        return s;
      });
      spansRef.current.splice(a, 0, ...fresh);

      prevValueRef.current = value;
      lastMoveRef.current = performance.now();
      setHasError(false);
      wakeRafRef.current?.();
    }, [value, type, isMasked]);

    const runErrorWave = () => {
      const reduced = readReduced();
      setHasError(true);
      if (!reduced) {
        spansRef.current.forEach((s, i) => {
          s.classList.remove('is-in', 'is-nope', 'is-fly');
          void s.offsetWidth;
          s.style.setProperty('--d', `${i * 14}ms`);
          s.classList.add('is-nope');
        });
        shakeSpring.current.v += 420;
      }
      wakeRafRef.current?.();
      inputRef.current?.focus();
    };

    const runSuccessMorph = (customLabel?: string) => {
      if (busyRef.current) return;
      const reduced = readReduced();
      busyRef.current = true;
      setHasError(false);
      setActiveSuccessLabel(customLabel || resolvedSuccessLabel);
      wakeRafRef.current?.();

      if (!reduced) {
        spansRef.current.forEach((s, i) => {
          s.classList.remove('is-in', 'is-nope');
          void s.offsetWidth;
          s.style.setProperty('--d', `${i * 16}ms`);
          s.classList.add('is-fly');
        });
      }

      const flyDelay = reduced ? 0 : 220 + Math.min(spansRef.current.length, 24) * 14;
      schedule(flyDelay, () => {
        const fullW = wrapRef.current?.clientWidth || 320;
        widthSpring.current.x = fullW;
        widthSpring.current.v = 0;
        widthSpring.current.k = 300;
        widthSpring.current.c = 20;
        widthSpring.current.t = Math.min(fullW, 246);
        setIsOk(true);
        inputRef.current?.blur();
      });

      // Morph back smoothly while preserving the user's entered email
      schedule(flyDelay + 1850, () => {
        const fullW = wrapRef.current?.clientWidth || 320;
        setIsOk(false);
        widthSpring.current.k = 240;
        widthSpring.current.c = 20;
        widthSpring.current.t = fullW;
        spansRef.current.forEach((s) => {
          s.classList.remove('is-fly', 'is-nope');
          s.classList.add('is-in');
        });
        schedule(580, () => {
          widthSpring.current.x = 0;
          widthSpring.current.t = 0;
          widthSpring.current.v = 0;
          busyRef.current = false;
        });
      });
    };

    useImperativeHandle(ref, () => ({
      focus: () => inputRef.current?.focus(),
      triggerError: runErrorWave,
      triggerSuccess: runSuccessMorph,
    }));

    // On-demand rAF spring loop (stops cleanly when idle & unfocused to save desktop battery)
    useEffect(() => {
      let raf = 0;
      let runningLoop = false;
      let last = performance.now();

      const getCaretTarget = () => {
        const input = inputRef.current;
        const spans = spansRef.current;
        const i = input?.selectionEnd ?? spans.length;
        if (!spans.length) return 0;
        if (i < spans.length) return spans[i].offsetLeft;
        const l = spans[spans.length - 1];
        return l.offsetLeft + l.offsetWidth;
      };

      const isSettled = (s: SpringState) =>
        Math.abs(s.x - s.t) < 0.05 && Math.abs(s.v) < 0.05;

      const loop = (now: number) => {
        const dt = Math.min((now - last) / 1000, 1 / 30);
        last = now;
        const reduced = readReduced();

        const C = caretSpring.current;
        const LB = labelSpring.current;
        const W = widthSpring.current;
        const SH = shakeSpring.current;

        C.t = getCaretTarget();
        LB.t = focusedRef.current || prevValueRef.current.length > 0 ? 1 : 0;

        const sub = 4;
        for (let k = 0; k < sub; k++) {
          stepSpring(C, dt / sub, reduced);
          stepSpring(LB, dt / sub, reduced);
          stepSpring(W, dt / sub, reduced);
          stepSpring(SH, dt / sub, reduced);
        }

        const layer = layerRef.current;
        const input = inputRef.current;
        const caret = caretRef.current;
        const labelEl = labelRef.current;
        const field = fieldRef.current;

        if (scrambleJobsRef.current.length > 0) {
          const remaining: ScrambleJob[] = [];
          for (const job of scrambleJobsRef.current) {
            if (!job.el.isConnected) continue;
            if (now >= job.at) {
              job.el.textContent = job.to;
              job.el.classList.remove('is-scrambling');
            } else {
              if (now >= job.tick) {
                job.el.textContent = randomScrambleGlyph();
                job.tick = now + 48;
              }
              remaining.push(job);
            }
          }
          scrambleJobsRef.current = remaining;
        }

        if (layer && layer.parentElement && input && caret) {
          const boxW = layer.parentElement.clientWidth;
          const want = Math.max(0, C.t - boxW + 12);
          scrollRef.current += (want - scrollRef.current) * 0.25;
          if (Math.abs(want - scrollRef.current) < 0.3) scrollRef.current = want;

          layer.style.transform = `translateX(${-scrollRef.current}px)`;
          input.scrollLeft = scrollRef.current;

          const speed = Math.abs(C.v);
          const stretch = reduced ? 0 : Math.min(speed / 120, 4);
          caret.style.width = `${8 + stretch}px`;
          caret.style.transform = `translateX(${
            C.x + 1 - scrollRef.current - (C.v > 0 ? stretch : 0)
          }px)`;

          const idle = performance.now() - lastMoveRef.current > 550 && speed < 5;
          caret.style.opacity = focusedRef.current && !busyRef.current ? '1' : '0';
          caret.classList.toggle('is-blink', focusedRef.current && idle);
        }

        if (labelEl) {
          const f = LB.x;
          labelEl.style.transform = `translateY(${-12 * f}px) scale(${1 - 0.28 * f})`;
        }

        if (field) {
          field.style.width = W.x > 1 ? `${W.x}px` : '';
          field.style.transform = `translateX(${SH.x}px)`;
        }

        const shouldContinue =
          focusedRef.current ||
          busyRef.current ||
          scrambleJobsRef.current.length > 0 ||
          !isSettled(C) ||
          !isSettled(LB) ||
          !isSettled(W) ||
          !isSettled(SH);

        if (shouldContinue) {
          raf = requestAnimationFrame(loop);
        } else {
          runningLoop = false;
          raf = 0;
        }
      };

      const wake = () => {
        if (!runningLoop) {
          runningLoop = true;
          last = performance.now();
          raf = requestAnimationFrame(loop);
        }
      };

      wakeRafRef.current = wake;
      wake();

      return () => {
        wakeRafRef.current = null;
        runningLoop = false;
        if (raf) cancelAnimationFrame(raf);
      };
    }, []);

    const handleSendButtonClick = () => {
      if (!showSendButton || busyRef.current) return;
      if (onSendClick) {
        const result = onSendClick();
        if (result === false) {
          runErrorWave();
          return;
        }
      }
      runSuccessMorph();
    };

    const rightPadClass = showSendButton
      ? 'right-[60px]'
      : rightSlot
      ? 'right-[48px]'
      : 'right-[20px]';

    return (
      <div ref={wrapRef} className="w-full flex flex-col items-center">
        <div
          ref={fieldRef}
          className={`springy-field relative w-full h-[58px] rounded-[29px] overflow-hidden will-change-[width,transform] ${
            focused ? 'is-focus' : ''
          } ${hasError ? 'is-err' : ''} ${isOk ? 'is-ok' : ''}`}
        >
          <label
            ref={labelRef}
            htmlFor={id}
            className={`absolute left-[20px] top-[18px] text-[15px] text-[var(--text-muted)] origin-top-left pointer-events-none whitespace-nowrap transition-opacity duration-200 ${
              isOk ? 'opacity-0' : 'opacity-100'
            }`}
          >
            {label}
          </label>

          <div
            className={`absolute left-[20px] ${rightPadClass} top-[25px] h-[24px] transition-opacity duration-200 ${
              isOk ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="absolute inset-0 overflow-hidden whitespace-pre pointer-events-none">
              <div
                ref={layerRef}
                className="absolute left-0 top-0 h-[24px] leading-[24px] whitespace-pre"
              />
            </div>

            <input
              ref={inputRef}
              id={id}
              type={type}
              inputMode={inputMode}
              autoComplete={autoComplete}
              spellCheck={false}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onCompositionStart={() => {
                composingRef.current = true;
              }}
              onCompositionEnd={() => {
                composingRef.current = false;
                lastMoveRef.current = performance.now();
                wakeRafRef.current?.();
              }}
              onFocus={() => {
                focusedRef.current = true;
                setFocused(true);
                lastMoveRef.current = performance.now();
                wakeRafRef.current?.();
              }}
              onBlur={() => {
                focusedRef.current = false;
                setFocused(false);
                wakeRafRef.current?.();
              }}
              onKeyDown={() => {
                lastMoveRef.current = performance.now();
                wakeRafRef.current?.();
              }}
              onKeyUp={() => {
                lastMoveRef.current = performance.now();
              }}
              onClick={() => {
                lastMoveRef.current = performance.now();
                wakeRafRef.current?.();
              }}
              onSelect={() => {
                lastMoveRef.current = performance.now();
                wakeRafRef.current?.();
              }}
              className="absolute inset-0 w-full h-full border-0 outline-none bg-transparent p-0 font-mono text-[14.5px] font-medium leading-[24px] tracking-normal text-transparent caret-transparent selection:bg-black/15 dark:selection:bg-white/20 selection:text-transparent"
            />

            <span
              ref={caretRef}
              aria-hidden="true"
              className="springy-caret absolute left-0 top-[3px] w-[8px] h-[18px] rounded-[2px] bg-[var(--text-primary)] opacity-0 pointer-events-none origin-left"
            />
          </div>

          {/* Optional right slot (e.g. password show/hide toggle) when send button is NOT used */}
          {!showSendButton && rightSlot && (
            <div className="absolute right-[10px] top-1/2 -translate-y-1/2 z-10">
              {rightSlot}
            </div>
          )}

          {/* Circular Send Arrow Button ONLY rendered when explicitly requested (e.g. email verification) */}
          {showSendButton && (
            <>
              <button
                type="button"
                onClick={handleSendButtonClick}
                aria-label={resolvedSendAriaLabel}
                title={resolvedSendAriaLabel}
                className={`springy-go absolute right-[7px] top-[7px] w-[44px] h-[44px] rounded-full border-0 bg-zinc-900 text-white dark:bg-white dark:text-black grid place-items-center cursor-pointer ${
                  !value.trim() ? 'is-idle' : ''
                } ${isOk ? 'opacity-0 pointer-events-none' : ''}`}
              >
                <ArrowRight className="w-[19px] h-[19px] stroke-[2.2]" />
              </button>

              <div
                aria-hidden={!isOk}
                className={`absolute inset-0 flex items-center justify-center gap-2 text-[#04140a] text-[15px] font-medium whitespace-nowrap pointer-events-none transition-all ${
                  isOk
                    ? 'opacity-100 scale-100 duration-300 delay-150'
                    : 'opacity-0 scale-90 duration-150'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-[19px] h-[19px]"
                >
                  <path d="M5 12.5l4.5 4.5L19 7.5" className="springy-done-path" />
                </svg>
                <span>{activeSuccessLabel}</span>
              </div>
            </>
          )}
        </div>

        {errorText && (
          <p
            aria-live="polite"
            className="w-full px-4 pt-1.5 text-[12px] text-[#d97706] dark:text-[#ff9f0a]"
          >
            {errorText}
          </p>
        )}
      </div>
    );
  }
);

SpringyInput.displayName = 'SpringyInput';
