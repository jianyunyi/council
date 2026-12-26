import {
  AgentMember,
  ChannelItem,
  DeliberationMessage,
  PullRequestItem,
  SharedWorkspaceFile,
  SkillCommand,
  WorktreeNode,
} from '../types/council';

export const SHARED_WORKSPACE_FILES: SharedWorkspaceFile[] = [
  {
    id: 'swf-1',
    path: 'apps/web/src/CouncilCanvas.tsx',
    stack: 'React / Next.js',
    lastEditedBy: '@gpt',
    updatedAt: '4m ago',
    writableBy: ['ag-deepseek', 'ag-gpt'],
  },
  {
    id: 'swf-2',
    path: 'services/nestjs-api/src/magpie.gateway.ts',
    stack: 'NestJS / Node.js',
    lastEditedBy: '@claude',
    updatedAt: '9m ago',
    writableBy: ['ag-gpt', 'ag-claude'],
  },
  {
    id: 'swf-3',
    path: 'services/go-engine/worker_pool.go',
    stack: 'Go Engine',
    lastEditedBy: '@deepseek',
    updatedAt: '12m ago',
    writableBy: ['ag-deepseek', 'ag-gpt'],
  },
  {
    id: 'swf-4',
    path: 'src-tauri/src/sandbox_fs.rs',
    stack: 'Tauri / Rust',
    lastEditedBy: '@claude',
    updatedAt: '18m ago',
    writableBy: ['ag-claude'],
  },
];

export const COUNCIL_CHANNELS: ChannelItem[] = [
  {
    id: 'ch-scheduler',
    name: 'council-task-engine',
    topic: 'Shared Workspace: Tauri IPC + Go Worker Pool + NestJS Magpie Stream',
    activePhase: 'evaluation',
    linkedPrNumber: 142,
    unreadCount: 1,
  },
  {
    id: 'ch-magpie-bridge',
    name: 'magpie-model-router',
    topic: 'Unified streaming adapter for DeepSeek, GPT, Claude & Kimi APIs',
    activePhase: 'review',
    linkedPrNumber: 139,
  },
  {
    id: 'ch-sandbox-fs',
    name: 'tauri-sandbox-guard',
    topic: 'Capability-scoped file permissions & isolated Git worktree mount',
    activePhase: 'proposal',
    linkedPrNumber: 137,
  },
  {
    id: 'dm-ag-deepseek',
    name: '@deepseek',
    topic: 'Direct Chat · DeepSeek R1 · wt/deepseek-go-pool',
    activePhase: 'proposal',
    linkedPrNumber: 142,
    isDirect: true,
    agentId: 'ag-deepseek',
  },
  {
    id: 'dm-ag-gpt',
    name: '@gpt',
    topic: 'Direct Chat · GPT-4.1 · wt/gpt-stream-ringbuf',
    activePhase: 'review',
    linkedPrNumber: 142,
    isDirect: true,
    agentId: 'ag-gpt',
  },
  {
    id: 'dm-ag-claude',
    name: '@claude',
    topic: 'Direct Chat · Claude 3.7 Sonnet · wt/claude-tauri-guard',
    activePhase: 'evaluation',
    linkedPrNumber: 137,
    isDirect: true,
    agentId: 'ag-claude',
  },
  {
    id: 'dm-ag-kimi',
    name: '@kimi',
    topic: 'Direct Chat · Kimi k2 · wt/kimi-mcp-wasi-eval',
    activePhase: 'evaluation',
    linkedPrNumber: 142,
    isDirect: true,
    agentId: 'ag-kimi',
  },
  {
    id: 'dm-ag-gemini',
    name: '@gemini',
    topic: 'Direct Chat · Gemini 2.5 Pro · wt/gemini-context-index',
    activePhase: 'proposal',
    isDirect: true,
    agentId: 'ag-gemini',
  },
];

export const COUNCIL_AGENTS: AgentMember[] = [
  {
    id: 'ag-deepseek',
    handle: '@deepseek',
    name: 'DeepSeek',
    role: 'v1 Proposal & Go Engine',
    model: 'DeepSeek R1',
    provider: 'DeepSeek via Magpie',
    magpieRoute: 'magpie://deepseek/deepseek-reasoner',
    enabledInWorkspace: true,
    permission: 'write-approved',
    accentHex: '#4D6BFE',
    avatarBgClass: 'bg-blue-500/12 dark:bg-blue-500/18',
    avatarTextClass: 'text-blue-600 dark:text-blue-400',
    status: 'completed',
    worktree: 'wt/deepseek-go-pool',
    tokensUsed: 19240,
    avgLatencySec: 3.8,
    sandbox: {
      branch: 'wt/deepseek-go-pool',
      runtimeLabel: 'Go 1.23 + Tauri Sandbox',
      previewTitle: 'Go Worker Pool & Magpie Dispatcher',
      previewEndpoint: 'ipc://tauri.local/engine/dispatch',
      previewStatus: '10k jobs · 0 drops',
      uploadedToShared: true,
      files: [
        {
          path: 'services/go-engine/worker_pool.go',
          language: 'go',
          modified: true,
          content: `package engine

import (
	"context"
	"sync"
)

type Task struct {
	ID      string
	Model   string
	Payload []byte
}

type WorkerPool struct {
	jobs chan Task
	wg   sync.WaitGroup
}

func NewWorkerPool(workers int, queueCap int) *WorkerPool {
	return &WorkerPool{
		jobs: make(chan Task, queueCap),
	}
}

func (p *WorkerPool) Start(ctx context.Context, workers int, fn func(context.Context, Task)) {
	for i := 0; i < workers; i++ {
		p.wg.Add(1)
		go func() {
			defer p.wg.Done()
			for {
				select {
				case <-ctx.Done():
					return
				case t, ok := <-p.jobs:
					if !ok {
						return
					}
					fn(ctx, t)
				}
			}
		}()
	}
}`,
        },
        {
          path: 'services/go-engine/worker_pool_test.go',
          language: 'go',
          modified: true,
          content: `package engine

import (
	"context"
	"testing"
)

func TestWorkerPoolBackpressure(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	pool := NewWorkerPool(8, 256)
	pool.Start(ctx, 8, func(_ context.Context, _ Task) {})
}`,
        },
      ],
      diffs: [
        {
          filePath: 'services/go-engine/worker_pool.go',
          additions: 41,
          deletions: 9,
          lines: [
            { type: 'hunk', content: '@@ -12,12 +12,44 @@ type WorkerPool struct {' },
            { type: 'remove', oldLine: 12, content: 'func Dispatch(t Task) { go run(t) }' },
            { type: 'add', newLine: 12, content: 'func NewWorkerPool(workers int, queueCap int) *WorkerPool {' },
            { type: 'add', newLine: 13, content: '  return &WorkerPool{ jobs: make(chan Task, queueCap) }' },
            { type: 'add', newLine: 14, content: '}' },
            { type: 'context', oldLine: 15, newLine: 16, content: 'func (p *WorkerPool) Start(ctx context.Context, ...) {' },
          ],
        },
      ],
      terminalLogs: [
        '$ git worktree add ../wt/deepseek-go-pool -b wt/deepseek-go-pool',
        '$ go test ./services/go-engine/... -race',
        'ok   magpie-council/services/go-engine   0.312s (0 data races)',
        '✓ Uploaded worker_pool.go to Shared Workspace PR #142',
      ],
    },
  },
  {
    id: 'ag-gpt',
    handle: '@gpt',
    name: 'GPT',
    role: 'Review & NestJS Stream Opt',
    model: 'GPT-4.1',
    provider: 'OpenAI via Magpie',
    magpieRoute: 'magpie://openai/gpt-4.1',
    enabledInWorkspace: true,
    permission: 'write-approved',
    accentHex: '#00C29F',
    avatarBgClass: 'bg-teal-500/12 dark:bg-[#00C29F]/18',
    avatarTextClass: 'text-teal-700 dark:text-[#00C29F]',
    status: 'completed',
    worktree: 'wt/gpt-stream-ringbuf',
    tokensUsed: 15680,
    avgLatencySec: 2.9,
    sandbox: {
      branch: 'wt/gpt-stream-ringbuf',
      runtimeLabel: 'NestJS + Node.js 22 Sandbox',
      previewTitle: 'Magpie SSE Stream & Ring-Buffer Gateway',
      previewEndpoint: 'http://localhost:3100/api/magpie/stream',
      previewStatus: 'Backpressure Active',
      uploadedToShared: true,
      files: [
        {
          path: 'services/nestjs-api/src/magpie.gateway.ts',
          language: 'typescript',
          modified: true,
          content: `import { Injectable } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';

export interface StreamChunk {
  model: string;
  step: string;
  diffPreview?: string;
}

@Injectable()
export class MagpieGatewayService {
  private readonly ringCap = 512;

  streamCouncil(modelId: string, prompt: string): Observable<StreamChunk> {
    const stream$ = new Subject<StreamChunk>();
    // Backpressure-aware dispatch via Magpie API bridge
    void this.dispatchToMagpie(modelId, prompt, stream$, this.ringCap);
    return stream$.asObservable();
  }

  private async dispatchToMagpie(
    modelId: string,
    prompt: string,
    out$: Subject<StreamChunk>,
    _cap: number
  ) {
    out$.next({ model: modelId, step: 'Reading shared workspace context' });
    out$.complete();
  }
}`,
        },
      ],
      diffs: [
        {
          filePath: 'services/nestjs-api/src/magpie.gateway.ts',
          additions: 24,
          deletions: 7,
          lines: [
            { type: 'hunk', content: '@@ -8,9 +8,26 @@ export class MagpieGatewayService {' },
            { type: 'remove', oldLine: 9, content: '  const chunks = []; // unbounded memory array' },
            { type: 'add', newLine: 9, content: '  private readonly ringCap = 512;' },
            { type: 'add', newLine: 10, content: '  streamCouncil(modelId: string, prompt: string): Observable<StreamChunk> {' },
            { type: 'add', newLine: 11, content: '    const stream$ = new Subject<StreamChunk>();' },
          ],
        },
      ],
      terminalLogs: [
        '$ pnpm --filter nestjs-api test magpie.gateway.spec.ts',
        '✓ prevents OOM under 4 concurrent streaming models',
        '✓ verified SSE frame flush interval < 16ms',
      ],
    },
  },
  {
    id: 'ag-claude',
    handle: '@claude',
    name: 'Claude',
    role: 'Architecture & Tauri Guard',
    model: 'Claude 3.7 Sonnet',
    provider: 'Anthropic via Magpie',
    magpieRoute: 'magpie://anthropic/claude-3.7-sonnet',
    enabledInWorkspace: true,
    permission: 'write-approved',
    accentHex: '#FF8D28',
    avatarBgClass: 'bg-amber-500/12 dark:bg-[#FF8D28]/18',
    avatarTextClass: 'text-amber-700 dark:text-[#FF8D28]',
    status: 'ready',
    worktree: 'wt/claude-tauri-guard',
    tokensUsed: 14120,
    avgLatencySec: 3.4,
    sandbox: {
      branch: 'wt/claude-tauri-guard',
      runtimeLabel: 'Tauri v2 / Rust Sandbox',
      previewTitle: 'Tauri FS Capability & AI Write-Permission Gate',
      previewEndpoint: 'tauri://localhost/ipc/sandbox_guard',
      previewStatus: 'Scope Verified',
      uploadedToShared: true,
      files: [
        {
          path: 'src-tauri/src/sandbox_fs.rs',
          language: 'rust',
          modified: true,
          content: `use std::path::{Path, PathBuf};

pub fn verify_ai_write_scope(
    workspace_root: &Path,
    target_rel: &str,
    approved_by_user: bool,
) -> Result<PathBuf, &'static str> {
    if !approved_by_user {
        return Err("AI_WRITE_PERMISSION_REQUIRED");
    }
    let candidate = workspace_root.join(target_rel);
    if !candidate.starts_with(workspace_root) {
        return Err("PATH_TRAVERSAL_BLOCKED");
    }
    Ok(candidate)
}`,
        },
      ],
      diffs: [
        {
          filePath: 'src-tauri/src/sandbox_fs.rs',
          additions: 15,
          deletions: 2,
          lines: [
            { type: 'hunk', content: '@@ -1,4 +1,17 @@' },
            { type: 'add', newLine: 3, content: 'pub fn verify_ai_write_scope(workspace_root: &Path, target_rel: &str, approved_by_user: bool)' },
            { type: 'add', newLine: 8, content: '  if !approved_by_user { return Err("AI_WRITE_PERMISSION_REQUIRED"); }' },
          ],
        },
      ],
      terminalLogs: [
        '$ cargo test --manifest-path src-tauri/Cargo.toml sandbox_fs',
        'test sandbox_fs::tests::blocks_unapproved_write ... ok',
        'test sandbox_fs::tests::blocks_path_traversal ... ok',
      ],
    },
  },
  {
    id: 'ag-kimi',
    handle: '@kimi',
    name: 'Kimi',
    role: 'Future Trend & Skill Eval',
    model: 'Kimi k2',
    provider: 'Moonshot via Magpie',
    magpieRoute: 'magpie://moonshot/kimi-k2',
    enabledInWorkspace: true,
    permission: 'read',
    accentHex: '#BA88FF',
    avatarBgClass: 'bg-violet-500/12 dark:bg-[#BA88FF]/18',
    avatarTextClass: 'text-violet-700 dark:text-[#BA88FF]',
    status: 'waiting-approval',
    worktree: 'wt/kimi-mcp-wasi-eval',
    tokensUsed: 11850,
    avgLatencySec: 4.1,
    sandbox: {
      branch: 'wt/kimi-mcp-wasi-eval',
      runtimeLabel: 'Next.js + WASI Preview Sandbox',
      previewTitle: 'MCP Skill Protocol & Future Roadmap Spec',
      previewEndpoint: 'http://localhost:3000/skills/manifest',
      previewStatus: 'Draft Spec Ready',
      uploadedToShared: false,
      files: [
        {
          path: 'apps/web/src/skills/manifest.ts',
          language: 'typescript',
          modified: true,
          content: `export interface CouncilSkillManifest {
  id: string;
  trigger: string;
  runtime: 'tauri-sandbox' | 'wasi-worker';
  requiredPermission: 'read' | 'write-approved';
}

export const DEFAULT_SKILLS: CouncilSkillManifest[] = [
  { id: 'arch-critique', trigger: '/arch-critique', runtime: 'tauri-sandbox', requiredPermission: 'read' },
  { id: 'security-audit', trigger: '/security-audit', runtime: 'wasi-worker', requiredPermission: 'read' },
];`,
        },
      ],
      diffs: [
        {
          filePath: 'apps/web/src/skills/manifest.ts',
          additions: 12,
          deletions: 0,
          lines: [
            { type: 'hunk', content: '@@ -0,0 +1,12 @@' },
            { type: 'add', newLine: 1, content: 'export interface CouncilSkillManifest {' },
            { type: 'add', newLine: 2, content: '  id: string; trigger: string; runtime: "tauri-sandbox" | "wasi-worker";' },
            { type: 'add', newLine: 3, content: '}' },
          ],
        },
      ],
      terminalLogs: [
        '$ council-skill /trend-eval --horizon=2027',
        '✓ Evaluated WASI Component Model + MCP Skill interoperability',
        'STATUS: Waiting for write-approved permission to sync manifest.ts to Shared Workspace',
      ],
    },
  },
  {
    id: 'ag-gemini',
    handle: '@gemini',
    name: 'Gemini',
    role: 'Long-Context Code Synthesis',
    model: 'Gemini 2.5 Pro',
    provider: 'Google via Magpie',
    magpieRoute: 'magpie://google/gemini-2.5-pro',
    enabledInWorkspace: false,
    permission: 'read',
    accentHex: '#3B82F6',
    avatarBgClass: 'bg-sky-500/12 dark:bg-sky-400/18',
    avatarTextClass: 'text-sky-700 dark:text-sky-400',
    status: 'ready',
    worktree: 'wt/gemini-context-index',
    tokensUsed: 0,
    avgLatencySec: 2.6,
    sandbox: {
      branch: 'wt/gemini-context-index',
      runtimeLabel: 'Node.js AST Indexer Sandbox',
      previewTitle: 'Full-Repo Context Indexer',
      previewEndpoint: 'http://localhost:4105/index',
      previewStatus: 'Standby (Magpie Ready)',
      uploadedToShared: false,
      files: [
        {
          path: 'services/nestjs-api/src/contextIndex.ts',
          language: 'typescript',
          content: `export async function buildWorkspaceContextIndex(rootDir: string) {
  return { rootDir, indexedFiles: 48, tokenBudget: 128_000 };
}`,
        },
      ],
      diffs: [],
      terminalLogs: ['$ magpie connect google/gemini-2.5-pro — ready'],
    },
  },
];

export const PULL_REQUESTS: PullRequestItem[] = [
  {
    id: 'pr-142',
    number: 142,
    title: 'feat(engine): bounded Go worker pool + NestJS ring-buffer Magpie stream',
    branch: 'wt/deepseek-go-pool',
    baseBranch: 'main',
    authorHandle: '@deepseek',
    model: 'DeepSeek R1',
    additions: 80,
    deletions: 18,
    updatedAt: '6m ago',
    status: 'reviewing',
    summary:
      '@deepseek drafted the bounded Go worker pool; @gpt reviewed and added a 512-frame NestJS SSE ring buffer; @claude verified Tauri Rust path-traversal & write-permission gates.',
    findingsCount: 2,
    recommendations: [
      {
        id: 'rec-1',
        severity: 'critical',
        title: 'Enforce approved_by_user check inside Tauri sandbox_fs.rs before disk flush',
        file: 'src-tauri/src/sandbox_fs.rs',
        line: 8,
        detail:
          'When an AI sandbox uploads artifacts back to the Shared Workspace, Rust IPC must validate the user approval token rather than trusting frontend state.',
        proposedFix:
          'Require signed IPC capability check verify_ai_write_scope(root, rel, approved_by_user).',
        applied: true,
      },
      {
        id: 'rec-2',
        severity: 'warning',
        title: 'Drop oldest non-critical heartbeat frames if ringCap (512) saturates',
        file: 'services/nestjs-api/src/magpie.gateway.ts',
        line: 14,
        detail:
          'Under 4 simultaneous streaming models, slow UI consumers should never stall the Go worker channel.',
        proposedFix: 'Apply bounded RxJS bufferTime(16) + drop-oldest policy for telemetry chunks.',
        applied: false,
      },
    ],
    diffs: [
      ...COUNCIL_AGENTS[0].sandbox.diffs,
      ...COUNCIL_AGENTS[1].sandbox.diffs,
    ],
    reviewTrail: [
      {
        agentHandle: '@deepseek',
        model: 'DeepSeek R1',
        summary: 'Proposed bounded Go WorkerPool in worker_pool.go and verified 0 data races with go test -race.',
        duration: '48s',
      },
      {
        agentHandle: '@gpt',
        model: 'GPT-4.1',
        summary: 'Reviewed DeepSeek v1 and patched NestJS MagpieGatewayService with a 512-cap SSE ring buffer.',
        duration: '31s',
      },
      {
        agentHandle: '@claude',
        model: 'Claude 3.7 Sonnet',
        summary: 'Evaluated Tauri Rust IPC boundary and enforced approved_by_user check inside sandbox_fs.rs.',
        duration: '27s',
      },
    ],
  },
  {
    id: 'pr-139',
    number: 139,
    title: 'feat(magpie): multi-provider API key vault & streaming adapter',
    branch: 'wt/gpt-stream-ringbuf',
    baseBranch: 'main',
    authorHandle: '@gpt',
    model: 'GPT-4.1',
    additions: 64,
    deletions: 11,
    updatedAt: '34m ago',
    status: 'open',
    summary:
      'Normalizes DeepSeek, OpenAI, Anthropic, and Moonshot streaming deltas into a unified Council event schema.',
    findingsCount: 1,
    recommendations: [
      {
        id: 'rec-3',
        severity: 'suggestion',
        title: 'Store Magpie provider tokens in OS keychain via Tauri Stronghold',
        file: 'src-tauri/src/keychain.rs',
        line: 22,
        detail: 'Avoid plain JSON config storage for desktop API credentials.',
        proposedFix: 'Bind Stronghold vault read/write to desktop session unlock.',
        applied: false,
      },
    ],
    diffs: COUNCIL_AGENTS[1].sandbox.diffs,
    reviewTrail: [
      {
        agentHandle: '@gpt',
        model: 'GPT-4.1',
        summary: 'Unified SSE delta frames across DeepSeek, OpenAI, Anthropic, and Moonshot providers.',
        duration: '24s',
      },
      {
        agentHandle: '@claude',
        model: 'Claude 3.7 Sonnet',
        summary: 'Flagged credential storage in plain JSON and recommended Tauri Stronghold keychain binding.',
        duration: '19s',
      },
    ],
  },
  {
    id: 'pr-137',
    number: 137,
    title: 'security(tauri): isolate AI worktrees under .council-sandboxes/',
    branch: 'wt/claude-tauri-guard',
    baseBranch: 'main',
    authorHandle: '@claude',
    model: 'Claude 3.7 Sonnet',
    additions: 48,
    deletions: 5,
    updatedAt: '1h ago',
    status: 'approved',
    summary: 'Prevents AI sandbox commands from mutating main Shared Workspace without PR approval.',
    findingsCount: 0,
    recommendations: [],
    diffs: COUNCIL_AGENTS[2].sandbox.diffs,
    reviewTrail: [
      {
        agentHandle: '@claude',
        model: 'Claude 3.7 Sonnet',
        summary: 'Implemented canonical path validation and isolated worktree root guard in Rust.',
        duration: '29s',
      },
    ],
  },
];

export const WORKTREE_NODES: WorktreeNode[] = [
  {
    id: 'wt-main',
    label: 'V1 · main (Shared Workspace)',
    branch: 'main',
    parentId: null,
    agentHandle: 'Human Lead',
    model: 'Desktop Host',
    gitOp: 'branch',
    additions: 0,
    deletions: 0,
    timestamp: '1h ago',
    status: 'base',
    commitMessage: 'chore: initialize Tauri + React + NestJS + Go shared workspace',
  },
  {
    id: 'wt-deepseek',
    label: 'Proposal · Go Worker Pool',
    branch: 'wt/deepseek-go-pool',
    parentId: 'wt-main',
    agentHandle: '@deepseek',
    model: 'DeepSeek R1',
    gitOp: 'commit',
    additions: 41,
    deletions: 9,
    timestamp: '26m ago',
    status: 'active',
    prNumber: 142,
    commitMessage: 'feat(go-engine): bounded worker pool with race-free context shutdown',
  },
  {
    id: 'wt-gpt',
    label: 'Optimize · NestJS Ring Buffer',
    branch: 'wt/gpt-stream-ringbuf',
    parentId: 'wt-deepseek',
    agentHandle: '@gpt',
    model: 'GPT-4.1',
    gitOp: 'pr',
    additions: 24,
    deletions: 7,
    timestamp: '18m ago',
    status: 'active',
    prNumber: 142,
    commitMessage: 'perf(nestjs): add 512-cap SSE ring buffer for Magpie streaming',
  },
  {
    id: 'wt-claude',
    label: 'Evaluate · Tauri Write Gate',
    branch: 'wt/claude-tauri-guard',
    parentId: 'wt-gpt',
    agentHandle: '@claude',
    model: 'Claude 3.7 Sonnet',
    gitOp: 'merge',
    additions: 15,
    deletions: 2,
    timestamp: '11m ago',
    status: 'merged',
    prNumber: 137,
    commitMessage: 'security(tauri): enforce user approval & path traversal check in Rust',
  },
  {
    id: 'wt-kimi',
    label: 'Roadmap · WASI Skill Manifest',
    branch: 'wt/kimi-mcp-wasi-eval',
    parentId: 'wt-claude',
    agentHandle: '@kimi',
    model: 'Kimi k2',
    gitOp: 'commit',
    additions: 12,
    deletions: 0,
    timestamp: '4m ago',
    status: 'pending-approval',
    prNumber: 142,
    commitMessage: 'docs(skills): add WASI + MCP Skill manifest for cross-model execution',
  },
];

export const INITIAL_MESSAGES: DeliberationMessage[] = [
  {
    id: 'msg-1',
    channelId: 'ch-scheduler',
    senderType: 'human',
    senderName: 'You',
    senderHandle: '@Lead',
    phase: 'proposal',
    timestamp: '14:10',
    readReceipt: 'read',
    content:
      '我们需要在桌面端设计一个基于 Magpie 多模型 API 的共享工作区调度引擎（React/Next.js + NestJS + Go + Tauri）。请 @deepseek 给出第一版方案，@gpt 审查并优化，@claude 做架构评估，@kimi 评估未来技术趋势。',
  },
  {
    id: 'msg-2',
    channelId: 'ch-scheduler',
    senderType: 'agent',
    senderName: 'DeepSeek',
    senderHandle: '@deepseek',
    model: 'DeepSeek R1',
    phase: 'proposal',
    timestamp: '14:11',
    workedFor: 'Worked for 48s',
    stepsSummary: 'Carried out 3/3 tasks',
    steps: [
      { id: 'ds-1', label: 'Read Shared Workspace architecture (Go + Tauri + NestJS)', status: 'done', duration: '4.1s' },
      { id: 'ds-2', label: 'Created isolated sandbox wt/deepseek-go-pool', status: 'done', duration: '2.3s' },
      { id: 'ds-3', label: 'Implemented bounded Go WorkerPool & ran -race tests', status: 'done', duration: '41.6s' },
    ],
    content:
      '第一版方案已就绪：采用 **Tauri IPC 桥接本地工作树** + **Go Worker Pool 有界协程池** 承担高并发任务调度与代码沙盒执行，NestJS 负责 Magpie 多模型流式转发。已在专属沙盒写入核心调度池实现：',
    codeChange: {
      filePath: 'services/go-engine/worker_pool.go',
      action: 'created',
      additions: 41,
      deletions: 9,
      snippet: `func NewWorkerPool(workers int, queueCap int) *WorkerPool {
  return &WorkerPool{ jobs: make(chan Task, queueCap) }
}`,
    },
    artifact: {
      id: 'art-ds',
      title: 'v1 Proposal · Go Worker Pool Uploaded to PR #142',
      subtitle: 'wt/deepseek-go-pool · go test -race passed',
      targetView: 'sandbox',
      actionLabel: 'Inspect DeepSeek Sandbox',
      meta: '@deepseek · DeepSeek R1 · +41 -9',
    },
  },
  {
    id: 'msg-3',
    channelId: 'ch-scheduler',
    senderType: 'agent',
    senderName: 'GPT',
    senderHandle: '@gpt',
    model: 'GPT-4.1',
    phase: 'review',
    timestamp: '14:13',
    workedFor: 'Worked for 31s',
    stepsSummary: 'Carried out 3/3 tasks',
    steps: [
      { id: 'gp-1', label: 'Reviewed @deepseek commit in wt/deepseek-go-pool', status: 'done', duration: '6.2s' },
      { id: 'gp-2', label: 'Detected unbounded SSE buffer risk under 4-model streaming', status: 'done', duration: '11.4s' },
      { id: 'gp-3', label: 'Patched NestJS MagpieGatewayService with 512-cap ring buffer', status: 'done', duration: '13.4s' },
    ],
    content:
      '审查 @deepseek 方案后给出两项关键优化：Go 侧协程池本身无竞态，但当 4 个模型同时通过 Magpie 流式吐出代码块时，NestJS 网关若无背压会撑爆内存。我已在沙盒 `wt/gpt-stream-ringbuf` 补充了环形缓冲与 16ms 帧合并：',
    codeChange: {
      filePath: 'services/nestjs-api/src/magpie.gateway.ts',
      action: 'modified',
      additions: 24,
      deletions: 7,
      snippet: `private readonly ringCap = 512;
streamCouncil(modelId: string, prompt: string): Observable<StreamChunk> { ... }`,
    },
    artifact: {
      id: 'art-gpt',
      title: 'Cross-Review Optimization · PR #142 Updated',
      subtitle: 'NestJS SSE Ring Buffer · 2 review findings logged',
      targetView: 'review',
      actionLabel: 'Open PR Review',
      meta: '@gpt · GPT-4.1 · +24 -7',
    },
  },
  {
    id: 'msg-4',
    channelId: 'ch-scheduler',
    senderType: 'agent',
    senderName: 'Claude',
    senderHandle: '@claude',
    model: 'Claude 3.7 Sonnet',
    phase: 'evaluation',
    timestamp: '14:15',
    workedFor: 'Worked for 27s',
    stepsSummary: 'Carried out 3/3 tasks',
    steps: [
      { id: 'cl-1', label: 'Evaluated cross-boundary IPC (Tauri Rust ↔ NestJS ↔ Go)', status: 'done', duration: '9.8s' },
      { id: 'cl-2', label: 'Added verify_ai_write_scope() guard in src-tauri/src/sandbox_fs.rs', status: 'done', duration: '12.1s' },
      { id: 'cl-3', label: 'Verified path-traversal tests in Rust sandbox', status: 'done', duration: '5.1s' },
    ],
    content:
      '架构评估结论：整体分层清晰，但 AI 专属沙盒向共享工作区回传文件时，必须由 Tauri Rust 层强制校验用户写权限与路径边界，避免模型越权改写主分支。已提交 PR #137 加固 Rust IPC 守卫。',
    codeChange: {
      filePath: 'src-tauri/src/sandbox_fs.rs',
      action: 'created',
      additions: 15,
      deletions: 2,
      snippet: `if !approved_by_user { return Err("AI_WRITE_PERMISSION_REQUIRED"); }`,
    },
  },
  {
    id: 'msg-5',
    channelId: 'ch-scheduler',
    senderType: 'agent',
    senderName: 'Kimi',
    senderHandle: '@kimi',
    model: 'Kimi k2',
    phase: 'evaluation',
    timestamp: '14:17',
    workedFor: 'Worked for 22s',
    stepsSummary: 'Carried out 2/3 tasks · awaiting approval',
    steps: [
      { id: 'km-1', label: 'Analyzed 2026-2027 desktop agent & MCP Skill ecosystem trends', status: 'done', duration: '10.4s' },
      { id: 'km-2', label: 'Drafted WASI + MCP Skill manifest in wt/kimi-mcp-wasi-eval', status: 'done', duration: '11.6s' },
      { id: 'km-3', label: 'Sync manifest.ts into Shared Workspace apps/web/src/skills/', status: 'pending', duration: 'Waiting' },
    ],
    content:
      '未来趋势评估：未来 12 个月桌面端多模型协作将向 **WASI 轻量沙盒** 与 **MCP/Skill 标准化清单** 收敛，同时需为 Magpie 预留本地 WebGPU/Ollama 回退路由。我已在沙盒生成 Skill 声明文件，申请写入共享工作区并派发各 AI 沙盒编码任务：',
    approval: {
      id: 'appr-kimi-1',
      title: 'Needs your approval · Grant @kimi write access & dispatch sandbox tasks',
      description:
        'Allow @kimi to sync apps/web/src/skills/manifest.ts (+12 -0) into Shared Workspace and authorize @deepseek / @gpt / @claude to execute final build in their sandboxes.',
      targetBranch: 'main (Shared Workspace)',
      agentHandle: '@kimi',
      model: 'Kimi k2',
      riskNote: 'Only manifest.ts will be added; Tauri sandbox_fs.rs keeps all other root configs read-only.',
      status: 'pending',
    },
  },
  // 1-on-1 Direct Message threads (WhatsApp / Instagram DM style)
  {
    id: 'dm-ds-1',
    channelId: 'dm-ag-deepseek',
    senderType: 'human',
    senderName: 'You',
    senderHandle: '@Lead',
    phase: 'proposal',
    timestamp: '14:04',
    readReceipt: 'read',
    content: '帮我看下 Go WorkerPool 在 Tauri 关闭窗口时如何避免正在运行的沙盒任务被强杀？',
  },
  {
    id: 'dm-ds-2',
    channelId: 'dm-ag-deepseek',
    senderType: 'agent',
    senderName: 'DeepSeek',
    senderHandle: '@deepseek',
    model: 'DeepSeek R1',
    phase: 'proposal',
    timestamp: '14:05',
    workedFor: 'Worked for 19s',
    stepsSummary: 'Carried out 2/2 tasks',
    replyTo: {
      id: 'dm-ds-1',
      senderHandle: '@Lead',
      preview: '帮我看下 Go WorkerPool 在 Tauri 关闭窗口时如何避免正在运行的沙盒任务被强杀？',
    },
    steps: [
      { id: 'dmds-1', label: 'Inspected services/go-engine/worker_pool.go', status: 'done', duration: '3.2s' },
      { id: 'dmds-2', label: 'Added Shutdown(ctx) with sync.WaitGroup drain', status: 'done', duration: '15.8s' },
    ],
    content: '只要在 `Start()` 里监听 `ctx.Done()` 后不直接退出进程，而是先关闭 `jobs` 通道并用 `p.wg.Wait()` 等待在途沙盒任务收尾即可。我已经在沙盒分支更新了优雅停机代码：',
    codeChange: {
      filePath: 'services/go-engine/worker_pool.go',
      action: 'modified',
      additions: 9,
      deletions: 1,
      snippet: `func (p *WorkerPool) Shutdown() {\n  close(p.jobs)\n  p.wg.Wait()\n}`,
    },
  },
  {
    id: 'dm-gpt-1',
    channelId: 'dm-ag-gpt',
    senderType: 'human',
    senderName: 'You',
    senderHandle: '@Lead',
    phase: 'review',
    timestamp: '14:08',
    readReceipt: 'read',
    content: 'NestJS 网关这边 4 个模型同时流式输出时，前端渲染会不会抖动？',
  },
  {
    id: 'dm-gpt-2',
    channelId: 'dm-ag-gpt',
    senderType: 'agent',
    senderName: 'GPT',
    senderHandle: '@gpt',
    model: 'GPT-4.1',
    phase: 'review',
    timestamp: '14:09',
    workedFor: 'Worked for 12s',
    stepsSummary: 'Carried out 2/2 tasks',
    steps: [
      { id: 'dmgpt-1', label: 'Checked magpie.gateway.ts RxJS stream pipeline', status: 'done', duration: '4.4s' },
      { id: 'dmgpt-2', label: 'Verified 16ms frame coalescing in sandbox', status: 'done', duration: '7.6s' },
    ],
    content: '不会抖动。我在 `MagpieGatewayService` 里加了 `ringCap = 512` 的环形缓冲并按 16ms（60fps）批量刷帧，React 侧只会在每个渲染帧合并一次状态更新。',
  },
  {
    id: 'dm-claude-1',
    channelId: 'dm-ag-claude',
    senderType: 'human',
    senderName: 'You',
    senderHandle: '@Lead',
    phase: 'evaluation',
    timestamp: '14:12',
    readReceipt: 'read',
    content: '如果我想让 @kimi 临时只有只读权限，Rust 层能卡死吗？',
  },
  {
    id: 'dm-claude-2',
    channelId: 'dm-ag-claude',
    senderType: 'agent',
    senderName: 'Claude',
    senderHandle: '@claude',
    model: 'Claude 3.7 Sonnet',
    phase: 'evaluation',
    timestamp: '14:13',
    workedFor: 'Worked for 15s',
    stepsSummary: 'Carried out 2/2 tasks',
    steps: [
      { id: 'dmcl-1', label: 'Audited src-tauri/src/sandbox_fs.rs', status: 'done', duration: '6.1s' },
      { id: 'dmcl-2', label: 'Confirmed Err("AI_WRITE_PERMISSION_REQUIRED") enforcement', status: 'done', duration: '8.9s' },
    ],
    content: '可以完全卡死。`verify_ai_write_scope` 在写入磁盘前校验 `approved_by_user` 标志位与路径规范化，即使前端传参被绕过，Rust 底层也会直接拒绝写入并记录审计事件。',
  },
];

export const SKILL_COMMANDS: SkillCommand[] = [
  {
    command: '/arch-critique',
    title: 'Architecture Critique',
    description: 'Run multi-model proposal -> review -> eval loop across active Magpie models',
    category: 'Council',
  },
  {
    command: '/security-audit',
    title: 'Tauri & Sandbox Audit',
    description: 'Audit Rust IPC capabilities, Magpie API token handling, and worktree isolation',
    category: 'Security',
  },
  {
    command: '/worktree-diff',
    title: 'Worktree Diff Matrix',
    description: 'Inspect Git operations and line diffs authored by each AI model',
    category: 'Git',
  },
  {
    command: '/trend-eval',
    title: 'Future Trend Assessment',
    description: 'Have @kimi evaluate WASI, MCP Skill, and local inference extensibility',
    category: 'Strategy',
  },
  {
    command: '/sandbox-sync',
    title: 'Sync Sandbox to Shared',
    description: 'Package tested AI sandbox artifacts into a Shared Workspace PR',
    category: 'Workflow',
  },
];
