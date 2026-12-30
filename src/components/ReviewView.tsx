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
import { PullRequestItem, SandboxDiffFile, ThemeMode, WorkspaceView } from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';
import { PrProgressMorphCard } from './PrProgressMorphCard';
import { DiffViewer } from './DiffViewer';
import { fetchGitHubPrFiles, GitHubAccount, GitHubSyncConfig } from '../utils/githubSync';
import { useI18n } from '../utils/i18n';

interface ReviewViewProps {
  pullRequest: PullRequestItem | null;
  theme: ThemeMode;
  actionLabel?: string;
  provenancePanel?: React.ReactNode;
  onApprovePr: (prId: string) => void;
  onApplyRecommendation: (prId: string, recId: string) => void;
  onNavigateView: (view: WorkspaceView) => void;
  githubAccount: GitHubAccount | null;
  githubAccountBusy: boolean;
  githubAccountError: string;
  githubDeviceCode: string;
  onGitHubLogin: () => void;
  onRefreshGitHubAccount: () => void;
  onOpenGitHubAuthorization: () => void;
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
  provenancePanel,
  onApprovePr,
  onApplyRecommendation,
  onNavigateView,
  githubAccount,
  githubAccountBusy,
  githubAccountError,
  githubDeviceCode,
  onGitHubLogin,
  onRefreshGitHubAccount,
  onOpenGitHubAuthorization,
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
  const [remoteDiffs, setRemoteDiffs] = useState<SandboxDiffFile[] | null>(null);
  const [diffError, setDiffError] = useState('');
  const [diffAttempt, setDiffAttempt] = useState(0);
  const remoteRepo = pullRequest?.source === 'github' ? pullRequest.repo : undefined;
  const remoteNumber = pullRequest?.number;
  const headSha = pullRequest?.headSha;
  const login = githubAccount?.login;

  useEffect(() => {
    if (subTab !== 'diff' || !remoteRepo || !remoteNumber || !login) return;
    let current = true;
    setRemoteDiffs(null);
    setDiffError('');
    fetchGitHubPrFiles(remoteRepo, remoteNumber).then(
      (files) => { if (current) setRemoteDiffs(files); },
      (cause) => { if (current) setDiffError(cause?.message || String(cause)); },
    );
    return () => { current = false; };
  }, [subTab, remoteRepo, remoteNumber, headSha, login, diffAttempt]);

  useEffect(() => {
    setRepoInput(githubConfig.repo);
  }, [githubConfig.repo]);

  const handleSubmitRepo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoInput.trim()) return;
    onConnectGitHubRepo(repoInput.trim());
  };

  return (
    <div className="animate-view-in flex flex-col h-full min-w-0 overflow-y-auto bg-[var(--surface-canvas)]">
      <div className="px-4 sm:px-6 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--surface-panel)] shrink-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
          <Link2 className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
          <span className="font-medium">{t('GitHub PR 实时同步', 'Live GitHub PR Sync')}</span>
          <span role="status">
            {githubAccount
              ? [githubAccount.name, `@${githubAccount.login}`].filter(Boolean).join(' · ')
              : githubAccountBusy
                ? t('正在连接 GitHub…', 'Connecting to GitHub…')
                : t('未连接 GitHub 账号', 'No GitHub account connected')}
          </span>
          {!githubAccount && !githubAccountBusy && (
            <button type="button" onClick={onGitHubLogin} className="rounded-md bg-[var(--surface-card)] border border-[var(--border-hairline)] px-2 py-1 cursor-pointer">
              {t('登录 GitHub', 'Sign in to GitHub')}
            </button>
          )}
          <button type="button" disabled={githubAccountBusy} onClick={onRefreshGitHubAccount} className="rounded-md px-2 py-1 hover:bg-[var(--surface-hover)] disabled:opacity-50 cursor-pointer">
            {t('刷新账号', 'Refresh account')}
          </button>
        </div>
        {githubDeviceCode && (
          <div role="status" className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-primary)]">
            <span>{t('在 GitHub 授权页输入一次性验证码', 'Enter the one-time code on GitHub')}</span>
            <code className="select-all rounded bg-[var(--surface-card)] px-2 py-1">{githubDeviceCode}</code>
            <button type="button" onClick={onOpenGitHubAuthorization} className="rounded-md bg-[var(--surface-card)] border border-[var(--border-hairline)] px-2 py-1 cursor-pointer">
              {t('打开 GitHub 授权页', 'Open GitHub authorization')}
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2.5 empty:hidden">
          {githubAccount && (
          <form
            onSubmit={handleSubmitRepo}
            className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]"
          >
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
              disabled={!repoInput.trim() || (githubSyncing && repoInput === githubConfig.repo)}
              className="press-scale h-7 px-2.5 rounded-md text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {githubSyncing
                ? t('同步中…', 'Syncing…')
                : githubConfig.repo
                ? t('切换并同步', 'Switch & Sync')
                : t('连接同步', 'Connect')}
            </button>

            {githubAccount.repositories.length > 0 && (
              <select
                aria-label={t('GitHub 最近仓库', 'Recent GitHub repositories')}
                value=""
                onChange={(event) => onConnectGitHubRepo(event.target.value)}
                className="h-7 max-w-64 px-2 rounded-md text-xs bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)]"
              >
                <option value="" disabled>{t('选择最近仓库', 'Choose a recent repository')}</option>
                {githubAccount.repositories.map((repo) => <option key={repo}>{repo}</option>)}
              </select>
            )}
          </form>
          )}

          {githubAccount && githubConfig.repo && (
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

        {(githubAccountError || githubError) && (
          <div role="alert" className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{githubAccountError || githubError}</span>
          </div>
        )}
      </div>

      {pullRequest ? (
      <>
      {/* Polylane PR Header */}
      <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-hairline)] bg-[var(--surface-card)] shrink-0 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3 [overflow-wrap:anywhere]">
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

          <div className="flex flex-wrap items-center gap-2 max-w-full">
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

            {actionLabel && <button
              type="button"
              onClick={() => onApprovePr(pullRequest.id)}
              disabled={pullRequest.status === 'approved'}
              className={`press-scale inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                pullRequest.status === 'approved'
                  ? 'bg-[var(--surface-panel)] text-emerald-700 dark:text-[#00C29F] border border-[var(--border-hairline)] cursor-default'
                  : 'bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae]'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {actionLabel}
              </span>
            </button>}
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
            <span>Code Diff ({pullRequest.changedFiles ?? pullRequest.diffs.length})</span>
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
      <div className="flex-1 min-h-40 overflow-y-auto p-4 sm:p-6 space-y-5">
        {subTab === 'thread' && (
          <div className="animate-message-in max-w-3xl space-y-4">
            {provenancePanel}
            <section className="p-4 rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] space-y-2">
              <div className="text-xs font-medium text-[var(--text-muted)]">
                PR Summary · {pullRequest.model}
              </div>
              <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                {pullRequest.summary}
              </p>
            </section>

            {/* Live GitHub Check Summary or Multi-Model Cross-Review Trail */}
            {pullRequest.source === 'local' && pullRequest.audit ? (
              <section className="p-4 rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)]">
                <h2 className="font-semibold text-sm mb-2">{t('任务来源与操作记录', 'Task provenance and activity')}</h2>
                <pre className="text-xs whitespace-pre-wrap break-all">{pullRequest.audit}</pre>
              </section>
            ) : pullRequest.source === 'github' && pullRequest.progress ? (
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
                  此处预览最近更新的最多 8 个 PR，每个 PR 显示最近提交的最多 30 条检查。合并条件请在 GitHub 查看。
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
            {remoteRepo && remoteDiffs && !diffError && (
              <p className="mb-2 text-xs text-[var(--text-muted)]">
                {t(
                  `预览 ${remoteDiffs.length}/${pullRequest.changedFiles} 个文件，每个文件最多显示 140 行。完整差异请在 GitHub 查看。`,
                  `Previewing ${remoteDiffs.length}/${pullRequest.changedFiles} files, up to 140 lines each. See GitHub for the full diff.`
                )}
              </p>
            )}
            {remoteRepo && diffError ? (
              <div role="alert" className="space-y-2 text-sm text-rose-600 dark:text-rose-400">
                <p>{diffError}</p>
                <button type="button" onClick={() => setDiffAttempt((previous) => previous + 1)} className="underline cursor-pointer">
                  {t('重新加载差异', 'Reload diff')}
                </button>
              </div>
            ) : remoteRepo && remoteDiffs === null ? (
              <p role="status" className="text-sm text-[var(--text-secondary)]">{t('正在加载 GitHub 文件差异…', 'Loading GitHub file diffs…')}</p>
            ) : (
              <DiffViewer
                diffs={remoteRepo ? remoteDiffs ?? [] : pullRequest.diffs}
                emptyMessage="No file diffs attached to this pull request snapshot."
              />
            )}
          </div>
        )}

        {subTab === 'findings' && (
          <div className="animate-message-in space-y-3 xl:hidden">
            {pullRequest.recommendations.length === 0 && (
              <p className="text-sm text-[var(--text-secondary)]">
                {t('暂无 Council 评审建议。检查状态请查看 PR 进度。', 'No Council recommendations recorded. See PR progress for check results.')}
              </p>
            )}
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
