import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Activity, ExternalLink } from 'lucide-react';
import { PullRequestItem, ThemeMode } from '../types/council';
import { getFallbackPrProgress } from '../utils/githubSync';
import { isAppReducedMotion } from '../utils/motion';
import { useI18n } from '../utils/i18n';

interface PrProgressMorphCardProps {
  pullRequest: PullRequestItem;
  theme?: ThemeMode;
  label?: string;
}

const RELEASE = { w: 587, h: 403 };
const ROUTE = { ax: 47, ay: 178, cx: 293.5, cy: 178, bx: 540, by: 178 };
const STAGES = [ROUTE.ax, ROUTE.cx, ROUTE.bx];
const ROUTE_D = `M${ROUTE.ax} ${ROUTE.ay} Q${ROUTE.cx} ${ROUTE.cy} ${ROUTE.bx} ${ROUTE.by}`;
const COLUMN = Array.from({ length: 20 }, (_, i) => i);

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

function smoothstep(a: number, b: number, x: number) {
  if (a === b) return x >= b ? 1 : 0;
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * clamp(x1, 0, 1);
  const bx = 3 * (clamp(x2, 0, 1) - clamp(x1, 0, 1)) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sx(t) - x;
      if (Math.abs(err) < 1e-5 && t >= 0 && t <= 1) return sy(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 40; i++) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-5) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sy(t);
  };
}

const openEase = cubicBezier(0.22, 1, 0.36, 1);
const closeEase = cubicBezier(0.65, 0, 0.35, 1);

/**
 * Interactive port of Originkit's "Button Morph Card" tailored for real-time PR progress.
 * Morphs seamlessly from the trigger pill's exact screen coordinates into a full release/CI card.
 */
export const PrProgressMorphCard: React.FC<PrProgressMorphCardProps> = ({
  pullRequest,
  theme = 'dark',
  label,
}) => {
  const { t } = useI18n();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [mounted, setMounted] = useState(false);
  const [originRect, setOriginRect] = useState<DOMRect | null>(null);
  const [cardScale, setCardScale] = useState(1);

  const boxRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const hlRef = useRef<HTMLDivElement>(null);
  const solidRef = useRef<SVGPathElement>(null);
  const markerRef = useRef<HTMLDivElement>(null);
  const digitRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const progress = getFallbackPrProgress(pullRequest);
  const displayLabel = label || t(`PR #${pullRequest.number} 进度`, `PR #${pullRequest.number} Progress`);
  const digits = String(clamp(Math.round(progress.countValue), 0, 999))
    .split('')
    .map(Number);

  const isDark = theme === 'dark';
  const palette = isDark
    ? {
        cardBg: '#1A1D23',
        border: '#2C3038',
        text: '#D9D8D6',
        muted: '#998989',
        dash: '#565A64',
        closeBg: '#32363E',
        closeIcon: '#C8C5C2',
        glow: 'rgba(255,255,255,0.08)',
      }
    : {
        cardBg: '#FFFFFF',
        border: '#E4E4E7',
        text: '#18181B',
        muted: '#71717A',
        dash: '#D4D4D8',
        closeBg: '#F4F4F5',
        closeIcon: '#52525B',
        glow: 'rgba(15,23,42,0.05)',
      };

  const statusColor =
    progress.statusTone === 'error'
      ? isDark
        ? '#F87171'
        : '#DC2626'
      : progress.statusTone === 'warning'
      ? isDark
        ? '#FBBF24'
        : '#D97706'
      : '#3CC65A';

  const animRef = useRef({
    u: 0,
    dir: 1 as 1 | -1,
    rollP: 0,
    closing: false,
    px: 0,
    py: 0,
    sx: 0,
    sy: 0,
    ov: 0,
    overT: 0,
    reduced: false,
    lw: 112,
    lh: 22,
  });

  useLayoutEffect(() => {
    const updateSize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const maxW = vw * 0.92;
      const maxH = vh * 0.84;
      const scale = Math.min(1, maxW / RELEASE.w, maxH / RELEASE.h);
      setCardScale(Math.max(0.52, scale));
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const handleOpen = () => {
    const rect = triggerRef.current?.getBoundingClientRect() ?? null;
    setOriginRect(rect);
    const reduced = isAppReducedMotion();
    animRef.current.reduced = reduced;
    animRef.current.u = reduced ? 1 : 0;
    animRef.current.dir = 1;
    animRef.current.rollP = reduced ? 1 : 0;
    animRef.current.closing = false;
    setMounted(true);
  };

  const handleClose = () => {
    if (!mounted || animRef.current.closing) return;
    if (animRef.current.reduced) {
      setMounted(false);
      return;
    }
    // Refresh trigger rect in case viewport scrolled/resized
    const latestRect = triggerRef.current?.getBoundingClientRect();
    if (latestRect) setOriginRect(latestRect);
    animRef.current.closing = true;
    animRef.current.dir = -1;
  };

  useEffect(() => {
    if (!mounted) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mounted]);

  useEffect(() => {
    if (!mounted) return;
    const st = animRef.current;
    let raf = 0;
    let last = performance.now();

    const targetW = RELEASE.w * cardScale;
    const targetH = RELEASE.h * cardScale;
    const targetLeft = (window.innerWidth - targetW) / 2;
    const targetTop = (window.innerHeight - targetH) / 2;

    const startRect = originRect ?? {
      left: window.innerWidth / 2 - 72,
      top: window.innerHeight / 2 - 20,
      width: 144,
      height: 40,
    };

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 1 / 20);
      last = now;
      const ms = dt * 1000;

      if (st.reduced) {
        st.u = st.closing ? 0 : 1;
        st.rollP = st.closing ? 0 : 1;
      } else if (st.dir > 0) {
        st.u = Math.min(1, st.u + ms / 360);
      } else {
        st.u = Math.max(0, st.u - ms / 240);
      }

      const e = st.dir > 0 ? openEase(st.u) : 1 - closeEase(1 - st.u);

      if (!st.reduced) {
        const rollTarget = st.dir > 0 && e > 0.48 ? 1 : 0;
        const rate = ms / 640;
        st.rollP =
          rollTarget > st.rollP
            ? Math.min(1, st.rollP + rate)
            : Math.max(0, st.rollP - rate * 2.2);
      }

      // Pointer spotlight & 3D tilt easing
      st.ov += (st.overT - st.ov) * (1 - Math.exp(-dt * 8));
      st.sx += (st.px - st.sx) * (1 - Math.exp(-dt * 10));
      st.sy += (st.py - st.sy) * (1 - Math.exp(-dt * 10));

      const bw = lerp(startRect.width, targetW, e);
      const bh = lerp(startRect.height, targetH, e);
      const left = lerp(startRect.left, targetLeft, e);
      const top = lerp(startRect.top, targetTop, e);
      const r = lerp(startRect.height / 2, 24 * cardScale, e);

      const cx = left + bw / 2;
      const cy = top + bh / 2;
      const nx = clamp((st.sx - cx) / Math.max(1, targetW / 2), -1, 1);
      const ny = clamp((st.sy - cy) / Math.max(1, targetH / 2), -1, 1);
      const tilt = 2.5 * st.ov * e;

      if (backdropRef.current) {
        backdropRef.current.style.opacity = String(clamp(e, 0, 1));
      }

      if (boxRef.current) {
        boxRef.current.style.left = `${left}px`;
        boxRef.current.style.top = `${top}px`;
        boxRef.current.style.width = `${bw}px`;
        boxRef.current.style.height = `${bh}px`;
        boxRef.current.style.borderRadius = `${r}px`;
        boxRef.current.style.transform = `perspective(1400px) rotateX(${-ny * tilt}deg) rotateY(${nx * tilt}deg)`;
      }

      // Body fade + blur + scale
      const b = smoothstep(0.32, 1, e);
      if (bodyRef.current) {
        bodyRef.current.style.left = `${(bw - targetW) / 2}px`;
        bodyRef.current.style.top = `${(bh - targetH) / 2}px`;
        bodyRef.current.style.opacity = String(b);
        bodyRef.current.style.filter = `blur(${(6 * cardScale * (1 - b)).toFixed(2)}px)`;
        bodyRef.current.style.transform = `scale(${lerp(0.92, 1, b)})`;
        bodyRef.current.style.pointerEvents = b > 0.6 ? 'auto' : 'none';
      }

      // Label glides from pill center to card top-left title slot
      if (labelRef.current) {
        const lw = labelRef.current.offsetWidth || st.lw;
        const lh = labelRef.current.offsetHeight || st.lh;
        const el = smoothstep(0.06, 0.52, e);
        const lx = lerp((bw - lw) / 2, 35 * cardScale, el);
        const ly = lerp((bh - lh) / 2, 48 * cardScale - lh / 2, el);
        const titleScale = lerp(0.76, 1, el);
        labelRef.current.style.transform = `translate(${lx}px, ${ly}px) scale(${titleScale})`;
      }

      // Radial cursor glow
      if (hlRef.current) {
        const hx = st.sx - left;
        const hy = st.sy - top;
        const rad = Math.max(bw, bh) * 0.6;
        hlRef.current.style.background = `radial-gradient(${rad}px circle at ${hx}px ${hy}px, ${palette.glow}, transparent 72%)`;
        hlRef.current.style.opacity = String(st.ov * e);
      }

      // Route progress & odometer rolling digits
      const rp = easeOutCubic(clamp(st.rollP, 0, 1));
      const prog = clamp(progress.routeProgress, 0, 100) * rp;
      const t = prog / 100;
      const mx =
        (1 - t) * (1 - t) * ROUTE.ax + 2 * (1 - t) * t * ROUTE.cx + t * t * ROUTE.bx;
      const my =
        (1 - t) * (1 - t) * ROUTE.ay + 2 * (1 - t) * t * ROUTE.cy + t * t * ROUTE.by;

      if (solidRef.current) {
        solidRef.current.setAttribute('stroke-dasharray', `${prog} 100`);
      }
      if (markerRef.current) {
        markerRef.current.style.left = `${mx * cardScale}px`;
        markerRef.current.style.top = `${my * cardScale}px`;
      }

      const step = 0.2 / Math.max(1, digits.length - 1);
      digits.forEach((d, i) => {
        const el = digitRefs.current[i];
        if (!el) return;
        const val = d + 10 * (1 - easeOutCubic(clamp(st.rollP * 1.2 - i * step, 0, 1)));
        el.style.transform = `translateY(${-val * 1.15}em)`;
      });

      if (st.closing && st.u <= 0) {
        setMounted(false);
        return;
      }

      const settled =
        ((!st.closing && st.u >= 1 && st.rollP >= 1) || st.reduced) &&
        Math.abs(st.overT - st.ov) < 0.002 &&
        Math.abs(st.px - st.sx) < 0.25 &&
        Math.abs(st.py - st.sy) < 0.25;

      if (settled && st.overT === 0) {
        raf = 0;
        return;
      }

      raf = requestAnimationFrame(tick);
    };

    const wake = () => {
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };

    const box = boxRef.current;
    const onBoxPointerMove = () => wake();
    const onBoxPointerEnter = () => wake();
    const onBoxPointerLeave = () => wake();
    box?.addEventListener('pointermove', onBoxPointerMove);
    box?.addEventListener('pointerenter', onBoxPointerEnter);
    box?.addEventListener('pointerleave', onBoxPointerLeave);

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      box?.removeEventListener('pointermove', onBoxPointerMove);
      box?.removeEventListener('pointerenter', onBoxPointerEnter);
      box?.removeEventListener('pointerleave', onBoxPointerLeave);
    };
  }, [mounted, originRect, cardScale, progress.routeProgress, digits.join(','), palette.glow]);

  const u = cardScale;
  const reached = (x: number) =>
    (x - ROUTE.ax) / (ROUTE.bx - ROUTE.ax) <= clamp(progress.routeProgress, 0, 100) / 100 + 0.001;

  const targetW = RELEASE.w * u;
  const targetH = RELEASE.h * u;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleOpen}
        className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)] cursor-pointer whitespace-nowrap"
      >
        <Activity className="w-3.5 h-3.5 shrink-0" style={{ color: statusColor }} />
        <span>{displayLabel}</span>
      </button>

      {mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-50"
            role="dialog"
            aria-modal="true"
            aria-label={t(`${displayLabel} 详情`, `${displayLabel} details`)}
            onPointerMove={(e) => {
              animRef.current.px = e.clientX;
              animRef.current.py = e.clientY;
              if (animRef.current.overT === 0 && animRef.current.ov < 0.02) {
                animRef.current.sx = e.clientX;
                animRef.current.sy = e.clientY;
              }
              animRef.current.overT = 1;
            }}
            onPointerLeave={() => {
              animRef.current.overT = 0;
            }}
          >
            {/* Backdrop */}
            <div
              ref={backdropRef}
              onClick={handleClose}
              style={{
                position: 'fixed',
                inset: 0,
                backgroundColor: isDark ? 'rgba(0,0,0,0.62)' : 'rgba(15,23,42,0.34)',
                opacity: 0,
              }}
            />

            {/* Single morphing pill -> card container */}
            <div
              ref={boxRef}
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                left: originRect ? originRect.left : window.innerWidth / 2 - 72,
                top: originRect ? originRect.top : window.innerHeight / 2 - 20,
                width: originRect ? originRect.width : 144,
                height: originRect ? originRect.height : 40,
                borderRadius: originRect ? originRect.height / 2 : 20,
                overflow: 'hidden',
                backgroundColor: palette.cardBg,
                boxShadow: `inset 0 0 0 1px ${palette.border}`,
                transformOrigin: '50% 50%',
                willChange: 'transform, width, height, left, top, border-radius',
                color: palette.text,
              }}
            >
              {/* Card Body */}
              <div
                ref={bodyRef}
                style={{
                  position: 'absolute',
                  width: targetW,
                  height: targetH,
                  transformOrigin: '50% 50%',
                  opacity: 0,
                }}
              >
                {/* SVG Progress Route Track */}
                <svg
                  width={targetW}
                  height={targetH}
                  viewBox={`0 0 ${RELEASE.w} ${RELEASE.h}`}
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    overflow: 'visible',
                    pointerEvents: 'none',
                  }}
                >
                  <path
                    d={ROUTE_D}
                    fill="none"
                    stroke={palette.dash}
                    strokeWidth={3}
                    strokeDasharray="2 7"
                    strokeLinecap="round"
                  />
                  <path
                    ref={solidRef}
                    d={ROUTE_D}
                    fill="none"
                    stroke={palette.text}
                    strokeWidth={3}
                    strokeLinecap="round"
                    pathLength={100}
                    strokeDasharray="0 100"
                  />
                  {STAGES.map((x, i) =>
                    reached(x) ? (
                      <circle key={i} cx={x} cy={ROUTE.ay} r={6} fill={palette.text} />
                    ) : (
                      <circle
                        key={i}
                        cx={x}
                        cy={ROUTE.ay}
                        r={6}
                        fill={palette.cardBg}
                        stroke={palette.dash}
                        strokeWidth={2.5}
                      />
                    )
                  )}
                </svg>

                {/* Close Button */}
                <button
                  type="button"
                  aria-label={t('关闭 PR 进度卡片', 'Close PR progress card')}
                  onClick={handleClose}
                  className="cursor-pointer transition-opacity hover:opacity-85"
                  style={{
                    position: 'absolute',
                    left: (542 - 21.5) * u,
                    top: (44 - 21.5) * u,
                    width: 43 * u,
                    height: 43 * u,
                    borderRadius: '50%',
                    background: palette.closeBg,
                    display: 'grid',
                    placeItems: 'center',
                    border: 'none',
                  }}
                >
                  <svg
                    width={14 * u}
                    height={14 * u}
                    viewBox="0 0 14 14"
                    fill="none"
                    style={{ display: 'block' }}
                  >
                    <path
                      d="M2 2L12 12M12 2L2 12"
                      stroke={palette.closeIcon}
                      strokeWidth={2.4}
                      strokeLinecap="round"
                    />
                  </svg>
                </button>

                {/* Repo & Branch/SHA Subtitle Row */}
                <div
                  style={{
                    position: 'absolute',
                    left: 35 * u,
                    top: 104 * u,
                    transform: 'translateY(-50%)',
                    fontSize: 18 * u,
                    fontWeight: 500,
                    color: palette.muted,
                    maxWidth: 260 * u,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {pullRequest.repo || 'ai-council/workspace'}
                </div>

                <div
                  style={{
                    position: 'absolute',
                    left: 552 * u,
                    top: 104 * u,
                    transform: 'translate(-100%, -50%)',
                    fontSize: 17 * u,
                    fontWeight: 500,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    color: palette.muted,
                    maxWidth: 260 * u,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {pullRequest.baseBranch} · {pullRequest.headSha || 'local'}
                </div>

                {/* Moving Ring Marker */}
                <div
                  ref={markerRef}
                  style={{
                    position: 'absolute',
                    left: ROUTE.ax * u,
                    top: ROUTE.ay * u,
                    width: 22 * u,
                    height: 22 * u,
                    transform: 'translate(-50%, -50%)',
                    pointerEvents: 'none',
                  }}
                >
                  <svg
                    width={22 * u}
                    height={22 * u}
                    viewBox="0 0 22 22"
                    style={{ display: 'block', overflow: 'visible' }}
                  >
                    <circle cx={11} cy={11} r={10} fill={palette.text} opacity={0.18} />
                    <circle
                      cx={11}
                      cy={11}
                      r={5.5}
                      fill={palette.cardBg}
                      stroke={palette.text}
                      strokeWidth={3}
                    />
                  </svg>
                </div>

                {/* 3 Stage Labels */}
                <div
                  style={{
                    position: 'absolute',
                    left: 35 * u,
                    top: 222 * u,
                    transform: 'translateY(-50%)',
                    fontSize: 21 * u,
                    fontWeight: 600,
                    color: palette.text,
                  }}
                >
                  {progress.stage1Label}
                </div>
                <div
                  style={{
                    position: 'absolute',
                    left: 293.5 * u,
                    top: 222 * u,
                    transform: 'translate(-50%, -50%)',
                    fontSize: 21 * u,
                    fontWeight: 600,
                    color: palette.text,
                  }}
                >
                  {progress.stage2Label}
                </div>
                <div
                  style={{
                    position: 'absolute',
                    left: 552 * u,
                    top: 222 * u,
                    transform: 'translate(-100%, -50%)',
                    fontSize: 21 * u,
                    fontWeight: 600,
                    color: reached(ROUTE.bx) ? palette.text : palette.muted,
                  }}
                >
                  {progress.stage3Label}
                </div>

                {/* 3 Stage Sub-Notes */}
                <div
                  style={{
                    position: 'absolute',
                    left: 35 * u,
                    top: 250 * u,
                    transform: 'translateY(-50%)',
                    fontSize: 17 * u,
                    color: palette.muted,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {progress.stage1Note}
                </div>
                <div
                  style={{
                    position: 'absolute',
                    left: 293.5 * u,
                    top: 250 * u,
                    transform: 'translate(-50%, -50%)',
                    fontSize: 17 * u,
                    color: palette.muted,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {progress.stage2Note}
                </div>
                <div
                  style={{
                    position: 'absolute',
                    left: 552 * u,
                    top: 250 * u,
                    transform: 'translate(-100%, -50%)',
                    fontSize: 17 * u,
                    color: palette.muted,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {progress.stage3Note}
                </div>

                {/* Live Status Dot + Label */}
                <div
                  style={{
                    position: 'absolute',
                    left: 35 * u,
                    top: 311 * u - 4 * u,
                    width: 8 * u,
                    height: 8 * u,
                    borderRadius: '50%',
                    backgroundColor: statusColor,
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    left: 49 * u,
                    top: 311 * u,
                    transform: 'translateY(-50%)',
                    fontSize: 19 * u,
                    fontWeight: 600,
                    color: statusColor,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {progress.statusText}
                </div>

                {/* Rolling Odometer Counter */}
                <div
                  style={{
                    position: 'absolute',
                    left: 35 * u,
                    top: 352 * u,
                    transform: 'translateY(-50%)',
                    fontSize: 25 * u,
                    fontWeight: 600,
                    color: palette.text,
                    lineHeight: '1.15em',
                    whiteSpace: 'nowrap',
                    display: 'flex',
                    alignItems: 'center',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  <span>{progress.countLabel}&nbsp;</span>
                  {digits.map((_, i) => (
                    <span
                      key={i}
                      style={{
                        display: 'inline-block',
                        height: '1.15em',
                        overflow: 'hidden',
                      }}
                    >
                      <span
                        ref={(el) => {
                          digitRefs.current[i] = el;
                        }}
                        style={{ display: 'block', transform: 'translateY(0em)' }}
                      >
                        {COLUMN.map((n) => (
                          <span
                            key={n}
                            style={{ display: 'block', height: '1.15em' }}
                          >
                            {n % 10}
                          </span>
                        ))}
                      </span>
                    </span>
                  ))}
                  <span>&nbsp;{progress.countUnit}</span>
                </div>

                {/* Bottom-right Meta + PR Tag */}
                <div
                  style={{
                    position: 'absolute',
                    left: 552 * u,
                    top: 320 * u,
                    transform: 'translate(-100%, -50%)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6 * u,
                    color: palette.muted,
                    fontSize: 18 * u,
                    fontWeight: 500,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <svg
                    width={16 * u}
                    height={16 * u}
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke={palette.muted}
                    strokeWidth={1.5}
                    style={{ display: 'block' }}
                  >
                    <circle cx="8" cy="8" r="6.5" />
                    <path d="M1.5 8h13M8 1.5c1.8 1.9 2.7 4 2.7 6.5S9.8 12.6 8 14.5C6.2 12.6 5.3 10.5 5.3 8S6.2 3.4 8 1.5z" />
                  </svg>
                  <span>{progress.metaRightLabel}</span>
                </div>

                <div
                  style={{
                    position: 'absolute',
                    left: 552 * u,
                    top: 356 * u,
                    transform: 'translate(-100%, -50%)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8 * u,
                    fontSize: 27 * u,
                    fontWeight: 700,
                    color: palette.text,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {pullRequest.htmlUrl && (
                    <a
                      href={pullRequest.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={t('在 GitHub 上打开', 'Open on GitHub')}
                      style={{ color: palette.muted, display: 'inline-flex' }}
                    >
                      <ExternalLink style={{ width: 17 * u, height: 17 * u }} />
                    </a>
                  )}
                  <span>PR #{pullRequest.number}</span>
                </div>
              </div>

              {/* Cursor Radial Glow */}
              <div
                ref={hlRef}
                style={{
                  position: 'absolute',
                  inset: 0,
                  pointerEvents: 'none',
                  opacity: 0,
                }}
              />

              {/* Gliding Label (pill center -> card top-left title) */}
              <div
                ref={labelRef}
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  whiteSpace: 'nowrap',
                  pointerEvents: 'none',
                  transformOrigin: 'left top',
                  fontSize: 23 * u,
                  fontWeight: 600,
                  letterSpacing: '-0.01em',
                  lineHeight: '1.2em',
                  color: palette.text,
                }}
              >
                {displayLabel}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
