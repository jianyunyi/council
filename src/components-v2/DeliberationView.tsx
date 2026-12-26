import React, { useState, useRef, useEffect } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ArrowUpRight,
  Check,
  CheckCheck,
  X,
  MessageSquare,
  Clock,
  CheckCircle2,
  Loader2,
  FileCode2,
  Copy,
  CornerUpLeft,
  Heart,
  Terminal,
  ArrowLeft,
} from 'lucide-react';
import {
  AgentMember,
  ChannelItem,
  CouncilPhase,
  DeliberationMessage,
  MessageReplyRef,
  SkillCommand,
  WorkspaceView,
} from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';
import { motion } from 'framer-motion';
import {
  MentionPickerComposer,
  MentionPickerComposerHandle,
} from './MentionPickerComposer';
import {
  StreamingCodeBlock,
  StreamingReplyText,
  StreamingThinkingPill,
  hasCompletedStream,
  markStreamCompleted,
} from './StreamingReply';

interface DeliberationViewProps {
  channel: ChannelItem;
  messages: DeliberationMessage[];
  agents: AgentMember[];
  skills: SkillCommand[];
  composerDraft: string;
  onComposerDraftChange: (val: string) => void;
  selectedModel: string;
  onSelectModel: (model: string) => void;
  isStreaming: boolean;
  streamingStepIndex: number;
  streamingAgentId?: string | null;
  queuedPrompts: string[];
  replyingTo: MessageReplyRef | null;
  onSetReplyingTo: (ref: MessageReplyRef | null) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onSendMessage: (text: string) => void;
  onApprovalDecision: (messageId: string, decision: 'approved' | 'skipped' | 'chat') => void;
  onNavigateView: (view: WorkspaceView, agentId?: string) => void;
  onNavigateReview?: (prNumber: number) => void;
  onInspectAgent: (agentId: string) => void;
  onBackToCouncil?: () => void;
  sendOnEnter?: boolean;
  inlineCodeDiff?: boolean;
  readReceipts?: boolean;
  streamImplicitSteps?: boolean;
  fontSize?: number;
  density?: 'compact' | 'comfortable';
}

const PHASES: { id: CouncilPhase; index: string; label: string }[] = [
  { id: 'proposal', index: '01', label: 'Proposal' },
  { id: 'review', index: '02', label: 'Cross-Review' },
  { id: 'evaluation', index: '03', label: 'Evaluation' },
  { id: 'consensus', index: '04', label: 'Consensus' },
];

const STREAMING_STEPS = [
  'Reading Shared Workspace files & dependency graph',
  'Generating code changes inside isolated AI sandbox',
  'Running tests & preparing Shared Workspace diff preview',
];

const QUICK_PROMPTS_GROUP = [
  '@deepseek 优化 Go WorkerPool 优雅停机超时机制',
  '@gpt 审查 NestJS SSE 断线重连与背压边界',
  '@claude /security-audit 检查 Tauri FS 能力声明',
  '@kimi /trend-eval 评估 Magpie 本地 WebGPU 回退方案',
];

interface IncomingAiBubbleBodyProps {
  msg: DeliberationMessage;
  agentMeta?: AgentMember;
  inlineCodeDiff: boolean;
  isCopied: boolean;
  fontSize: number;
  onCopySnippet: (msgId: string, code: string) => void;
  onNavigateView: (view: WorkspaceView, agentId?: string) => void;
  onApprovalDecision: (messageId: string, decision: 'approved' | 'skipped' | 'chat') => void;
  onScrollToEnd: () => void;
}

const IncomingAiBubbleBody: React.FC<IncomingAiBubbleBodyProps> = ({
  msg,
  agentMeta,
  inlineCodeDiff,
  isCopied,
  fontSize,
  onCopySnippet,
  onNavigateView,
  onApprovalDecision,
  onScrollToEnd,
}) => {
  const shouldStreamRef = useRef(
    Boolean(msg.isStreaming && !hasCompletedStream(msg.id))
  );
  const shouldStream = shouldStreamRef.current;
  const hasCodeBlock = Boolean(inlineCodeDiff && msg.codeChange);

  const [stage, setStage] = useState<'text' | 'code' | 'done'>(() =>
    shouldStream ? 'text' : 'done'
  );

  useEffect(() => {
    return () => {
      if (shouldStream) {
        markStreamCompleted(msg.id);
      }
    };
  }, [msg.id, shouldStream]);

  const handleTextComplete = () => {
    if (hasCodeBlock) {
      setStage((prev) => (prev === 'text' ? 'code' : prev));
      onScrollToEnd();
    } else {
      markStreamCompleted(msg.id);
      setStage('done');
    }
  };

  const handleCodeComplete = () => {
    markStreamCompleted(msg.id);
    setStage('done');
    onScrollToEnd();
  };

  const showCodeBlock = hasCodeBlock && (stage === 'code' || stage === 'done');
  const showFooter = stage === 'done';

  return (
    <div
      style={agentMeta ? { borderLeftColor: agentMeta.accentHex } : undefined}
      className={`rounded-[14px] px-4 py-3 bg-[var(--surface-panel)]/55 border border-[var(--border-hairline)] ${
        agentMeta ? 'border-l-[2.5px]' : ''
      } text-sm leading-relaxed text-[var(--text-primary)]`}
    >
      {/* Quoted Reply Block */}
      {msg.replyTo && (
        <div className="mb-2.5 px-3 py-1.5 rounded-xl bg-[var(--surface-panel)] text-xs">
          <div className="font-semibold text-teal-700 dark:text-[#00C29F]">
            {msg.replyTo.senderHandle}
          </div>
          <div className="text-[var(--text-secondary)] truncate">
            {msg.replyTo.preview}
          </div>
        </div>
      )}

      <StreamingReplyText
        messageId={msg.id}
        content={msg.content}
        animate={shouldStream}
        fontSize={fontSize}
        onOpenBrowser={() => onNavigateView('browser')}
        onComplete={handleTextComplete}
      />

      {/* Live Created/Modified Code Preview (streams line-by-line after text completes) */}
      {showCodeBlock && msg.codeChange && (
        <StreamingCodeBlock
          messageId={msg.id}
          filePath={msg.codeChange.filePath}
          action={msg.codeChange.action}
          additions={msg.codeChange.additions}
          deletions={msg.codeChange.deletions}
          snippet={msg.codeChange.snippet}
          animate={shouldStream}
          headerIcon={
            <FileCode2 className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F] shrink-0" />
          }
          copyButton={
            <button
              type="button"
              onClick={() => onCopySnippet(msg.id, msg.codeChange!.snippet)}
              aria-label="Copy snippet"
              className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {isCopied ? (
                <>
                  <Check className="w-3 h-3 text-teal-600 dark:text-[#00C29F]" />
                  <span className="text-teal-700 dark:text-[#00C29F]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          }
          onLineReveal={onScrollToEnd}
          onComplete={handleCodeComplete}
        />
      )}

      {/* Relume Artifact Card */}
      {showFooter && msg.artifact && (
        <motion.div
          initial={shouldStream ? { opacity: 0, y: 8 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 300, damping: 28 }}
          className="mt-3 pt-3 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
        >
          <div className="min-w-0">
            <div className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
              {msg.artifact.meta}
            </div>
            <div className="text-sm font-semibold text-[var(--text-primary)] truncate mt-0.5">
              {msg.artifact.title}
            </div>
            <div className="text-xs font-mono text-[var(--text-secondary)] truncate">
              {msg.artifact.subtitle}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateView(msg.artifact!.targetView, agentMeta?.id)}
            className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>{msg.artifact.actionLabel}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </motion.div>
      )}

      {/* Tines Needs-You Approval Card */}
      {showFooter && msg.approval && (
        <motion.div
          initial={shouldStream ? { opacity: 0, y: 8 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 300, damping: 28, delay: 0.04 }}
          className="mt-3.5 pt-3.5 border-t border-[var(--border-hairline)] space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-semibold text-amber-700 dark:text-[#FF8D28]">
              {msg.approval.status === 'pending'
                ? msg.approval.title
                : msg.approval.status === 'approved'
                ? 'Approved · Synced to Shared Workspace & Dispatched Sandboxes'
                : 'Skipped · Retained in AI Sandbox'}
            </span>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              {msg.approval.targetBranch}
            </span>
          </div>

          <p className="text-xs text-[var(--text-secondary)]">
            {msg.approval.description}
          </p>

          <p className="text-[11px] text-[var(--text-muted)]">
            Note: {msg.approval.riskNote}
          </p>

          {msg.approval.status === 'pending' && (
            <div className="pt-1 flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => onApprovalDecision(msg.id, 'approved')}
                className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] cursor-pointer whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Approve &amp; Dispatch</span>
                <span className="text-[10px] opacity-70 font-mono ml-1">⌘↵</span>
              </button>

              <button
                type="button"
                onClick={() => onApprovalDecision(msg.id, 'skipped')}
                className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] border border-[var(--border-hairline)] cursor-pointer whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                <span>Skip</span>
              </button>

              <button
                type="button"
                onClick={() => onApprovalDecision(msg.id, 'chat')}
                className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-panel)] cursor-pointer whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Chat instead</span>
              </button>
            </div>
          )}
        </motion.div>
      )}

      {showFooter && (
        <motion.div
          initial={shouldStream ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
          className="mt-1.5 flex items-center justify-end text-[10px] font-mono tabular-nums text-[var(--text-muted)]"
        >
          <span>{msg.timestamp}</span>
        </motion.div>
      )}
    </div>
  );
};

export const DeliberationView: React.FC<DeliberationViewProps> = ({
  channel,
  messages,
  agents,
  skills,
  composerDraft,
  onComposerDraftChange,
  selectedModel,
  onSelectModel,
  isStreaming,
  streamingStepIndex,
  streamingAgentId,
  queuedPrompts,
  replyingTo,
  onSetReplyingTo,
  onToggleReaction,
  onSendMessage,
  onApprovalDecision,
  onNavigateView,
  onNavigateReview,
  onInspectAgent,
  onBackToCouncil,
  sendOnEnter = true,
  inlineCodeDiff = true,
  readReceipts = true,
  streamImplicitSteps = true,
  fontSize = 13,
  density = 'comfortable',
}) => {
  const isCompact = density === 'compact';
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [phaseFilter, setPhaseFilter] = useState<CouncilPhase | 'all'>('all');
  const streamEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<MentionPickerComposerHandle>(null);

  const dmAgent = channel.isDirect
    ? agents.find((a) => a.id === channel.agentId)
    : undefined;

  useEffect(() => {
    const pendingMsg = messages.find((m) => m.approval?.status === 'pending');
    if (!pendingMsg) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditable) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        onApprovalDecision(pendingMsg.id, 'approved');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [messages, onApprovalDecision]);

  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming, streamingStepIndex]);

  const toggleSteps = (msgId: string) => {
    setExpandedSteps((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const handleCopySnippet = (msgId: string, code: string) => {
    navigator.clipboard?.writeText(code);
    setCopiedCodeId(msgId);
    setTimeout(() => setCopiedCodeId(null), 1800);
  };

  const filteredMessages =
    phaseFilter === 'all' || channel.isDirect
      ? messages
      : messages.filter((m) => m.phase === phaseFilter);

  const enabledAgents = agents.filter((a) => a.enabledInWorkspace);

  const renderRichTextInline = (text: string) => {
    const parts = text.split(
      /(\[[^\]]+\]\((?:https?:\/\/|council:\/\/)[^\s)]+\)|@[a-zA-Z0-9_-]+|\/[a-z-]+|\*\*[^*]+\*\*|`[^`]+`)/g
    );
    return parts.map((part, idx) => {
      const linkMatch = part.match(/^\[([^\]]+)\]\(((?:https?:\/\/|council:\/\/)[^\s)]+)\)$/);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        if (href.startsWith('council://')) {
          return (
            <button
              key={idx}
              type="button"
              onClick={() => onNavigateView('browser')}
              className="font-medium underline decoration-teal-600/50 text-teal-700 dark:text-[#00C29F] hover:opacity-80 cursor-pointer"
            >
              {label}
            </button>
          );
        }
        return (
          <a
            key={idx}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium underline decoration-teal-600/50 text-teal-700 dark:text-[#00C29F] hover:opacity-80"
          >
            {label}
          </a>
        );
      }
      if (part.startsWith('@')) {
        return (
          <span key={idx} className="font-semibold text-teal-700 dark:text-[#00C29F]">
            {part}
          </span>
        );
      }
      if (part.startsWith('/')) {
        return (
          <span
            key={idx}
            className="font-mono text-[13px] font-medium text-violet-700 dark:text-[#BA88FF]"
          >
            {part}
          </span>
        );
      }
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={idx} className="font-semibold text-[var(--text-primary)]">
            {part.slice(2, -2)}
          </strong>
        );
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code
            key={idx}
            className="px-1.5 py-0.5 rounded bg-black/[0.05] dark:bg-white/[0.08] text-[12px] font-mono text-[var(--text-primary)]"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  const renderRichContent = (text: string) => {
    const segments = text.split(/(```[\s\S]*?```)/g);
    if (segments.length === 1) {
      return renderRichTextInline(text);
    }
    return segments.map((seg, idx) => {
      if (seg.startsWith('```') && seg.endsWith('```') && seg.length >= 6) {
        const inner = seg.slice(3, -3).replace(/^\w*\n/, '');
        return (
          <pre
            key={idx}
            className="my-2 px-3 py-2 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] overflow-x-auto font-mono text-xs leading-5 text-[var(--text-primary)]"
          >
            {inner}
          </pre>
        );
      }
      return <React.Fragment key={idx}>{renderRichTextInline(seg)}</React.Fragment>;
    });
  };

  const getAgentMeta = (handle: string) =>
    agents.find((a) => a.handle.toLowerCase() === handle.toLowerCase());

  const targetPrNum = channel.linkedPrNumber ?? 142;
  const quickPrompts = dmAgent
    ? [
        `请检查当前沙盒 ${dmAgent.worktree} 的边界情况`,
        `/security-audit 检查当前修改是否符合权限约束`,
        `把当前沙盒验证结果同步到共享工作区 PR #${targetPrNum}`,
      ]
    : QUICK_PROMPTS_GROUP;

  const typingAgent =
    (streamingAgentId ? agents.find((a) => a.id === streamingAgentId) : undefined) ||
    dmAgent ||
    enabledAgents[0];

  return (
    <div className="animate-view-in flex flex-col h-full bg-[var(--surface-canvas)]">
      {/* WhatsApp / Instagram DM Header */}
      <div className="px-4 sm:px-6 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-card)] shrink-0">
        {dmAgent ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {onBackToCouncil && (
                <button
                  type="button"
                  onClick={onBackToCouncil}
                  aria-label="Back to council channel"
                  className="press-scale p-1.5 rounded-full hover:bg-[var(--surface-panel)] text-[var(--text-secondary)] cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => onInspectAgent(dmAgent.id)}
                title={`查看 ${dmAgent.name} 详情`}
                aria-label={`View ${dmAgent.name} details`}
                className={`press-scale w-9 h-9 rounded-full flex items-center justify-center shrink-0 border border-[var(--border-hairline)] hover:ring-2 hover:ring-teal-600/40 dark:hover:ring-[#00C29F]/40 cursor-pointer ${dmAgent.avatarBgClass} ${dmAgent.avatarTextClass}`}
              >
                <ModelBadgeIcon modelKey={dmAgent.model} className="w-4.5 h-4.5" />
              </button>

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-sm sm:text-base font-semibold text-[var(--text-primary)] truncate">
                    {dmAgent.name} ({dmAgent.handle})
                  </h1>
                  <span className="text-xs text-[var(--text-muted)] truncate">
                    {dmAgent.model}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] truncate">
                  Direct Private Chat · {dmAgent.role} ·{' '}
                  {dmAgent.permission === 'write-approved' ? 'Write Approved' : 'Read Only'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigateView('sandbox', dmAgent.id)}
                className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)] cursor-pointer whitespace-nowrap"
              >
                <Terminal className="w-3.5 h-3.5 text-violet-600 dark:text-[#BA88FF]" />
                <span>Open Sandbox</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold text-[var(--text-primary)] truncate">
                  #{channel.name}
                </h1>
                {channel.linkedPrNumber && (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigateReview
                        ? onNavigateReview(channel.linkedPrNumber!)
                        : onNavigateView('review')
                    }
                    className="text-xs font-mono tabular-nums text-teal-700 dark:text-[#00C29F] hover:underline cursor-pointer shrink-0"
                  >
                    PR #{channel.linkedPrNumber}
                  </button>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                {channel.topic}
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Council deliberation phase filter"
              className="flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] overflow-x-auto no-scrollbar shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={phaseFilter === 'all'}
                onClick={() => setPhaseFilter('all')}
                className={`press-scale px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  phaseFilter === 'all'
                    ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                All Rounds
              </button>
              {PHASES.map((p) => {
                const isSelected = phaseFilter === p.id;
                const isChannelCurrent = channel.activePhase === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setPhaseFilter(p.id)}
                    className={`press-scale inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                        : isChannelCurrent
                        ? 'text-teal-700 dark:text-[#00C29F] hover:bg-[var(--surface-hover)] border border-transparent'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                    }`}
                  >
                    <span className="font-mono tabular-nums text-[11px] opacity-70">
                      {p.index}
                    </span>
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* WhatsApp & Instagram DM Asymmetric Bubble Stream */}
      <div className={`flex-1 overflow-y-auto px-3 sm:px-6 ${isCompact ? 'py-2.5 space-y-2.5' : 'py-4 space-y-4'}`}>
        <div className="max-w-3xl mx-auto flex justify-center py-1">
          <span className="text-[11px] font-medium text-[var(--text-muted)]">
            Today · Shared Workspace Context Synced
          </span>
        </div>

        {filteredMessages.length === 0 ? (
          <div className="py-12 text-center text-sm text-[var(--text-muted)]">
            No messages recorded in this view yet.
          </div>
        ) : (
          filteredMessages.map((msg) => {
            const isHuman = msg.senderType === 'human';
            const agentMeta = !isHuman ? getAgentMeta(msg.senderHandle) : undefined;
            const isExpanded = !!expandedSteps[msg.id];
            const isCopied = copiedCodeId === msg.id;

            // Outgoing Human Bubble (Right-aligned WhatsApp / Instagram DM style)
            if (isHuman) {
              return (
                <div
                  key={msg.id}
                  className="animate-message-in max-w-3xl mx-auto flex justify-end group"
                >
                  <div className="flex items-end gap-2 max-w-[88%] sm:max-w-[78%]">
                    {/* Hover Reply / React actions on left of outgoing bubble */}
                    <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-150 flex items-center gap-1 pb-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onSetReplyingTo({
                            id: msg.id,
                            senderHandle: 'You',
                            preview: msg.content,
                          })
                        }
                        title="Reply to message"
                        className="p-1.5 rounded-full hover:bg-[var(--surface-panel)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <CornerUpLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleReaction(msg.id, '👍')}
                        title="React"
                        className="p-1.5 rounded-full hover:bg-[var(--surface-panel)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer text-xs"
                      >
                        <Heart className={`w-3.5 h-3.5 ${msg.reaction ? 'fill-rose-500 text-rose-500' : ''}`} />
                      </button>
                    </div>

                    <div className="relative">
                      <div className="rounded-2xl rounded-br-sm px-4 py-2.5 bg-[#E6F5F0] text-zinc-900 border border-teal-600/20 dark:bg-[#0D332B] dark:text-zinc-100 dark:border-[#00C29F]/25 text-sm leading-relaxed">
                        {/* Quoted Reply inside Bubble */}
                        {msg.replyTo && (
                          <div className="mb-2 px-3 py-1.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.06] text-xs">
                            <div className="font-semibold text-teal-700 dark:text-[#00C29F]">
                              {msg.replyTo.senderHandle}
                            </div>
                            <div className="text-[var(--text-secondary)] truncate">
                              {msg.replyTo.preview}
                            </div>
                          </div>
                        )}

                        <p
                          style={{ fontSize: `${fontSize}px` }}
                          className="whitespace-pre-wrap"
                        >
                          {renderRichContent(msg.content)}
                        </p>

                        {/* WhatsApp Timestamp + Double Check Read Receipt */}
                        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
                          <span>{msg.timestamp}</span>
                          {readReceipts && (
                            <CheckCheck
                              aria-label="Read by council"
                              className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]"
                            />
                          )}
                        </div>
                      </div>

                      {msg.reaction && (
                        <button
                          type="button"
                          onClick={() => onToggleReaction(msg.id, msg.reaction!)}
                          className="absolute -bottom-2.5 right-3 px-1.5 py-0.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[11px] shadow-sm cursor-pointer"
                        >
                          {msg.reaction}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            }

            // Incoming AI Wide Technical Reading Card (full stream column width)
            return (
              <div
                key={msg.id}
                className="animate-message-in max-w-3xl mx-auto flex justify-start group"
              >
                <div className="flex items-start gap-2.5 w-full min-w-0">
                  {/* Top-left circular DM Avatar (clickable for AI details) */}
                  <button
                    type="button"
                    onClick={() => agentMeta && onInspectAgent(agentMeta.id)}
                    disabled={!agentMeta}
                    title={agentMeta ? `查看 ${agentMeta.name} 详情` : undefined}
                    aria-label={agentMeta ? `View ${agentMeta.name} details` : msg.senderName}
                    className={`press-scale w-8 h-8 mt-0.5 rounded-[10px] flex items-center justify-center shrink-0 border border-[var(--border-hairline)] ${
                      agentMeta ? 'hover:ring-2 hover:ring-teal-600/40 dark:hover:ring-[#00C29F]/40 cursor-pointer' : ''
                    } ${agentMeta?.avatarBgClass || 'bg-teal-500/15'} ${agentMeta?.avatarTextClass || 'text-teal-700'}`}
                  >
                    <ModelBadgeIcon
                      modelKey={msg.model || msg.senderName}
                      className="w-4 h-4"
                    />
                  </button>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2 px-0.5">
                      {/* Compact Sender Line */}
                      <div className="flex items-center gap-1.5 text-xs flex-wrap min-w-0">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {msg.senderHandle}
                        </span>
                        {msg.model && (
                          <>
                            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                            <span className="text-[var(--text-secondary)]">{msg.model}</span>
                          </>
                        )}
                        {!channel.isDirect && (
                          <>
                            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                            <span className="capitalize text-[var(--text-muted)]">{msg.phase}</span>
                          </>
                        )}
                      </div>

                      {/* Hover Reply / React actions aligned cleanly on header line */}
                      <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-150 flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onSetReplyingTo({
                              id: msg.id,
                              senderHandle: msg.senderHandle,
                              preview: msg.content,
                            })
                          }
                          title="Reply to message"
                          className="p-1 rounded-[8px] hover:bg-[var(--surface-panel)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <CornerUpLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleReaction(msg.id, '❤️')}
                          title="Like"
                          className="p-1 rounded-[8px] hover:bg-[var(--surface-panel)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <Heart className={`w-3.5 h-3.5 ${msg.reaction ? 'fill-rose-500 text-rose-500' : ''}`} />
                        </button>
                      </div>
                    </div>

                    {/* Relume Collapsible Step Trace tucked cleanly above bubble */}
                    {streamImplicitSteps && msg.steps && msg.steps.length > 0 && (
                      <div className="px-1">
                        <button
                          type="button"
                          onClick={() => toggleSteps(msg.id)}
                          className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] py-0.5 transition-colors cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                          )}
                          <Clock className="w-3 h-3 text-[var(--text-muted)]" />
                          <span className="font-medium tabular-nums">{msg.workedFor}</span>
                          {msg.stepsSummary && (
                            <>
                              <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                              <span className="text-[var(--text-muted)] tabular-nums">
                                {msg.stepsSummary}
                              </span>
                            </>
                          )}
                        </button>

                        {isExpanded && (
                          <div className="animate-popover-in mt-1 pl-3 border-l border-[var(--border-hairline)] space-y-1 py-1">
                            {msg.steps.map((step) => (
                              <div
                                key={step.id}
                                className="flex items-center justify-between gap-3 text-xs"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {step.status === 'done' ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-[#00C29F]" />
                                  ) : step.status === 'running' ? (
                                    <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-teal-600 dark:text-[#00C29F]" />
                                  ) : (
                                    <Clock className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-[#FF8D28]" />
                                  )}
                                  <span className="text-[var(--text-secondary)] truncate">
                                    {step.label}
                                  </span>
                                </div>
                                <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)] shrink-0">
                                  {step.duration}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Incoming AI Chat Bubble */}
                    <div className="relative">
                      <IncomingAiBubbleBody
                        msg={msg}
                        agentMeta={agentMeta}
                        inlineCodeDiff={inlineCodeDiff}
                        isCopied={isCopied}
                        fontSize={fontSize}
                        onCopySnippet={handleCopySnippet}
                        onNavigateView={onNavigateView}
                        onApprovalDecision={onApprovalDecision}
                        onScrollToEnd={() =>
                          streamEndRef.current?.scrollIntoView({ behavior: 'auto' })
                        }
                      />

                      {msg.reaction && (
                        <button
                          type="button"
                          onClick={() => onToggleReaction(msg.id, msg.reaction!)}
                          className="absolute -bottom-2.5 left-3 px-1.5 py-0.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[11px] shadow-sm cursor-pointer"
                        >
                          {msg.reaction}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}

        {/* WhatsApp / Instagram DM Incoming Typing + Streaming Sandbox Bubble */}
        {isStreaming && typingAgent && (
          <div className="animate-message-in max-w-3xl mx-auto flex justify-start">
            <div className="flex items-end gap-2.5 max-w-[85%]">
              <button
                type="button"
                onClick={() => onInspectAgent(typingAgent.id)}
                title={`查看 ${typingAgent.name} 详情`}
                aria-label={`View ${typingAgent.name} details`}
                className={`press-scale w-8 h-8 rounded-full flex items-center justify-center shrink-0 border border-[var(--border-hairline)] hover:ring-2 hover:ring-teal-600/40 dark:hover:ring-[#00C29F]/40 cursor-pointer ${typingAgent.avatarBgClass} ${typingAgent.avatarTextClass}`}
              >
                <ModelBadgeIcon modelKey={typingAgent.model} className="w-4 h-4" />
              </button>

              <div className="min-w-0 max-w-[90%]">
                <StreamingThinkingPill
                  label="Thinking"
                  agentHandle={typingAgent.handle}
                  steps={STREAMING_STEPS}
                  activeStepIndex={streamingStepIndex}
                  showSteps={streamImplicitSteps}
                />
              </div>
            </div>
          </div>
        )}

        <div ref={streamEndRef} />
      </div>

      {/* WhatsApp / Instagram DM Bottom Composer */}
      <div className="px-4 sm:px-6 pb-4 pt-2.5 border-t border-[var(--border-hairline)] bg-[var(--surface-card)] shrink-0">
        <div className="max-w-3xl mx-auto relative">
          {/* Quick Interactive Scenario Triggers when draft is empty */}
          {!composerDraft && !isStreaming && !replyingTo && (
            <div className="mb-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => {
                    onComposerDraftChange(prompt);
                    requestAnimationFrame(() => composerRef.current?.focus());
                  }}
                  className="press-scale px-3 py-1 rounded-full text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] border border-[var(--border-hairline)] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          {/* Replying-to Quote Preview Strip (WhatsApp / IG DM) */}
          {replyingTo && (
            <div className="animate-popover-in mb-2 px-3.5 py-2 rounded-xl bg-[var(--surface-panel)] border border-[var(--border-hairline)] flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <div className="font-semibold text-teal-700 dark:text-[#00C29F]">
                  Replying to {replyingTo.senderHandle}
                </div>
                <div className="text-[var(--text-secondary)] truncate">
                  {replyingTo.preview}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSetReplyingTo(null)}
                aria-label="Cancel reply"
                className="p-1 rounded-full hover:bg-[var(--surface-hover)] text-[var(--text-muted)] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {queuedPrompts.length > 0 && (
            <div className="mb-2 px-3 py-1.5 rounded-xl bg-[var(--surface-panel)] border border-[var(--border-hairline)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span className="truncate">
                Queued follow-up ({queuedPrompts.length}): {queuedPrompts[0]}
              </span>
              <span className="font-mono text-[11px] text-teal-700 dark:text-[#00C29F] shrink-0 ml-2">
                Waiting
              </span>
            </div>
          )}

          <MentionPickerComposer
            ref={composerRef}
            value={composerDraft}
            onChange={onComposerDraftChange}
            onSubmit={onSendMessage}
            agents={agents}
            skills={skills}
            dmAgent={dmAgent}
            selectedModel={selectedModel}
            onSelectModel={onSelectModel}
            isStreaming={isStreaming}
            sendOnEnter={sendOnEnter}
            fontSize={fontSize}
          />
        </div>
      </div>
    </div>
  );
};
