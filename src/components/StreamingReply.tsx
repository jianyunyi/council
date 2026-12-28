import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { ScrambleText } from './ScrambleText';
import { ToolCallStrip } from './ToolCallStrip';
import { ToolCallTrace } from '../types/council';

// Track live messages that already finished their streaming reveal so switching views won't replay them
const completedStreamIds = new Set<string>();

interface TokenSegment {
  text: string;
  kind: 'plain' | 'mention' | 'skill' | 'bold' | 'code' | 'link';
  href?: string;
}

export function splitInlineText(input: string): string[] {
  return input.split(
    /(\[[^\]]+\]\((?:https?:\/\/|council:\/\/)(?:[^\s()]|\([^\s()]*\))+\)|https?:\/\/(?:[^\s<>\x60"'，。；！？、【】（）「」()\[\]]|\([^\s()]*\))+(?<![.,;:!?])|@[a-zA-Z0-9_-]+|\/[a-z-]+|\*\*[^*]+\*\*|\x60[^\x60]+\x60)/g
  );
}

export function parseInlineLink(part: string) {
  if (/^https?:\/\//.test(part)) return { label: part, href: part };
  const match = part.match(/^\[([^\]]+)\]\(((?:https?:\/\/|council:\/\/)[^\s]+)\)$/);
  return match && { label: match[1], href: match[2] };
}

function tokenizeRichText(input: string): TokenSegment[] {
  const tokens: TokenSegment[] = [];
  for (const part of splitInlineText(input)) {
    if (!part) continue;
    const link = parseInlineLink(part);
    if (link) {
      tokens.push({ text: link.label, kind: 'link', href: link.href });
    } else if (part.startsWith('@')) {
      tokens.push({ text: part, kind: 'mention' });
    } else if (part.startsWith('/')) {
      tokens.push({ text: part, kind: 'skill' });
    } else if (part.startsWith('**') && part.endsWith('**')) {
      tokens.push({ text: part.slice(2, -2), kind: 'bold' });
    } else if (part.startsWith('`') && part.endsWith('`')) {
      tokens.push({ text: part.slice(1, -1), kind: 'code' });
    } else {
      // Batch CJK into 2-4 char chunks & English by words/spaces for fast, smooth streaming
      const chunks = part.match(/[\u4e00-\u9fff]{1,3}|[^\s\u4e00-\u9fff]+|\s+/g) || [part];
      for (const ch of chunks) {
        tokens.push({ text: ch, kind: 'plain' });
      }
    }
  }

  return tokens;
}

function tokenClassName(kind: TokenSegment['kind']): string {
  switch (kind) {
    case 'mention':
      return 'font-semibold text-teal-700 dark:text-[#00C29F]';
    case 'skill':
      return 'font-mono text-[13px] font-medium text-violet-700 dark:text-[#BA88FF]';
    case 'bold':
      return 'font-semibold text-[var(--text-primary)]';
    case 'code':
      return 'px-1.5 py-0.5 rounded bg-[var(--surface-panel)] border border-[var(--border-hairline)] font-mono text-[12px] text-[var(--text-primary)]';
    case 'link':
      return 'font-medium underline decoration-teal-600/50 text-teal-700 dark:text-[#00C29F] hover:opacity-80';
    default:
      return '';
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.classList.contains('reduce-motion')
  );
}

interface StreamingThinkingPillProps {
  label?: string;
  agentHandle?: string;
  steps?: string[];
  activeStepIndex?: number;
  showSteps?: boolean;
  toolCalls?: ToolCallTrace[];
}

export const StreamingThinkingPill: React.FC<StreamingThinkingPillProps> = ({
  label = 'Thinking',
  agentHandle,
  steps = [],
  activeStepIndex = 0,
  showSteps = true,
  toolCalls = [],
}) => {
  const visibleSteps = showSteps ? steps.slice(0, activeStepIndex + 1) : [];

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 280, damping: 26 }}
      className="inline-block max-w-full rounded-[20px] rounded-bl-sm bg-[var(--surface-card)] dark:bg-white/[0.08] border border-[var(--border-hairline)] px-4 py-2.5 overflow-hidden"
    >
      <div className="flex items-center gap-2 whitespace-nowrap">
        <span className="streaming-think-text text-[14px] font-medium leading-[22px]">
          {label}
        </span>
        {agentHandle && (
          <span className="font-mono text-[11.5px] text-[var(--text-muted)]">
            {agentHandle}
          </span>
        )}
      </div>

      {toolCalls.length > 0 && (
        <div className="mt-2 min-w-[240px]">
          <ToolCallStrip toolCalls={toolCalls} live embedded compact />
        </div>
      )}

      {visibleSteps.length > 0 && (
        <div className="mt-2 pt-2 border-t border-[var(--border-hairline)] space-y-1.5">
          {visibleSteps.map((stepLabel, idx) => {
            const done = idx < activeStepIndex;
            const running = idx === activeStepIndex;
            return (
              <motion.div
                key={stepLabel}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                className="flex items-center gap-2 text-[12px] leading-[18px]"
              >
                {done ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00C29F] shrink-0" />
                ) : (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600 dark:text-[#00C29F] shrink-0" />
                )}
                <ScrambleText
                  phrases={[stepLabel]}
                  cycle={false}
                  showCaret={running}
                  flickerMs={42}
                  charStepMs={15}
                  jitterMs={110}
                  className="text-[12px] whitespace-pre-wrap break-words min-w-0"
                />
              </motion.div>
            );
          })}
        </div>
      )}
    </motion.div>
  );
};

export const hasCompletedStream = (messageId: string): boolean =>
  completedStreamIds.has(messageId);

export const markStreamCompleted = (messageId: string): void => {
  completedStreamIds.add(messageId);
};

interface StreamingReplyTextProps {
  messageId: string;
  content: string;
  animate: boolean;
  liveStreaming?: boolean;
  fontSize?: number;
  onOpenBrowser?: (url: string) => void;
  onComplete?: () => void;
}

export const StreamingReplyText: React.FC<StreamingReplyTextProps> = ({
  messageId,
  content,
  animate,
  liveStreaming = false,
  fontSize = 13,
  onOpenBrowser,
  onComplete,
}) => {
  const shouldAnimate =
    animate && !completedStreamIds.has(messageId) && !prefersReducedMotion();
  const tokens = useMemo(() => tokenizeRichText(content), [content]);
  const [visibleCount, setVisibleCount] = useState<number>(
    shouldAnimate ? 0 : tokens.length
  );
  const doneCalledRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!shouldAnimate) {
      setVisibleCount(tokens.length);
      if (!doneCalledRef.current) {
        doneCalledRef.current = true;
        onCompleteRef.current?.();
      }
      return;
    }

    setVisibleCount(0);
    let current = 0;
    const stepMs = Math.max(12, Math.min(28, Math.round(900 / Math.max(1, tokens.length))));
    const intervalId = window.setInterval(() => {
      current += 1;
      setVisibleCount(current);
      if (current >= tokens.length) {
        window.clearInterval(intervalId);
        if (!doneCalledRef.current) {
          doneCalledRef.current = true;
          onCompleteRef.current?.();
        }
      }
    }, stepMs);

    return () => window.clearInterval(intervalId);
  }, [messageId, shouldAnimate, tokens.length]);

  const renderToken = (tok: TokenSegment, idx: number, fade: boolean) => {
    const cls = `${tokenClassName(tok.kind)} ${fade ? 'animate-message-in inline' : ''}`.trim();
    if (tok.kind === 'link' && tok.href) {
      const href = tok.href;
      return (
        <button
          key={idx}
          type="button"
          title={href}
          onClick={() => onOpenBrowser?.(href)}
          className={`${cls} cursor-pointer`}
        >
          {tok.text}
        </button>
      );
    }
    return (
      <span key={idx} className={cls || undefined}>
        {tok.text}
      </span>
    );
  };

  return (
    <p
      style={{ fontSize: `${fontSize}px`, lineHeight: 1.55 }}
      className="whitespace-pre-wrap"
    >
      {tokens.slice(0, visibleCount).map((tok, idx) =>
        renderToken(tok, idx, shouldAnimate && idx >= visibleCount - 2)
      )}
      {liveStreaming && (
        <span
          aria-hidden="true"
          className="inline-block w-[7px] h-[14px] ml-1 align-middle rounded-[2px] bg-teal-600 dark:bg-[#00C29F] animate-pulse"
        />
      )}
    </p>
  );
};

interface StreamingCodeBlockProps {
  messageId: string;
  filePath: string;
  action: 'created' | 'modified' | 'preview';
  additions: number;
  deletions: number;
  snippet: string;
  animate: boolean;
  headerIcon: React.ReactNode;
  copyButton: React.ReactNode;
  onLineReveal?: () => void;
  onComplete?: () => void;
}

export const StreamingCodeBlock: React.FC<StreamingCodeBlockProps> = ({
  messageId,
  filePath,
  action,
  additions,
  deletions,
  snippet,
  animate,
  headerIcon,
  copyButton,
  onLineReveal,
  onComplete,
}) => {
  const shouldAnimate =
    animate && !completedStreamIds.has(messageId) && !prefersReducedMotion();
  const lines = useMemo(() => snippet.split('\n'), [snippet]);
  const [revealedLines, setRevealedLines] = useState<number>(
    shouldAnimate ? 0 : lines.length
  );
  const doneCalledRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  const onLineRevealRef = useRef(onLineReveal);
  onCompleteRef.current = onComplete;
  onLineRevealRef.current = onLineReveal;

  useEffect(() => {
    if (!shouldAnimate) {
      setRevealedLines(lines.length);
      if (!doneCalledRef.current) {
        doneCalledRef.current = true;
        onCompleteRef.current?.();
      }
      return;
    }

    let current = 1;
    setRevealedLines(1);
    onLineRevealRef.current?.();

    if (lines.length <= 1) {
      const doneTid = window.setTimeout(() => {
        if (!doneCalledRef.current) {
          doneCalledRef.current = true;
          onCompleteRef.current?.();
        }
      }, 60);
      return () => window.clearTimeout(doneTid);
    }

    // Crisp 38ms/line reveal so engineers can read code immediately without scramble lag
    const intervalId = window.setInterval(() => {
      current += 1;
      setRevealedLines(current);
      onLineRevealRef.current?.();
      if (current >= lines.length) {
        window.clearInterval(intervalId);
        if (!doneCalledRef.current) {
          doneCalledRef.current = true;
          onCompleteRef.current?.();
        }
      }
    }, 38);

    return () => window.clearInterval(intervalId);
  }, [messageId, shouldAnimate, lines.length]);

  return (
    <motion.div
      initial={shouldAnimate ? { opacity: 0, y: 6, scale: 0.99 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 340, damping: 28 }}
      className="mt-3 rounded-xl bg-[var(--surface-panel)] border border-[var(--border-hairline)] overflow-hidden"
    >
      <div className="px-3 py-1.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 text-[11px] font-mono">
        <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)] min-w-0 truncate">
          {headerIcon}
          <span className="truncate">{filePath}</span>
          <span className="text-[var(--text-muted)] shrink-0">({action})</span>
        </span>

        <div className="flex items-center gap-2.5 shrink-0">
          {action !== 'preview' && <span className="tabular-nums">
            <span className="text-emerald-600 dark:text-[#00C29F]">+{additions}</span>{' '}
            <span className="text-rose-600 dark:text-rose-400">-{deletions}</span>
          </span>}
          {copyButton}
        </div>
      </div>

      <pre className="px-3 py-2.5 overflow-x-auto font-mono text-xs leading-5 text-[var(--text-primary)]">
        {lines.slice(0, revealedLines).map((line, idx) => (
          <div
            key={idx}
            className={`min-h-[20px] ${shouldAnimate ? 'animate-message-in' : ''}`}
          >
            {line || ' '}
          </div>
        ))}
      </pre>
    </motion.div>
  );
};
