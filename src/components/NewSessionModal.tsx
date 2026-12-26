import React, { useState, useEffect } from 'react';
import { X, Users, GitBranch } from 'lucide-react';
import { AgentMember } from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';
import { useI18n } from '../utils/i18n';

interface NewSessionModalProps {
  isOpen: boolean;
  agents: AgentMember[];
  onClose: () => void;
  onCreateSession: (payload: {
    topic: string;
    branch: string;
    selectedAgentIds: string[];
  }) => void;
}

export const NewSessionModal: React.FC<NewSessionModalProps> = ({
  isOpen,
  agents,
  onClose,
  onCreateSession,
}) => {
  const { t } = useI18n();
  const enabledAgents = agents.filter((a) => a.enabledInWorkspace);
  const selectableAgents = enabledAgents.length > 0 ? enabledAgents : agents;
  const [topic, setTopic] = useState(
    'Design distributed idempotency key store for webhook retries'
  );
  const [branch, setBranch] = useState('wt/council-idempotency-v1');
  const [selectedIds, setSelectedIds] = useState<string[]>(
    selectableAgents.map((a) => a.id)
  );

  useEffect(() => {
    if (!isOpen) return;
    const enabled = agents.filter((a) => a.enabledInWorkspace);
    const list = enabled.length > 0 ? enabled : agents;
    setSelectedIds(list.map((a) => a.id));
  }, [isOpen, agents]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const toggleAgent = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((item) => item !== id)
          : prev
        : [...prev, id]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || selectedIds.length === 0) return;
    onCreateSession({
      topic: topic.trim(),
      branch: branch.trim() || 'wt/council-session',
      selectedAgentIds: selectedIds,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="summon-council-title"
      onClick={onClose}
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-lg rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-teal-600 dark:text-[#00C29F]" />
            <h2
              id="summon-council-title"
              className="text-base font-semibold text-[var(--text-primary)]"
            >
              {t('发起多模型议事会话', 'Summon AI Council Session')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-panel)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label
              htmlFor="council-topic"
              className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
            >
              Deliberation Objective
            </label>
            <textarea
              id="council-topic"
              rows={2}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500"
              placeholder="Describe the engineering proposal or review task..."
            />
          </div>

          <div>
            <label
              htmlFor="council-worktree"
              className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
            >
              Target Worktree Origin
            </label>
            <div className="relative">
              <GitBranch className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="council-worktree"
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-sm font-mono rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-[var(--text-secondary)] mb-2">
              Participating Magpie Models ({selectedIds.length} selected)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {selectableAgents.map((agent) => {
                const checked = selectedIds.includes(agent.id);
                return (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => toggleAgent(agent.id)}
                    className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-left transition-colors duration-150 cursor-pointer ${
                      checked
                        ? 'bg-[var(--surface-panel)] border-teal-600 dark:border-[#00C29F]'
                        : 'bg-transparent border-[var(--border-hairline)] opacity-60 hover:opacity-100'
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${agent.avatarBgClass} ${agent.avatarTextClass}`}
                    >
                      <ModelBadgeIcon modelKey={agent.model} className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {agent.handle}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {agent.model}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={!topic.trim() || selectedIds.length === 0}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-40 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] cursor-pointer"
            >
              {t('开始议事', 'Start Deliberation')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
