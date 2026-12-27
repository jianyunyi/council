import React, { useEffect } from 'react';
import { X, ShieldCheck, Check, Plus } from 'lucide-react';
import { AgentMember, WorkspacePermission } from '../types/council';
import { MagpieIcon, ModelBadgeIcon } from './ModelIcons';
import { useI18n } from '../utils/i18n';

interface MagpieModalProps {
  isOpen: boolean;
  agents: AgentMember[];
  controls?: React.ReactNode;
  onClose: () => void;
  onToggleModelInWorkspace: (agentId: string) => void;
  onChangePermission: (agentId: string, permission: WorkspacePermission) => void;
  onInspectAgent: (agentId: string) => void;
}

export const MagpieModal: React.FC<MagpieModalProps> = ({
  isOpen,
  agents,
  controls,
  onClose,
  onToggleModelInWorkspace,
  onChangePermission,
  onInspectAgent,
}) => {
  const { t } = useI18n();
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeCount = agents.filter((a) => a.enabledInWorkspace).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="magpie-bridge-title"
      onClick={onClose}
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-2xl rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] flex items-center justify-center text-teal-600 dark:text-[#00C29F]">
              <MagpieIcon className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="magpie-bridge-title"
                className="text-base font-semibold text-[var(--text-primary)]"
              >
                Magpie Model Bridge &amp; Workspace Permissions
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Connect models on demand via Magpie API · {activeCount} active in Shared Workspace
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Magpie bridge dialog"
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-panel)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {controls}
        <div className="p-5 space-y-3 max-h-[70vh] overflow-y-auto">
          <div className="p-3 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] flex items-center gap-2.5 text-xs text-[var(--text-secondary)]">
            <ShieldCheck className="w-4 h-4 shrink-0 text-teal-600 dark:text-[#00C29F]" />
            <span>
              All enabled models can read Shared Workspace files. Modifying files or merging sandbox worktrees requires explicit Write approval.
            </span>
          </div>

          <div className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] overflow-hidden">
            {agents.map((agent) => (
              <div
                key={agent.id}
                className="p-3.5 bg-[var(--surface-card)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onInspectAgent(agent.id);
                    }}
                    title={t(`查看 ${agent.name} 详情`, `View ${agent.name} details`)}
                    aria-label={t(`查看 ${agent.name} 详情`, `View ${agent.name} details`)}
                    className={`press-scale w-9 h-9 rounded-lg flex items-center justify-center shrink-0 hover:ring-2 hover:ring-teal-600/40 dark:hover:ring-[#00C29F]/40 cursor-pointer ${agent.avatarBgClass} ${agent.avatarTextClass}`}
                  >
                    <ModelBadgeIcon modelKey={agent.model} className="w-5 h-5" />
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        {agent.handle}
                      </span>
                      <span className="text-xs text-[var(--text-secondary)]">
                        {agent.model}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)] truncate mt-0.5">
                      {agent.magpieRoute} · {agent.role}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {agent.enabledInWorkspace && (
                    <div className="flex items-center p-0.5 rounded-md bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-xs">
                      <button
                        type="button"
                        onClick={() => onChangePermission(agent.id, 'read')}
                        className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                          agent.permission === 'read'
                            ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        Read Only
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangePermission(agent.id, 'write-approved')}
                        className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                          agent.permission === 'write-approved'
                            ? 'bg-[var(--surface-card)] text-teal-700 dark:text-[#00C29F] border border-[var(--border-hairline)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        Write Approved
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onToggleModelInWorkspace(agent.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      agent.enabledInWorkspace
                        ? 'bg-[var(--surface-panel)] text-[var(--text-primary)] border border-[var(--border-hairline)] hover:bg-[var(--surface-hover)]'
                        : 'bg-zinc-900 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E] hover:opacity-90'
                    }`}
                  >
                    {agent.enabledInWorkspace ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
                        <span>Active</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        <span>Import Model</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border-hairline)] bg-[var(--surface-panel)] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
