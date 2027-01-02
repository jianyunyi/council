import React, { useEffect, useRef } from 'react';

interface ScrambleTextProps {
  phrases: string[];
  holdMs?: number;
  flickerMs?: number;
  className?: string;
  settledClassName?: string;
  dimClassName?: string;
  showCaret?: boolean;
  cycle?: boolean;
  charStepMs?: number;
  jitterMs?: number;
  triggerKey?: number | string;
}

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789#%&*+=/<>';
const randomGlyph = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];

interface CellState {
  el: HTMLSpanElement;
  to: string;
  at: number;
  tick: number;
  done: boolean;
}

export const ScrambleText: React.FC<ScrambleTextProps> = ({
  phrases,
  holdMs = 2600,
  flickerMs = 55,
  className = '',
  settledClassName = 'text-[var(--text)]',
  dimClassName = 'text-[var(--muted)] opacity-75',
  showCaret = true,
  cycle = true,
  charStepMs = 35,
  jitterMs = 240,
  triggerKey,
}) => {
  const containerRef = useRef<HTMLSpanElement>(null);
  const phrasesRef = useRef<string[]>(phrases);
  const showCaretRef = useRef<boolean>(showCaret);
  const settledClassRef = useRef<string>(settledClassName);
  const dimClassRef = useRef<string>(dimClassName);
  phrasesRef.current = phrases;
  showCaretRef.current = showCaret;
  settledClassRef.current = settledClassName;
  dimClassRef.current = dimClassName;

  useEffect(() => {
    const line = containerRef.current;
    if (!line || phrasesRef.current.length === 0) return;

    line.innerHTML = '';

    const caret = document.createElement('span');
    caret.setAttribute('aria-hidden', 'true');
    caret.className =
      'inline-block w-[0.56em] h-[1.08em] ml-[0.1em] align-[-0.18em] rounded-[2px] bg-[var(--inverse)]';
    caret.style.display = showCaretRef.current ? 'inline-block' : 'none';
    line.appendChild(caret);

    const readReduced = () =>
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.classList.contains('reduce-motion');

    let cells: CellState[] = [];
    let clock = 0;
    let idx = 0;
    let running = false;
    let hold = holdMs;
    let raf = 0;
    let last = performance.now();

    const decode = (text: string) => {
      if (readReduced()) {
        cells.forEach((c) => c.el.remove());
        cells = [];
        for (let i = 0; i < text.length; i++) {
          const el = document.createElement('span');
          el.textContent = text[i];
          el.className = settledClassRef.current;
          line.insertBefore(el, caret);
          cells.push({ el, to: text[i], at: clock, tick: clock, done: true });
        }
        running = false;
        hold = holdMs;
        line.setAttribute('aria-label', text);
        return;
      }

      const n = Math.max(text.length, cells.length);
      while (cells.length < n) {
        const el = document.createElement('span');
        el.setAttribute('aria-hidden', 'true');
        el.className = dimClassRef.current;
        line.insertBefore(el, caret);
        cells.push({ el, to: '', at: 0, tick: 0, done: false });
      }

      cells.forEach((c, i) => {
        c.to = text[i] ?? '';
        c.at = clock + 120 + i * charStepMs + Math.random() * jitterMs;
        c.tick = 0;
        c.done = false;
        c.el.className = dimClassRef.current;
      });

      running = true;
      line.setAttribute('aria-label', text);
    };

    let runningLoop = false;

    const scheduleLoop = () => {
      if (!runningLoop) {
        runningLoop = true;
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    };

    const onEnter = () => {
      if (!running && phrasesRef.current[idx]) {
        decode(phrasesRef.current[idx]);
        scheduleLoop();
      }
    };

    line.addEventListener('pointerenter', onEnter);
    decode(phrasesRef.current[0]);

    const loop = (now: number) => {
      const dt = Math.min(now - last, 50);
      last = now;
      clock += dt;

      if (!running && cycle && phrasesRef.current.length > 1) {
        hold -= dt;
        if (hold <= 0) {
          idx = (idx + 1) % phrasesRef.current.length;
          decode(phrasesRef.current[idx]);
        }
      }

      if (running) {
        let left = 0;
        cells.forEach((c) => {
          if (c.done) return;
          if (clock >= c.at) {
            c.done = true;
            if (c.to === '') {
              c.el.remove();
            } else {
              c.el.textContent = c.to;
              c.el.className = settledClassRef.current;
            }
          } else {
            left++;
            if (c.to === ' ') {
              c.el.textContent = ' ';
              c.el.className = settledClassRef.current;
            } else if (clock >= c.tick) {
              c.el.textContent = randomGlyph();
              c.tick = clock + flickerMs;
            }
          }
        });

        if (left === 0) {
          cells = cells.filter((c) => c.to !== '');
          running = false;
          hold = holdMs;
        }
      }

      if (showCaretRef.current) {
        caret.style.display = 'inline-block';
        const visible = running || ((clock / 1000) * 1.8) % 2 < 1;
        caret.style.opacity = visible ? '1' : '0';
      } else {
        caret.style.display = 'none';
      }

      if (running || cycle || showCaretRef.current) {
        raf = requestAnimationFrame(loop);
      } else {
        runningLoop = false;
        raf = 0;
      }
    };

    scheduleLoop();

    return () => {
      runningLoop = false;
      if (raf) cancelAnimationFrame(raf);
      line.removeEventListener('pointerenter', onEnter);
    };
  }, [phrases.join('\u0000'), holdMs, flickerMs, cycle, charStepMs, jitterMs, triggerKey]);

  return (
    <span
      ref={containerRef}
      role="status"
      aria-label={phrases[0] ?? ''}
      className={`font-mono tracking-[-0.01em] cursor-default ${
        className.includes('whitespace-') ? '' : 'whitespace-pre '
      }${className}`}
    />
  );
};
