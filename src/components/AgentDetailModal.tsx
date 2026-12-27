import React, { useEffect } from 'react';
import {
  X,
  Terminal,
  MessageCircle,
  GitBranch,
  Cpu,
  Lock,
  Unlock,
  FileCode2,
  FolderGit2,
  AtSign,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import {
  AgentMember,
  SharedWorkspaceFile,
  WorkspacePermission,
} from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';
import { useI18n } from '../utils/i18n';

interface AgentDetailModalProps {
  agent: AgentMember | null;
  sharedFiles: SharedWorkspaceFile[];
  controls?: React.ReactNode;
  onClose: () => void;
  onEnterWorkspace: (agentId: string) => void;
  onStartChat: (agentId: string) => void;
  onMentionInCouncil: (handle: string) => void;
  onChangePermission: (agentId: string, permission: WorkspacePermission) => void;
}

const STATUS_TEXT: Record<AgentMember['status'], string> = {
  ready: 'Ready in Workspace',
  deliberating: 'Deliberating',
  'waiting-approval': 'Awaiting Approval',
  completed: 'Synced to PR',
};

export const AgentDetailModal: React.FC<AgentDetailModalProps> = ({
  agent,
  sharedFiles,
  controls,
  onClose,
  onEnterWorkspace,
  onStartChat,
  onMentionInCouncil,
  onChangePermission,
}) => {
  const { t } = useI18n();

  useEffect(() => {
    if (!agent) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [agent, onClose]);

  if (!agent) return null;

  const isWriteApproved = agent.permission === 'write-approved';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="agent-detail-title"
      onClick={onClose}
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-2xl rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden shadow-2xl"
      >
        {/* Modal Header: AI Identity & Close */}
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 border border-[var(--border-hairline)] ${agent.avatarBgClass} ${agent.avatarTextClass}`}
            >
              <ModelBadgeIcon modelKey={agent.model} className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="agent-detail-title"
                  className="text-base sm:text-lg font-semibold text-[var(--text-primary)] truncate"
                >
                  {agent.name}
                </h2>
                <span className={`text-xs font-semibold font-mono ${agent.avatarTextClass}`}>
                  {agent.handle}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)] flex-wrap">
                <span>{agent.model}</span>
                <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                <span>{agent.provider}</span>
                <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                <span className="text-[var(--text-muted)]">{agent.role}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI details"
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-panel)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Detail Content Body */}
        <div className="p-5 space-y-5 max-h-[68vh] overflow-y-auto">
          {/* Key Specs Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
                <Cpu className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
                <span>Magpie API Route</span>
              </div>
              <div className="font-mono font-medium text-[var(--text-primary)] truncate">
                {agent.magpieRoute}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
                <GitBranch className="w-3.5 h-3.5 text-violet-600 dark:text-[#BA88FF]" />
                <span>Exclusive Sandbox Worktree</span>
              </div>
              <div className="font-mono font-medium text-[var(--text-primary)] truncate">
                {agent.worktree} · {agent.sandbox.runtimeLabel}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
                {agent.status === 'completed' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00C29F]" />
                ) : (
                  <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-[#FF8D28]" />
                )}
                <span>Status &amp; Telemetry</span>
              </div>
              <div className="text-[var(--text-primary)] font-medium tabular-nums">
                {STATUS_TEXT[agent.status]}
                {agent.tokensUsed != null && ' · ' + agent.tokensUsed.toLocaleString() + ' tokens'}
                {agent.avgLatencySec != null && ' · ' + agent.avgLatencySec + 's avg'}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] flex items-center justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
                  {isWriteApproved ? (
                    <Unlock className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-[#FF8D28]" />
                  )}
                  <span>Shared Write Permission</span>
                </div>
                <div className="font-medium text-[var(--text-primary)]">
                  {isWriteApproved ? 'Write Approved' : 'Read Only'}
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onChangePermission(
                    agent.id,
                    isWriteApproved ? 'read' : 'write-approved'
                  )
                }
                className="press-scale px-2.5 py-1.5 rounded-md text-[11px] font-medium bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)] cursor-pointer whitespace-nowrap shrink-0"
              >
                {isWriteApproved ? 'Set Read Only' : 'Grant Write'}
              </button>
            </div>
          </div>

          {/* Sandbox Workspace Preview & Active Files */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                Sandbox Files &amp; Preview ({agent.sandbox.files.length})
              </span>
              <span className="font-mono text-[11px] text-[var(--text-muted)] truncate">
                {agent.sandbox.previewEndpoint}
              </span>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
              {agent.sandbox.files.map((file) => (
                <div
                  key={file.path}
                  className="px-3.5 py-2.5 bg-[var(--surface-panel)] flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileCode2 className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F] shrink-0" />
                    <span className="font-mono text-[var(--text-primary)] truncate">
                      {file.path}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                    <span>{file.language}</span>
                    {file.modified && (
                      <span className="text-amber-700 dark:text-[#FF8D28] font-semibold">
                        Modified
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Shared Workspace Access Scope */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                Shared Workspace Access Scope
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                All files readable · Write requires approval
              </span>
            </div>
            <div className="rounded-lg border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
              {sharedFiles.map((sf) => {
                const canWrite = sf.writableBy.includes(agent.id) && isWriteApproved;
                return (
                  <div
                    key={sf.id}
                    className="px-3.5 py-2 bg-[var(--surface-panel)] flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FolderGit2 className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                      <span className="font-mono text-[var(--text-primary)] truncate">
                        {sf.path}
                      </span>
                    </div>
                    <span
                      className={`text-[11px] font-medium shrink-0 ${
                        canWrite
                          ? 'text-teal-700 dark:text-[#00C29F]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {canWrite ? 'Read & Write' : 'Read Only'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {controls}
        {/* Footer Actions: Enter AI Workspace & Chat with AI */}
        <div className="px-5 py-3.5 border-t border-[var(--border-hairline)] bg-[var(--surface-panel)] flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => {
              onMentionInCouncil(agent.handle);
              onClose();
            }}
            className="press-scale inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer whitespace-nowrap"
          >
            <AtSign className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
            <span>{t('在群聊中 @ 提及', '@ Mention in chat')}</span>
          </button>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                onEnterWorkspace(agent.id);
                onClose();
              }}
              className="press-scale inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)] cursor-pointer whitespace-nowrap"
            >
              <Terminal className="w-3.5 h-3.5 text-violet-600 dark:text-[#BA88FF]" />
              <span>{t('进入 AI 工作区', 'Open AI Sandbox')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onStartChat(agent.id);
                onClose();
              }}
              className="press-scale inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] cursor-pointer whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>{t(`与 ${agent.name} 对话`, `Chat with ${agent.name}`)}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
