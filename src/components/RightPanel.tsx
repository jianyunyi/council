import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  User,
  AlertTriangle,
  Check,
  GitPullRequest,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileCode2,
  ArrowUpRight,
  ShieldAlert,
} from 'lucide-react';
import {
  PullRequestItem,
  SharedWorkspaceFile,
  WorkspaceView,
} from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';
import { UserAccount } from '../types/settings';
import { isAppReducedMotion } from '../utils/motion';
import { useI18n } from '../utils/i18n';

interface RightPanelProps {
  activeView: WorkspaceView;
  pullRequests: PullRequestItem[];
  activePr: PullRequestItem;
  onSelectPr: (prId: string) => void;
  sharedFiles: SharedWorkspaceFile[];
  onInspectSharedFile: (file: SharedWorkspaceFile) => void;
  onApplyRecommendation: (prId: string, recId: string) => void;
  onSelectView: (view: WorkspaceView) => void;
  account?: UserAccount | null;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  collapsible?: boolean;
  expandedWidth?: number;
  isResizing?: boolean;
  density?: 'compact' | 'comfortable';
}

interface CascadeRightBlockProps {
  collapsed: boolean;
  index: number;
  reduced: boolean;
  className?: string;
  children: React.ReactNode;
}

const CascadeRightBlock: React.FC<CascadeRightBlockProps> = ({
  collapsed,
  index,
  reduced,
  className = '',
  children,
}) => (
  <motion.div
    initial={false}
    animate={{
      opacity: collapsed ? 0 : 1,
      x: collapsed ? 10 : 0,
    }}
    transition={
      reduced
        ? { duration: 0.01 }
        : {
            type: 'spring',
            stiffness: 300,
            damping: 26,
            delay: collapsed ? 0 : 0.05 + index * 0.035,
          }
    }
    aria-hidden={collapsed}
    className={`${collapsed ? 'pointer-events-none' : ''} ${className}`}
  >
    {children}
  </motion.div>
);

export const RightPanel: React.FC<RightPanelProps> = ({
  activeView,
  pullRequests,
  activePr,
  onSelectPr,
  sharedFiles,
  onInspectSharedFile,
  onApplyRecommendation,
  onSelectView,
  account,
  collapsed = false,
  onToggleCollapse,
  collapsible = true,
  expandedWidth = 332,
  isResizing = false,
  density = 'comfortable',
}) => {
  const { t } = useI18n();
  const isCompact = density === 'compact';
  const prefersReduced = useReducedMotion();
  const reduced = Boolean(prefersReduced || isAppReducedMotion());
  const isCollapsed = collapsible ? collapsed : false;

  const isReviewMode = activeView === 'review';

  const widthSpring =
    reduced || isResizing
      ? { duration: 0.01 }
      : { type: 'spring' as const, stiffness: 260, damping: 24 };
  const toggleSpring = reduced
    ? { duration: 0.01 }
    : { type: 'spring' as const, stiffness: 300, damping: 22 };

  return (
    <motion.aside
      aria-label={
        isReviewMode
          ? 'PR review findings and recommendations'
          : 'Shared workspace files and pull requests'
      }
      initial={false}
      animate={
        collapsible
          ? { width: isCollapsed ? 64 : expandedWidth }
          : { width: '100%' }
      }
      transition={widthSpring}
      className={`relative flex flex-col h-full bg-[var(--sidebar-surface)] border border-[var(--border-hairline)] p-[10px] select-none overflow-hidden ${
        collapsible ? 'rounded-[24px]' : 'rounded-none border-y-0 border-r-0'
      }`}
    >
      {/* Top Header: Collapse Toggle (left edge) + Title + Grainy Teal Badge */}
      <div className="relative flex items-center h-[44px] px-[8px] mb-1.5 shrink-0 overflow-hidden">
        {collapsible && onToggleCollapse && (
          <motion.button
            type="button"
            onClick={onToggleCollapse}
            aria-label={isCollapsed ? 'Expand right sidebar' : 'Collapse right sidebar'}
            aria-expanded={!isCollapsed}
            title={isCollapsed ? '展开右侧栏' : '收起右侧栏'}
            initial={false}
            animate={{ left: isCollapsed ? 4 : 0 }}
            transition={toggleSpring}
            className="press-scale absolute top-[4px] z-[2] w-9 h-9 rounded-[12px] bg-[var(--fill-2)] hover:bg-[var(--fill-3)] text-[var(--text-primary)] grid place-items-center cursor-pointer"
          >
            <motion.svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              initial={false}
              animate={{ rotate: isCollapsed ? 180 : 0 }}
              transition={toggleSpring}
              className="w-[18px] h-[18px] fill-none stroke-current"
              strokeWidth={1.9}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9.5 6.5 15 12l-5.5 5.5" />
            </motion.svg>
          </motion.button>
        )}

        <CascadeRightBlock
          collapsed={isCollapsed}
          index={0}
          reduced={reduced}
          className={`min-w-0 flex-1 ${collapsible ? 'pl-11' : 'pr-9'}`}
        >
          <div className="text-[13.5px] font-semibold text-[var(--text-primary)] tracking-tight truncate">
            {isReviewMode
              ? t('PR 评审建议', 'Review Recommendations')
              : t('共享上下文与 PR', 'Shared Context & PRs')}
          </div>
          <div className="text-[10.5px] text-[var(--text-muted)] truncate tabular-nums leading-tight">
            {isReviewMode
              ? `PR #${activePr.number} · ${activePr.recommendations.length} ${t('条发现', 'findings')}`
              : `${sharedFiles.length} ${t('共享文件', 'shared files')} · ${pullRequests.length} PRs`}
          </div>
        </CascadeRightBlock>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar py-1">
        {isCollapsed ? (
          isReviewMode ? (
            <div className="flex flex-col items-center gap-1.5 pt-1">
              <button
                type="button"
                onClick={onToggleCollapse}
                title={`PR #${activePr.number} · ${activePr.recommendations.length} 条评审建议`}
                aria-label="Expand review recommendations"
                className="relative w-[44px] h-[44px] rounded-[14px] bg-[var(--fill-2)] hover:bg-[var(--fill-3)] flex items-center justify-center text-amber-600 dark:text-[#FF8D28] cursor-pointer transition-colors"
              >
                <ShieldAlert className="w-5 h-5" />
                {activePr.recommendations.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-[10px] font-mono font-semibold text-black grid place-items-center">
                    {activePr.recommendations.length}
                  </span>
                )}
              </button>

              <div className="w-6 h-px bg-[var(--border-hairline)] my-1" />

              {activePr.recommendations.map((rec, idx) => (
                <button
                  key={rec.id}
                  type="button"
                  onClick={onToggleCollapse}
                  title={`${rec.title} (${rec.file}:${rec.line})`}
                  aria-label={rec.title}
                  className={`w-[44px] h-[44px] rounded-[14px] flex items-center justify-center cursor-pointer transition-colors border ${
                    rec.applied
                      ? 'bg-[var(--fill-1)] border-emerald-500/40 text-emerald-600 dark:text-[#00C29F]'
                      : 'bg-[var(--fill-1)] border-transparent hover:bg-[var(--fill-2)] text-[var(--text-secondary)]'
                  }`}
                >
                  {rec.applied ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <span className="text-xs font-mono font-semibold">
                      F{idx + 1}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1.5 pt-1">
              {/* Owner compact tile */}
              <button
                type="button"
                onClick={onToggleCollapse}
                title={
                  account
                    ? `${account.name} (${account.handle})`
                    : 'Staff Engineer (@Lead)'
                }
                aria-label="Expand right panel to inspect owner"
                className="w-[44px] h-[44px] rounded-[14px] bg-[var(--fill-1)] hover:bg-[var(--fill-2)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer transition-colors"
              >
                <User className="w-[18px] h-[18px]" />
              </button>

              <div className="w-6 h-px bg-[var(--border-hairline)] my-1" />

              {/* Shared Workspace Files compact tiles */}
              {sharedFiles.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => onInspectSharedFile(file)}
                  title={`${file.path} · ${file.lastEditedBy}`}
                  aria-label={`Inspect ${file.path}`}
                  className="w-[44px] h-[44px] rounded-[14px] bg-[var(--fill-1)] hover:bg-[var(--fill-2)] flex items-center justify-center text-teal-600 dark:text-[#00C29F] cursor-pointer transition-colors"
                >
                  <FileCode2 className="w-[18px] h-[18px]" />
                </button>
              ))}

              <div className="w-6 h-px bg-[var(--border-hairline)] my-1" />

              {/* Pull Requests compact tiles */}
              {pullRequests.map((pr) => {
                const isSelected = pr.id === activePr.id;
                return (
                  <button
                    key={pr.id}
                    type="button"
                    onClick={() => {
                      onSelectPr(pr.id);
                      onSelectView('review');
                    }}
                    title={`PR #${pr.number}: ${pr.title}`}
                    aria-label={`Open PR #${pr.number}`}
                    className={`relative w-[44px] h-[44px] rounded-[14px] flex flex-col items-center justify-center cursor-pointer transition-colors border ${
                      isSelected
                        ? 'bg-[var(--fill-2)] border-teal-600/55 dark:border-[#00C29F]/55 text-[var(--text-primary)]'
                        : 'bg-[var(--fill-1)] border-transparent hover:bg-[var(--fill-2)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {pr.status === 'approved' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-[#00C29F]" />
                    ) : pr.status === 'reviewing' ? (
                      <Clock className="w-4 h-4 text-amber-600 dark:text-[#FF8D28]" />
                    ) : (
                      <GitPullRequest className="w-4 h-4 text-violet-600 dark:text-[#BA88FF]" />
                    )}
                    <span className="text-[9px] font-mono leading-none mt-0.5 tabular-nums">
                      #{pr.number}
                    </span>
                  </button>
                );
              })}
            </div>
          )
        ) : isReviewMode ? (
          <div className="space-y-3 px-0.5">
            {activePr.recommendations.length === 0 ? (
              <div className="p-4 rounded-[14px] bg-[var(--fill-1)] text-xs text-[var(--text-secondary)]">
                {t('暂无 Council 评审建议。检查状态请查看 PR 进度。', 'No Council recommendations recorded. See PR progress for check results.')}
              </div>
            ) : (
              activePr.recommendations.map((rec, idx) => (
                <CascadeRightBlock
                  key={rec.id}
                  collapsed={isCollapsed}
                  index={idx + 1}
                  reduced={reduced}
                  className="p-3.5 rounded-[14px] bg-[var(--fill-1)] hover:bg-[var(--fill-2)]/70 space-y-2 transition-colors duration-150"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-medium ${
                        rec.severity === 'critical'
                          ? 'text-rose-600 dark:text-rose-400'
                          : rec.severity === 'warning'
                          ? 'text-amber-700 dark:text-[#FF8D28]'
                          : 'text-teal-700 dark:text-[#00C29F]'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span className="capitalize">{rec.severity}</span>
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] truncate">
                      {rec.file}:{rec.line}
                    </span>
                  </div>

                  <h4 className="text-sm font-semibold text-[var(--text-primary)] leading-snug">
                    {rec.title}
                  </h4>

                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {rec.detail}
                  </p>

                  <div className="p-2.5 rounded-[10px] bg-[var(--fill-2)] font-mono text-[11px] text-[var(--text-primary)] overflow-x-auto">
                    {rec.proposedFix}
                  </div>

                  <div className="pt-1 flex items-center justify-end">
                    <button
                      type="button"
                      disabled={rec.applied}
                      onClick={() => onApplyRecommendation(activePr.id, rec.id)}
                      className={`press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                        rec.applied
                          ? 'bg-[var(--fill-2)] text-emerald-700 dark:text-[#00C29F] cursor-default'
                          : 'bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae]'
                      }`}
                    >
                      {rec.applied ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Patch Applied</span>
                        </>
                      ) : (
                        <span>Apply Patch to Worktree</span>
                      )}
                    </button>
                  </div>
                </CascadeRightBlock>
              ))
            )}
          </div>
        ) : (
          <div className={`${isCompact ? 'space-y-3' : 'space-y-4'} px-0.5`}>
            {/* Workspace Owner */}
            <CascadeRightBlock collapsed={isCollapsed} index={1} reduced={reduced}>
              <div className="px-2 mb-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                Workspace Owner
              </div>
              <div className="flex items-center gap-3 px-2.5 py-2.5 rounded-[14px] bg-[var(--fill-1)]">
                <div className="w-8 h-8 rounded-[10px] bg-[var(--fill-2)] flex items-center justify-center shrink-0">
                  <User className="w-4 h-4 text-[var(--text-primary)]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                    {account ? account.name : 'Staff Engineer'}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">
                    {account
                      ? `${account.handle} · ${account.email}`
                      : '@Lead · Approval Authority'}
                  </div>
                </div>
              </div>
            </CascadeRightBlock>

            {/* Shared Workspace Files */}
            <CascadeRightBlock
              collapsed={isCollapsed}
              index={2}
              reduced={reduced}
              className="pt-1 border-t border-[var(--border-hairline)]"
            >
              <div className="px-2 mb-1.5 flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                <span>Shared Workspace Files</span>
                <span className="font-mono tabular-nums">{sharedFiles.length}</span>
              </div>
              <div className="space-y-1.5">
                {sharedFiles.map((file) => (
                  <button
                    key={file.id}
                    type="button"
                    onClick={() => onInspectSharedFile(file)}
                    className="group press-scale w-full text-left px-3 py-2.5 rounded-[14px] bg-[var(--fill-1)] hover:bg-[var(--fill-2)] cursor-pointer transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileCode2 className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F] shrink-0" />
                        <span className="text-xs font-mono font-medium text-[var(--text-primary)] truncate">
                          {file.path}
                        </span>
                      </div>
                      <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-muted)] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                    </div>
                    <div className="mt-1 pl-5.5 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] truncate">
                      <span>{file.stack}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-teal-700 dark:text-[#00C29F]">
                        {file.lastEditedBy}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{file.updatedAt}</span>
                    </div>
                  </button>
                ))}
              </div>
            </CascadeRightBlock>

            {/* Pull Requests & Worktrees */}
            <CascadeRightBlock
              collapsed={isCollapsed}
              index={3}
              reduced={reduced}
              className="pt-1 border-t border-[var(--border-hairline)]"
            >
              <div className="px-2 mb-1.5 flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                <span>Pull Requests &amp; Worktrees</span>
                <span className="font-mono tabular-nums">{pullRequests.length}</span>
              </div>
              <div className="space-y-1.5">
                {pullRequests.map((pr) => {
                  const isSelected = pr.id === activePr.id;
                  return (
                    <button
                      key={pr.id}
                      type="button"
                      onClick={() => {
                        onSelectPr(pr.id);
                        onSelectView('review');
                      }}
                      className={`group press-scale w-full text-left px-3 py-2.5 rounded-[14px] border cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[var(--fill-2)] border-teal-600/55 dark:border-[#00C29F]/55'
                          : 'bg-[var(--fill-1)] border-transparent hover:bg-[var(--fill-2)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {pr.status === 'approved' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-[#00C29F]" />
                          ) : pr.status === 'reviewing' ? (
                            <Clock className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-[#FF8D28]" />
                          ) : (
                            <GitPullRequest className="w-3.5 h-3.5 shrink-0 text-violet-600 dark:text-[#BA88FF]" />
                          )}
                          <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                            #{pr.number}
                          </span>
                        </div>
                        <span className="text-xs font-mono tabular-nums shrink-0">
                          <span className="text-emerald-600 dark:text-[#00C29F]">
                            +{pr.additions}
                          </span>{' '}
                          <span className="text-rose-600 dark:text-rose-400">
                            -{pr.deletions}
                          </span>
                        </span>
                      </div>
                      <div className="mt-1 text-xs font-medium text-[var(--text-primary)] line-clamp-2 leading-snug">
                        {pr.title}
                      </div>
                      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] truncate">
                        <ModelBadgeIcon
                          modelKey={pr.model}
                          className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]"
                        />
                        <span
                          className={`font-medium truncate ${
                            pr.source === 'github'
                              ? 'text-teal-700 dark:text-[#00C29F]'
                              : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {pr.source === 'github' ? 'GitHub' : pr.model}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="shrink-0 tabular-nums">{pr.updatedAt}</span>
                        {pr.findingsCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5 text-amber-700 dark:text-[#FF8D28] shrink-0">
                              <AlertCircle className="w-3 h-3" />
                              {pr.findingsCount}
                            </span>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </CascadeRightBlock>
          </div>
        )}
      </div>
    </motion.aside>
  );
};
