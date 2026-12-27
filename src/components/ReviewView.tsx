import React, { useEffect, useState } from 'react';
import {
  GitPullRequest,
  CheckCircle2,
  GitBranch,
  FileDiff,
  MessageSquare,
  AlertTriangle,
  Check,
  RefreshCw,
  ExternalLink,
  Link2,
  X,
  AlertCircle,
} from 'lucide-react';
import { PullRequestItem, ThemeMode, WorkspaceView } from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';
import { PrProgressMorphCard } from './PrProgressMorphCard';
import { DiffViewer } from './DiffViewer';
import { GitHubSyncConfig } from '../utils/githubSync';
import { useI18n } from '../utils/i18n';

interface ReviewViewProps {
  pullRequest: PullRequestItem | null;
  theme: ThemeMode;
  actionLabel?: string;
  onApprovePr: (prId: string) => void;
  onApplyRecommendation: (prId: string, recId: string) => void;
  onNavigateView: (view: WorkspaceView) => void;
  githubConfig: GitHubSyncConfig;
  githubSyncing: boolean;
  githubLastSynced: string | null;
  githubError: string | null;
  githubPrCount: number;
  onConnectGitHubRepo: (repo: string) => void;
  onDisconnectGitHubRepo: () => void;
  onToggleGitHubAutoSync: (enabled: boolean) => void;
  onManualGitHubSync: () => void;
}

export const ReviewView: React.FC<ReviewViewProps> = ({
  pullRequest,
  theme,
  actionLabel,
  onApprovePr,
  onApplyRecommendation,
  onNavigateView,
  githubConfig,
  githubSyncing,
  githubLastSynced,
  githubError,
  githubPrCount,
  onConnectGitHubRepo,
  onDisconnectGitHubRepo,
  onToggleGitHubAutoSync,
  onManualGitHubSync,
}) => {
  const { t } = useI18n();
  const [subTab, setSubTab] = useState<'thread' | 'diff' | 'findings'>('thread');
  const [repoInput, setRepoInput] = useState(githubConfig.repo);

  useEffect(() => {
    setRepoInput(githubConfig.repo);
  }, [githubConfig.repo]);

  const handleSubmitRepo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoInput.trim()) return;
    onConnectGitHubRepo(repoInput.trim());
  };

  return (
    <div className="animate-view-in flex flex-col h-full bg-[var(--surface-canvas)]">
      {/* Real-Time GitHub PR Sync Bar */}
      <div className="px-4 sm:px-6 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--surface-panel)] shrink-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <form
            onSubmit={handleSubmitRepo}
            className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]"
          >
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] shrink-0">
              <Link2 className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
              <span>{t('GitHub PR 实时同步', 'Live GitHub PR Sync')}</span>
            </div>

            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder={t('owner/repo（例如 tauri-apps/tauri）', 'owner/repo (e.g. tauri-apps/tauri)')}
              aria-label={t('GitHub 仓库地址', 'GitHub repository')}
              className="h-7 w-full sm:w-64 px-2.5 rounded-md text-xs font-mono bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
            />

            <button
              type="submit"
              disabled={githubSyncing || !repoInput.trim()}
              className="press-scale h-7 px-2.5 rounded-md text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {githubSyncing
                ? t('同步中…', 'Syncing…')
                : githubConfig.repo
                ? t('切换并同步', 'Switch & Sync')
                : t('连接同步', 'Connect')}
            </button>

            {!githubConfig.repo && (
              <div className="hidden lg:flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <span>{t('常用仓库：', 'Quick Connect:')}</span>
                {['tauri-apps/tauri', 'vitejs/vite'].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => {
                      setRepoInput(sample);
                      onConnectGitHubRepo(sample);
                    }}
                    className="font-mono hover:text-teal-700 dark:hover:text-[#00C29F] hover:underline cursor-pointer"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            )}
          </form>

          {githubConfig.repo && (
            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[var(--text-muted)] shrink-0">
              <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                {githubPrCount} PRs
                {githubLastSynced ? ` · ${githubLastSynced} 更新` : ''}
              </span>

              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={githubConfig.autoSync}
                  onChange={(e) => onToggleGitHubAutoSync(e.target.checked)}
                  className="w-3.5 h-3.5 accent-teal-600 dark:accent-[#00C29F] cursor-pointer"
                />
                <span>自动 ({githubConfig.intervalSec}s)</span>
              </label>

              <button
                type="button"
                disabled={githubSyncing}
                onClick={onManualGitHubSync}
                title="立即从 GitHub 同步最新 PR 状态"
                className="press-scale inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs font-medium bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3 h-3 ${githubSyncing ? 'animate-spin' : ''}`}
                />
                <span>刷新</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRepoInput('');
                  onDisconnectGitHubRepo();
                }}
                title="断开 GitHub 仓库同步"
                aria-label="断开 GitHub 仓库同步"
                className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {githubError && (
          <div className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{githubError}</span>
          </div>
        )}
      </div>

      {pullRequest ? (
      <>
      {/* Polylane PR Header */}
      <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-hairline)] bg-[var(--surface-card)] shrink-0 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] flex-wrap">
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[var(--text-secondary)]">
                <GitPullRequest className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
                PR #{pullRequest.number}
              </span>
              {pullRequest.source === 'github' && pullRequest.repo && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-teal-700 dark:text-[#00C29F]">
                    GitHub · {pullRequest.repo}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
                <ModelBadgeIcon modelKey={pullRequest.model} className="w-3.5 h-3.5" />
                {pullRequest.authorHandle}
              </span>
              <span aria-hidden="true">·</span>
              <span>{pullRequest.model}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{pullRequest.updatedAt}</span>
            </div>

            <h1 className="text-base sm:text-lg font-semibold text-[var(--text-primary)] leading-snug">
              {pullRequest.title}
            </h1>

            <div className="flex items-center gap-2 text-xs font-mono text-[var(--text-secondary)] flex-wrap">
              <span className="inline-flex items-center gap-1">
                <GitBranch className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                {pullRequest.branch} → {pullRequest.baseBranch}
              </span>
              {pullRequest.headSha && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[var(--text-muted)]">{pullRequest.headSha}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                <span className="text-emerald-600 dark:text-[#00C29F]">
                  +{pullRequest.additions}
                </span>{' '}
                <span className="text-rose-600 dark:text-rose-400">
                  -{pullRequest.deletions}
                </span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <PrProgressMorphCard
              pullRequest={pullRequest}
              theme={theme}
              label={`PR #${pullRequest.number} 进度`}
            />

            {pullRequest.htmlUrl && (
              <a
                href={pullRequest.htmlUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)] whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>GitHub</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => onNavigateView('sandbox')}
              className="press-scale px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)] cursor-pointer whitespace-nowrap"
            >
              Open Sandbox
            </button>

            <button
              type="button"
              onClick={() => onApprovePr(pullRequest.id)}
              disabled={!actionLabel || pullRequest.status === 'approved'}
              className={`press-scale inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                pullRequest.status === 'approved'
                  ? 'bg-[var(--surface-panel)] text-emerald-700 dark:text-[#00C29F] border border-[var(--border-hairline)] cursor-default'
                  : 'bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae]'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {actionLabel || t('只读评审', 'Read-only review')}
              </span>
            </button>
          </div>
        </div>

        {/* Segmented Sub-navigation */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] w-fit">
          <button
            type="button"
            onClick={() => setSubTab('thread')}
            className={`press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
              subTab === 'thread'
                ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Council Review</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('diff')}
            className={`press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
              subTab === 'diff'
                ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
            }`}
          >
            <FileDiff className="w-3.5 h-3.5" />
            <span>Code Diff ({pullRequest.diffs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('findings')}
            className={`press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap xl:hidden ${
              subTab === 'findings'
                ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Findings ({pullRequest.recommendations.length})</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
        {subTab === 'thread' && (
          <div className="animate-message-in max-w-3xl space-y-4">
            <section className="p-4 rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] space-y-2">
              <div className="text-xs font-medium text-[var(--text-muted)]">
                PR Summary · {pullRequest.model}
              </div>
              <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                {pullRequest.summary}
              </p>
            </section>

            {/* Live GitHub Check Summary or Multi-Model Cross-Review Trail */}
            {pullRequest.source === 'github' && pullRequest.progress ? (
              <section className="p-4 rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    GitHub CI 与实时进度
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                    {pullRequest.progress.checksPassed}/{pullRequest.progress.checksTotal} checks passed
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2.5 text-xs">
                  <div className="p-3 rounded-md bg-[var(--surface-panel)] border border-[var(--border-hairline)]">
                    <div className="font-semibold text-[var(--text-primary)]">
                      {pullRequest.progress.stage1Label}
                    </div>
                    <div className="text-[var(--text-muted)] mt-1 font-mono tabular-nums">
                      {pullRequest.progress.stage1Note}
                    </div>
                  </div>
                  <div className="p-3 rounded-md bg-[var(--surface-panel)] border border-[var(--border-hairline)]">
                    <div className="font-semibold text-[var(--text-primary)]">
                      {pullRequest.progress.stage2Label}
                    </div>
                    <div className="text-[var(--text-muted)] mt-1 font-mono tabular-nums">
                      {pullRequest.progress.stage2Note}
                    </div>
                  </div>
                  <div className="p-3 rounded-md bg-[var(--surface-panel)] border border-[var(--border-hairline)]">
                    <div className="font-semibold text-[var(--text-primary)]">
                      {pullRequest.progress.stage3Label}
                    </div>
                    <div className="text-[var(--text-muted)] mt-1 font-mono tabular-nums">
                      {pullRequest.progress.stage3Note}
                    </div>
                  </div>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  点击右上角「PR #{pullRequest.number} 进度」胶囊按钮，可展开动态进度追踪卡片并实时查看最新检查状态。
                </p>
              </section>
            ) : (
              <section className="p-4 rounded-[14px] bg-[var(--surface-card)] border border-[var(--border-hairline)] space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Multi-Model Cross-Review Trail
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                    {(pullRequest.reviewTrail ?? []).length} entries
                  </span>
                </div>

                {!pullRequest.reviewTrail || pullRequest.reviewTrail.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No multi-model review trail recorded for PR #{pullRequest.number} yet.
                  </p>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    {pullRequest.reviewTrail.map((entry, idx) => (
                      <div
                        key={`${entry.agentHandle}-${idx}`}
                        className="p-3 rounded-[10px] bg-[var(--surface-panel)] border border-[var(--border-hairline)] flex items-start justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                            <ModelBadgeIcon
                              modelKey={entry.model}
                              className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]"
                            />
                            <span>
                              {entry.agentHandle} · {entry.model}
                            </span>
                          </div>
                          <p className="text-[var(--text-secondary)] mt-1">{entry.summary}</p>
                        </div>
                        <span className="font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                          {entry.duration}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {subTab === 'diff' && (
          <div className="animate-message-in">
            <DiffViewer
              diffs={pullRequest.diffs}
              emptyMessage="No file diffs attached to this pull request snapshot."
            />
          </div>
        )}

        {subTab === 'findings' && (
          <div className="animate-message-in space-y-3 xl:hidden">
            {pullRequest.recommendations.map((rec) => (
              <div
                key={rec.id}
                className="p-4 rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] space-y-2"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold capitalize text-amber-700 dark:text-[#FF8D28]">
                    {rec.severity}
                  </span>
                  <span className="font-mono text-[var(--text-muted)]">
                    {rec.file}:{rec.line}
                  </span>
                </div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {rec.title}
                </div>
                <p className="text-xs text-[var(--text-secondary)]">{rec.detail}</p>
                <button
                  type="button"
                  disabled={rec.applied}
                  onClick={() => onApplyRecommendation(pullRequest.id, rec.id)}
                  className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-zinc-900 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E] disabled:opacity-50 cursor-pointer"
                >
                  {rec.applied ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Patch Applied</span>
                    </>
                  ) : (
                    <span>Apply Patch</span>
                  )}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      </>
      ) : (
        <div className="flex-1 grid place-items-center p-6">
          <div className="max-w-md text-center space-y-3">
            <GitPullRequest className="w-8 h-8 mx-auto text-[var(--text-muted)]" />
            <h1 className="text-base font-semibold text-[var(--text-primary)]">
              暂无待审查的变更
            </h1>
            <p className="text-sm text-[var(--text-secondary)]">
              连接 GitHub 仓库以加载 Pull Request，或先在议事空间创建本地任务。
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
