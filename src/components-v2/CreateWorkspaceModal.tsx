import React, { useState, useEffect } from 'react';
import { X, FolderPlus, GitBranch, Terminal, FileCode2 } from 'lucide-react';
import { AgentMember } from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';

interface CreateWorkspaceModalProps {
  isOpen: boolean;
  agents: AgentMember[];
  initialAgentId: string | null;
  onClose: () => void;
  onCreateWorkspace: (payload: {
    agentId: string;
    workspaceName: string;
    branch: string;
    runtimeLabel: string;
    initialFilePath: string;
  }) => void;
}

const RUNTIME_PRESETS = [
  {
    label: 'Go 1.23 + Tauri Sandbox',
    defaultFile: 'services/go-engine/task_module.go',
  },
  {
    label: 'NestJS + Node.js 22 Sandbox',
    defaultFile: 'services/nestjs-api/src/workspace.service.ts',
  },
  {
    label: 'Next.js + React Sandbox',
    defaultFile: 'apps/web/src/components/ModulePreview.tsx',
  },
  {
    label: 'Tauri v2 / Rust Sandbox',
    defaultFile: 'src-tauri/src/ipc_handler.rs',
  },
];

export const CreateWorkspaceModal: React.FC<CreateWorkspaceModalProps> = ({
  isOpen,
  agents,
  initialAgentId,
  onClose,
  onCreateWorkspace,
}) => {
  const enabledAgents = agents.filter((a) => a.enabledInWorkspace);
  const selectableAgents = enabledAgents.length > 0 ? enabledAgents : agents;
  const defaultAgent =
    selectableAgents.find((a) => a.id === initialAgentId) ||
    selectableAgents[0];

  const [selectedAgentId, setSelectedAgentId] = useState(defaultAgent.id);
  const [workspaceName, setWorkspaceName] = useState('');
  const [branch, setBranch] = useState('');
  const [runtimeLabel, setRuntimeLabel] = useState(RUNTIME_PRESETS[0].label);
  const [initialFilePath, setInitialFilePath] = useState(RUNTIME_PRESETS[0].defaultFile);

  useEffect(() => {
    if (!isOpen) return;
    const target =
      enabledAgents.find((a) => a.id === initialAgentId) ||
      enabledAgents[0] ||
      agents[0];
    setSelectedAgentId(target.id);
    const existingCount = target.workspaces?.length ?? 1;
    const shortHandle = target.handle.replace('@', '');
    setWorkspaceName(`${target.name} Sandbox #${existingCount + 1}`);
    setBranch(`wt/${shortHandle}-ws-${existingCount + 1}`);
    const matchedPreset =
      RUNTIME_PRESETS.find((r) =>
        target.sandbox.runtimeLabel.toLowerCase().includes(r.label.split(' ')[0].toLowerCase())
      ) || RUNTIME_PRESETS[0];
    setRuntimeLabel(matchedPreset.label);
    setInitialFilePath(matchedPreset.defaultFile);
  }, [isOpen, initialAgentId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleAgentPick = (agent: AgentMember) => {
    setSelectedAgentId(agent.id);
    const existingCount = agent.workspaces?.length ?? 1;
    const shortHandle = agent.handle.replace('@', '');
    setWorkspaceName(`${agent.name} Sandbox #${existingCount + 1}`);
    setBranch(`wt/${shortHandle}-ws-${existingCount + 1}`);
  };

  const handleRuntimePick = (label: string) => {
    setRuntimeLabel(label);
    const preset = RUNTIME_PRESETS.find((r) => r.label === label);
    if (preset) {
      setInitialFilePath(preset.defaultFile);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!branch.trim()) return;
    onCreateWorkspace({
      agentId: selectedAgentId,
      workspaceName: workspaceName.trim() || branch.trim(),
      branch: branch.trim(),
      runtimeLabel,
      initialFilePath: initialFilePath.trim() || 'workspace/index.ts',
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-workspace-title"
      onClick={onClose}
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-lg rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden shadow-2xl"
      >
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] flex items-center justify-center text-teal-600 dark:text-[#00C29F]">
              <FolderPlus className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="create-workspace-title"
                className="text-base font-semibold text-[var(--text-primary)]"
              >
                创建新 AI 专属工作区
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Isolated Git worktree &amp; sandbox environment for the selected AI model
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close create workspace dialog"
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-panel)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <div className="text-xs font-medium text-[var(--text-secondary)] mb-2">
              所属 AI 模型
            </div>
            <div className="grid grid-cols-2 gap-2">
              {selectableAgents.map((agent) => {
                const isSelected = agent.id === selectedAgentId;
                return (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => handleAgentPick(agent)}
                    className={`press-scale flex items-center gap-2.5 p-2.5 rounded-lg border text-left cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--surface-panel)] border-teal-600 dark:border-[#00C29F]'
                        : 'bg-transparent border-[var(--border-hairline)] hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${agent.avatarBgClass} ${agent.avatarTextClass}`}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="ws-name"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
              >
                工作区名称
              </label>
              <input
                id="ws-name"
                type="text"
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                placeholder="e.g. Go Cache Pool"
                className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div>
              <label
                htmlFor="ws-branch"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
              >
                Worktree 分支
              </label>
              <div className="relative">
                <GitBranch className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="ws-branch"
                  type="text"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 text-xs font-mono rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="ws-runtime"
              className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
            >
              沙盒运行环境
            </label>
            <div className="relative">
              <Terminal className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <select
                id="ws-runtime"
                value={runtimeLabel}
                onChange={(e) => handleRuntimePick(e.target.value)}
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer"
              >
                {RUNTIME_PRESETS.map((preset) => (
                  <option key={preset.label} value={preset.label}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="ws-file"
              className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
            >
              初始沙盒文件路径
            </label>
            <div className="relative">
              <FileCode2 className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="ws-file"
                type="text"
                value={initialFilePath}
                onChange={(e) => setInitialFilePath(e.target.value)}
                className="w-full pl-8 pr-3 py-2 text-xs font-mono rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
            >
              取消
            </button>
            <button
              type="submit"
              className="press-scale px-4 py-2 text-xs font-medium rounded-lg bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] cursor-pointer whitespace-nowrap"
            >
              创建并进入工作区
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
