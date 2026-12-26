import React, { useEffect, useState, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import { Signature } from './Signature';
import { isAppReducedMotion } from '../utils/motion';

interface OpeningSplashProps {
  onFinish: () => void;
}

const BLADE_PATH =
  'M8.2 4.1C12.2 2.0 17.2 3.1 19.8 7.0C16.0 5.3 11.8 5.6 8.6 8.3Z';

const CORE_OUTER = 'M12 8.4L15.6 12L12 15.6L8.4 12Z';
const CORE_INNER = 'M12 10.1L13.9 12L12 13.9L10.1 12Z';

const BLADES = [
  { id: 'deepseek', angle: 0, fillOpacity: 1, delay: 0.14 },
  { id: 'gpt', angle: 90, fillOpacity: 0.78, delay: 0.24 },
  { id: 'claude', angle: 180, fillOpacity: 1, delay: 0.34 },
  { id: 'kimi', angle: 270, fillOpacity: 0.78, delay: 0.44 },
] as const;

export const OpeningSplash: React.FC<OpeningSplashProps> = ({ onFinish }) => {
  const [exiting, setExiting] = useState(false);
  const finishedRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const doneTimerRef = useRef<number | null>(null);

  const triggerExit = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setExiting(true);

    if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
    if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);

    doneTimerRef.current = window.setTimeout(() => {
      onFinish();
    }, 440);
  }, [onFinish]);

  useEffect(() => {
    if (isAppReducedMotion()) {
      onFinish();
      return;
    }

    exitTimerRef.current = window.setTimeout(() => {
      triggerExit();
    }, 2200);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerExit();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
      if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
    };
  }, [onFinish, triggerExit]);

  return (
    <div
      role="presentation"
      onClick={triggerExit}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[var(--surface-canvas)] text-[var(--text-primary)] select-none cursor-pointer transition-[opacity,transform] duration-[440ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
        exiting ? 'opacity-0 scale-[1.025] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle architectural concentric ring backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[380px] h-[380px] sm:w-[500px] sm:h-[500px] rounded-full border border-[var(--border-hairline)] opacity-0 animate-splash-ring"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[220px] h-[220px] sm:w-[290px] sm:h-[290px] rounded-full border border-teal-600/15 dark:border-[#00C29F]/15 opacity-0 animate-splash-ring-inner"
      />

      <div className="relative flex flex-col items-center w-full max-w-[540px] px-6">
        {/* Part 1: Pen-traced AI Council 4-blade vortex logo */}
        <div className="relative w-20 h-20 sm:w-24 sm:h-24 flex items-center justify-center">
          <motion.svg
            viewBox="0 0 24 24"
            fill="none"
            className="w-full h-full overflow-visible"
            initial={{ rotate: -26, scale: 0.94 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ duration: 1.05, ease: [0.16, 1, 0.3, 1] }}
            aria-hidden="true"
          >
            {/* 4 blades: pen outline draws ahead, ink fills right behind */}
            {BLADES.map((blade) => (
              <g key={blade.id} transform={`rotate(${blade.angle} 12 12)`}>
                <motion.path
                  d={BLADE_PATH}
                  stroke="currentColor"
                  strokeWidth="0.65"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity={blade.fillOpacity}
                  fill="none"
                  initial={{ pathLength: 0, opacity: 0 }}
                  animate={{ pathLength: 1, opacity: [0, 1, 1, 0] }}
                  transition={{
                    pathLength: {
                      delay: blade.delay,
                      duration: 0.52,
                      ease: [0.22, 1, 0.36, 1],
                    },
                    opacity: {
                      delay: blade.delay,
                      duration: 0.92,
                      times: [0, 0.08, 0.72, 1],
                    },
                  }}
                />
                <motion.path
                  d={BLADE_PATH}
                  fill="currentColor"
                  fillOpacity={blade.fillOpacity}
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                  transition={{
                    delay: blade.delay + 0.34,
                    duration: 0.36,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                />
              </g>
            ))}

            {/* Central diamond core: traced in teal then filled */}
            <motion.path
              d={CORE_OUTER}
              stroke="#00C29F"
              strokeWidth="0.7"
              strokeLinejoin="round"
              fill="none"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{
                pathLength: { duration: 0.48, ease: [0.22, 1, 0.36, 1] },
                opacity: { duration: 0.12 },
              }}
            />
            <motion.path
              d={CORE_OUTER}
              fill="#00C29F"
              initial={{ opacity: 0, scale: 0.72 }}
              animate={{ opacity: 1, scale: 1 }}
              style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
              transition={{ delay: 0.34, duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
            />
            <motion.path
              d={CORE_INNER}
              fill="#A7F3D0"
              initial={{ opacity: 0, scale: 0.5 }}
              animate={{ opacity: 0.92, scale: 1 }}
              style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
              transition={{ delay: 0.5, duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            />
          </motion.svg>
        </div>

        {/* Part 2: Handwritten Signature (pen-line leads ink flow) */}
        <div className="mt-4 w-full h-[112px] sm:h-[132px]">
          <Signature
            text="AI Council"
            ink="currentColor"
            penColor="#00C29F"
            size={104}
            duration={1.32}
            delay={0.36}
            stagger={0}
            outline
            inset={10}
            autoPlay
            interactive={false}
          />
        </div>

        {/* Quiet unboxed subtitle */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1.55, duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
          className="mt-1 text-xs text-[var(--text-muted)] tracking-wide"
        >
          Multi-Model Shared Workspace
        </motion.div>

        {/* Hairline compositor progress rule */}
        <div
          aria-hidden="true"
          className="mt-5 w-40 h-px bg-[var(--border-hairline)] overflow-hidden rounded-full"
        >
          <motion.div
            className="h-full w-full bg-teal-600 dark:bg-[#00C29F] origin-left"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ delay: 0.15, duration: 1.85, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
      </div>

      {/* Subtle skip affordance */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          triggerExit();
        }}
        className="absolute bottom-6 right-6 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors duration-150 px-3 py-1.5 rounded-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
      >
        跳过
      </button>
    </div>
  );
};
