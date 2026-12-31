import React, { useId } from 'react';
import '../styles/codex-icons.css';

export interface CodexIconProps {
  className?: string;
  active?: boolean;
  animate?: boolean;
  size?: number;
}

const DOT_MATRIX = [0, 1, 2, 3].flatMap((row) =>
  [0, 1, 2, 3].map((col) => ({
    cx: 7.5 + col * 3,
    cy: 7.5 + row * 3,
    delayMs: (row + col) * 90,
  }))
);

function buildClassName(active?: boolean, animate?: boolean, className?: string) {
  return [
    'codex-ico',
    active || animate ? 'is-anim' : '',
    className || '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function LinesFlowIcon({ className, active, animate, size = 18 }: CodexIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={buildClassName(active, animate, className)}
    >
      <rect x="3" y="3" width="18" height="18" rx="4.5" />
      <line x1="7" y1="8.2" x2="17" y2="8.2" className="c-line c-line-1" />
      <line x1="7" y1="12" x2="14.5" y2="12" className="c-line c-line-2" />
      <line x1="7" y1="15.8" x2="11.5" y2="15.8" className="c-line c-line-3" />
    </svg>
  );
}

export function BookFlipIcon({ className, active, animate, size = 18 }: CodexIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={buildClassName(active, animate, className)}
    >
      <path d="M3.5 6.4C3.5 5.6 4.1 5 4.9 5C7.6 5 10.1 5.7 12 7.2C13.9 5.7 16.4 5 19.1 5C19.9 5 20.5 5.6 20.5 6.4V17.4C20.5 18.1 19.9 18.7 19.2 18.7C16.5 18.7 14 19.4 12 20.5C10 19.4 7.5 18.7 4.8 18.7C4.1 18.7 3.5 18.1 3.5 17.4V6.4Z" />
      <line x1="12" y1="7.2" x2="12" y2="20.4" />
      <path
        className="c-page"
        d="M12 7.2C13.9 5.9 16.1 5.4 17.9 5.6V17.1C16.1 16.9 13.9 17.6 12 18.9"
      />
    </svg>
  );
}

export function GlobeSpinIcon({ className, active, animate, size = 18 }: CodexIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={buildClassName(active, animate, className)}
    >
      <circle cx="12" cy="12" r="8.5" />
      <line x1="3.5" y1="12" x2="20.5" y2="12" />
      <ellipse cx="12" cy="12" rx="8.5" ry="8.5" className="c-meridian c-meridian-a" />
      <ellipse cx="12" cy="12" rx="8.5" ry="8.5" className="c-meridian c-meridian-b" />
    </svg>
  );
}

export function PhotoWipeIcon({ className, active, animate, size = 18 }: CodexIconProps) {
  const uid = useId().replace(/:/g, '');
  const clipId = `cx-photo-frame-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={buildClassName(active, animate, className)}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="4" y="4" width="16" height="16" rx="3.4" />
        </clipPath>
      </defs>
      <rect x="3" y="3" width="18" height="18" rx="4.5" />
      <g clipPath={`url(#${clipId})`}>
        <g className="c-wipe-a">
          <path d="M5.2 16.5L9.4 11.8L12.6 14.9L15.2 12.3L18.8 16.5" />
          <circle cx="15.2" cy="8.4" r="1.25" fill="currentColor" stroke="none" />
        </g>
        <g className="c-wipe-b">
          <rect x="6.5" y="6.5" width="3" height="3" rx="0.5" fill="currentColor" stroke="none" />
          <rect x="14.5" y="6.5" width="3" height="3" rx="0.5" fill="currentColor" stroke="none" />
          <rect x="10.5" y="10.5" width="3" height="3" rx="0.5" fill="currentColor" stroke="none" />
          <rect x="6.5" y="14.5" width="3" height="3" rx="0.5" fill="currentColor" stroke="none" />
          <rect x="14.5" y="14.5" width="3" height="3" rx="0.5" fill="currentColor" stroke="none" />
        </g>
        <line x1="0" y1="5" x2="0" y2="19" strokeWidth="1.5" className="c-scanbar" />
      </g>
    </svg>
  );
}

export function MatrixScanIcon({ className, active, animate, size = 18 }: CodexIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={buildClassName(active, animate, className)}
    >
      <rect x="3" y="3" width="18" height="18" rx="4.5" />
      {DOT_MATRIX.map((d, idx) => (
        <circle
          key={idx}
          className="c-dot"
          cx={d.cx}
          cy={d.cy}
          r={0.95}
          fill="currentColor"
          stroke="none"
          style={{ animationDelay: `${d.delayMs}ms` }}
        />
      ))}
    </svg>
  );
}
