import React, { useMemo, useRef, useState } from 'react';
import { motion, useInView, useReducedMotion } from 'framer-motion';
import {
  GLYPHS,
  KERN,
  STROKES,
  SIGNATURE_EM,
  SIGNATURE_REVEAL,
  SIGNATURE_BASE_SIZE,
  SIGNATURE_PEN_LEAD,
} from '../data/signatureGlyphs';

export interface SignatureProps {
  text?: string;
  ink?: string;
  penColor?: string;
  size?: number;
  duration?: number;
  stagger?: number;
  delay?: number;
  outline?: boolean;
  inset?: number;
  background?: string;
  autoPlay?: boolean;
  interactive?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

interface PlacedGlyph {
  d: string;
  x: number;
  ch: string;
}

function layoutSignature(text: string) {
  const placed: PlacedGlyph[] = [];
  let x = 0;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const chars = Array.from(text);

  chars.forEach((ch, i) => {
    const key = GLYPHS[ch] ? ch : '?';
    const g = GLYPHS[key];
    const [adv, d, x1, y1, x2, y2] = g;
    if (d !== undefined) {
      placed.push({ d, x, ch: key });
      left = Math.min(left, x + (x1 ?? 0));
      right = Math.max(right, x + (x2 ?? adv));
      top = Math.min(top, y1 ?? 0);
      bottom = Math.max(bottom, y2 ?? 0);
    }
    x += adv + (KERN[ch + (chars[i + 1] ?? '')] ?? 0);
  });

  if (!placed.length) {
    return {
      placed,
      box: { x: 0, y: -SIGNATURE_EM * 0.6, w: SIGNATURE_EM, h: SIGNATURE_EM * 0.8 },
    };
  }
  return { placed, box: { x: left, y: top, w: right - left, h: bottom - top } };
}

export const Signature: React.FC<SignatureProps> = ({
  text = 'AI Council',
  ink = 'currentColor',
  penColor,
  size = SIGNATURE_BASE_SIZE,
  duration = 1.8,
  stagger = 0,
  delay = 0,
  outline = true,
  inset = 16,
  background = 'transparent',
  autoPlay = false,
  interactive = true,
  className = '',
  style,
}) => {
  const reduce = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const inView = useInView(rootRef, { once: true, amount: 0.25 });
  const [take, setTake] = useState(0);
  const maskId = `sig-${React.useId().replace(/:/g, '')}`;

  const { placed, box } = useMemo(() => layoutSignature(text || ' '), [text]);

  // Order every stroke of every letter along one steady pen speed.
  const plan = useMemo(() => {
    let run = 0;
    const strokes = placed.map((g) =>
      (STROKES[g.ch] ?? []).map(([w, len, d]) => {
        const s = { w, len, d, at: run };
        run += len;
        return s;
      })
    );
    return { strokes, total: Math.max(1, run) };
  }, [placed]);

  const pad = SIGNATURE_EM * SIGNATURE_REVEAL * 0.5;
  const vb = `${box.x - pad} ${box.y - pad} ${box.w + pad * 2} ${box.h + pad * 2}`;
  const a = (box.w + pad * 2) / SIGNATURE_EM;
  const b = (box.h + pad * 2) / SIGNATURE_EM;

  const r = size / SIGNATURE_BASE_SIZE;
  const extent = (e: number) =>
    `min(${(e * size).toFixed(3)}px, ` +
    `(100cqw - ${2 * inset}px) * ${((r * e) / a).toFixed(5)}, ` +
    `(100cqh - ${2 * inset}px) * ${((r * e) / b).toFixed(5)}, ` +
    `100cqw * ${(e / a).toFixed(5)}, ` +
    `100cqh * ${(e / b).toFixed(5)})`;

  const shouldPlay = Boolean(reduce || autoPlay || inView);
  const activePenColor = penColor || ink;

  const replay = () => {
    if (!interactive || reduce) return;
    setTake((t) => t + 1);
  };

  const variants = {
    hidden: { pathLength: 0, opacity: 0 },
    visible: { pathLength: 1, opacity: 1 },
  };

  const speed = plan.total / Math.max(0.05, duration);
  const timing = (letter: number, s: { len: number; at: number }, lead = 0) => {
    if (reduce) return { duration: 0 };
    const start = Math.max(0, delay + s.at / speed + letter * stagger - lead);
    return {
      pathLength: {
        delay: start,
        duration: Math.max(0.001, s.len / speed),
        ease: 'linear' as const,
      },
      opacity: { delay: start, duration: 0.001 },
    };
  };

  const region = {
    x: box.x - pad,
    y: box.y - pad,
    width: box.w + pad * 2,
    height: box.h + pad * 2,
  };

  const done = { hidden: { opacity: 0 }, visible: { opacity: 1 } };
  const letterEnd = (i: number) => {
    const st = plan.strokes[i];
    const last = st[st.length - 1];
    return { len: 0, at: last ? last.at + last.len : 0 };
  };

  return (
    <div
      ref={rootRef}
      role={interactive ? 'button' : 'img'}
      tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? `Signature: ${text}. Click to sign again.` : `Signature: ${text}`}
      onClick={interactive ? replay : undefined}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                replay();
              }
            }
          : undefined
      }
      className={className}
      style={{
        width: '100%',
        height: '100%',
        ...style,
        boxSizing: 'border-box',
        containerType: 'size',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background,
        cursor: interactive && !reduce ? 'pointer' : 'inherit',
        outline: 'none',
        userSelect: 'none',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <div style={{ flex: 'none', width: extent(a), height: extent(b) }}>
        <motion.svg
          key={take}
          viewBox={vb}
          preserveAspectRatio="xMidYMid meet"
          initial={reduce ? 'visible' : 'hidden'}
          animate={shouldPlay ? 'visible' : 'hidden'}
          style={{ display: 'block', width: '100%', height: '100%', overflow: 'visible' }}
          aria-hidden="true"
        >
          <defs>
            {placed.map((g, i) => (
              <mask key={i} id={`${maskId}-${i}`} maskUnits="userSpaceOnUse" {...region}>
                <g transform={`translate(${g.x} 0)`}>
                  {plan.strokes[i].map((st, j) => (
                    <motion.path
                      key={j}
                      d={st.d}
                      stroke="white"
                      strokeWidth={st.w}
                      fill="none"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      variants={variants}
                      transition={timing(i, st)}
                    />
                  ))}
                </g>
                <motion.rect
                  {...region}
                  fill="white"
                  variants={done}
                  transition={timing(i, letterEnd(i))}
                />
              </mask>
            ))}

            {outline &&
              placed.map((g, i) => (
                <mask key={`p-${i}`} id={`${maskId}-p${i}`} maskUnits="userSpaceOnUse" {...region}>
                  <g transform={`translate(${g.x} 0)`}>
                    {plan.strokes[i].map((st, j) => (
                      <motion.path
                        key={j}
                        d={st.d}
                        stroke="white"
                        strokeWidth={st.w + 8}
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        variants={variants}
                        transition={timing(i, st, SIGNATURE_PEN_LEAD)}
                      />
                    ))}
                  </g>
                  <motion.rect
                    {...region}
                    fill="white"
                    variants={done}
                    transition={timing(i, letterEnd(i), SIGNATURE_PEN_LEAD)}
                  />
                </mask>
              ))}
          </defs>

          {outline &&
            placed.map((g, i) => (
              <path
                key={`o-${i}`}
                d={`M${g.x} 0${g.d}`}
                stroke={activePenColor}
                strokeWidth={1.5}
                fill="none"
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
                mask={`url(#${maskId}-p${i})`}
              />
            ))}

          {placed.map((g, i) => (
            <path key={`f-${i}`} d={`M${g.x} 0${g.d}`} fill={ink} mask={`url(#${maskId}-${i})`} />
          ))}
        </motion.svg>
      </div>
    </div>
  );
};
