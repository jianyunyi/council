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
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  const parts = cleaned.split('/');
  if (parts.length < 2) return null;
  const slug = `${parts[0]}/${parts[1]}`;
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(slug) ? slug : null;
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

interface GhPullSummary {
  number: number;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  draft?: boolean;
  html_url: string;
  updated_at: string;
  merged_at?: string | null;
  user?: { login?: string };
  head?: { ref?: string; sha?: string };
  base?: { ref?: string };
}

interface GhPullDetail extends GhPullSummary {
  additions?: number;
  deletions?: number;
  changed_files?: number;
  mergeable_state?: string;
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
  detail: GhPullDetail,
  checkRuns: GhCheckRun[]
): PullRequestProgress {
  const merged = Boolean(detail.merged_at);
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
    statusText = '已合并到主分支';
    statusTone = 'success';
    stage3Note = 'Merged';
    countValue = 100;
  } else if (detail.draft) {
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
  } else if (detail.state === 'closed') {
    routeProgress = 100;
    statusText = 'PR 已关闭';
    statusTone = 'warning';
    stage3Note = 'Closed';
    countValue = 100;
  } else {
    routeProgress = 50;
    statusText = detail.mergeable_state === 'clean' ? '可合并' : '等待评审';
    statusTone = 'running';
    stage3Note = detail.mergeable_state === 'clean' ? 'Ready' : 'Review';
    countValue = 50;
  }

  return {
    stage1Label: 'Build',
    stage1Note: `${detail.changed_files ?? 0} files`,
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
    metaRightLabel: `${detail.changed_files ?? 0} files`,
  };
}

export async function fetchGitHubPullRequests(
  rawRepo: string,
  signal?: AbortSignal
): Promise<{ repo: string; items: PullRequestItem[]; syncedAt: string }> {
  const repo = validateRepoSlug(rawRepo);
  if (!repo) {
    throw new Error('仓库格式无效，请输入 owner/repo（例如 tauri-apps/tauri）');
  }

  const headers: HeadersInit = {
    Accept: 'application/vnd.github+json',
  };

  const listRes = await fetch(
    `https://api.github.com/repos/${repo}/pulls?state=all&sort=updated&direction=desc&per_page=8`,
    { headers, signal }
  );

  if (listRes.status === 404) {
    throw new Error(`未找到公开仓库 ${repo}，请确认名称正确且为公开仓库`);
  }
  if (listRes.status === 403) {
    throw new Error('GitHub API 匿名调用频率已达上限，请稍后再试');
  }
  if (!listRes.ok) {
    throw new Error(`GitHub 同步失败 (HTTP ${listRes.status})`);
  }

  const summaries = (await listRes.json()) as GhPullSummary[];
  if (!Array.isArray(summaries)) {
    throw new Error('GitHub 返回的数据格式异常');
  }

  // Enrich top 4 PRs with detail, check-runs, and diffs to stay within anonymous rate limits
  const detailedItems = await Promise.all(
    summaries.slice(0, 8).map(async (pr, index): Promise<PullRequestItem> => {
      let detail: GhPullDetail = pr;
      let diffs: SandboxDiffFile[] = [];
      let checkRuns: GhCheckRun[] = [];

      if (index < 3) {
        const [detailRes, filesRes, checksRes] = await Promise.allSettled([
          fetch(`https://api.github.com/repos/${repo}/pulls/${pr.number}`, { headers, signal }),
          fetch(`https://api.github.com/repos/${repo}/pulls/${pr.number}/files?per_page=6`, {
            headers,
            signal,
          }),
          pr.head?.sha
            ? fetch(
                `https://api.github.com/repos/${repo}/commits/${pr.head.sha}/check-runs?per_page=30`,
                { headers, signal }
              )
            : Promise.reject(new Error('no sha')),
        ]);

        if (detailRes.status === 'fulfilled' && detailRes.value.ok) {
          detail = (await detailRes.value.json()) as GhPullDetail;
        }
        if (filesRes.status === 'fulfilled' && filesRes.value.ok) {
          const files = (await filesRes.value.json()) as GhFile[];
          if (Array.isArray(files)) {
            diffs = files.map((f) => ({
              filePath: f.filename,
              additions: f.additions,
              deletions: f.deletions,
              lines: parsePatchToDiffLines(f.patch),
            }));
          }
        }
        if (checksRes.status === 'fulfilled' && checksRes.value.ok) {
          const checkData = (await checksRes.value.json()) as { check_runs?: GhCheckRun[] };
          if (Array.isArray(checkData?.check_runs)) {
            checkRuns = checkData.check_runs;
          }
        }
      }

      const progress = buildProgressFromGitHub(detail, checkRuns);
      const status: PullRequestItem['status'] = detail.merged_at
        ? 'approved'
        : progress.statusTone === 'error'
        ? 'changes-requested'
        : detail.draft
        ? 'open'
        : 'reviewing';

      return {
        id: `gh-${repo}-${pr.number}`,
        number: pr.number,
        title: pr.title,
        branch: pr.head?.ref || 'feature',
        baseBranch: pr.base?.ref || 'main',
        authorHandle: `@${pr.user?.login || 'github'}`,
        model: 'GitHub',
        additions: detail.additions ?? 0,
        deletions: detail.deletions ?? 0,
        updatedAt: formatRelativeTime(pr.updated_at),
        status,
        summary: (pr.body || '该 Pull Request 暂无描述内容。').slice(0, 420),
        findingsCount: progress.statusTone === 'error' ? 1 : 0,
        recommendations: [],
        diffs,
        source: 'github',
        repo,
        htmlUrl: pr.html_url,
        headSha: pr.head?.sha ? pr.head.sha.slice(0, 7) : undefined,
        changedFiles: detail.changed_files ?? diffs.length,
        draft: pr.draft,
        progress,
      };
    })
  );

  return {
    repo,
    items: detailedItems,
    syncedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
  };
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
