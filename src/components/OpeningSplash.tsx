import React, { useEffect, useState, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import { Signature } from './Signature';
import { isAppReducedMotion } from '../utils/motion';
import { useI18n } from '../utils/i18n';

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
  const { t } = useI18n();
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
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#F7F9FA] dark:bg-[#10141A] text-[var(--text-primary)] select-none cursor-pointer transition-[opacity,transform] duration-[440ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
        exiting ? 'opacity-0 scale-[1.025] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Luminous studio radial backdrop so dark mode feels lit rather than gloomy */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_50%_46%,rgba(13,148,136,0.10),transparent_70%)] dark:bg-[radial-gradient(ellipse_70%_60%_at_50%_46%,rgba(0,194,159,0.16),rgba(56,189,248,0.06)_42%,transparent_72%)]"
      />

      {/* Fine radial-masked architectural grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-45 dark:opacity-30 bg-[linear-gradient(to_right,rgba(15,23,42,0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgba(15,23,42,0.05)_1px,transparent_1px)] dark:bg-[linear-gradient(to_right,rgba(255,255,255,0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.06)_1px,transparent_1px)] bg-[size:44px_44px] [mask-image:radial-gradient(ellipse_56%_56%_at_50%_48%,#000_20%,transparent_100%)]"
      />

      {/* Soft ambient dual-tone bloom behind logo & signature */}
      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0, scale: 0.85 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
        className="pointer-events-none absolute w-[420px] h-[300px] sm:w-[560px] sm:h-[360px] rounded-full bg-teal-400/20 dark:bg-[#00C29F]/20 blur-[96px]"
      />
      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.15, duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
        className="pointer-events-none absolute -translate-y-10 w-[260px] h-[220px] rounded-full bg-sky-300/20 dark:bg-sky-400/15 blur-[80px]"
      />

      {/* Crisp architectural concentric rings */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[380px] h-[380px] sm:w-[500px] sm:h-[500px] rounded-full border border-zinc-300/60 dark:border-white/[0.11] opacity-0 animate-splash-ring"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[220px] h-[220px] sm:w-[290px] sm:h-[290px] rounded-full border border-teal-500/30 dark:border-[#00C29F]/30 shadow-[0_0_40px_rgba(0,194,159,0.10)] opacity-0 animate-splash-ring-inner"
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
          className="mt-1 text-xs font-medium text-[var(--text-secondary)] tracking-[0.14em] uppercase"
        >
          Multi-Model Shared Workspace
        </motion.div>

        {/* Hairline compositor progress rule */}
        <div
          aria-hidden="true"
          className="mt-5 w-44 h-[2px] bg-zinc-200/80 dark:bg-white/10 overflow-hidden rounded-full"
        >
          <motion.div
            className="h-full w-full bg-teal-600 dark:bg-[#00C29F] shadow-[0_0_12px_rgba(0,194,159,0.55)] origin-left"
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
        className="absolute bottom-6 right-6 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-white/70 dark:bg-white/[0.06] border border-zinc-200/80 dark:border-white/10 backdrop-blur-sm transition-colors duration-150 px-3.5 py-1.5 rounded-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
      >
        {t('跳过', 'Skip')}
      </button>
    </div>
  );
};
