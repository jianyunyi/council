import React, { useState, useEffect, useRef } from 'react';
import {
  FileCode2,
  FileDiff,
  Terminal as TerminalIcon,
  Globe,
  GitBranch,
  UploadCloud,
  Play,
  RotateCw,
  ShieldAlert,
  CheckCircle2,
  Copy,
  Check,
  Lock,
  Unlock,
  Plus,
  Plug,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { AgentMember, WorkspacePermission } from '../types/council';
import { SettingsCategory } from '../types/settings';
import { ModelBadgeIcon } from './ModelIcons';
import { DiffViewer } from './DiffViewer';
import { MorphSelect } from './MorphSelect';
import { useI18n } from '../utils/i18n';

interface SandboxViewProps {
  agents: AgentMember[];
  activeAgentId: string;
  targetPrNumber?: number;
  autoRunTests?: boolean;
  terminalHistoryLimit?: number;
  onSelectAgent: (agentId: string) => void;
  onPushToPr: (agent: AgentMember) => number;
  onChangePermission: (agentId: string, permission: WorkspacePermission) => void;
  onInspectAgent: (agentId: string) => void;
  onSwitchWorkspace: (agentId: string, branch: string) => void;
  onOpenCreateWorkspace: (agentId: string) => void;
  onOpenSettings?: (category?: SettingsCategory) => void;
}

type SandboxTab = 'files' | 'diff' | 'preview';

export const SandboxView: React.FC<SandboxViewProps> = ({
  agents,
  activeAgentId,
  targetPrNumber = 142,
  autoRunTests = true,
  terminalHistoryLimit = 2000,
  onSelectAgent,
  onPushToPr,
  onChangePermission,
  onInspectAgent,
  onSwitchWorkspace,
  onOpenCreateWorkspace,
  onOpenSettings,
}) => {
  const { locale, t } = useI18n();
  const enabledAgents = agents.filter((a) => a.enabledInWorkspace);
  const activeAgent =
    enabledAgents.find((a) => a.id === activeAgentId) || enabledAgents[0];
  const [tab, setTab] = useState<SandboxTab>('files');
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [extraLogs, setExtraLogs] = useState<string[]>([]);
  const [terminalInput, setTerminalInput] = useState('');
  const [terminalOpen, setTerminalOpen] = useState(true);
  const [terminalHeight, setTerminalHeight] = useState(172);
  const [resizingTerminal, setResizingTerminal] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [pushedNotice, setPushedNotice] = useState<string | null>(null);
  const [copiedFile, setCopiedFile] = useState(false);

  // Interactive Sandbox Simulation state
  const [dispatchedJobs, setDispatchedJobs] = useState(24);
  const [gateBlocked, setGateBlocked] = useState(false);

  const activeAgentKey = activeAgent?.id ?? '';
  const activeBranchKey = activeAgent?.sandbox.branch ?? '';

  useEffect(() => {
    setSelectedFileIndex(0);
    setExtraLogs([]);
    setPushedNotice(null);
    setCopiedFile(false);
  }, [activeAgentKey, activeBranchKey]);

  useEffect(() => {
    if (!resizingTerminal) return;
    const onMove = (e: PointerEvent) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const rect = vp.getBoundingClientRect();
      const nextH = Math.round(Math.min(360, Math.max(116, rect.bottom - e.clientY)));
      setTerminalHeight(nextH);
    };
    const onUp = () => setResizingTerminal(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [resizingTerminal]);

  if (!activeAgent) {
    return (
      <div className="animate-view-in flex flex-col items-center justify-center h-full bg-[var(--surface-canvas)] p-6 text-center">
        <div className="max-w-sm rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-6 space-y-3">
          <div className="w-10 h-10 mx-auto rounded-xl bg-[var(--surface-panel)] border border-[var(--border-hairline)] flex items-center justify-center text-teal-600 dark:text-[#00C29F]">
            <Plug className="w-5 h-5" />
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            暂无已连接的 AI 沙盒模型
          </h2>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            当前所有 AI 模型供应商均已断开。请在设置中连接至少一个供应商以启用专属沙盒工作区。
          </p>
          {onOpenSettings && (
            <button
              type="button"
              onClick={() => onOpenSettings('providers')}
              className="press-scale inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] cursor-pointer"
            >
              前往连接供应商
            </button>
          )}
        </div>
      </div>
    );
  }

  const agentWorkspaces = activeAgent.workspaces ?? [activeAgent.sandbox];
  const activeFile =
    activeAgent.sandbox.files[selectedFileIndex] || activeAgent.sandbox.files[0];

  const runTerminalCommand = (cmd: string) => {
    const trimmed = cmd.trim();
    if (!trimmed) return;
    setTerminalOpen(true);

    let response: string[] = [];
    if (trimmed.includes('git')) {
      response = [
        `On branch ${activeAgent.sandbox.branch}`,
        `Modified: ${activeAgent.sandbox.files[0]?.path || 'workspace'} (+24 -7)`,
      ];
    } else if (trimmed.includes('magpie')) {
      response = [
        `Magpie route: ${activeAgent.magpieRoute}`,
        `Permission: ${activeAgent.permission} · Status: ${activeAgent.status}`,
      ];
    } else if (trimmed === 'clear') {
      setExtraLogs([]);
      return;
    } else {
      response = [
        `✓ Executed "${trimmed}" inside ${activeAgent.sandbox.runtimeLabel}`,
        `✓ 0 errors · Ready for Shared Workspace review`,
      ];
    }

    setExtraLogs((prev) => [...prev, `$ ${trimmed}`, ...response]);
  };

  const handleRunTests = () => {
    runTerminalCommand(
      `sandbox-exec --worktree=${activeAgent.sandbox.branch} --test`
    );
  };

  const handleCopyFile = () => {
    if (!activeFile) return;
    navigator.clipboard?.writeText(activeFile.content);
    setCopiedFile(true);
    setTimeout(() => setCopiedFile(false), 1800);
  };

  const handlePush = () => {
    if (activeAgent.permission !== 'write-approved') {
      onChangePermission(activeAgent.id, 'write-approved');
    }
    if (autoRunTests) {
      setTerminalOpen(true);
      setExtraLogs((prev) => [
        ...prev,
        `$ sandbox-exec --worktree=${activeAgent.sandbox.branch} --pre-upload-test`,
        `✓ Pre-upload checks passed inside ${activeAgent.sandbox.runtimeLabel}`,
      ]);
    }
    const updatedPrNum = onPushToPr(activeAgent) || targetPrNumber;
    setPushedNotice(
      `Uploaded ${activeAgent.sandbox.branch} to Shared Workspace PR #${updatedPrNum}`
    );
    setTimeout(() => setPushedNotice(null), 3500);
  };

  const isWriteApproved = activeAgent.permission === 'write-approved';

  return (
    <div className="animate-view-in flex flex-col h-full bg-[var(--surface-canvas)]">
      {/* Poolside Sandbox Top Header */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-[var(--border-hairline)] bg-[var(--surface-card)] shrink-0 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Switch between AI Exclusive Sandbox Workspaces */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 lg:pb-0">
            {enabledAgents.map((ag) => {
              const selected = ag.id === activeAgent.id;
              return (
                <button
                  key={ag.id}
                  type="button"
                  onClick={() => onSelectAgent(ag.id)}
                  className={`press-scale inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 cursor-pointer ${
                    selected
                      ? 'bg-[var(--surface-panel)] border-teal-600 dark:border-[#00C29F] text-[var(--text-primary)]'
                      : 'bg-transparent border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className={ag.avatarTextClass}>
                    <ModelBadgeIcon modelKey={ag.model} className="w-3.5 h-3.5" />
                  </span>
                  <span className={`font-semibold ${ag.avatarTextClass}`}>
                    {ag.handle}
                  </span>
                  <span className="text-[var(--text-muted)]">{ag.model}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => onInspectAgent(activeAgent.id)}
              title={`查看 ${activeAgent.name} 详情`}
              aria-label={`View ${activeAgent.name} details`}
              className={`press-scale w-7 h-7 rounded-full flex items-center justify-center border border-[var(--border-hairline)] hover:ring-2 hover:ring-teal-600/40 dark:hover:ring-[#00C29F]/40 cursor-pointer shrink-0 ${activeAgent.avatarBgClass} ${activeAgent.avatarTextClass}`}
            >
              <ModelBadgeIcon modelKey={activeAgent.model} className="w-3.5 h-3.5" />
            </button>

            {agentWorkspaces.length > 1 ? (
              <MorphSelect
                ariaLabel="Switch AI workspace"
                size="xs"
                variant="surface"
                menuMinWidth={240}
                icon={<GitBranch className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />}
                value={activeAgent.sandbox.branch}
                onChange={(branch) => onSwitchWorkspace(activeAgent.id, branch)}
                className="font-mono"
                options={agentWorkspaces.map((ws) => ({
                  value: ws.branch,
                  label: ws.branch,
                  description: ws.runtimeLabel,
                  icon: <GitBranch className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />,
                }))}
              />
            ) : (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-mono text-[var(--text-muted)] mr-1">
                <GitBranch className="w-3.5 h-3.5" />
                {activeAgent.sandbox.branch}
              </span>
            )}

            <button
              type="button"
              onClick={() => onOpenCreateWorkspace(activeAgent.id)}
              className="press-scale inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
              <span>{t('新工作区', 'New Sandbox')}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onChangePermission(
                  activeAgent.id,
                  isWriteApproved ? 'read' : 'write-approved'
                )
              }
              className="press-scale inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] border border-[var(--border-hairline)] cursor-pointer whitespace-nowrap"
            >
              {isWriteApproved ? (
                <>
                  <Unlock className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
                  <span>{t('已授权写入', 'Write Approved')}</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-[#FF8D28]" />
                  <span>{t('只读模式', 'Read Only')}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handlePush}
              className="press-scale inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] cursor-pointer whitespace-nowrap"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>
                {isWriteApproved
                  ? t('同步至共享 PR', 'Upload to Shared PR')
                  : t('批准并同步 PR', 'Approve & Upload PR')}
              </span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div
            role="tablist"
            aria-label="AI sandbox panels"
            className="flex items-center gap-1 p-1 rounded-[10px] bg-[var(--surface-panel)] border border-[var(--border-hairline)] overflow-x-auto no-scrollbar"
          >
            {(
              [
                { id: 'files', label: locale === 'en-US' ? 'Files' : '文件', icon: FileCode2 },
                { id: 'diff', label: 'Diff', icon: FileDiff },
                { id: 'preview', label: locale === 'en-US' ? 'Preview' : '预览', icon: Globe },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const isActive = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setTab(item.id)}
                  className={`press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {pushedNotice ? (
            <span className="animate-popover-in inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-[#00C29F]">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {pushedNotice}
            </span>
          ) : (
            <div className="flex items-center gap-2">
              <span className="hidden md:inline text-xs text-[var(--text-muted)] mr-1">
                {activeAgent.sandbox.runtimeLabel} ·{' '}
                {activeAgent.sandbox.uploadedToShared ? 'Synced to Shared' : 'Local Draft'}
              </span>
              <button
                type="button"
                onClick={() => setTerminalOpen((o) => !o)}
                aria-expanded={terminalOpen}
                className={`press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-medium border cursor-pointer whitespace-nowrap ${
                  terminalOpen
                    ? 'bg-teal-600/10 dark:bg-[#00C29F]/15 text-teal-700 dark:text-[#00C29F] border-teal-600/35 dark:border-[#00C29F]/35'
                    : 'bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border-[var(--border-hairline)]'
                }`}
              >
                <TerminalIcon className="w-3.5 h-3.5" />
                <span>Terminal</span>
              </button>
              <button
                type="button"
                onClick={handleRunTests}
                className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-medium bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)] cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
                <span>Run Sandbox</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Sandbox Workspace Viewport + Bottom Resizable Split Terminal */}
      <div
        ref={viewportRef}
        className={`flex-1 min-h-0 overflow-hidden flex flex-col ${
          resizingTerminal ? 'select-none cursor-row-resize' : ''
        }`}
      >
        <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {tab === 'files' && (
          <div className="flex-1 min-h-0 overflow-hidden grid grid-cols-1 md:grid-cols-[230px_1fr]">
            <div className="border-b md:border-b-0 md:border-r border-[var(--border-hairline)] bg-[var(--surface-panel)] p-3 overflow-y-auto space-y-1">
              <div className="px-2 pb-1.5 text-xs font-medium text-[var(--text-muted)]">
                Sandbox Files
              </div>
              {activeAgent.sandbox.files.map((file, idx) => (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedFileIndex(idx)}
                  className={`press-scale w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[10px] text-left text-xs font-mono cursor-pointer ${
                    idx === selectedFileIndex
                      ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] border border-transparent'
                  }`}
                >
                  <span className="truncate">{file.path.split('/').slice(-1)[0]}</span>
                  {file.modified && (
                    <span className="text-[10px] font-semibold text-amber-700 dark:text-[#FF8D28] shrink-0">
                      M
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="overflow-auto bg-[var(--surface-canvas)] p-4 sm:p-5">
              {activeFile ? (
                <div className="animate-message-in rounded-[14px] bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--surface-panel)] flex items-center justify-between gap-3 text-xs font-mono text-[var(--text-secondary)]">
                    <span className="truncate">{activeFile.path}</span>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[var(--text-muted)]">{activeFile.language}</span>
                      <button
                        type="button"
                        onClick={handleCopyFile}
                        className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        {copiedFile ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
                            <span className="text-teal-700 dark:text-[#00C29F]">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <div className="p-4 overflow-x-auto font-mono text-xs leading-6 text-[var(--text-primary)]">
                    {activeFile.content.split('\n').map((line, i) => (
                      <div key={i} className="flex">
                        <span className="w-8 shrink-0 select-none text-[var(--text-muted)] tabular-nums text-right pr-4">
                          {i + 1}
                        </span>
                        <pre className="whitespace-pre">{line}</pre>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}

        {tab === 'diff' && (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
            <DiffViewer
              diffs={activeAgent.sandbox.diffs}
              emptyMessage={`No unstaged diffs in ${activeAgent.sandbox.branch}.`}
              compactHeader
            />
          </div>
        )}

        {tab === 'preview' && (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
            <div className="animate-message-in max-w-2xl rounded-[14px] bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden">
              <div className="px-4 py-3 bg-[var(--surface-panel)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 flex-wrap">
                <div className="text-xs font-mono text-[var(--text-secondary)] truncate">
                  {activeAgent.sandbox.previewEndpoint}
                </div>
                <span className="text-xs font-mono tabular-nums text-teal-700 dark:text-[#00C29F]">
                  {activeAgent.sandbox.previewStatus}
                </span>
              </div>

              <div className="p-5 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    {activeAgent.sandbox.previewTitle}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">
                    Interactive Tauri IPC + Go Worker Pool + Magpie Stream sandbox simulator
                  </p>
                </div>

                <div className="p-4 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <div className="text-[var(--text-muted)]">Magpie Route</div>
                    <div className="font-mono font-semibold text-[var(--text-primary)] truncate mt-1">
                      {activeAgent.model}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">Dispatched Jobs</div>
                    <div className="font-mono tabular-nums font-semibold text-[var(--text-primary)] mt-1">
                      {dispatchedJobs} / 512 ring
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">Tauri Write Gate</div>
                    <div
                      className={`font-semibold mt-1 ${
                        gateBlocked
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-[#00C29F]'
                      }`}
                    >
                      {gateBlocked ? 'BLOCKED (Unapproved)' : 'VERIFIED'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setDispatchedJobs((n) => n + 8)}
                    className="press-scale inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Dispatch Go Pool Batch (+8)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGateBlocked((v) => !v)}
                    className="press-scale inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-rose-600 dark:text-rose-400 border border-[var(--border-hairline)] cursor-pointer"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>{gateBlocked ? 'Reset Tauri Gate' : 'Test Unapproved Write'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        </div>

        {/* Bottom Split Terminal Drawer (VS Code / Cursor style) */}
        {terminalOpen ? (
          <>
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="调整终端高度（双击重置）"
              title="上下拖拽调整终端高度（双击重置）"
              onPointerDown={() => setResizingTerminal(true)}
              onDoubleClick={() => setTerminalHeight(172)}
              className={`h-1.5 shrink-0 cursor-row-resize border-t border-[var(--border-hairline)] transition-colors ${
                resizingTerminal
                  ? 'bg-teal-600/35 dark:bg-[#00C29F]/35'
                  : 'bg-[var(--surface-panel)] hover:bg-teal-600/20 dark:hover:bg-[#00C29F]/20'
              }`}
            />
            <div
              style={{ height: terminalHeight }}
              className="shrink-0 flex flex-col bg-[#0B0C0E] text-zinc-200 overflow-hidden"
            >
              <div className="px-4 py-1.5 bg-[#121418] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <TerminalIcon className="w-3.5 h-3.5 text-[#00C29F] shrink-0" />
                  <span className="text-[11px] font-mono text-zinc-400 truncate">
                    {activeAgent.sandbox.runtimeLabel} · {activeAgent.handle} ({activeAgent.sandbox.branch})
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {['git status', 'magpie status', 'clear'].map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => runTerminalCommand(cmd)}
                      className="px-2 py-0.5 rounded-[7px] text-[11px] font-mono bg-white/5 hover:bg-white/10 text-zinc-300 transition-colors cursor-pointer"
                    >
                      {cmd}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setTerminalOpen(false)}
                    title="收起终端面板"
                    aria-label="Collapse terminal drawer"
                    className="p-1 rounded-[7px] text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 px-4 py-2 font-mono text-xs leading-5 space-y-0.5 overflow-y-auto">
                {[...activeAgent.sandbox.terminalLogs, ...extraLogs]
                  .slice(-Math.max(1, terminalHistoryLimit))
                  .map((log, i) => (
                    <div
                      key={i}
                      className={
                        log.startsWith('$')
                          ? 'text-[#00C29F]'
                          : log.startsWith('✓') || log.startsWith('ok')
                          ? 'text-emerald-400'
                          : log.startsWith('WARN')
                          ? 'text-[#FF8D28]'
                          : 'text-zinc-300'
                      }
                    >
                      {log}
                    </div>
                  ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runTerminalCommand(terminalInput);
                  setTerminalInput('');
                }}
                className="px-4 py-2 border-t border-white/10 flex items-center gap-2 font-mono text-xs shrink-0"
              >
                <span className="text-[#00C29F] select-none">$</span>
                <input
                  type="text"
                  value={terminalInput}
                  onChange={(e) => setTerminalInput(e.target.value)}
                  placeholder="Type a sandbox command (e.g. go test -race, git status, magpie)..."
                  className="flex-1 bg-transparent text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                />
              </form>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setTerminalOpen(true)}
            className="shrink-0 h-8 px-4 border-t border-[var(--border-hairline)] bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] flex items-center justify-between text-[11px] font-mono text-[var(--text-secondary)] cursor-pointer transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <TerminalIcon className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
              <span>
                Terminal · {activeAgent.sandbox.branch} (
                {Math.min(
                  terminalHistoryLimit,
                  activeAgent.sandbox.terminalLogs.length + extraLogs.length
                )}{' '}
                lines)
              </span>
            </span>
            <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
              <span>展开终端</span>
              <ChevronUp className="w-3.5 h-3.5" />
            </span>
          </button>
        )}
      </div>
    </div>
  );
};
