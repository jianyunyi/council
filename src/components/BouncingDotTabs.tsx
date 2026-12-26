import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { isAppReducedMotion } from '../utils/motion';

export interface BouncingDotTabItem {
  id: string;
  label: string;
}

interface BouncingDotTabsProps {
  items: BouncingDotTabItem[];
  activeId: string;
  onChange: (id: string) => void;
  dotColor?: string;
  activeColor?: string;
  inactiveColor?: string;
  dotSize?: number;
  wordGap?: number;
  dotGap?: number;
  dotLead?: number;
  arc?: number;
  speed?: number;
  ariaLabel?: string;
  className?: string;
}

interface FlightState {
  t0: number;
  x0: number;
  y0: number;
  h: number;
}

interface EngineState {
  active: number;
  lit: number[];
  colors: string[];
  flight: FlightState | null;
  landT: number;
  dotX: number;
  dotY: number;
  lean: number;
  simT: number;
  realOver: boolean;
  realHover: number;
  downIdx: number;
  reduced: boolean;
  select: ((index: number) => void) | null;
  wake: (() => void) | null;
}

const TUNING = {
  hover: 55,
  flightMs: 520,
  dotYOffset: 0.5,
  minArc: 11,
  stretch: 28,
  takeoffSquash: 14,
  landSquash: 18,
  landMs: 220,
  fadeMs: 120,
  lean: 3.5,
};

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

const COLOR_CACHE = new Map<string, number[]>();

function parseColor(input: string): number[] {
  const key = String(input ?? '');
  const hit = COLOR_CACHE.get(key);
  if (hit) return hit;

  let out = [255, 255, 255, 1];
  const s = key.trim();
  const rgb = s.match(
    /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)/i
  );
  const hex = s.match(/#([0-9a-f]{3,8})\b/i);

  if (hex && (s.startsWith('#') || !rgb)) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) {
      h = h
        .split('')
        .map((c) => c + c)
        .join('');
    }
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    const a = h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    if ([r, g, b].every((v) => !isNaN(v))) out = [r, g, b, a];
  } else if (rgb) {
    let a = 1;
    if (rgb[4] != null) {
      a = rgb[4].endsWith('%') ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4]);
    }
    out = [parseFloat(rgb[1]), parseFloat(rgb[2]), parseFloat(rgb[3]), a];
  }

  COLOR_CACHE.set(key, out);
  return out;
}

function mixColor(a: string, b: string, t: number): string {
  const A = parseColor(a);
  const B = parseColor(b);
  const r = Math.round(lerp(A[0], B[0], t));
  const g = Math.round(lerp(A[1], B[1], t));
  const bl = Math.round(lerp(A[2], B[2], t));
  const al = Math.round(lerp(A[3], B[3], t) * 1000) / 1000;
  return `rgba(${r},${g},${bl},${al})`;
}

export const BouncingDotTabs: React.FC<BouncingDotTabsProps> = ({
  items,
  activeId,
  onChange,
  dotColor = '#00C29F',
  activeColor = '#FFFFFF',
  inactiveColor = '#9CA3AF',
  dotSize = 7,
  wordGap = 22,
  dotGap = 6,
  dotLead = 2,
  arc = 12,
  speed = 80,
  ariaLabel = 'Primary workspace navigation',
  className = '',
}) => {
  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.id === activeId)
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);
  const spacerRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const labelRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const propsRef = useRef({
    n: items.length,
    dotSize,
    dotGap,
    dotLead,
    arc,
    speed,
    activeColor,
    inactiveColor,
  });
  propsRef.current = {
    n: items.length,
    dotSize,
    dotGap,
    dotLead,
    arc,
    speed,
    activeColor,
    inactiveColor,
  };

  const stRef = useRef<EngineState | null>(null);
  if (!stRef.current) {
    stRef.current = {
      active: activeIndex,
      lit: [],
      colors: [],
      flight: null,
      landT: -1e9,
      dotX: NaN,
      dotY: NaN,
      lean: 0,
      simT: 0,
      realOver: false,
      realHover: -1,
      downIdx: -1,
      reduced: false,
      select: null,
      wake: null,
    };
  }

  useLayoutEffect(() => {
    const st = stRef.current!;
    st.reduced = isAppReducedMotion();

    let cachedGeom: { l: number; w: number; mid: number; h: number }[] = [];

    const measureAll = () => {
      const N = propsRef.current.n;
      const next: { l: number; w: number; mid: number; h: number }[] = [];
      for (let j = 0; j < N; j++) {
        const el = labelRefs.current[j];
        if (!el) {
          next.push({ l: 0, w: 0, mid: 0, h: 0 });
        } else {
          next.push({
            l: el.offsetLeft,
            w: el.offsetWidth,
            mid: el.offsetTop + el.offsetHeight / 2,
            h: el.offsetHeight,
          });
        }
      }
      cachedGeom = next;
    };

    const select = (i: number) => {
      const P = propsRef.current;
      if (i < 0 || i >= P.n) return;
      st.reduced = isAppReducedMotion();
      measureAll();
      if (st.reduced) {
        st.active = i;
        st.flight = null;
        st.wake?.();
        return;
      }
      if (i === st.active) return;

      const g = cachedGeom[i] || { l: 0, w: 0, mid: 0, h: 0 };
      const tx = g.l - P.dotGap - P.dotSize / 2;
      const x0 = isFinite(st.dotX) ? st.dotX : tx;
      const y0 = isFinite(st.dotY) ? st.dotY : g.mid + TUNING.dotYOffset;
      const dist = Math.abs(tx - x0);

      // Keep ballistic apex safely inside the TopBar height so it never clips
      let h = Math.max(TUNING.minArc, (dist * clamp(P.arc, 0, 100)) / 100);
      const rootH = rootRef.current?.offsetHeight || 0;
      if (rootH > 0) {
        const ty = g.mid + TUNING.dotYOffset;
        const room = Math.max(TUNING.minArc, (y0 + ty) / 2 - P.dotSize * 1.15 - 3);
        h = Math.min(h, Math.min(room, 18));
      }

      st.flight = {
        t0: st.simT,
        x0,
        y0,
        h,
      };
      st.active = i;
      st.wake?.();
    };
    st.select = select;

    const tick = (dtReal: number): boolean => {
      const P = propsRef.current;
      const N = P.n;
      if (N <= 0) return false;

      st.reduced = isAppReducedMotion();
      if (cachedGeom.length !== N) {
        measureAll();
      }

      if (st.lit.length !== N) {
        if (st.active >= N) st.active = 0;
        st.lit = Array.from({ length: N }, (_, j) => (j === st.active ? 1 : 0));
        st.colors = Array.from({ length: N }, () => '');
        st.flight = null;
      }

      const sf = Math.max(0.2, P.speed / 50);
      const dtMs = dtReal * 1000;
      st.simT += dtMs * sf;

      const hoverF = clamp(TUNING.hover, 0, 100) / 50;
      const flightDur = Math.max(60, TUNING.flightMs);

      let p = 1;
      if (st.flight) p = clamp((st.simT - st.flight.t0) / flightDur, 0, 1);

      const hoverIdx = st.realOver ? st.realHover : -1;

      const ga = cachedGeom[Math.min(st.active, N - 1)] || { l: 0, w: 0, mid: 18, h: 36 };
      const tx = ga.l - P.dotGap - P.dotSize / 2;
      const ty = ga.mid + TUNING.dotYOffset;
      let x = tx;
      let y = ty;
      let sx = 1;
      let sy = 1;

      let activeMotion = false;

      const fl = st.flight;
      if (fl && p < 1 && !st.reduced) {
        activeMotion = true;
        x = lerp(fl.x0, tx, p);
        y = lerp(fl.y0, ty, p) - 4 * fl.h * p * (1 - p);

        const hopK = clamp(fl.h / Math.max(1, P.dotSize * 2.4), 0, 1);
        const k =
          clamp(Math.min(p, 1 - p) / 0.16, 0, 1) *
          hopK *
          (TUNING.stretch / 100);
        sx = 1 - 0.65 * k;
        sy = 1 + k;

        if (p < 0.12) {
          const q = (TUNING.takeoffSquash / 100) * (1 - p / 0.12);
          sx *= 1 + q;
          sy *= 1 - q;
        }
        st.lean = 0;
      } else {
        if (fl) {
          st.flight = null;
          st.landT = fl.t0 + flightDur;
          activeMotion = true;
        }

        let leanTarget = 0;
        if (hoverIdx >= 0 && hoverIdx !== st.active && hoverIdx < N && !st.reduced) {
          leanTarget = Math.sign(cachedGeom[hoverIdx].l - ga.l) * TUNING.lean * hoverF;
        }
        st.lean += (leanTarget - st.lean) * (1 - Math.exp(-Math.max(dtReal, 0.016) / 0.12));
        if (Math.abs(leanTarget - st.lean) > 0.02) activeMotion = true;
        else st.lean = leanTarget;
        x = tx + st.lean;

        const tl = st.simT - st.landT;
        if (tl >= 0 && tl < TUNING.landMs && !st.reduced) {
          activeMotion = true;
          const k = tl / TUNING.landMs;
          const L =
            (TUNING.landSquash / 100) *
            (1 - k) *
            (1 - k) *
            Math.cos(k * Math.PI * 1.5);
          sx = 1 + L;
          sy = 1 - L;
        }
      }

      st.dotX = x;
      st.dotY = y;

      const dot = dotRef.current;
      if (dot) {
        const r = P.dotSize / 2;
        dot.style.transform = `translate(${(x - r).toFixed(2)}px, ${(y - r).toFixed(
          2
        )}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
      }

      const tau = Math.max(1, TUNING.fadeMs) / 1000;
      const kf = dtReal > 0 ? 1 - Math.exp((-dtReal * 3) / tau) : 1;

      for (let j = 0; j < N; j++) {
        const tgt = j === st.active ? 1 : j === hoverIdx ? Math.min(1, hoverF) : 0;
        const nextLit = st.reduced ? tgt : lerp(st.lit[j] ?? tgt, tgt, kf);
        if (Math.abs(nextLit - tgt) > 0.005) activeMotion = true;
        st.lit[j] = Math.abs(nextLit - tgt) <= 0.005 ? tgt : nextLit;
        const c = mixColor(P.inactiveColor, P.activeColor, clamp(st.lit[j], 0, 1));
        const el = labelRefs.current[j];
        if (el && st.colors[j] !== c) {
          el.style.color = c;
          st.colors[j] = c;
        }
      }

      return activeMotion || st.realOver;
    };

    measureAll();
    tick(0);

    let raf = 0;
    let last = -1;
    let visible = true;

    const loop = (now: number) => {
      if (!visible) {
        raf = 0;
        return;
      }
      const dt = last < 0 ? 0 : Math.min(1 / 20, (now - last) / 1000);
      last = now;
      const keepRunning = tick(dt);
      if (keepRunning) {
        raf = requestAnimationFrame(loop);
      } else {
        raf = 0;
        last = -1;
      }
    };

    const wake = () => {
      if (!visible || raf) return;
      last = -1;
      raf = requestAnimationFrame(loop);
    };
    st.wake = wake;

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) {
        measureAll();
        tick(0);
        wake();
      }
    });

    const ro = new ResizeObserver(() => {
      measureAll();
      tick(0);
    });

    if (rootRef.current) {
      io.observe(rootRef.current);
      ro.observe(rootRef.current);
    }

    const onUp = () => {
      st.downIdx = -1;
    };
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      st.select = null;
      st.wake = null;
    };
  }, []);

  // Sync external route changes (e.g., sidebar, BrowserView quote, modal links)
  useEffect(() => {
    const st = stRef.current;
    if (st?.select && activeIndex !== st.active) {
      st.select(activeIndex);
    }
  }, [activeIndex]);

  // Force label color & tab geometry refresh when theme or translated labels change
  const labelsSignature = items.map((i) => i.label).join('|');
  useEffect(() => {
    const st = stRef.current;
    if (!st) return;
    st.colors = Array.from({ length: items.length }, () => '');
    const id = window.requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
      st.wake?.();
    });
    return () => window.cancelAnimationFrame(id);
  }, [activeColor, inactiveColor, items.length, labelsSignature]);

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = (idx + 1) % items.length;
      onChange(items[next].id);
      labelRefs.current[next]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = (idx - 1 + items.length) % items.length;
      onChange(items[prev].id);
      labelRefs.current[prev]?.focus();
    }
  };

  const st = stRef.current!;
  const slotW = Math.max(0, dotSize + dotGap + dotLead);

  return (
    <div
      ref={rootRef}
      role="tablist"
      aria-label={ariaLabel}
      onPointerEnter={() => {
        st.realOver = true;
        st.wake?.();
      }}
      onPointerLeave={() => {
        st.realOver = false;
        st.realHover = -1;
        st.wake?.();
      }}
      className={`relative inline-flex items-center h-full select-none whitespace-nowrap ${className}`}
    >
      {items.map((item, i) => {
        const isActive = i === activeIndex;
        return (
          <React.Fragment key={item.id}>
            {/* Fixed slot space so neighbor tabs never shift horizontally on switch */}
            <span
              ref={(el) => {
                spacerRefs.current[i] = el;
              }}
              aria-hidden="true"
              style={{
                display: 'inline-block',
                flex: 'none',
                height: 1,
                marginLeft: i > 0 ? Math.max(8, wordGap - slotW) : 0,
                width: slotW,
              }}
            />
            <button
              ref={(el) => {
                labelRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              onPointerEnter={() => {
                st.realHover = i;
                st.wake?.();
              }}
              onPointerLeave={() => {
                if (st.realHover === i) st.realHover = -1;
                st.wake?.();
              }}
              onPointerDown={() => {
                st.downIdx = i;
              }}
              onKeyDown={(e) => handleKeyDown(e, i)}
              onClick={() => {
                if (st.select) st.select(i);
                onChange(item.id);
              }}
              style={{
                color: isActive ? activeColor : inactiveColor,
              }}
              className="relative inline-flex items-center py-2 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded-sm bg-transparent border-0"
            >
              {item.label}
            </button>
          </React.Fragment>
        );
      })}
      <div
        ref={dotRef}
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: dotSize,
          height: dotSize,
          borderRadius: '50%',
          background: dotColor,
          pointerEvents: 'none',
          willChange: 'transform',
          transformOrigin: '50% 50%',
        }}
      />
    </div>
  );
};
