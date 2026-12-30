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
  FileCode2,
  Copy,
  CornerUpLeft,
  Heart,
  Terminal,
  ArrowLeft,
  FolderKanban,
  FolderPlus,
  ArrowRightLeft,
  Send,
} from 'lucide-react';
import {
  AgentMember,
  ChannelItem,
  CouncilPhase,
  DeliberationMessage,
  MessageReplyRef,
  SkillCommand,
  ToolCallTrace,
  UserWorkspace,
  WorkspaceView,
} from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';
import { ToolCallStrip } from './ToolCallStrip';
import { UserAvatar } from './UserAvatar';
import { UserAccount } from '../types/settings';
import { motion } from 'framer-motion';
import {
  MentionPickerComposer,
  MentionPickerComposerHandle,
} from './MentionPickerComposer';
import { CompletedTaskChecklist } from './CompletedTaskChecklist';
import { CopyStreamButton, copyTextToClipboard } from './CopyStreamButton';
import {
  StreamingCodeBlock,
  StreamingReplyText,
  splitInlineText,
  parseInlineLink,
  StreamingThinkingPill,
  hasCompletedStream,
  markStreamCompleted,
} from './StreamingReply';
import { useI18n } from '../utils/i18n';
import { PaneSeparator, usePaneHeightLimit, type ResizePane } from './PaneSeparator';

export interface DelegateAgentPayload {
  fromAgentId?: string;
  fromHandle: string;
  fromName: string;
  targetAgentId: string;
  task: string;
  channelId: string;
  sourceMessageId: string;
}

interface DeliberationViewProps {
  documents?: Array<{ TaskID: string; Name: string; Path: string }>;
  onReadDocument?: (id: string, name: string) => Promise<string>;
  channel: ChannelItem;
  activeWorkspace?: UserWorkspace | null;
  onOpenCreateUserWorkspace?: () => void;
  messages: DeliberationMessage[];
  agents: AgentMember[];
  skills: SkillCommand[];
  account?: UserAccount | null;
  composerDraft: string;
  composerHeight?: number | null;
  resizePane?: ResizePane;
  stopResizing?: () => void;
  onComposerDraftChange: (val: string) => void;
  selectedModel: string;
  onSelectModel: (model: string) => void;
  isStreaming: boolean;
  streamingStepIndex: number;
  streamingAgentId?: string | null;
  liveToolCalls?: ToolCallTrace[];
  relayProgress?: {
    current: number;
    total: number;
    agentHandle: string;
    agentName: string;
  } | null;
  onStopRelay?: () => void;
  queuedPrompts: string[];
  replyingTo: MessageReplyRef | null;
  onSetReplyingTo: (ref: MessageReplyRef | null) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onSendMessage: (text: string) => void;
  onDelegateAgent?: (payload: DelegateAgentPayload) => void;
  onRetrySeat?: (messageId: string) => void;
  onApprovalDecision: (messageId: string, decision: 'approved' | 'skipped' | 'chat') => void;
  onNavigateView: (view: WorkspaceView, agentId?: string) => void;
  onOpenBrowser?: (url: string) => void;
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

const PHASES: { id: CouncilPhase; index: string; label: string; labelZh: string }[] = [
  { id: 'proposal', index: '01', label: 'Proposal', labelZh: '方案' },
  { id: 'review', index: '02', label: 'Cross-Review', labelZh: '评审' },
  { id: 'evaluation', index: '03', label: 'Evaluation', labelZh: '评估' },
  { id: 'consensus', index: '04', label: 'Consensus', labelZh: '共识' },
];

const DELEGATE_TASK_PRESETS_ZH = [
  '帮忙审查这段改动与潜在边界竞态',
  '补充单元测试并检查安全权限约束',
  '评估性能开销并给出优化重构方案',
];

const DELEGATE_TASK_PRESETS_EN = [
  'Review this change and edge-case races',
  'Add unit tests and verify sandbox guardrails',
  'Evaluate performance overhead and refactor',
];



interface IncomingAiBubbleBodyProps {
  msg: DeliberationMessage;
  agentMeta?: AgentMember;
  agents: AgentMember[];
  inlineCodeDiff: boolean;
  isCopied: boolean;
  fontSize: number;
  showCompletedChecklist: boolean;
  compact: boolean;
  isStreamingAny: boolean;
  onCopySnippet: (msgId: string, code: string) => void;
  onOpenBrowser: DeliberationViewProps['onOpenBrowser'];
  onNavigateView: (view: WorkspaceView, agentId?: string) => void;
  onApprovalDecision: (messageId: string, decision: 'approved' | 'skipped' | 'chat') => void;
  onDelegateAgent?: (payload: DelegateAgentPayload) => void;
  canRetry?: boolean;
  onRetrySeat?: () => void;
  onScrollToEnd: () => void;
}

const DELEGATE_TASK_PRESETS = [
  '帮忙审查这段改动与潜在边界竞态',
  '补充单元测试并检查安全权限约束',
  '评估性能开销并给出优化重构方案',
];

const IncomingAiBubbleBody: React.FC<IncomingAiBubbleBodyProps> = ({
  msg,
  agentMeta,
  agents,
  inlineCodeDiff,
  isCopied,
  fontSize,
  showCompletedChecklist,
  compact,
  isStreamingAny,
  onCopySnippet,
  onOpenBrowser,
  onNavigateView,
  onApprovalDecision,
  onDelegateAgent,
  canRetry = false,
  onRetrySeat,
  onScrollToEnd,
}) => {
  const { locale, t } = useI18n();
  const cardRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const presets = locale === 'en-US' ? DELEGATE_TASK_PRESETS_EN : DELEGATE_TASK_PRESETS_ZH;
  const errorMeta = msg.liveMeta?.mode === 'error' ? msg.liveMeta : undefined;
  const copyText = errorMeta && errorMeta.errorReason && !msg.content.includes(errorMeta.errorReason)
    ? `${msg.content}\n${errorMeta.errorReason}`
    : msg.originalText ?? msg.content;
  const retriesLeft = (errorMeta?.maxRetries ?? 1) - ((errorMeta?.attempts ?? 1) - 1);
  const shouldStreamRef = useRef(
    Boolean(!errorMeta && msg.isStreaming && !hasCompletedStream(msg.id))
  );
  const shouldStream = shouldStreamRef.current;
  const hasCodeBlock = Boolean(inlineCodeDiff && msg.codeChange);

  const [stage, setStage] = useState<'text' | 'code' | 'done'>(() =>
    shouldStream ? 'text' : 'done'
  );
  const peerAgents = agents.filter(
    (a) => a.enabledInWorkspace && a.handle.toLowerCase() !== msg.senderHandle.toLowerCase()
  );
  const [delegateOpen, setDelegateOpen] = useState(false);
  const [delegateTargetId, setDelegateTargetId] = useState(
    peerAgents[0]?.id || ''
  );
  const [delegateTask, setDelegateTask] = useState(presets[0]);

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

  const showCodeBlock =
    hasCodeBlock && (stage === 'code' || stage === 'done') && !msg.liveStreaming;
  const showFooter = stage === 'done' && !msg.liveStreaming;

  return (
    <div
      ref={cardRef}
      style={agentMeta ? { borderLeftColor: agentMeta.accentHex } : undefined}
      className={`relative rounded-[14px] px-4 py-3 bg-[var(--surface-panel)]/55 border border-[var(--border-hairline)] ${
        agentMeta ? 'border-l-[2.5px]' : ''
      } text-sm leading-relaxed text-[var(--text-primary)]`}
    >
      {/* Delegated From Upstream AI Banner */}
      {msg.delegatedFrom && (
        <div className="mb-2.5 px-2.5 py-1.5 rounded-xl bg-teal-500/8 dark:bg-[#00C29F]/10 border border-teal-500/20 flex items-center gap-2 text-[11.5px]">
          <ArrowRightLeft className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F] shrink-0" />
          <span className="font-semibold text-teal-700 dark:text-[#00C29F] shrink-0">
            {t(`受 ${msg.delegatedFrom.senderHandle} 指派协同`, `Delegated by ${msg.delegatedFrom.senderHandle}`)}
          </span>
          <span className="text-[var(--text-secondary)] truncate">
            {msg.delegatedFrom.task}
          </span>
        </div>
      )}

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

      {msg.toolCalls && msg.toolCalls.length > 0 && (
        <ToolCallStrip
          toolCalls={msg.toolCalls}
          live={Boolean(msg.liveStreaming)}
          compact={compact}
        />
      )}

      {!errorMeta && (
        <div ref={textRef}>
          <StreamingReplyText
            messageId={msg.id}
            content={msg.content}
            animate={shouldStream && !msg.liveStreaming}
            liveStreaming={Boolean(msg.liveStreaming)}
            fontSize={fontSize}
            onOpenBrowser={onOpenBrowser}
            onComplete={handleTextComplete}
          />
        </div>
      )}

      {errorMeta && (
        <div
          role="status"
          className="mt-2.5 rounded-xl border border-rose-500/25 bg-rose-500/[0.06] px-3 py-2 text-xs space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-semibold text-rose-700 dark:text-rose-400">
              {t('上游模型请求异常', 'Upstream Model Error')}
            </span>
            {(errorMeta.attempts || errorMeta.maxRetries) && (
              <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)]">
                {t(
                  `已尝试 ${errorMeta.attempts ?? 1} 次 · 最大重试 ${errorMeta.maxRetries ?? 1} 次`,
                  `Attempt ${errorMeta.attempts ?? 1} · Max retries ${errorMeta.maxRetries ?? 1}`
                )}
              </span>
            )}
          </div>
          <div ref={textRef} className="font-mono text-[11.5px] text-rose-800 dark:text-rose-300 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {msg.content}
            {errorMeta.errorReason && !msg.content.includes(errorMeta.errorReason) && `\n${errorMeta.errorReason}`}
          </div>
          {canRetry && retriesLeft > 0 && onRetrySeat && !isStreamingAny && (
            <div className="pt-0.5">
              <button
                type="button"
                onClick={onRetrySeat}
                className="press-scale inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] font-medium bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-500 dark:text-white dark:hover:bg-rose-400 cursor-pointer"
              >
                <span>
                  {t(
                    `重试此次请求（剩余 ${retriesLeft} 次）`,
                    `Retry (${retriesLeft} left)`
                  )}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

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

      {/* Outgoing AI-to-AI Handoff Status Card */}
      {showFooter && msg.handoff && (
        <div className="mt-3 p-2.5 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--fill-2)] text-[var(--text-primary)] shrink-0">
              <span>{msg.senderHandle}</span>
              <ArrowRightLeft className="w-3 h-3 text-teal-600 dark:text-[#00C29F]" />
              <span className="text-teal-700 dark:text-[#00C29F]">
                {msg.handoff.targetHandle}
              </span>
            </span>
            <span className="text-xs text-[var(--text-secondary)] truncate">
              {msg.handoff.task}
            </span>
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium shrink-0 ${
              msg.handoff.status === 'completed'
                ? 'bg-emerald-500/12 text-emerald-700 dark:text-[#3ce085]'
                : 'bg-amber-500/12 text-amber-700 dark:text-[#FF8D28] animate-pulse'
            }`}
          >
            {msg.handoff.status === 'completed'
              ? t('✓ 已协同交付', '✓ Delivered')
              : t('指派执行中…', 'In progress…')}
          </span>
        </div>
      )}

      {/* Post-completion Task Checklist Widget (shown only after AI finishes execution) */}
      {showFooter && showCompletedChecklist && msg.steps && msg.steps.length > 0 && (
        <CompletedTaskChecklist
          steps={msg.steps}
          workedFor={msg.workedFor}
          animateOnMount={true}
          compact={compact}
        />
      )}

      {showFooter && delegateOpen && peerAgents.length > 0 && onDelegateAgent && (
        <div className="animate-popover-in mt-3 p-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
              {t(`由 ${msg.senderHandle} 发送协办指令给其他 AI`, `Delegate task from ${msg.senderHandle} to peer AI`)}
            </span>
            <button
              type="button"
              onClick={() => setDelegateOpen(false)}
              className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {t('取消', 'Cancel')}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {peerAgents.map((peer) => {
              const selected = peer.id === delegateTargetId;
              return (
                <button
                  key={peer.id}
                  type="button"
                  onClick={() => setDelegateTargetId(peer.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                    selected
                      ? 'bg-teal-500/15 border-teal-500/45 text-teal-700 dark:text-[#00C29F]'
                      : 'bg-[var(--surface-panel)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-md inline-flex items-center justify-center ${peer.avatarBgClass} ${peer.avatarTextClass}`}
                  >
                    <ModelBadgeIcon modelKey={peer.model} className="w-2.5 h-2.5" />
                  </span>
                  <span>{peer.handle}</span>
                  <span className="opacity-70">{peer.model}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {presets.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setDelegateTask(preset)}
                className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--fill-1)] hover:bg-[var(--fill-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={delegateTask}
              onChange={(e) => setDelegateTask(e.target.value)}
              placeholder={t('输入需要该 AI 协助完成的任务...', 'Enter task for peer AI...')}
              className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
            />
            <button
              type="button"
              disabled={isStreamingAny || !delegateTargetId || !delegateTask.trim()}
              onClick={() => {
                onDelegateAgent({
                  fromAgentId: agentMeta?.id,
                  fromHandle: msg.senderHandle,
                  fromName: msg.senderName,
                  targetAgentId: delegateTargetId,
                  task: delegateTask.trim(),
                  channelId: msg.channelId,
                  sourceMessageId: msg.id,
                });
                setDelegateOpen(false);
              }}
              className="press-scale inline-flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Send className="w-3 h-3" />
              <span>{t('发送指派', 'Dispatch')}</span>
            </button>
          </div>
        </div>
      )}

      {showFooter && (
        <motion.div
          initial={shouldStream ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
          className="mt-2 flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-[var(--text-muted)]"
        >
          <div>
            {onDelegateAgent && peerAgents.length > 0 && (
              <button
                type="button"
                onClick={() => setDelegateOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-sans text-[11px] font-medium text-[var(--text-secondary)] hover:text-teal-700 dark:hover:text-[#00C29F] hover:bg-[var(--fill-2)] cursor-pointer transition-colors"
              >
                <ArrowRightLeft className="w-3 h-3" />
                <span>{t('指派协办', 'Delegate')}</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span>{msg.timestamp}</span>
            <CopyStreamButton
              text={copyText}
              containerRef={cardRef}
              sourceRef={textRef}
              disabled={Boolean(msg.liveStreaming)}
              ariaLabel={t('复制消息内容', 'Copy message')}
              title={t('复制内容', 'Copy message')}
            />
          </div>
        </motion.div>
      )}
    </div>
  );
};

interface HumanBubbleCardProps {
  msg: DeliberationMessage;
  fontSize: number;
  readReceipts: boolean;
  account?: UserAccount | null;
  renderedContent: React.ReactNode;
  onSetReplyingTo: (ref: MessageReplyRef) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
}

const HumanBubbleCard: React.FC<HumanBubbleCardProps> = ({
  msg,
  fontSize,
  readReceipts,
  account,
  renderedContent,
  onSetReplyingTo,
  onToggleReaction,
}) => {
  const { t } = useI18n();
  const bubbleRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);

  return (
    <div className="max-w-3xl mx-auto flex justify-end group">
      <div className="flex items-end gap-2 max-w-[88%] sm:max-w-[78%]">
        {!msg.pending && (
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
        )}

        <div className="relative min-w-0">
          <div
            ref={bubbleRef}
            className="relative rounded-2xl rounded-br-sm px-4 py-2.5 bg-[#E6F5F0] text-zinc-900 border border-teal-600/20 dark:bg-[#0D332B] dark:text-zinc-100 dark:border-[#00C29F]/25 text-sm leading-relaxed"
          >
            {msg.replyTo && (
              <div role="note" aria-label={t('引用消息', 'Quoted message')} className="mb-2 px-3 py-1.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.06] text-xs">
                <div className="font-semibold text-teal-700 dark:text-[#00C29F]">
                  {msg.replyTo.senderHandle}
                </div>
                <div className="text-[var(--text-secondary)] truncate">
                  {msg.replyTo.preview}
                </div>
              </div>
            )}

            <p
              ref={textRef}
              style={{ fontSize: `${fontSize}px` }}
              className="whitespace-pre-wrap"
            >
              {renderedContent}
            </p>

            <div className="mt-1.5 flex items-center justify-end gap-1.5 text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
              <span>{msg.timestamp}</span>
              {readReceipts && msg.readReceipt && (
                <CheckCheck
                  aria-label={t('已保存到会话', 'Saved to session')}
                  className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]"
                />
              )}
              {!msg.pending && (
                <CopyStreamButton
                  text={msg.content}
                  containerRef={bubbleRef}
                  sourceRef={textRef}
                  size="sm"
                  ariaLabel={t('复制消息内容', 'Copy message')}
                  title={t('复制内容', 'Copy message')}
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

        <UserAvatar
          account={account}
          size="sm"
          rounded="squircle"
          className="mb-0.5"
        />
      </div>
    </div>
  );
};

export const DeliberationView: React.FC<DeliberationViewProps> = ({
  documents = [], onReadDocument,
  channel,
  activeWorkspace = null,
  onOpenCreateUserWorkspace,
  messages,
  agents,
  skills,
  account = null,
  composerDraft,
  composerHeight = null,
  resizePane,
  stopResizing,
  onComposerDraftChange,
  selectedModel,
  onSelectModel,
  isStreaming,
  streamingStepIndex,
  streamingAgentId,
  liveToolCalls = [],
  relayProgress = null,
  onStopRelay,
  queuedPrompts,
  replyingTo,
  onSetReplyingTo,
  onToggleReaction,
  onSendMessage,
  onDelegateAgent,
  onRetrySeat,
  onApprovalDecision,
  onNavigateView,
  onOpenBrowser,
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
  const { locale, t } = useI18n();
  const isCompact = density === 'compact';
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [phaseFilter, setPhaseFilter] = useState<CouncilPhase | 'all'>('all');
  const [preview, setPreview] = useState<{ path: string; text: string } | null>(null);
  const streamEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<MentionPickerComposerHandle>(null);
  const { ref: viewRef, limit: composerLimit } = usePaneHeightLimit('composer', 0.4);
  const [editorHeight, setEditorHeight] = useState(46);
  const composerSize = Math.min(composerHeight ?? editorHeight, composerLimit);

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
    const last = messages.at(-1);
    streamEndRef.current?.scrollIntoView({ behavior: last?.liveStreaming || last?.pending ? 'instant' : 'smooth' });
  }, [messages.length, isStreaming, streamingStepIndex, liveToolCalls.length, messages.at(-1)?.liveStreaming && messages.at(-1)?.content]);

  const toggleSteps = (msgId: string) => {
    setExpandedSteps((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const handleCopySnippet = (msgId: string, code: string) => {
    void copyTextToClipboard(code);
    setCopiedCodeId(msgId);
    setTimeout(() => setCopiedCodeId(null), 1800);
  };

  const filteredMessages =
    phaseFilter === 'all' || channel.isDirect
      ? messages
      : messages.filter((m) => m.pending || m.phase === phaseFilter);

  const enabledAgents = agents.filter((a) => a.enabledInWorkspace);

  const renderRichTextInline = (text: string) => {
    return splitInlineText(text).map((part, idx) => {
      const link = parseInlineLink(part);
      if (link) {
        const { label, href } = link;
        return (
          <button
            key={idx}
            type="button"
            title={href}
            onClick={() => onOpenBrowser?.(href)}
            className="font-medium underline decoration-teal-600/50 text-teal-700 dark:text-[#00C29F] hover:opacity-80"
          >
            {label}
          </button>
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

  const quickPrompts = dmAgent
    ? [
        t('帮我梳理这个问题的关键假设', 'Identify the key assumptions behind this problem'),
        t('列出需要验证的边界情况', 'List the edge cases to verify'),
        t('总结这次私聊的结论', 'Summarize this conversation'),
      ]
    : [
        t('拆解下一步研发任务', 'Break down the next development tasks'),
        ...enabledAgents.slice(0, 2).map((agent, i) => agent.handle + ' ' + (i === 0
          ? t('提出实施方案和测试计划', 'Propose an implementation and test plan')
          : t('检查当前方案的风险和边界条件', 'Check the risks and edge cases of the current proposal'))),
      ];

  const typingAgent =
    (streamingAgentId ? agents.find((a) => a.id === streamingAgentId) : undefined) ||
    dmAgent ||
    enabledAgents[0];

  return (
    <div ref={viewRef} className="animate-view-in flex flex-col h-full bg-[var(--surface-canvas)]">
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
                  {t('私聊', 'Direct chat')} · {dmAgent.role} · {t('只读', 'Read only')}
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
                <span>{t('打开沙盒', 'Open Sandbox')}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                {channel.isUserWorkspace && activeWorkspace ? (
                  <>
                    <span className="w-6 h-6 rounded-lg bg-[var(--fill-2)] border border-[var(--border-hairline)] inline-flex items-center justify-center shrink-0">
                      <FolderKanban
                        className="w-3.5 h-3.5"
                        style={{ color: activeWorkspace.accentHex }}
                      />
                    </span>
                    <h1 className="text-base font-semibold text-[var(--text-primary)] truncate">
                      {activeWorkspace.name}
                    </h1>
                    <span className="px-2 py-0.5 rounded-full text-[10.5px] font-mono bg-[var(--fill-2)] text-[var(--text-secondary)] truncate">
                      {activeWorkspace.rootPath} · {activeWorkspace.branch}
                    </span>
                    {onOpenCreateUserWorkspace && (
                      <button
                        type="button"
                        onClick={onOpenCreateUserWorkspace}
                        className="press-scale inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-teal-500/12 text-teal-700 dark:text-[#00C29F] hover:bg-teal-500/20 cursor-pointer shrink-0"
                      >
                        <FolderPlus className="w-3 h-3" />
                        <span>{t('新建工作区', 'New Workspace')}</span>
                      </button>
                    )}
                  </>
                ) : (
                  <>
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
                  </>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                {channel.isUserWorkspace && activeWorkspace
                  ? activeWorkspace.description
                  : channel.topic}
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
                {t('全部轮次', 'All Rounds')}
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
                    <span>{locale === 'en-US' ? p.label : p.labelZh}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {phaseFilter === 'proposal' && !channel.isDirect ? (
        <section aria-label={t('方案文档', 'Design documents')} className="flex-1 min-h-0 overflow-y-auto p-5 text-[var(--text-primary)]">
          <div className="max-w-3xl mx-auto space-y-4">
            <h2 className="text-base font-semibold">{t('方案文档', 'Design documents')}</h2>
            {!documents.length && <p className="text-sm text-[var(--text-muted)]">{t('当前还没有 AI 修改或完成的设计文档。', 'No AI-modified or completed design documents yet.')}</p>}
            {documents.map((file) => <article key={file.TaskID + file.Path} className="p-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] break-all">
              <h3 className="font-medium text-sm">{file.Name}</h3>
              <code className="block mt-2 select-text text-xs text-[var(--text-muted)]">{file.Path}</code>
              {onReadDocument && /\.(md|mdx|txt|rst|adoc)$/i.test(file.Name) && <button type="button"
                className="block mt-2 text-xs text-teal-700 dark:text-[#00C29F] cursor-pointer"
                onClick={async () => {
                  if (preview?.path === file.Path) return setPreview(null);
                  try {
                    const text = await onReadDocument(file.TaskID, file.Name);
                    setPreview({ path: file.Path, text });
                  } catch { setPreview(null); }
                }}>{preview?.path === file.Path ? t('收起正文', 'Hide text') : t('查看正文', 'View text')}</button>}
              {preview?.path === file.Path && <pre className="mt-3 text-sm leading-6 whitespace-pre-wrap select-text">{preview.text}</pre>}
            </article>)}
          </div>
        </section>
      ) : <>
      {/* WhatsApp & Instagram DM Asymmetric Bubble Stream */}
      <div className={`flex-1 overflow-y-auto px-3 sm:px-6 ${isCompact ? 'py-2.5 space-y-2.5' : 'py-4 space-y-4'}`}>
        <div className="max-w-3xl mx-auto flex justify-center py-1">
          <span className="text-[11px] font-medium text-[var(--text-muted)] truncate">
            {dmAgent ? t('仅使用当前私聊的上下文', 'Only this conversation is used as context') : channel.topic}
          </span>
        </div>

        {filteredMessages.length === 0 ? (
          <div className="py-12 text-center text-sm text-[var(--text-muted)]">
            {dmAgent ? t('发送第一条私聊消息。', 'Send your first direct message.') : t('还没有消息。输入议题或使用 @ 指定角色。', 'No messages yet. Enter a topic or @mention a role.')}
          </div>
        ) : (
          filteredMessages.map((msg) => {
            const isHuman = msg.senderType === 'human';
            const agentMeta = !isHuman ? getAgentMeta(msg.senderHandle) : undefined;
            const isExpanded =
              expandedSteps[msg.id] ?? false;
            const isCopied = copiedCodeId === msg.id;

            // Outgoing Human Bubble (Right-aligned WhatsApp / Instagram DM style)
            if (isHuman) {
              return (
                <HumanBubbleCard
                  key={msg.id}
                  msg={msg}
                  fontSize={fontSize}
                  readReceipts={readReceipts}
                  account={account}
                  renderedContent={renderRichContent(msg.content)}
                  onSetReplyingTo={onSetReplyingTo}
                  onToggleReaction={onToggleReaction}
                />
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
                            <span className="capitalize text-[var(--text-muted)]">{PHASES.find((p) => p.id === msg.phase)?.[locale === 'zh-CN' ? 'labelZh' : 'label']}</span>
                          </>
                        )}
                        {msg.liveMeta?.mode === 'live' && (
                          <span
                            title={`${msg.liveMeta.providerName || 'API'} · ${msg.liveMeta.modelUsed || ''}`}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/12 text-emerald-700 dark:text-[#3ce085]"
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-[#3ce085]" />
                            <span>Live API</span>
                          </span>
                        )}
                        {msg.liveMeta?.mode === 'budget' && (
                          <span className="inline-flex items-center rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">
                            {t('预算已用完', 'Budget reached')}
                          </span>
                        )}
                        {msg.liveMeta?.mode === 'error' && (
                          <span
                            title={msg.liveMeta.resolvedUrl || msg.liveMeta.providerName}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-rose-500/12 text-rose-700 dark:text-rose-400"
                          >
                            <span>API Error</span>
                          </span>
                        )}
                        {msg.liveMeta?.mode === 'demo' && (
                          <span
                            title={t('离线演练', 'Offline demonstration')}
                            className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-[var(--fill-2)] text-[var(--text-muted)]"
                          >
                            <span>Demo</span>
                          </span>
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
                          disabled={msg.liveStreaming}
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

                    {/* Post-completion Task Checklist Toggle */}
                    {streamImplicitSteps && msg.steps && msg.steps.length > 0 && (
                      <div className="px-1">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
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
                      </div>
                    )}

                    {/* Incoming AI Chat Bubble */}
                    <div className="relative">
                      <IncomingAiBubbleBody
                        msg={msg}
                        agentMeta={agentMeta}
                        agents={agents}
                        inlineCodeDiff={inlineCodeDiff}
                        isCopied={isCopied}
                        fontSize={fontSize}
                        showCompletedChecklist={Boolean(streamImplicitSteps && isExpanded)}
                        compact={isCompact}
                        isStreamingAny={isStreaming}
                        onCopySnippet={handleCopySnippet}
                        onNavigateView={onNavigateView}
                        onOpenBrowser={onOpenBrowser}
                        onApprovalDecision={onApprovalDecision}
                        onDelegateAgent={msg.liveMeta?.mode === 'error' ? undefined : onDelegateAgent}
                        canRetry={Boolean(
                          msg.liveMeta?.mode === 'error' &&
                            msg.liveMeta?.retryable
                        )}
                        onRetrySeat={onRetrySeat && (() => onRetrySeat(msg.id))}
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
        {isStreaming && typingAgent && !messages.at(-1)?.liveStreaming && (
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
                  label={
                    liveToolCalls.some((tc) => tc.status === 'running')
                      ? t('正在调用工具', 'Using tools')
                      : t('等待席位回复', 'Waiting for response')
                  }
                  agentHandle={typingAgent.handle}
                  steps={[t('已发起议事请求', 'Requested a response')]}
                  activeStepIndex={streamingStepIndex}
                  showSteps={streamImplicitSteps}
                  toolCalls={liveToolCalls}
                />
              </div>
            </div>
          </div>
        )}

        <div ref={streamEndRef} />
      </div>

      {/* WhatsApp / Instagram DM Bottom Composer */}
      <div className="px-4 sm:px-6 pb-4 border-t border-[var(--border-hairline)] bg-[var(--surface-card)] shrink-0">
        {resizePane && stopResizing ? (
          <PaneSeparator pane="composer" size={composerSize} limit={composerLimit} resize={resizePane}
            onDragEnd={stopResizing} controls="council-message-composer" className="mb-0.5" />
        ) : <div className="h-2.5" />}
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

          {relayProgress && (
            <div className="mb-2 px-3 py-1.5 rounded-xl bg-teal-500/[0.08] dark:bg-[#00C29F]/10 border border-teal-500/25 flex items-center justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)] truncate">
                {t(
                  `AI 顺序接力回答中 (${relayProgress.current}/${relayProgress.total}) · 当前 ${relayProgress.agentHandle}`,
                  `Sequential AI reply (${relayProgress.current}/${relayProgress.total}) · ${relayProgress.agentHandle}`
                )}
              </span>
              {onStopRelay && (
                <button
                  type="button"
                  onClick={onStopRelay}
                  className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer shrink-0"
                >
                  {t('停止后续', 'Stop chain')}
                </button>
              )}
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
            editorHeight={composerHeight === null ? undefined : composerSize}
            editorHeightLimit={composerLimit}
            onEditorHeightChange={setEditorHeight}
          />
        </div>
      </div>
      </>}
    </div>
  );
};
