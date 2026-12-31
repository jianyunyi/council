import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';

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

const makeSpring = (x: number, k: number, c: number): SpringState => ({ x, v: 0, t: x, k, c });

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
      sendAriaLabel = '发送',
      successLabel = '已完成',
      onSendClick,
      rightSlot,
    },
    ref
  ) => {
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
    const [activeSuccessLabel, setActiveSuccessLabel] = useState(successLabel);

    const isMasked = type === 'password';

    const readReduced = () => {
      if (typeof window === 'undefined') return false;
      return (
        window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        document.documentElement.classList.contains('reduce-motion')
      );
    };

    const schedule = (ms: number, fn: () => void) => {
      const tid = window.setTimeout(fn, ms);
      timersRef.current.push(tid);
    };

    useEffect(() => () => {
      timersRef.current.forEach((tid) => window.clearTimeout(tid));
    }, []);

    useEffect(() => {
      setHasError(Boolean(errorText));
    }, [errorText]);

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
            at: now + 90 + Math.min(i, 24) * 24 + Math.random() * 110,
            tick: now + 45,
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
      setActiveSuccessLabel(customLabel || successLabel);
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

      schedule(flyDelay + 1700, () => {
        const fullW = wrapRef.current?.clientWidth || 320;
        setIsOk(false);
        widthSpring.current.k = 240;
        widthSpring.current.c = 20;
        widthSpring.current.t = fullW;
        spansRef.current.forEach((s) => {
          s.classList.remove('is-fly', 'is-nope');
          s.classList.add('is-in');
        });
        schedule(540, () => {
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

      const isSettled = (s: SpringState) => Math.abs(s.x - s.t) < 0.05 && Math.abs(s.v) < 0.05;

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
                job.tick = now + 45;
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
          caret.style.width = `${7 + stretch}px`;
          caret.style.transform = `translateX(${C.x + 1 - scrollRef.current - (C.v > 0 ? stretch : 0)}px)`;

          const idle = performance.now() - lastMoveRef.current > 550 && speed < 5;
          caret.style.opacity = focusedRef.current && !busyRef.current ? '1' : '0';
          caret.classList.toggle('is-blink', focusedRef.current && idle);
        }

        if (labelEl) {
          const f = LB.x;
          labelEl.style.transform = `translateY(${-11 * f}px) scale(${1 - 0.26 * f})`;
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

    const rightPadClass = showSendButton ? 'right-[56px]' : rightSlot ? 'right-[44px]' : 'right-[16px]';

    return (
      <div ref={wrapRef} className="w-full flex flex-col items-center">
        <div
          ref={fieldRef}
          className={`springy-field relative w-full h-[52px] rounded-[16px] overflow-hidden will-change-[width,transform] ${
            focused ? 'is-focus' : ''
          } ${hasError ? 'is-err' : ''} ${isOk ? 'is-ok' : ''}`}
        >
          <label
            ref={labelRef}
            htmlFor={id}
            className={`absolute left-[16px] top-[15px] text-[13.5px] text-[var(--muted)] origin-top-left pointer-events-none whitespace-nowrap transition-opacity duration-200 ${
              isOk ? 'opacity-0' : 'opacity-100'
            }`}
          >
            {label}
          </label>

          <div
            className={`absolute left-[16px] ${rightPadClass} top-[21px] h-[22px] transition-opacity duration-200 ${
              isOk ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="absolute inset-0 overflow-hidden whitespace-pre pointer-events-none">
              <div ref={layerRef} className="absolute left-0 top-0 h-[22px] leading-[22px] whitespace-pre" />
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
              className="absolute inset-0 w-full h-full border-0 outline-none bg-transparent p-0 font-mono text-[13.5px] font-medium leading-[22px] tracking-normal text-transparent caret-transparent selection:bg-black/15 dark:selection:bg-white/20 selection:text-transparent"
            />

            <span
              ref={caretRef}
              aria-hidden="true"
              className="springy-caret absolute left-0 top-[2px] w-[7px] h-[17px] rounded-[2px] bg-[var(--text)] opacity-0 pointer-events-none origin-left"
            />
          </div>

          {!showSendButton && rightSlot && (
            <div className="absolute right-[10px] top-1/2 -translate-y-1/2 z-10">{rightSlot}</div>
          )}

          {showSendButton && (
            <>
              <button
                type="button"
                onClick={handleSendButtonClick}
                aria-label={sendAriaLabel}
                title={sendAriaLabel}
                className={`springy-go absolute right-[6px] top-[6px] w-[40px] h-[40px] rounded-full border-0 bg-[var(--inverse)] text-[var(--on-inverse)] grid place-items-center cursor-pointer ${
                  !value.trim() ? 'is-idle' : ''
                } ${isOk ? 'opacity-0 pointer-events-none' : ''}`}
              >
                <ArrowRight className="w-[18px] h-[18px] stroke-[2.2]" />
              </button>

              <div
                aria-hidden={!isOk}
                className={`absolute inset-0 flex items-center justify-center gap-2 text-[#04140a] text-[14px] font-medium whitespace-nowrap pointer-events-none transition-all ${
                  isOk ? 'opacity-100 scale-100 duration-300 delay-150' : 'opacity-0 scale-90 duration-150'
                }`}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="w-[18px] h-[18px]">
                  <path d="M5 12.5l4.5 4.5L19 7.5" className="springy-done-path" />
                </svg>
                <span>{activeSuccessLabel}</span>
              </div>
            </>
          )}
        </div>

        {errorText && (
          <p aria-live="polite" className="w-full px-3 pt-1.5 text-[12px] text-[var(--amber)]">
            {errorText}
          </p>
        )}
      </div>
    );
  }
);

SpringyInput.displayName = 'SpringyInput';
