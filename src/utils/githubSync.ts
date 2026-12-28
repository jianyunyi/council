import { invoke } from "@tauri-apps/api/core";
import { DiffLine, PullRequestItem, PullRequestProgress, SandboxDiffFile } from '../types/council';

export const GITHUB_SYNC_STORAGE_KEY = 'ai-council-github-sync-v1';

export interface GitHubSyncConfig {
  repo: string;
  autoSync: boolean;
  intervalSec: number;
}

export const DEFAULT_GITHUB_SYNC: GitHubSyncConfig = {
  repo: '',
  autoSync: true,
  intervalSec: 30,
};

export function validateRepoSlug(input: string): string | null {
  const cleaned = input
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '');
  return /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/.test(cleaned)
    ? cleaned : null;
}

function formatRelativeTime(isoDate: string): string {
  const ms = Date.now() - new Date(isoDate).getTime();
  if (Number.isNaN(ms) || ms < 0) return 'just now';
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  return `${day}d ago`;
}

function parsePatchToDiffLines(patch?: string): DiffLine[] {
  if (!patch) return [];
  const rawLines = patch.split('\n').slice(0, 140);
  const result: DiffLine[] = [];
  let oldLine = 0;
  let newLine = 0;

  for (const raw of rawLines) {
    if (raw.startsWith('@@')) {
      const m = raw.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (m) {
        oldLine = Number(m[1]);
        newLine = Number(m[2]);
      }
      result.push({ type: 'hunk', content: raw });
    } else if (raw.startsWith('+')) {
      result.push({ type: 'add', newLine: newLine++, content: raw.slice(1) });
    } else if (raw.startsWith('-')) {
      result.push({ type: 'remove', oldLine: oldLine++, content: raw.slice(1) });
    } else {
      result.push({
        type: 'context',
        oldLine: oldLine++,
        newLine: newLine++,
        content: raw.startsWith(' ') ? raw.slice(1) : raw,
      });
    }
  }
  return result;
}

export interface GitHubAccount {
  login: string;
  name: string | null;
  repositories: string[];
}

interface GhPull {
  number: number;
  title: string;
  body: string | null;
  state: 'OPEN' | 'CLOSED' | 'MERGED';
  isDraft: boolean;
  url: string;
  updatedAt: string;
  mergedAt: string | null;
  author: { login: string } | null;
  headRefName: string;
  headRefOid: string;
  baseRefName: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  commits: { nodes: { commit: { statusCheckRollup: {
    contexts: { nodes: (GhCheckRun | { state: string })[] };
  } | null } }[] };
}

interface GhFile {
  filename: string;
  additions: number;
  deletions: number;
  patch?: string;
}

interface GhCheckRun {
  status: 'queued' | 'in_progress' | 'completed';
  conclusion: string | null;
}

function buildProgressFromGitHub(
  detail: GhPull,
  checkRuns: GhCheckRun[]
): PullRequestProgress {
  const merged = Boolean(detail.mergedAt);
  const total = checkRuns.length;
  const passed = checkRuns.filter(
    (c) => c.conclusion === 'success' || c.conclusion === 'neutral' || c.conclusion === 'skipped'
  ).length;
  const failed = checkRuns.filter(
    (c) =>
      c.conclusion === 'failure' ||
      c.conclusion === 'timed_out' ||
      c.conclusion === 'cancelled' ||
      c.conclusion === 'action_required'
  ).length;
  const running = checkRuns.filter((c) => c.status === 'in_progress' || c.status === 'queued').length;

  let routeProgress = 25;
  let statusText = '等待检查';
  let statusTone: PullRequestProgress['statusTone'] = 'running';
  let stage3Note = 'Queued';
  let countLabel = '已完成';
  let countValue = 25;
  let countUnit = '%';

  if (merged) {
    routeProgress = 100;
    statusText = '已合并';
    statusTone = 'success';
    stage3Note = 'Merged';
    countValue = 100;
  } else if (detail.state === 'CLOSED') {
    routeProgress = 100;
    statusText = 'PR 已关闭';
    statusTone = 'warning';
    stage3Note = 'Closed';
    countValue = 100;
  } else if (detail.isDraft) {
    routeProgress = total > 0 ? Math.min(48, Math.round((passed / total) * 48)) : 20;
    statusText = 'Draft 草稿中';
    statusTone = 'warning';
    stage3Note = 'Draft';
    countValue = routeProgress;
  } else if (failed > 0) {
    routeProgress = total > 0 ? Math.max(25, Math.round(((passed + failed) / total) * 65)) : 45;
    statusText = `${failed} 项检查未通过`;
    statusTone = 'error';
    stage3Note = 'Blocked';
    countValue = routeProgress;
  } else if (running > 0) {
    routeProgress = total > 0 ? Math.max(32, Math.min(82, Math.round(25 + (passed / total) * 55))) : 50;
    statusText = 'Checks 运行中';
    statusTone = 'running';
    stage3Note = 'Queued';
    countLabel = '预计';
    countValue = Math.max(12, running * 18);
    countUnit = 'sec';
  } else if (total > 0 && passed === total) {
    routeProgress = 92;
    statusText = '全部检查通过 · 待合并';
    statusTone = 'success';
    stage3Note = 'Ready';
    countValue = 92;
  } else {
    routeProgress = 50;
    statusText = '等待评审';
    statusTone = 'running';
    stage3Note = 'Review';
    countValue = 50;
  }

  return {
    stage1Label: 'Build',
    stage1Note: `${detail.changedFiles ?? 0} files`,
    stage2Label: 'Checks',
    stage2Note: total > 0 ? `${passed} of ${total} passed` : 'No CI runs',
    stage3Label: 'Merge',
    stage3Note,
    statusText,
    statusTone,
    routeProgress,
    countLabel,
    countValue,
    countUnit,
    checksPassed: passed,
    checksTotal: total,
    metaRightLabel: `${detail.changedFiles ?? 0} files`,
  };
}

export async function fetchGitHubPullRequests(repo: string, login: string) {
  const snapshot = await invoke<{ login: string; repo: string; pulls: GhPull[] } | null>('github_pulls', { repo });
  if (!snapshot || snapshot.login !== login) return null;
  return snapshot.pulls.map((pr): PullRequestItem => {
    const contexts = pr.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? [];
    const checks = contexts.map((check): GhCheckRun => {
      if (!('state' in check)) return {
        status: check.status.toLowerCase() === 'completed' ? 'completed' : 'in_progress',
        conclusion: check.conclusion?.toLowerCase() ?? null,
      };
      const state = check.state.toLowerCase();
      return {
        status: ['success', 'failure', 'error'].includes(state) ? 'completed' : 'queued',
        conclusion: state === 'error' ? 'failure' : state,
      };
    });
    const progress = buildProgressFromGitHub(pr, checks);
    return {
      id: `gh-${snapshot.repo}-${pr.number}`,
      number: pr.number,
      title: pr.title,
      branch: pr.headRefName,
      baseBranch: pr.baseRefName,
      authorHandle: `@${pr.author?.login ?? 'ghost'}`,
      model: 'GitHub',
      additions: pr.additions,
      deletions: pr.deletions,
      updatedAt: formatRelativeTime(pr.updatedAt),
      status: pr.mergedAt ? 'approved' : progress.statusTone === 'error' ? 'changes-requested' : pr.isDraft ? 'open' : 'reviewing',
      summary: (pr.body || '该 Pull Request 暂无描述内容。').slice(0, 420),
      findingsCount: progress.statusTone === 'error' ? 1 : 0,
      recommendations: [],
      diffs: [],
      source: 'github',
      repo: snapshot.repo,
      htmlUrl: pr.url,
      headSha: pr.headRefOid,
      changedFiles: pr.changedFiles,
      draft: pr.isDraft,
      progress,
    };
  });
}

export async function fetchGitHubPrFiles(repo: string, number: number): Promise<SandboxDiffFile[]> {
  const files = await invoke<GhFile[]>('github_pr_files', { repo, number });
  return files.map((file) => ({
    filePath: file.filename,
    additions: file.additions,
    deletions: file.deletions,
    lines: parsePatchToDiffLines(file.patch),
  }));
}

export function getFallbackPrProgress(pr: PullRequestItem): PullRequestProgress {
  if (pr.progress) return pr.progress;
  const totalFiles = Math.max(1, pr.diffs.length);
  const appliedRecs = pr.recommendations.filter((r) => r.applied).length;
  const totalRecs = pr.recommendations.length;

  if (pr.status === 'approved') {
    return {
      stage1Label: 'Build',
      stage1Note: '0:42',
      stage2Label: 'Checks',
      stage2Note: `${Math.max(14, totalRecs)} of ${Math.max(14, totalRecs)} passed`,
      stage3Label: 'Live',
      stage3Note: 'Merged',
      statusText: '已通过并合并',
      statusTone: 'success',
      routeProgress: 100,
      countLabel: '已完成',
      countValue: 100,
      countUnit: '%',
      checksPassed: Math.max(14, totalRecs),
      checksTotal: Math.max(14, totalRecs),
      metaRightLabel: `${totalFiles} files`,
    };
  }

  const passed = totalRecs > 0 ? Math.max(1, appliedRecs + 14) : 14;
  const total = totalRecs > 0 ? totalRecs + 19 : 21;
  return {
    stage1Label: 'Build',
    stage1Note: '0:42',
    stage2Label: 'Checks',
    stage2Note: `${Math.min(passed, total)} of ${total} passed`,
    stage3Label: 'Live',
    stage3Note: 'Queued',
    statusText: pr.status === 'changes-requested' ? '存在待修复项' : 'Checks running',
    statusTone: pr.status === 'changes-requested' ? 'error' : 'running',
    routeProgress: 50,
    countLabel: 'Live in',
    countValue: 36,
    countUnit: 'sec',
    checksPassed: Math.min(passed, total),
    checksTotal: total,
    metaRightLabel: `${totalFiles} files`,
  };
}
