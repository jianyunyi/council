import React, { useEffect, useRef, useState } from 'react';
import { isAppReducedMotion } from '../utils/motion';
import { useI18n } from '../utils/i18n';

type EyeStyle = 'dots' | 'slant' | 'squares';

interface EyeTrackerProps {
  collapsed?: boolean;
  activeCount?: number;
  styleIdx?: number;
  onCycleStyle?: () => void;
}

const EYE_STYLES: EyeStyle[] = ['dots', 'slant', 'squares'];

const EYE_STYLE_LABEL: Record<EyeStyle, { zh: string; en: string }> = {
  dots: { zh: '圆眸', en: 'Dots' },
  slant: { zh: '锐眼', en: 'Slant' },
  squares: { zh: '像素', en: 'Pixel' },
};

export const EyeTracker: React.FC<EyeTrackerProps> = ({
  collapsed = false,
  activeCount = 4,
  styleIdx,
  onCycleStyle,
}) => {
  const { t } = useI18n();
  const [internalStyleIdx, setInternalStyleIdx] = useState(0);
  const [blinking, setBlinking] = useState(false);

  const eyeStyleIdx = styleIdx !== undefined ? styleIdx % EYE_STYLES.length : internalStyleIdx;

  const housingRef = useRef<HTMLButtonElement | null>(null);
  const eyesGroupRef = useRef<HTMLDivElement | null>(null);
  const leftPupilRef = useRef<HTMLSpanElement | null>(null);
  const rightPupilRef = useRef<HTMLSpanElement | null>(null);

  const stateRef = useRef({
    x: 0,
    y: 0,
    tx: 0,
    ty: 0,
    vx: 0,
    vy: 0,
    rafId: null as number | null,
    lastTime: 0,
  });

  const eyeStyle = EYE_STYLES[eyeStyleIdx];

  // Periodic natural blink
  useEffect(() => {
    if (isAppReducedMotion()) return;
    const timer = window.setInterval(() => {
      setBlinking(true);
      window.setTimeout(() => setBlinking(false), 140);
    }, 4600);
    return () => window.clearInterval(timer);
  }, []);

  // Cursor-tracking damped spring with idle-sleeping rAF
  useEffect(() => {
    const applyDom = (nx: number, ny: number) => {
      const lookRangeX = collapsed ? 2.8 : 4.2;
      const lookRangeY = collapsed ? 2.2 : 3.2;
      const px = (nx * lookRangeX).toFixed(2);
      const py = (ny * lookRangeY).toFixed(2);

      if (leftPupilRef.current) {
        leftPupilRef.current.style.transform = `translate3d(${px}px, ${py}px, 0)`;
      }
      if (rightPupilRef.current) {
        rightPupilRef.current.style.transform = `translate3d(${px}px, ${py}px, 0)`;
      }
      if (eyesGroupRef.current) {
        const tiltX = (-ny * 10).toFixed(2);
        const tiltY = (nx * 12).toFixed(2);
        eyesGroupRef.current.style.transform = `perspective(160px) rotateX(${tiltX}deg) rotateY(${tiltY}deg)`;
      }
    };

    const ensureLoop = () => {
      const st = stateRef.current;
      if (st.rafId !== null) return;
      st.lastTime = performance.now();

      const tick = (now: number) => {
        const dt = Math.min((now - st.lastTime) / 1000, 1 / 30);
        st.lastTime = now;

        // Playful Bencho-inspired spring with slight overshoot
        const k = 260;
        const c = 21;
        const ax = -k * (st.x - st.tx) - c * st.vx;
        const ay = -k * (st.y - st.ty) - c * st.vy;
        st.vx += ax * dt;
        st.vy += ay * dt;
        st.x += st.vx * dt;
        st.y += st.vy * dt;

        applyDom(st.x, st.y);

        const settled =
          Math.abs(st.x - st.tx) < 0.004 &&
          Math.abs(st.y - st.ty) < 0.004 &&
          Math.abs(st.vx) < 0.004 &&
          Math.abs(st.vy) < 0.004;

        if (settled) {
          st.x = st.tx;
          st.y = st.ty;
          st.vx = 0;
          st.vy = 0;
          applyDom(st.x, st.y);
          st.rafId = null;
        } else {
          st.rafId = requestAnimationFrame(tick);
        }
      };

      st.rafId = requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isAppReducedMotion()) return;
      const el = housingRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const maxDist = 260;
      const dist = Math.hypot(dx, dy);
      const scale = dist > 0 ? Math.min(1, dist / maxDist) / dist : 0;
      stateRef.current.tx = dx * scale;
      stateRef.current.ty = dy * scale;
      ensureLoop();
    };

    const onPointerLeaveWindow = () => {
      stateRef.current.tx = 0;
      stateRef.current.ty = 0;
      ensureLoop();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onPointerLeaveWindow);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', onPointerLeaveWindow);
      if (stateRef.current.rafId !== null) {
        cancelAnimationFrame(stateRef.current.rafId);
        stateRef.current.rafId = null;
      }
    };
  }, [collapsed]);

  const handleCycleStyle = () => {
    setBlinking(true);
    window.setTimeout(() => setBlinking(false), 150);
    if (onCycleStyle) {
      onCycleStyle();
    } else {
      setInternalStyleIdx((prev) => (prev + 1) % EYE_STYLES.length);
    }
  };

  const scleraShapeClass =
    eyeStyle === 'squares'
      ? 'w-[12px] h-[12px] rounded-[3.5px]'
      : eyeStyle === 'slant'
      ? 'w-[13px] h-[10px] rounded-full'
      : 'w-[12px] h-[12px] rounded-full';

  const pupilShapeClass =
    eyeStyle === 'squares'
      ? 'w-[5.5px] h-[5.5px] rounded-[1.5px]'
      : 'w-[5.5px] h-[5.5px] rounded-full';

  return (
    <div
      className={
        collapsed
          ? 'flex items-center justify-center w-full'
          : 'flex items-center gap-2.5 min-w-0 flex-1'
      }
    >
      <button
        ref={housingRef}
        type="button"
        onClick={handleCycleStyle}
        title={`${t('点击切换眼神', 'Click to switch eye style')}: ${t(EYE_STYLE_LABEL[eyeStyle].zh, EYE_STYLE_LABEL[eyeStyle].en)}`}
        aria-label={`Eye tracker widget, style ${eyeStyle}, click to switch`}
        className={`group/eye press-scale relative flex items-center justify-center shrink-0 rounded-[14px] bg-[var(--fill-2)] hover:bg-[var(--fill-3)] border border-[var(--border-hairline)] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] cursor-pointer transition-colors ${
          collapsed ? 'w-[40px] h-[34px]' : 'h-9 px-2.5'
        }`}
      >
        <div
          ref={eyesGroupRef}
          className={`flex items-center ${collapsed ? 'gap-1' : 'gap-1.5'} transition-transform duration-150 ${
            blinking ? 'scale-y-[0.12]' : 'scale-y-100'
          }`}
        >
          {/* Left Eye */}
          <span
            className={`relative grid place-items-center bg-white dark:bg-[#F4F6F8] shadow-inner overflow-hidden transition-all duration-150 ${
              collapsed ? 'w-[10px] h-[10px] rounded-full' : scleraShapeClass
            } ${eyeStyle === 'slant' && !collapsed ? 'rotate-[10deg]' : ''}`}
          >
            <span
              ref={leftPupilRef}
              className={`relative block bg-[#0B0C0E] ${
                collapsed ? 'w-[4.5px] h-[4.5px] rounded-full' : pupilShapeClass
              }`}
            >
              <span
                aria-hidden="true"
                className="absolute top-[0.5px] right-[0.5px] w-[1.8px] h-[1.8px] rounded-full bg-[#00C29F]"
              />
            </span>
          </span>

          {/* Right Eye */}
          <span
            className={`relative grid place-items-center bg-white dark:bg-[#F4F6F8] shadow-inner overflow-hidden transition-all duration-150 ${
              collapsed ? 'w-[10px] h-[10px] rounded-full' : scleraShapeClass
            } ${eyeStyle === 'slant' && !collapsed ? '-rotate-[10deg]' : ''}`}
          >
            <span
              ref={rightPupilRef}
              className={`relative block bg-[#0B0C0E] ${
                collapsed ? 'w-[4.5px] h-[4.5px] rounded-full' : pupilShapeClass
              }`}
            >
              <span
                aria-hidden="true"
                className="absolute top-[0.5px] right-[0.5px] w-[1.8px] h-[1.8px] rounded-full bg-[#00C29F]"
              />
            </span>
          </span>
        </div>
      </button>

      {!collapsed && (
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-semibold text-[var(--text-primary)] tracking-tight truncate leading-tight">
            {t('眼球守望', 'Eye Watcher')}
          </div>
          <div className="text-[10.5px] text-[var(--text-muted)] truncate tabular-nums leading-tight mt-0.5">
            {t(
              `${EYE_STYLE_LABEL[eyeStyle].zh} · ${activeCount} AI 启用`,
              `${EYE_STYLE_LABEL[eyeStyle].en} · ${activeCount} active`
            )}
          </div>
        </div>
      )}
    </div>
  );
};
