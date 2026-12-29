import React, { useEffect, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { isAppReducedMotion } from '../utils/motion';

interface CopyStreamButtonProps {
  text: string;
  /** Card/bubble container that bounds the particle stream canvas */
  containerRef: React.RefObject<HTMLElement | null>;
  /** Exact text wrapper whose characters stream into the copy button */
  sourceRef: React.RefObject<HTMLElement | null>;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  ariaLabel?: string;
  title?: string;
}

interface GlyphParticle {
  ch: string;
  x0: number;
  y0: number;
  delay: number;
  fontSize: number;
  fontFamily: string;
}

const MAX_GLYPHS = 56;
const TRAVEL_MS = 560;
const STAGGER_SPAN_MS = 320;
const SWEEP_START_MS = 720;
const SWEEP_DURATION_MS = 560;
const DONE_HOLD_MS = 2400;

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to textarea copy below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    try {
      area.select();
      return document.execCommand('copy');
    } finally {
      area.remove();
    }
  } catch {
    return false;
  }
}

function cubicBezier(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

function cubicBezierTangent(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return 3 * u * u * (p1 - p0) + 6 * u * t * (p2 - p1) + 3 * t * t * (p3 - p2);
}

function sampleGlyphs(sourceEl: HTMLElement, containerRect: DOMRect): GlyphParticle[] {
  const walker = document.createTreeWalker(sourceEl, NodeFilter.SHOW_TEXT);
  const rawPositions: { node: Text; index: number; rect: DOMRect; font: CSSStyleDeclaration }[] = [];
  let current: Node | null;
  while ((current = walker.nextNode())) {
    const textNode = current as Text;
    const parent = textNode.parentElement;
    if (!parent) continue;
    const value = textNode.nodeValue || '';
    if (!value.trim()) continue;
    const style = getComputedStyle(parent);
    if (style.visibility === 'hidden' || style.display === 'none') continue;
    const range = document.createRange();
    for (let i = 0; i < value.length; i++) {
      if (/\s/.test(value[i])) continue;
      range.setStart(textNode, i);
      range.setEnd(textNode, i + 1);
      const rects = range.getClientRects();
      if (!rects.length) continue;
      const r = rects[0];
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.bottom < containerRect.top - 8 || r.top > containerRect.bottom + 8) continue;
      rawPositions.push({ node: textNode, index: i, rect: r, font: style });
      if (rawPositions.length >= 240) break;
    }
    range.detach?.();
    if (rawPositions.length >= 240) break;
  }

  if (!rawPositions.length) return [];
  const step = Math.max(1, Math.ceil(rawPositions.length / MAX_GLYPHS));
  const picked: GlyphParticle[] = [];
  for (let i = 0; i < rawPositions.length && picked.length < MAX_GLYPHS; i += step) {
    const item = rawPositions[i];
    const ch = (item.node.nodeValue || '')[item.index];
    const progress = picked.length / Math.max(1, Math.min(MAX_GLYPHS, Math.ceil(rawPositions.length / step)) - 1);
    picked.push({
      ch,
      x0: item.rect.left - containerRect.left + item.rect.width / 2,
      y0: item.rect.top - containerRect.top + item.rect.height / 2,
      delay: progress * STAGGER_SPAN_MS,
      fontSize: parseFloat(item.font.fontSize) || 13,
      fontFamily: item.font.fontFamily || 'sans-serif',
    });
  }
  return picked;
}

export const CopyStreamButton: React.FC<CopyStreamButtonProps> = ({
  text,
  containerRef,
  sourceRef,
  disabled = false,
  size = 'md',
  className = '',
  ariaLabel = 'Copy message',
  title = '复制内容',
}) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const [copied, setCopied] = useState(false);

  const stopAnimation = () => {
    cleanupRef.current?.();
    cleanupRef.current = null;
  };

  useEffect(() => {
    return () => {
      stopAnimation();
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const [copyFailed, setCopyFailed] = useState(false);
  const handleCopy = async () => {
    if (disabled || !text) return;
    const ok = await copyTextToClipboard(text);
    if (!buttonRef.current) return;
    setCopyFailed(!ok);

    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    stopAnimation();
    setCopied(false);
    if (!ok) return;

    const container = containerRef.current;
    const source = sourceRef.current;
    const btn = buttonRef.current;

    if (isAppReducedMotion() || !container || !source || !btn) {
      setCopied(true);
      resetTimerRef.current = window.setTimeout(() => setCopied(false), DONE_HOLD_MS);
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    if (containerRect.width < 10 || containerRect.height < 10) {
      setCopied(true);
      resetTimerRef.current = window.setTimeout(() => setCopied(false), DONE_HOLD_MS);
      return;
    }

    const glyphs = sampleGlyphs(source, containerRect);
    if (!glyphs.length) {
      setCopied(true);
      resetTimerRef.current = window.setTimeout(() => setCopied(false), DONE_HOLD_MS);
      return;
    }

    setCopied(false);

    const sourceRect = source.getBoundingClientRect();
    const prevContainerPosition = container.style.position;
    if (getComputedStyle(container).position === 'static') {
      container.style.position = 'relative';
    }

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.position = 'absolute';
    canvas.style.inset = '0';
    canvas.style.width = `${containerRect.width}px`;
    canvas.style.height = `${containerRect.height}px`;
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '20';
    canvas.width = Math.max(1, Math.round(containerRect.width * dpr));
    canvas.height = Math.max(1, Math.round(containerRect.height * dpr));
    container.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    const textColor = getComputedStyle(source).color || '#ffffff';

    // Clone source text as sibling inside container (avoid inheriting dimmed source opacity)
    const sweepClone = source.cloneNode(true) as HTMLElement;
    const stripInteractiveAttrs = (el: Element) => {
      el.removeAttribute('id');
      el.removeAttribute('data-testid');
      el.removeAttribute('role');
      el.removeAttribute('name');
    };
    stripInteractiveAttrs(sweepClone);
    sweepClone.querySelectorAll('[id],[data-testid],[role],[name]').forEach(stripInteractiveAttrs);
    sweepClone.setAttribute('aria-hidden', 'true');
    sweepClone.style.position = 'absolute';
    sweepClone.style.left = `${sourceRect.left - containerRect.left}px`;
    sweepClone.style.top = `${sourceRect.top - containerRect.top}px`;
    sweepClone.style.width = `${sourceRect.width}px`;
    sweepClone.style.height = `${sourceRect.height}px`;
    sweepClone.style.pointerEvents = 'none';
    sweepClone.style.userSelect = 'none';
    sweepClone.style.margin = '0';
    sweepClone.style.zIndex = '15';
    sweepClone.style.opacity = '0';
    container.appendChild(sweepClone);

    const prevOpacity = source.style.opacity;
    const prevTransition = source.style.transition;
    source.style.transition = 'opacity 180ms ease-out';
    source.style.opacity = '0.32';

    const targetX = btnRect.left - containerRect.left + btnRect.width / 2;
    const targetY = btnRect.top - containerRect.top + btnRect.height / 2;

    let rafId = 0;
    let checkShown = false;
    const start = performance.now();

    const cleanup = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      canvas.remove();
      sweepClone.remove();
      source.style.transition = prevTransition;
      source.style.opacity = prevOpacity;
      container.style.position = prevContainerPosition;
    };
    cleanupRef.current = cleanup;

    const frame = (now: number) => {
      const elapsed = now - start;
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, containerRect.width, containerRect.height);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        for (const g of glyphs) {
          const rawT = (elapsed - g.delay) / TRAVEL_MS;
          if (rawT < 0 || rawT > 1) continue;
          // Ease in-out cubic so letters peel smoothly and accelerate into the button
          const t =
            rawT < 0.5
              ? 4 * rawT * rawT * rawT
              : 1 - Math.pow(-2 * rawT + 2, 3) / 2;

          const cp1x = g.x0 + 36;
          const cp1y = g.y0 - 24;
          const cp2x = targetX + 18;
          const cp2y = (g.y0 + targetY) * 0.5 - 12;

          const x = cubicBezier(g.x0, cp1x, cp2x, targetX, t);
          const y = cubicBezier(g.y0, cp1y, cp2y, targetY, t);
          const dx = cubicBezierTangent(g.x0, cp1x, cp2x, targetX, t);
          const dy = cubicBezierTangent(g.y0, cp1y, cp2y, targetY, t);
          const angle = Math.atan2(dy, dx);
          const scale = 1 - 0.65 * t;
          const alpha = rawT < 0.12 ? rawT / 0.12 : rawT > 0.82 ? (1 - rawT) / 0.18 : 1;

          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(angle * 0.45);
          ctx.scale(scale, scale);
          ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
          ctx.fillStyle = textColor;
          ctx.font = `500 ${g.fontSize}px ${g.fontFamily}`;
          ctx.fillText(g.ch, 0, 0);
          ctx.restore();
        }
      }

      if (!checkShown && elapsed >= SWEEP_START_MS - 40) {
        checkShown = true;
        setCopied(true);
      }

      if (elapsed >= SWEEP_START_MS) {
        const sweepT = Math.min(1, (elapsed - SWEEP_START_MS) / SWEEP_DURATION_MS);
        const easedSweep = 1 - Math.pow(1 - sweepT, 2.4);
        const pct = easedSweep * 124;
        const mask = `linear-gradient(108deg, #000 0%, #000 ${Math.max(0, pct - 18).toFixed(1)}%, transparent ${pct.toFixed(1)}%)`;
        sweepClone.style.opacity = '1';
        sweepClone.style.maskImage = mask;
        sweepClone.style.webkitMaskImage = mask;
      }

      if (elapsed < SWEEP_START_MS + SWEEP_DURATION_MS + 30) {
        rafId = window.requestAnimationFrame(frame);
      } else {
        cleanup();
        cleanupRef.current = null;
        resetTimerRef.current = window.setTimeout(() => setCopied(false), DONE_HOLD_MS);
      }
    };

    rafId = window.requestAnimationFrame(frame);
  };

  const sizeClass = size === 'sm' ? 'w-6 h-6' : 'w-7 h-7';
  const iconClass = size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5';

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={handleCopy}
      disabled={disabled || !text}
      aria-label={ariaLabel}
      title={copyFailed ? '复制失败，请重试' : copied ? '已复制' : title}
      className={`press-scale inline-flex items-center justify-center rounded-full bg-[var(--fill-2)] hover:bg-[var(--fill-3)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer transition-transform duration-150 ${
        copied ? 'scale-105 text-emerald-600 dark:text-[#3ce085]' : ''
      } ${sizeClass} ${className}`}
    >
      {copyFailed ? <span role="status">复制失败</span> : copied ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={iconClass}
          aria-hidden="true"
        >
          <path d="M5 13l4 4L19 7" />
        </svg>
      ) : (
        <Copy className={iconClass} />
      )}
    </button>
  );
};
