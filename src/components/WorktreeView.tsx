import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Check,
  Undo2,
  ArrowUpRight,
  GitBranch,
  Database,
  FileCode2,
  Terminal,
  ShieldCheck,
  Layers,
  GitPullRequest,
  Sparkles,
  Clock,
  DollarSign,
  GripVertical,
  PanelRightClose,
  PanelRightOpen,
  Zap,
} from 'lucide-react';
import { AgentMember, WorktreeNode, WorkspaceView } from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';
import { useI18n } from '../utils/i18n';

interface WorktreeViewProps {
  nodes: WorktreeNode[];
  agents: AgentMember[];
  waitWasteThresholdSec?: number;
  autoSuggestParallel?: boolean;
  showCostDelta?: boolean;
  onOpenSandbox: (agentId: string) => void;
  onNavigateReview: (prNumber: number) => void;
  onNavigateView: (view: WorkspaceView) => void;
  onInspectAgent: (agentId: string) => void;
}

type StepKind = 'tool' | 'parallel-group' | 'independent' | 'bottleneck';

interface GanttStep {
  id: string;
  name: string;
  detail: string;
  icon: 'branch' | 'db' | 'code' | 'terminal' | 'shield' | 'pr';
  agentId: string;
  kind: StepKind;
  // Base sequential timings
  seqStart: number;
  seqWaitStart?: number;
  seqWaitDuration?: number;
  seqDuration: number;
  // Optimized timings under (parallelLookups, advanceIndependent)
  p1Start: number; // parallelLookups only
  p1WaitStart?: number;
  p1WaitDuration?: number;
  p2Start: number; // advanceIndependent only
  p2WaitStart?: number;
  p2WaitDuration?: number;
  bothStart: number; // both optimizations active
  duration: number;
  isSlowest?: boolean;
  usedInParallelGroup?: boolean;
  prNumber?: number;
  costUsd: number;
  savedCostUsd: number;
  summaryNote: string;
  summaryNoteEn?: string;
}

interface GanttAgentLane {
  agentId: string;
  title: string;
  model: string;
  roleLabel: string;
  worktree: string;
  steps: GanttStep[];
}

const TOTAL_SCALE = 48.0;
const BASE_COST_USD = 0.184;

const BASE_LANES: GanttAgentLane[] = [
  {
    agentId: 'ag-deepseek',
    title: 'DeepSeek R1',
    model: 'DeepSeek R1',
    roleLabel: 'Lead · 上下文初始化',
    worktree: 'wt/deepseek-go-pool',
    steps: [
      {
        id: 'st-ds-read',
        name: 'magpie.read_context',
        detail: 'Shared Workspace',
        icon: 'db',
        agentId: 'ag-deepseek',
        kind: 'tool',
        seqStart: 0.0,
        seqDuration: 2.0,
        p1Start: 0.0,
        p2Start: 0.0,
        bothStart: 0.0,
        duration: 2.0,
        costUsd: 0.012,
        savedCostUsd: 0,
        summaryNote: '读取共享工作区文件索引与依赖图，作为所有下游 AI 的共同前置。',
        summaryNoteEn: 'Reads Shared Workspace file index and dependency graph as the shared prerequisite.',
      },
      {
        id: 'st-ds-branch',
        name: 'worktree.branch',
        detail: '3 files',
        icon: 'branch',
        agentId: 'ag-deepseek',
        kind: 'tool',
        seqStart: 2.0,
        seqDuration: 2.0,
        p1Start: 2.0,
        p2Start: 2.0,
        bothStart: 2.0,
        duration: 2.0,
        costUsd: 0.014,
        savedCostUsd: 0,
        summaryNote: '创建 Go WorkerPool 隔离工作树，完成后即解锁 GPT 与 Kimi 的无依赖任务。',
        summaryNoteEn: 'Creates the isolated Go WorkerPool worktree, unlocking GPT and Kimi tasks.',
      },
    ],
  },
  {
    agentId: 'ag-gpt',
    title: 'GPT-4.1',
    model: 'GPT-4.1',
    roleLabel: 'Research · 串行排队中',
    worktree: 'wt/gpt-stream-ringbuf',
    steps: [
      {
        id: 'st-gpt-mount',
        name: 'sandbox.mount',
        detail: 'NestJS RingBuf',
        icon: 'terminal',
        agentId: 'ag-gpt',
        kind: 'tool',
        seqStart: 4.0,
        seqDuration: 2.0,
        p1Start: 4.0,
        p2Start: 4.0,
        bothStart: 4.0,
        duration: 2.0,
        costUsd: 0.011,
        savedCostUsd: 0,
        summaryNote: '挂载 NestJS SSE 沙盒，为 3 项互不依赖的数据检查建立会话。',
        summaryNoteEn: 'Mounts NestJS SSE sandbox to prepare 3 independent lookup checks.',
      },
      {
        id: 'st-gpt-zendesk',
        name: 'worktree.diff_check',
        detail: '12 commits',
        icon: 'code',
        agentId: 'ag-gpt',
        kind: 'parallel-group',
        seqStart: 6.0,
        seqDuration: 6.0,
        p1Start: 6.0,
        p2Start: 6.0,
        bothStart: 6.0,
        duration: 6.0,
        usedInParallelGroup: true,
        costUsd: 0.022,
        savedCostUsd: 0.008,
        summaryNote: '检查 Go Pool 提交差异，与另外两项查询相互独立，无需串行排队。',
        summaryNoteEn: 'Checks Go Pool commit diffs; independent from the other two lookups.',
      },
      {
        id: 'st-gpt-invoices',
        name: 'magpie.stream_sync',
        detail: '24 chunks',
        icon: 'db',
        agentId: 'ag-gpt',
        kind: 'parallel-group',
        seqStart: 14.6,
        seqWaitStart: 6.0,
        seqWaitDuration: 8.6,
        seqDuration: 6.0,
        p1Start: 6.0,
        p2Start: 14.6,
        p2WaitStart: 6.0,
        p2WaitDuration: 8.6,
        bothStart: 6.0,
        duration: 6.0,
        usedInParallelGroup: false,
        costUsd: 0.025,
        savedCostUsd: 0.014,
        summaryNote: '白等了 8.6s 才启动且未依赖前者输出；改为 6.0s 并行可消除上下文保活等待费。',
        summaryNoteEn: 'Waited 8.6s needlessly with no output dependency; parallelizing at 6.0s removes idle keepalive cost.',
      },
      {
        id: 'st-gpt-read',
        name: 'worktree.read_tree',
        detail: 'Contract PR #142',
        icon: 'pr',
        agentId: 'ag-gpt',
        kind: 'parallel-group',
        seqStart: 23.2,
        seqWaitStart: 6.0,
        seqWaitDuration: 17.2,
        seqDuration: 7.0,
        p1Start: 6.0,
        p2Start: 23.2,
        p2WaitStart: 6.0,
        p2WaitDuration: 17.2,
        bothStart: 6.0,
        duration: 7.0,
        usedInParallelGroup: true,
        prNumber: 142,
        costUsd: 0.028,
        savedCostUsd: 0.016,
        summaryNote: '白等了 17.2s 才开始读取 PR #142 契约；与前两项查询并无依赖，可立即并行。',
        summaryNoteEn: 'Waited 17.2s to read PR #142 contract; independent of prior checks and ready to parallelize.',
      },
    ],
  },
  {
    agentId: 'ag-claude',
    title: 'Claude 3.7 Sonnet',
    model: 'Claude 3.7 Sonnet',
    roleLabel: 'Security · 汇总阻塞段',
    worktree: 'wt/claude-tauri-guard',
    steps: [
      {
        id: 'st-claude-draft',
        name: 'sandbox.verify_scope',
        detail: '2 modules',
        icon: 'shield',
        agentId: 'ag-claude',
        kind: 'bottleneck',
        seqStart: 30.2,
        seqDuration: 11.0,
        p1Start: 13.0,
        p2Start: 30.2,
        bothStart: 13.0,
        duration: 11.0,
        isSlowest: true,
        prNumber: 137,
        costUsd: 0.036,
        savedCostUsd: 0,
        summaryNote: '依赖 GPT 三项查询全部完成；上游改并行后，Claude 可提前 17.2s（从 13.0s）直接开跑。',
        summaryNoteEn: 'Depends on all 3 GPT lookups; starts 17.2s earlier (at 13.0s) once upstream runs in parallel.',
      },
      {
        id: 'st-claude-write',
        name: 'tauri.ipc_audit',
        detail: 'Rust Guard',
        icon: 'code',
        agentId: 'ag-claude',
        kind: 'tool',
        seqStart: 41.2,
        seqDuration: 1.8,
        p1Start: 24.0,
        p2Start: 41.2,
        bothStart: 24.0,
        duration: 1.8,
        costUsd: 0.012,
        savedCostUsd: 0,
        summaryNote: '校验 Tauri FS 能力边界并写入审计结论。',
        summaryNoteEn: 'Validates Tauri FS capability boundaries and writes audit verdict.',
      },
    ],
  },
  {
    agentId: 'ag-kimi',
    title: 'Kimi k2',
    model: 'Kimi k2',
    roleLabel: 'Skill · 无依赖可提前跑',
    worktree: 'wt/kimi-mcp-wasi-eval',
    steps: [
      {
        id: 'st-kimi-check',
        name: 'skill.wasi_eval',
        detail: '0 deps · WASI',
        icon: 'terminal',
        agentId: 'ag-kimi',
        kind: 'independent',
        seqStart: 43.0,
        seqWaitStart: 4.0,
        seqWaitDuration: 39.0,
        seqDuration: 3.0,
        p1Start: 25.8,
        p1WaitStart: 4.0,
        p1WaitDuration: 21.8,
        p2Start: 4.0,
        bothStart: 4.0,
        duration: 3.0,
        costUsd: 0.015,
        savedCostUsd: 0.009,
        summaryNote: '无任何 GPT/Claude 上游依赖！仅需 4.0s 初始化完成后即可提前与 GPT 同步并行，消除 39.0s 空等浪费。',
        summaryNoteEn: 'Zero dependency on GPT or Claude! Can run alongside GPT at 4.0s, removing 39.0s of idle waiting.',
      },
      {
        id: 'st-kimi-notify',
        name: 'worktree.pr_notify',
        detail: '#council-engine',
        icon: 'pr',
        agentId: 'ag-kimi',
        kind: 'tool',
        seqStart: 46.0,
        seqDuration: 2.0,
        p1Start: 28.8,
        p2Start: 43.0,
        bothStart: 25.8,
        duration: 2.0,
        prNumber: 142,
        costUsd: 0.009,
        savedCostUsd: 0.005,
        summaryNote: '汇聚最终结果与 PR #142 审批通知（Kimi 提前跑后，总结束时间再压缩至 27.8s）。',
        summaryNoteEn: 'Aggregates final artifacts and PR #142 notification (cuts total finish time down to 27.8s).',
      },
    ],
  },
];

export const WorktreeView: React.FC<WorktreeViewProps> = ({
  nodes,
  agents,
  waitWasteThresholdSec = 5,
  autoSuggestParallel = true,
  showCostDelta = true,
  onOpenSandbox,
  onNavigateReview,
  onInspectAgent,
}) => {
  const { t } = useI18n();
  const [parallelLookups, setParallelLookups] = useState(false);
  const [advanceIndependent, setAdvanceIndependent] = useState(false);
  const [savedForNextRun, setSavedForNextRun] = useState(false);
  const [selectedStepId, setSelectedStepId] = useState<string>('st-gpt-read');
  const [collapsedAgents, setCollapsedAgents] = useState<Record<string, boolean>>({});
  const [showInspector, setShowInspector] = useState(true);

  // Resizable Split State (% width for left Gantt pane on lg+ viewports)
  const containerRef = useRef<HTMLDivElement>(null);
  const [leftWidthPct, setLeftWidthPct] = useState(68);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);

  useEffect(() => {
    if (!isDraggingSplit) return;

    const handlePointerMove = (e: PointerEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(82, Math.max(44, rawPct));
      setLeftWidthPct(clamped);
    };

    const handlePointerUp = () => {
      setIsDraggingSplit(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [isDraggingSplit]);

  // Append any newly created AI workspace worktrees dynamically
  const lanes = useMemo(() => {
    const extraNodes = nodes.filter(
      (n) => !['wt-main', 'wt-deepseek', 'wt-gpt', 'wt-claude', 'wt-kimi', 'wt-pr142'].includes(n.id)
    );
    if (extraNodes.length === 0) return BASE_LANES;

    return BASE_LANES.map((lane) => {
      const agent = agents.find((a) => a.id === lane.agentId);
      const matchingExtras = extraNodes.filter(
        (n) => agent && n.agentHandle.toLowerCase() === agent.handle.toLowerCase()
      );
      if (matchingExtras.length === 0) return lane;

      const extraSteps: GanttStep[] = matchingExtras.map((n, idx) => ({
        id: `extra-${n.id}`,
        name: 'worktree.init',
        detail: n.branch,
        icon: 'branch',
        agentId: lane.agentId,
        kind: 'independent',
        seqStart: Math.min(44, 40 + idx * 2),
        seqWaitStart: 4.0,
        seqWaitDuration: Math.max(0, 36 + idx * 2),
        seqDuration: 2.0,
        p1Start: Math.min(30, 26 + idx * 2),
        p1WaitStart: 4.0,
        p1WaitDuration: Math.max(0, 22 + idx * 2),
        p2Start: 4.0 + idx * 2,
        bothStart: 4.0 + idx * 2,
        duration: 2.0,
        costUsd: 0.008,
        savedCostUsd: 0.003,
        summaryNote: n.commitMessage,
      }));

      return {
        ...lane,
        steps: [...lane.steps, ...extraSteps],
      };
    });
  }, [nodes, agents]);

  const getTiming = (step: GanttStep) => {
    if (parallelLookups && advanceIndependent) {
      return { start: step.bothStart, waitStart: undefined, waitDur: 0 };
    }
    if (parallelLookups) {
      return {
        start: step.p1Start,
        waitStart: step.p1WaitStart,
        waitDur: step.p1WaitDuration ?? 0,
      };
    }
    if (advanceIndependent) {
      return {
        start: step.p2Start,
        waitStart: step.p2WaitStart,
        waitDur: step.p2WaitDuration ?? 0,
      };
    }
    return {
      start: step.seqStart,
      waitStart: step.seqWaitStart,
      waitDur: step.seqWaitDuration ?? 0,
    };
  };

  const allSteps = useMemo(() => lanes.flatMap((l) => l.steps), [lanes]);
  const selectedStep = allSteps.find((s) => s.id === selectedStepId) || allSteps[0];
  const selectedAgent = agents.find((a) => a.id === selectedStep.agentId) || agents[0];

  const isAnyOptimized = parallelLookups || advanceIndependent;

  const totalTime = useMemo(() => {
    if (parallelLookups && advanceIndependent) return 27.8;
    if (parallelLookups) return 33.0;
    if (advanceIndependent) return 45.0;
    return TOTAL_SCALE;
  }, [parallelLookups, advanceIndependent]);

  const savedSeconds = Number((TOTAL_SCALE - totalTime).toFixed(1));

  const totalWaitingWaste = useMemo(() => {
    return allSteps.reduce((acc, s) => acc + getTiming(s).waitDur, 0);
  }, [allSteps, parallelLookups, advanceIndependent]);

  const savedCost = useMemo(() => {
    let saved = 0;
    if (parallelLookups) saved += 0.038;
    if (advanceIndependent) saved += 0.014;
    return saved;
  }, [parallelLookups, advanceIndependent]);

  const currentCost = Number((BASE_COST_USD - savedCost).toFixed(3));

  const parallelSiblings = useMemo(
    () => allSteps.filter((s) => s.kind === 'parallel-group'),
    [allSteps]
  );

  const renderStepIcon = (icon: GanttStep['icon'], className = 'w-3.5 h-3.5') => {
    if (icon === 'branch') return <GitBranch className={`${className} text-teal-600 dark:text-[#00C29F]`} />;
    if (icon === 'db') return <Database className={`${className} text-sky-600 dark:text-sky-400`} />;
    if (icon === 'code') return <FileCode2 className={`${className} text-violet-600 dark:text-[#BA88FF]`} />;
    if (icon === 'terminal') return <Terminal className={`${className} text-amber-600 dark:text-[#FF8D28]`} />;
    if (icon === 'shield') return <ShieldCheck className={`${className} text-emerald-600 dark:text-[#00C29F]`} />;
    return <GitPullRequest className={`${className} text-blue-600 dark:text-blue-400`} />;
  };

  const toggleGroup = (agentId: string) => {
    setCollapsedAgents((prev) => ({ ...prev, [agentId]: !prev[agentId] }));
  };

  const handleApplyAllOptimizations = () => {
    setParallelLookups(true);
    setAdvanceIndependent(true);
  };

  const handleResetAll = () => {
    setParallelLookups(false);
    setAdvanceIndependent(false);
    setSavedForNextRun(false);
  };

  return (
    <div
      ref={containerRef}
      style={{ '--gantt-left': `${leftWidthPct}%` } as React.CSSProperties}
      className={`animate-view-in w-full h-full flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden bg-[var(--surface-canvas)] ${
        isDraggingSplit ? 'select-none cursor-col-resize' : ''
      }`}
    >
      {/* LEFT MAIN PANE: Full-Height Resizable Multi-Agent Gantt Chart */}
      <section
        aria-label="Multi-Agent execution Gantt chart"
        className={`min-w-0 min-h-[480px] lg:min-h-0 lg:h-full flex-1 lg:flex-none flex flex-col bg-[var(--surface-card)] overflow-hidden ${
          showInspector ? 'lg:w-[var(--gantt-left)]' : 'w-full lg:w-full'
        }`}
      >
        {/* Gantt Top Control & KPI Header */}
        <div className="px-4 sm:px-6 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-4 flex-wrap shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-sm sm:text-base font-semibold text-[var(--text-primary)] tracking-tight">
                {isAnyOptimized
                  ? t('Next run · 多 Agent 并行执行甘特图', 'Next run · Parallel Agent Execution Gantt')
                  : t('Run #142 · 多 Agent 执行甘特图', 'Run #142 · Multi-Agent Execution Gantt')}
              </h1>
              {isAnyOptimized && (
                <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-emerald-500/15 text-emerald-700 dark:text-[#00C29F]">
                  {t('并行优化预览', 'Parallel Preview')}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums flex items-center gap-2 flex-wrap">
              <span>{lanes.length} AI Agents · {allSteps.length} tasks</span>
              <span aria-hidden="true">·</span>
              <span className={totalWaitingWaste > waitWasteThresholdSec ? 'text-amber-700 dark:text-[#FBBF24] font-medium' : 'text-emerald-700 dark:text-[#00C29F] font-medium'}>
                {totalWaitingWaste > 0
                  ? t(`发现等待浪费 ${totalWaitingWaste.toFixed(1)}s`, `Wait waste ${totalWaitingWaste.toFixed(1)}s`)
                  : t('等待浪费已清零 (0.0s)', 'Zero wait waste (0.0s)')}
              </span>
              {showCostDelta && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[var(--text-secondary)]">
                    {t('预估费用', 'Est. cost')} ${currentCost.toFixed(3)}
                    {savedCost > 0 && (
                      <span className="text-emerald-700 dark:text-[#00C29F] ml-1">
                        ({t('省', 'save')} ${savedCost.toFixed(3)})
                      </span>
                    )}
                  </span>
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0 flex-wrap">
            {/* Quick 1-click All-Parallel vs Reset */}
            {autoSuggestParallel && !(parallelLookups && advanceIndependent) ? (
              <button
                type="button"
                onClick={handleApplyAllOptimizations}
                className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] cursor-pointer whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>{t('一键并行省时省钱', 'Auto-Parallelize All')}</span>
              </button>
            ) : (parallelLookups || advanceIndependent) ? (
              <button
                type="button"
                onClick={handleResetAll}
                className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)] cursor-pointer whitespace-nowrap"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>{t('恢复串行基准', 'Reset Baseline')}</span>
              </button>
            ) : null}

            {/* Wall Time Total */}
            <div className="flex items-center gap-2.5 pl-2 border-l border-[var(--border-hairline)]">
              <div className="text-right text-[11px] leading-tight text-[var(--text-muted)] tabular-nums">
                {isAnyOptimized ? (
                  <>
                    <div>{t('原耗时', 'Was')}</div>
                    <div className="line-through opacity-75">{TOTAL_SCALE.toFixed(1)}s</div>
                  </>
                ) : (
                  <>
                    <div>{t('总跨度', 'Start to')}</div>
                    <div>{t('端到端', 'finish')}</div>
                  </>
                )}
              </div>
              <div className="text-2xl sm:text-3xl font-semibold tracking-tight font-mono tabular-nums text-[var(--text-primary)] transition-all duration-300">
                {totalTime.toFixed(1)}s
              </div>
            </div>

            {/* Toggle Right Inspector Panel */}
            <button
              type="button"
              onClick={() => setShowInspector((v) => !v)}
              title={showInspector ? t('收起右侧优化面板（全屏甘特图）', 'Collapse inspector (full-width Gantt)') : t('展开右侧优化面板', 'Expand inspector panel')}
              aria-label={showInspector ? t('收起优化面板', 'Collapse inspector panel') : t('展开优化面板', 'Expand inspector panel')}
              className="hidden lg:inline-flex items-center justify-center p-1.5 rounded-lg bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] border border-[var(--border-hairline)] cursor-pointer"
            >
              {showInspector ? (
                <PanelRightClose className="w-4 h-4" />
              ) : (
                <PanelRightOpen className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Gantt Time Axis Header */}
        <div className="grid grid-cols-[minmax(200px,260px)_1fr] sm:grid-cols-[290px_1fr] border-b border-[var(--border-hairline)] bg-[var(--surface-panel)] text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
          <div className="px-4 py-2 border-r border-[var(--border-hairline)] flex items-center justify-between">
            <span className="font-sans font-medium text-[var(--text-secondary)]">
              AI Swimlanes &amp; Tasks
            </span>
            <span>{allSteps.length} tasks</span>
          </div>
          <div className="relative grid grid-cols-4 px-2 py-2">
            <span>0s</span>
            <span>12s</span>
            <span>24s</span>
            <div className="flex items-center justify-between">
              <span>36s</span>
              <span>48s</span>
            </div>
          </div>
        </div>

        {/* Scrollable Full-Height Gantt Body */}
        <div className="flex-1 min-h-0 overflow-y-auto relative divide-y divide-[var(--border-hairline)]">
          {/* Vertical 12s / 24s / 36s Gridlines + Emerald Saved Zone */}
          <div className="pointer-events-none absolute inset-y-0 left-[200px] sm:left-[290px] right-0 grid grid-cols-4">
            <div className="border-r border-[var(--border-hairline)]" />
            <div className="border-r border-[var(--border-hairline)]" />
            <div className="border-r border-[var(--border-hairline)]" />
            <div />

            {isAnyOptimized && savedSeconds > 0 && (
              <div
                className="animate-popover-in absolute inset-y-0 border-l-2 border-emerald-500/80 bg-emerald-500/[0.07] dark:bg-[#00C29F]/[0.08] transition-all duration-500"
                style={{
                  left: `${(totalTime / TOTAL_SCALE) * 100}%`,
                  width: `${(savedSeconds / TOTAL_SCALE) * 100}%`,
                }}
              >
                <div className="sticky top-1/2 mt-20 ml-3 inline-flex flex-col text-left">
                  <span className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-[#00C29F] leading-none">
                    {savedSeconds.toFixed(1)}s
                  </span>
                  <span className="text-xs font-medium text-emerald-700/85 dark:text-[#00C29F]/85 mt-0.5">
                    sooner · -${savedCost.toFixed(3)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {lanes.map((lane) => {
            const agent = agents.find((a) => a.id === lane.agentId);
            const isCollapsed = !!collapsedAgents[lane.agentId];

            const laneTimings = lane.steps.map((s) => ({
              step: s,
              ...getTiming(s),
            }));
            const laneStart = Math.min(...laneTimings.map((t) => t.start));
            const laneEnd = Math.max(...laneTimings.map((t) => t.start + t.step.duration));
            const laneWaitSum = laneTimings.reduce((acc, t) => acc + t.waitDur, 0);

            return (
              <div key={lane.agentId} className="relative">
                {/* Agent Swimlane Header Row ("看哪个 AI 在等") */}
                <div className="grid grid-cols-[minmax(200px,260px)_1fr] sm:grid-cols-[290px_1fr] items-center hover:bg-[var(--surface-hover)]/45 transition-colors">
                  <div className="px-3 py-2.5 border-r border-[var(--border-hairline)] flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleGroup(lane.agentId)}
                        aria-label={isCollapsed ? `Expand ${lane.title}` : `Collapse ${lane.title}`}
                        className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {agent && (
                        <button
                          type="button"
                          onClick={() => onInspectAgent(agent.id)}
                          title={t(`查看 ${agent.name} 详情`, `Inspect ${agent.name}`)}
                          className={`press-scale w-5.5 h-5.5 rounded-md flex items-center justify-center shrink-0 hover:ring-2 hover:ring-teal-600/40 dark:hover:ring-[#00C29F]/40 cursor-pointer ${agent.avatarBgClass} ${agent.avatarTextClass}`}
                        >
                          <ModelBadgeIcon modelKey={lane.model} className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleGroup(lane.agentId)}
                        className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer"
                      >
                        <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {lane.title}
                        </span>
                      </button>
                    </div>

                    {/* Explicit "Which AI is waiting" indicator */}
                    {laneWaitSum > waitWasteThresholdSec ? (
                      <span className="text-[10px] font-mono tabular-nums font-medium text-amber-700 dark:text-[#FBBF24] shrink-0">
                        {t(`等 ${laneWaitSum.toFixed(1)}s`, `Wait ${laneWaitSum.toFixed(1)}s`)}
                      </span>
                    ) : laneWaitSum > 0 ? (
                      <span className="text-[10px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                        {t(`等 ${laneWaitSum.toFixed(1)}s`, `Wait ${laneWaitSum.toFixed(1)}s`)}
                      </span>
                    ) : (
                      <span className="text-[10px] font-mono tabular-nums text-emerald-700 dark:text-[#00C29F] shrink-0">
                        {t('无等待', '0s wait')}
                      </span>
                    )}
                  </div>

                  {/* Agent Swimlane Summary Span */}
                  <div className="relative h-9 flex items-center">
                    <div
                      className="absolute h-2 rounded-full bg-zinc-400/45 dark:bg-zinc-600/60 transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
                      style={{
                        left: `${(laneStart / TOTAL_SCALE) * 100}%`,
                        width: `${Math.max(3, ((laneEnd - laneStart) / TOTAL_SCALE) * 100)}%`,
                      }}
                    />
                  </div>
                </div>

                {/* Task Bars Inside Agent Swimlane */}
                {!isCollapsed && (
                  <div className="relative">
                    {/* Stepped SVG Dependency Connectors for GPT sequential queue */}
                    {!parallelLookups && lane.agentId === 'ag-gpt' && (
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        className="pointer-events-none hidden sm:block absolute inset-y-0 left-[290px] right-0 w-[calc(100%-290px)] h-full z-10 overflow-visible"
                      >
                        <path
                          d="M 25 38 L 28 38 L 28 62 L 30.4 62"
                          fill="none"
                          stroke="rgba(245, 158, 11, 0.55)"
                          strokeWidth="0.45"
                          vectorEffect="non-scaling-stroke"
                        />
                        <path
                          d="M 42.9 62 L 46 62 L 46 86 L 48.3 86"
                          fill="none"
                          stroke="rgba(245, 158, 11, 0.55)"
                          strokeWidth="0.45"
                          vectorEffect="non-scaling-stroke"
                        />
                        <path
                          d="M 62.9 86 L 62.9 108"
                          fill="none"
                          stroke="rgba(59, 130, 246, 0.65)"
                          strokeWidth="0.45"
                          vectorEffect="non-scaling-stroke"
                        />
                      </svg>
                    )}

                    {lane.steps.map((step) => {
                      const isSelected = step.id === selectedStep.id;
                      const { start, waitStart, waitDur } = getTiming(step);
                      const hasWait = waitDur > 0 && waitStart !== undefined;

                      const isHighlightedSibling =
                        (selectedStep.kind === 'parallel-group' && step.kind === 'parallel-group') ||
                        (selectedStep.kind === 'independent' && step.kind === 'independent');

                      const isOptimizedNow =
                        (parallelLookups && step.kind === 'parallel-group') ||
                        (advanceIndependent && step.kind === 'independent');

                      return (
                        <div
                          key={step.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedStepId(step.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedStepId(step.id);
                            }
                          }}
                          className={`grid grid-cols-[minmax(200px,260px)_1fr] sm:grid-cols-[290px_1fr] items-center cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-teal-600/[0.06] dark:bg-[#00C29F]/[0.07]'
                              : 'hover:bg-[var(--surface-hover)]/45'
                          }`}
                        >
                          <div className="pl-7 pr-3 py-1.5 border-r border-[var(--border-hairline)] flex items-center justify-between gap-2 min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {renderStepIcon(step.icon, 'w-3.5 h-3.5 shrink-0')}
                              <span
                                className={`text-xs font-mono truncate ${
                                  isSelected
                                    ? 'font-semibold text-[var(--text-primary)]'
                                    : 'text-[var(--text-secondary)]'
                                }`}
                              >
                                {step.name}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="hidden sm:inline text-[11px] text-[var(--text-muted)] truncate max-w-[90px]">
                                {step.detail}
                              </span>
                              {step.isSlowest && (
                                <span className="text-[10px] font-medium text-amber-700 dark:text-[#FF8D28]">
                                  Slowest
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="relative h-8 flex items-center">
                            {/* Amber Waiting-in-Line Segment */}
                            {hasWait && (
                              <div
                                className="absolute h-5 rounded-l-md border border-dashed border-amber-500/80 dark:border-[#F59E0B]/80 bg-amber-500/15 dark:bg-[#F59E0B]/15 flex items-center justify-end pr-2 text-[10px] font-mono tabular-nums text-amber-800 dark:text-[#FBBF24] transition-all duration-500 overflow-hidden"
                                style={{
                                  left: `${(waitStart! / TOTAL_SCALE) * 100}%`,
                                  width: `${(waitDur / TOTAL_SCALE) * 100}%`,
                                }}
                              >
                                <span className="truncate">
                                  Waiting {waitDur.toFixed(1)}s
                                </span>
                              </div>
                            )}

                            {/* Actual Task Execution Bar */}
                            <div
                              className={`absolute h-5 flex items-center justify-center text-[10px] font-mono tabular-nums font-medium transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                                hasWait ? 'rounded-r-md' : 'rounded-md'
                              } ${
                                isSelected || isHighlightedSibling || isOptimizedNow
                                  ? step.kind === 'independent'
                                    ? 'bg-teal-600 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E] shadow-sm'
                                    : 'bg-blue-600 text-white dark:bg-[#3B82F6] shadow-sm ring-1 ring-blue-400/50'
                                  : step.isSlowest
                                  ? 'bg-zinc-600 text-white dark:bg-[#4B515D]'
                                  : 'bg-zinc-500/80 text-white dark:bg-[#3A3F4B]'
                              }`}
                              style={{
                                left: `${(start / TOTAL_SCALE) * 100}%`,
                                width: `${Math.max(3.5, (step.duration / TOTAL_SCALE) * 100)}%`,
                              }}
                            >
                              <span>{step.duration.toFixed(1)}s</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Bottom Legend & "Use for next run" Bar (left padding clears floating AccountDock pill) */}
        <div className="pl-44 pr-4 sm:pl-48 sm:pr-6 py-2.5 border-t border-[var(--border-hairline)] bg-[var(--surface-panel)] flex items-center justify-between gap-3 flex-wrap text-xs shrink-0">
          <div className="flex items-center gap-4 text-[11px] text-[var(--text-secondary)] flex-wrap">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-zinc-500/75 dark:bg-[#4B515D]" />
              <span>{t('Agent / 串行任务', 'Agent / Sequential')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 dark:bg-[#3B82F6]" />
              <span>{t('可并行任务', 'Parallelizable')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-teal-600 dark:bg-[#00C29F]" />
              <span>{t('无依赖提前同时跑', 'Zero-dep early run')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs border border-amber-500 bg-amber-500/25" />
              <span>{t('排队等待浪费', 'Waiting in line')}</span>
            </span>
          </div>

          <div className="flex items-center gap-3 ml-auto">
            <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
              Split {Math.round(leftWidthPct)}% / {Math.round(100 - leftWidthPct)}%
            </span>

            {isAnyOptimized && (
              <button
                type="button"
                onClick={() => setSavedForNextRun((v) => !v)}
                className={`animate-popover-in press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                  savedForNextRun
                    ? 'bg-emerald-600/15 text-emerald-700 dark:bg-[#00C29F]/15 dark:text-[#00C29F] border border-emerald-600/35 dark:border-[#00C29F]/40'
                    : 'bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white'
                }`}
              >
                {savedForNextRun && <Check className="w-3.5 h-3.5" />}
                <span>{savedForNextRun ? 'Saved for next run' : 'Use for next run'}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* DRAGGABLE LEFT-RIGHT RESIZE HANDLE (Desktop lg+) */}
      {showInspector && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize Gantt chart and optimization inspector"
          onPointerDown={() => setIsDraggingSplit(true)}
          onDoubleClick={() => setLeftWidthPct(68)}
          title="左右拖拽调节面板比例（双击重置为 68%）"
          className={`hidden lg:flex w-2 shrink-0 items-center justify-center border-x border-[var(--border-hairline)] cursor-col-resize transition-colors ${
            isDraggingSplit
              ? 'bg-teal-600/25 dark:bg-[#00C29F]/25'
              : 'bg-[var(--surface-panel)] hover:bg-teal-600/15 dark:hover:bg-[#00C29F]/15'
          }`}
        >
          <GripVertical className="w-3 h-3 text-[var(--text-muted)]" />
        </div>
      )}

      {/* RIGHT PANE: Parallel Optimization Controls, Cost/Time Savings & Selected Task Inspector */}
      {showInspector && (
        <aside
          aria-label="Gantt optimization and cost inspector"
          className="min-w-0 lg:min-w-[290px] lg:w-[calc(100%-var(--gantt-left)-8px)] lg:h-full border-t lg:border-t-0 border-[var(--border-hairline)] bg-[var(--surface-panel)] lg:overflow-y-auto p-4 space-y-4 shrink-0"
        >
          {/* Card 1: Selected Task & Parallel Action */}
          <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
                  {renderStepIcon(selectedStep.icon, 'w-4 h-4')}
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold font-mono text-[var(--text-primary)] truncate">
                    {selectedStep.name}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                    {selectedAgent.name} ({selectedAgent.model})
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onInspectAgent(selectedAgent.id)}
                className="text-[11px] font-medium text-teal-700 dark:text-[#00C29F] hover:underline cursor-pointer shrink-0"
              >
                {selectedAgent.handle}
              </button>
            </div>

            {(() => {
              const timing = getTiming(selectedStep);
              return (
                <div className="py-2.5 border-y border-[var(--border-hairline)] space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">{t('开始时刻', 'Started')}</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {timing.start !== selectedStep.seqStart && (
                        <span className="line-through text-[var(--text-muted)] mr-1.5">
                          {selectedStep.seqStart.toFixed(1)}s
                        </span>
                      )}
                      {timing.start.toFixed(1)}s
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">{t('等待浪费', 'Waited')}</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {(selectedStep.seqWaitDuration ?? 0) > 0 && timing.waitDur === 0 ? (
                        <>
                          <span className="line-through text-[var(--text-muted)] mr-1.5">
                            {selectedStep.seqWaitDuration!.toFixed(1)}s
                          </span>
                          <span className="text-emerald-600 dark:text-[#00C29F]">0.0s</span>
                        </>
                      ) : (
                        <span className={timing.waitDur > 0 ? 'text-amber-700 dark:text-[#FBBF24] font-medium' : ''}>
                          {timing.waitDur.toFixed(1)}s
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">{t('执行耗时', 'Duration')}</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {selectedStep.duration.toFixed(1)}s
                    </span>
                  </div>
                </div>
              );
            })()}

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {t(selectedStep.summaryNote, selectedStep.summaryNoteEn || selectedStep.summaryNote)}
            </p>

            {/* Optimization 1: Parallelize GPT Lookups */}
            {selectedStep.kind === 'parallel-group' && (
              <div className="space-y-2 pt-1">
                {parallelSiblings.map((sib) => (
                  <button
                    key={sib.id}
                    type="button"
                    onClick={() => setSelectedStepId(sib.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                      sib.id === selectedStep.id
                        ? 'bg-[var(--surface-panel)] border-teal-600/45 dark:border-[#00C29F]/45'
                        : 'bg-[var(--surface-panel)]/60 border-[var(--border-hairline)] hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 font-mono text-[var(--text-primary)] truncate">
                      {renderStepIcon(sib.icon, 'w-3.5 h-3.5 shrink-0')}
                      <span className="truncate">{sib.name}</span>
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
                        parallelLookups
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-[#00C29F]'
                          : sib.usedInParallelGroup
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-[#00C29F]'
                          : 'bg-amber-500/15 text-amber-700 dark:text-[#FBBF24]'
                      }`}
                    >
                      {parallelLookups ? 'Parallel 6.0s' : sib.usedInParallelGroup ? 'Used' : 'Not used'}
                    </span>
                  </button>
                ))}

                {!parallelLookups ? (
                  <button
                    type="button"
                    onClick={() => setParallelLookups(true)}
                    className="press-scale w-full py-2 px-3 rounded-lg text-xs font-semibold bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{t('并行执行 (省 15.0s · $0.038)', 'Run in parallel (-15.0s · $0.038)')}</span>
                  </button>
                ) : (
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-[#00C29F]">
                      <Check className="w-3.5 h-3.5" />
                      <span>{t('已改并行', 'Parallelized')}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setParallelLookups(false);
                        setSavedForNextRun(false);
                      }}
                      className="press-scale inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)] cursor-pointer"
                    >
                      <Undo2 className="w-3 h-3" />
                      <span>{t('撤销', 'Undo')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Optimization 2: Advance Zero-Dependency Kimi Task */}
            {selectedStep.kind === 'independent' && (
              <div className="pt-1">
                {!advanceIndependent ? (
                  <button
                    type="button"
                    onClick={() => setAdvanceIndependent(true)}
                    className="press-scale w-full py-2 px-3 rounded-lg text-xs font-semibold bg-teal-600 text-white hover:bg-teal-700 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>{t('无依赖提前至 4.0s 同时跑', 'Run early at 4.0s (no deps)')}</span>
                  </button>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-[#00C29F]">
                      <Check className="w-3.5 h-3.5" />
                      <span>{t('已提前与 GPT 同步运行', 'Synced early with GPT')}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAdvanceIndependent(false);
                        setSavedForNextRun(false);
                      }}
                      className="press-scale inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-[var(--surface-panel)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)] cursor-pointer"
                    >
                      <Undo2 className="w-3 h-3" />
                      <span>{t('撤销', 'Undo')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => onOpenSandbox(selectedAgent.id)}
                className="press-scale inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-[#00C29F] hover:underline cursor-pointer"
              >
                <span>{t('进入 AI 沙盒', 'Open AI Sandbox')}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>

              {selectedStep.prNumber && (
                <button
                  type="button"
                  onClick={() => onNavigateReview(selectedStep.prNumber!)}
                  className="press-scale inline-flex items-center gap-1 text-xs font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <span>PR #{selectedStep.prNumber}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Card 2: Waiting Waste & Parallel Optimization Opportunities */}
          <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
              <span>{t('等待浪费诊断 & 省钱优化', 'Wait Waste & Cost Savings')}</span>
              <span className="font-mono tabular-nums text-[11px] text-emerald-700 dark:text-[#00C29F]">
                -{savedSeconds.toFixed(1)}s · -${savedCost.toFixed(3)}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              {/* Toggle Item 1: GPT Lookups */}
              <div className="p-2.5 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedStepId('st-gpt-read')}
                    className="font-medium text-[var(--text-primary)] hover:underline text-left cursor-pointer"
                  >
                    {t('GPT-4.1 · 3 项查询串行等待 25.8s', 'GPT-4.1 · 3 sequential lookups (25.8s wait)')}
                  </button>
                  <span className="font-mono tabular-nums text-[11px] text-amber-700 dark:text-[#FBBF24] shrink-0">
                    -$0.038
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setParallelLookups((v) => !v)}
                  className={`press-scale w-full py-1.5 px-2.5 rounded-md text-[11px] font-medium cursor-pointer flex items-center justify-center gap-1.5 ${
                    parallelLookups
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-[#00C29F] border border-emerald-500/35'
                      : 'bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                  }`}
                >
                  {parallelLookups ? <Check className="w-3 h-3" /> : <Clock className="w-3 h-3 text-amber-600 dark:text-[#FBBF24]" />}
                  <span>
                    {parallelLookups
                      ? t('已改并行 · 节省 15.0s', 'Parallelized · Saved 15.0s')
                      : t('改并行运行 (省 15.0s)', 'Parallelize lookups (-15.0s)')}
                  </span>
                </button>
              </div>

              {/* Toggle Item 2: Kimi Zero-Dependency Task */}
              <div className="p-2.5 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedStepId('st-kimi-check')}
                    className="font-medium text-[var(--text-primary)] hover:underline text-left cursor-pointer"
                  >
                    {t('Kimi k2 · 无依赖任务白等 39.0s', 'Kimi k2 · Zero-dep task waited 39.0s')}
                  </button>
                  <span className="font-mono tabular-nums text-[11px] text-teal-700 dark:text-[#00C29F] shrink-0">
                    -$0.014
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAdvanceIndependent((v) => !v)}
                  className={`press-scale w-full py-1.5 px-2.5 rounded-md text-[11px] font-medium cursor-pointer flex items-center justify-center gap-1.5 ${
                    advanceIndependent
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-[#00C29F] border border-emerald-500/35'
                      : 'bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                  }`}
                >
                  {advanceIndependent ? <Check className="w-3 h-3" /> : <Zap className="w-3 h-3 text-teal-600 dark:text-[#00C29F]" />}
                  <span>
                    {advanceIndependent
                      ? t('已提前至 4.0s 同步跑', 'Advanced to 4.0s')
                      : t('无依赖提前同时跑 (再省 5.2s)', 'Run early without deps (-5.2s)')}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Card 3: "Adds to the total" Time & Cost Breakdown */}
          <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-[var(--text-secondary)]">
                  {t('总耗时明细', 'Adds to the total')}
                </div>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                    {totalTime.toFixed(1)}s
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-xs font-mono tabular-nums text-[var(--text-muted)]">
                    <DollarSign className="w-3 h-3" />
                    {currentCost.toFixed(3)}
                  </span>
                </div>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                {isAnyOptimized ? t(`原耗时 ${TOTAL_SCALE.toFixed(1)}s`, `Was ${TOTAL_SCALE.toFixed(1)}s`) : t('端到端总耗时', 'start to finish')}
              </span>
            </div>

            <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
              {[
                {
                  stepId: 'st-claude-draft',
                  name: 'sandbox.verify_scope',
                  icon: 'shield' as const,
                  dur: 11.0,
                  barClass: 'bg-zinc-500/75 dark:bg-[#525866]',
                },
                {
                  stepId: 'st-gpt-read',
                  name: 'worktree.read_tree',
                  icon: 'pr' as const,
                  dur: 7.0,
                  barClass: 'bg-blue-600 dark:bg-[#3B82F6]',
                },
                {
                  stepId: 'st-gpt-zendesk',
                  name: 'worktree.diff_check',
                  icon: 'code' as const,
                  dur: parallelLookups ? 0.0 : 6.0,
                  barClass: 'bg-blue-600 dark:bg-[#3B82F6]',
                },
                {
                  stepId: 'st-gpt-invoices',
                  name: 'magpie.stream_sync',
                  icon: 'db' as const,
                  dur: parallelLookups ? 0.0 : 6.0,
                  barClass: 'bg-blue-600 dark:bg-[#3B82F6]',
                },
                {
                  stepId: 'st-kimi-check',
                  name: 'skill.wasi_eval',
                  icon: 'terminal' as const,
                  dur: advanceIndependent ? 0.0 : 3.0,
                  barClass: 'bg-teal-600 dark:bg-[#00C29F]',
                },
              ].map((item) => {
                const widthPct = item.dur === 0 ? 0 : Math.max(5, (item.dur / TOTAL_SCALE) * 100);
                return (
                  <button
                    key={item.stepId}
                    type="button"
                    onClick={() => setSelectedStepId(item.stepId)}
                    className={`w-full text-left rounded-md px-1.5 py-1 transition-colors cursor-pointer ${
                      selectedStep.id === item.stepId
                        ? 'bg-[var(--surface-panel)]'
                        : 'hover:bg-[var(--surface-hover)]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        {renderStepIcon(item.icon, 'w-3 h-3 shrink-0')}
                        <span className="font-mono text-[var(--text-primary)] truncate">
                          {item.name}
                        </span>
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)] shrink-0">
                        {item.dur === 0 ? t('0.0s (并行隐藏)', '0.0s (parallelized)') : `${item.dur.toFixed(1)}s`}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-[var(--surface-panel)] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${item.barClass}`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}

              <div className="px-1.5 py-1 text-xs">
                <div className="flex items-center justify-between gap-2 text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Layers className="w-3 h-3" />
                    <span>+ 5 other steps</span>
                  </span>
                  <span className="font-mono tabular-nums text-[11px]">
                    {(totalTime - 18.0 - (parallelLookups ? 0 : 12.0) - (advanceIndependent ? 0 : 3.0)).toFixed(1)}s
                  </span>
                </div>
              </div>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
};
