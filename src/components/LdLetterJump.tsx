import React, { type CSSProperties } from 'react';

export interface LdLetterJumpProps {
  /** Text rendered as jumping colored letter tiles. */
  text?: string;
  /** Main tile color (--c1). */
  mainColor?: string;
  /** Secondary tile color (--c2). */
  secondaryColor?: string;
  /** Base font size in px (clamped cleanly from 12 to 24px). */
  size?: number;
  /** Animation speed multiplier (clamped cleanly from 0.5 to 2x). */
  speed?: number;
  /** Optional click handler; turns the badge into a keyboard-accessible button with >=44px touch target. */
  onClick?: () => void;
  className?: string;
  compact?: boolean;
  /** 'blend' keeps only the wave jump animation so letters integrate cleanly into the background; 'tiles' shows colored tiles. */
  variant?: 'blend' | 'tiles';
}

const clamp = (val: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, Number.isFinite(val) ? val : lo));

export const LdLetterJump: React.FC<LdLetterJumpProps> = ({
  text = 'Loading',
  mainColor = '#ffd60a',
  secondaryColor = '#ff2d55',
  size = 16,
  speed = 1,
  onClick,
  className = '',
  compact = false,
  variant = 'blend',
}) => {
  const safeSize = clamp(size, 12, 24);
  const safeSpeed = clamp(speed, 0.5, 2);
  const chars = Array.from(text);

  const vars = {
    '--c1': mainColor,
    '--c2': secondaryColor,
    '--s': `${safeSize}px`,
    '--k': String(safeSpeed),
    '--fg': 'var(--text)',
    '--bg': 'var(--stage)',
  } as CSSProperties;

  const tiles = (
    <span className="w inline-flex flex-wrap items-center gap-[0.24em] max-w-full" aria-hidden="true" translate="no">
      {chars.map((ch, idx) => (
        <span
          key={`${idx}-${ch}`}
          className={ch === ' ' ? 'sp' : undefined}
          style={{ '--i': String(idx) } as CSSProperties}
        >
          {ch}
        </span>
      ))}
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={text}
        style={vars}
        className={`uvr10-ltr ${compact ? 'uvr10-ltr-compact' : ''} ${variant === 'blend' ? 'uvr10-ltr-blend' : ''} inline-flex items-center min-h-[44px] min-w-[44px] bg-transparent border-0 p-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)] rounded-lg ${className}`}
      >
        {tiles}
      </button>
    );
  }

  return (
    <div
      role="status"
      aria-label={text}
      tabIndex={0}
      style={vars}
      className={`uvr10-ltr ${compact ? 'uvr10-ltr-compact' : ''} ${variant === 'blend' ? 'uvr10-ltr-blend' : ''} inline-flex items-center min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)] rounded-lg ${className}`}
    >
      {tiles}
    </div>
  );
};

export default LdLetterJump;
