import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Clock,
  GitBranch,
  GripVertical,
  Layers,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import type { AgentMember } from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';
import { useI18n } from '../utils/i18n';

type Task = {
  ID: string;
  Name: string;
  OwnerSeat?: number;
  Title: string;
  Model: string;
  Branch: string;
  Commit: string;
  Status: string;
  Files: string[] | null;
};
type AuditEvent = { At: string; Action: string; Detail: string; Hash: string };
type Point = AuditEvent & { time: number };
interface WorktreeViewProps {
  tasks: Task[];
  events: AuditEvent[];
  agents: AgentMember[];
  waitWasteThresholdSec?: number;
  onOpenSandbox: (agentId: string, taskId: string) => void;
  onInspectAgent: (agentId: string) => void;
  onSelectTask: (task: Task) => void;
}

// Earlier audit records for writes, tests and reviews only identify the role.
const roleActions = new Set([
  '角色写入工作树',
  '隔离容器测试通过',
  '隔离容器测试失败',
  '审查工作树差异',
]);
function timeline(tasks: Task[], events: AuditEvent[]) {
  const groups = new Map<string, Task[]>();
  const historicalOwners = new Map<string, Task[]>();
  const points = new Map<string, Point[]>();
  for (const task of tasks) {
    const owner = task.OwnerSeat != null && task.OwnerSeat >= 0 ? `seat:${task.OwnerSeat}` : `name:${task.Name}`;
    const group = groups.get(owner) ?? [];
    group.push(task);
    groups.set(owner, group);
    const history = historicalOwners.get(task.Name) ?? [];
    history.push(task);
    historicalOwners.set(task.Name, history);
    points.set(task.ID, []);
  }
  const records: Point[] = [];
  for (const event of events) {
    const time = Date.parse(event.At);
    if (!Number.isFinite(time)) continue;
    const detail = event.Detail;
    let task: Task | undefined;
    switch (event.Action) {
      case '隔离工作树':
        task = tasks.find((t) => detail === t.Name + ' / ' + t.Branch);
        break;
      case '工作树需要重新测试':
      case '任务生成失败':
      case '丢弃独立工作树':
        task = tasks.find((t) => detail === t.ID || detail.startsWith(t.ID + ': '));
        break;
      case '用户授权本地提交':
      case '用户授权合入共享工作区':
        task = tasks.find((t) => t.Commit && detail === t.Commit);
        break;
      default:
        if (roleActions.has(event.Action)) {
          const owner = detail.split(' / ')[0];
          task = tasks.find((t) => t.ID === owner);
          const group = historicalOwners.get(owner);
          if (!task && group?.length === 1) task = group[0];
        }
    }
    if (!task) continue;
    const point = { ...event, time };
    points.get(task.ID)!.push(point);
    records.push(point);
  }
  records.sort((a, b) => a.time - b.time);
  for (const list of points.values()) list.sort((a, b) => a.time - b.time);
  const start = records[0]?.time ?? 0;
  return { groups, points, records, span: (records.at(-1)?.time ?? start) - start, start };
}

function duration(ms: number) {
  if (ms < 1000) return ms + 'ms';
  if (ms < 60000) return (ms / 1000).toFixed(1) + 's';
  if (ms < 3600000) return (ms / 60000).toFixed(1) + 'min';
  return (ms / 3600000).toFixed(1) + 'h';
}

export const WorktreeView: React.FC<WorktreeViewProps> = ({
  tasks = [],
  events = [],
  agents,
  waitWasteThresholdSec = 5,
  onOpenSandbox,
  onInspectAgent,
  onSelectTask,
}) => {
  const { t, locale } = useI18n();
  const { groups, points, records, start, span } = useMemo(
    () => timeline(tasks, events),
    [tasks, events],
  );
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState('');
  const [showInspector, setShowInspector] = useState(true);
  const [width, setWidth] = useState(32);
  const container = useRef<HTMLDivElement>(null);
  const current = tasks.find((task) => task.ID === selected) ?? tasks.at(-1);
  const taskAgent = (task: Task) => agents.find((a) =>
    task.OwnerSeat == null ? a.name === task.Name : a.id === String(task.OwnerSeat),
  );
  const agent = current && taskAgent(current);
  const position = (time: number) => (span ? (100 * (time - start)) / span : 0);
  const currentPoints = current ? points.get(current.ID)! : [];
  const status: Record<string, string> = {
    isolated: t('已隔离', 'Isolated'),
    written: t('已写入', 'Written'),
    tested: t('测试通过', 'Tested'),
    review: t('待评审', 'In review'),
    committed: t('已提交', 'Committed'),
    merged: t('已合入', 'Merged'),
    discarded: t('已丢弃', 'Discarded'),
  };
  const clamp = (value: number) => Math.min(50, Math.max(22, value));
  const grid = 'grid grid-cols-[240px_1fr] sm:grid-cols-[290px_1fr] items-center';
  if (!current)
    return (
      <section className="animate-view-in flex flex-1 flex-col items-center justify-center gap-3 text-center p-6 bg-[var(--surface-card)]">
        <div className="p-3 rounded-2xl bg-[var(--surface-panel)] text-teal-700 dark:text-[#00C29F]">
          <Layers className="size-6" />
        </div>
        <h1 className="text-base font-semibold">{t('执行甘特图', 'Agent Gantt')}</h1>
        <p className="text-sm text-[var(--text-muted)]">
          {t(
            '此会话还没有任务。裁决方案并创建独立工作树后，可在这里查看任务和操作时间。',
            'No tasks in this session. Approve a decision and create a worktree to see its timeline.',
          )}
        </p>
      </section>
    );
  return (
    <div
      ref={container}
      className="animate-view-in flex flex-1 min-w-0 min-h-0 flex-col lg:flex-row overflow-auto lg:overflow-hidden bg-[var(--surface-canvas)] text-[var(--text-primary)]"
    >
      <section
        aria-label={t('执行甘特图', 'Agent Gantt')}
        className="flex flex-1 min-w-0 flex-col min-h-[340px] lg:min-h-0 bg-[var(--surface-card)]"
      >
        <header className="flex items-center justify-between gap-3 flex-wrap px-5 py-3 border-b border-[var(--border-hairline)]">
          <div>
            <h1 className="text-base font-semibold tracking-tight">
              {t('多角色执行甘特图', 'Multi-agent execution Gantt')}
            </h1>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {groups.size} {t('个角色', 'agents')} · {tasks.length} {t('个任务', 'tasks')} ·{' '}
              {records.length} {t('条关联记录', 'linked events')}
            </p>
          </div>
          <div className="flex gap-3 items-center">
            <span className="text-xs text-[var(--text-muted)]">{t('记录跨度', 'Event span')}</span>
            <strong className="text-xl font-mono tabular-nums">
              {records.length > 1 ? duration(span) : '—'}
            </strong>
            <button
              className="press-scale rounded-lg p-1.5 border border-[var(--border-hairline)] hover:bg-[var(--surface-hover)]"
              aria-expanded={showInspector}
              aria-label={showInspector ? t('收起详情', 'Hide details') : t('展开详情', 'Show details')}
              onClick={() => setShowInspector(!showInspector)}
            >
              {showInspector ? (
                <PanelRightClose className="size-4" />
              ) : (
                <PanelRightOpen className="size-4" />
              )}
            </button>
          </div>
        </header>
        <div className="flex-1 overflow-auto">
          <div className="min-w-[510px]">
            <div
              className={
                grid +
                ' sticky top-0 z-10 border-b border-[var(--border-hairline)] bg-[var(--surface-panel)] text-[11px] text-[var(--text-muted)]'
              }
            >
              <div className="px-4 py-2 font-medium">{t('角色与任务', 'Agents and tasks')}</div>
              <div className="mx-4 flex justify-between font-mono">
                {span
                  ? [0, 1, 2, 3, 4].map((n) => (
                      <span key={n}>{duration(Math.round((span * n) / 4))}</span>
                    ))
                  : records.length
                    ? new Date(start).toLocaleTimeString(locale)
                    : '—'}
              </div>
            </div>
            {[...groups].map(([owner, items]) => {
              const member = taskAgent(items[0]);
              const name = member?.name ?? items[0].Name;
              const hidden = collapsed.has(owner);
              const dates = items
                .flatMap((task) => points.get(task.ID)!.map((p) => p.time))
                .sort((a, b) => a - b);
              return (
                <div key={owner} className="border-b border-[var(--border-hairline)]">
                  <div className={grid + ' bg-[var(--surface-panel)]/50'}>
                    <div className="px-3 py-2.5 flex items-center gap-2 min-w-0 border-r border-[var(--border-hairline)]">
                      <button
                        aria-label={(hidden ? t('展开', 'Expand') : t('收起', 'Collapse')) + ' ' + name}
                        aria-expanded={!hidden}
                        onClick={() =>
                          setCollapsed((prev) => {
                            const next = new Set(prev);
                            if (hidden) next.delete(owner);
                            else next.add(owner);
                            return next;
                          })
                        }
                      >
                        {hidden ? (
                          <ChevronRight className="size-4" />
                        ) : (
                          <ChevronDown className="size-4" />
                        )}
                      </button>
                      <button
                        disabled={!member}
                        title={t('查看角色', 'Inspect agent')}
                        onClick={() => member && onInspectAgent(member.id)}
                        className="flex gap-2 items-center min-w-0 text-xs font-semibold hover:text-teal-600"
                      >
                        <span className={'rounded-md p-1 ' + (member?.avatarBgClass || '')}>
                          <ModelBadgeIcon modelKey={items[0].Model || name} className="size-3.5" />
                        </span>
                        <span className="truncate">{name}</span>
                      </button>
                      <span className="ml-auto text-[11px] text-[var(--text-muted)]">
                        {items.length}
                      </span>
                    </div>
                    <div className="relative mx-4 h-1.5">
                      {dates.length > 1 && (
                        <span
                          className="absolute inset-y-0 rounded-full bg-zinc-400/45"
                          style={{
                            left: position(dates[0]) + '%',
                            right: 100 - position(dates.at(-1)!) + '%',
                          }}
                        />
                      )}
                    </div>
                  </div>
                  {!hidden &&
                    items.map((task) => {
                      const list = points.get(task.ID)!;
                      return (
                        <button
                          key={task.ID}
                          aria-pressed={task === current}
                          className={
                            grid +
                            ' text-left w-full transition-colors ' +
                            (task === current ? 'bg-teal-500/10' : 'hover:bg-[var(--surface-hover)]')
                          }
                          onClick={() => {
                            setSelected(task.ID);
                            setShowInspector(true);
                          }}
                        >
                          <span className="flex items-center gap-2 pl-8 pr-3 py-2.5 border-r border-[var(--border-hairline)] min-w-0">
                            <GitBranch className="size-3.5 shrink-0 text-teal-600 dark:text-[#00C29F]" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-medium" title={task.Title}>
                                {task.Title}
                              </span>
                              <code
                                className="block truncate mt-0.5 text-[10px] text-[var(--text-muted)]"
                                title={task.Branch}
                              >
                                {task.Branch}
                              </code>
                            </span>
                            <span className="text-[10px] text-[var(--text-secondary)]">
                              {status[task.Status] || task.Status}
                            </span>
                          </span>
                          <span className="relative mx-4 h-7 grid grid-cols-4 items-center text-[11px] text-[var(--text-muted)]">
                            {!list.length ? (
                              <span className="col-span-4">
                                {t('无关联时间记录', 'No linked timestamps')}
                              </span>
                            ) : (
                              [0, 1, 2, 3].map((n) => (
                                <span
                                  key={n}
                                  className="h-full border-l border-[var(--border-hairline)] last:border-r"
                                />
                              ))
                            )}
                            {list.map((point, i) => {
                              const prev = list[i - 1];
                              const gap = prev && point.time - prev.time;
                              const long = gap > waitWasteThresholdSec * 1000;
                              return (
                                <React.Fragment key={point.Hash}>
                                  {gap > 0 && (
                                    <span
                                      title={t('记录间隔', 'Event gap') + ' ' + duration(gap)}
                                      className={
                                        'absolute top-2.5 h-2 rounded-full ' +
                                        (long
                                          ? 'border border-dashed border-amber-500 bg-amber-500/15'
                                          : 'bg-teal-500/35')
                                      }
                                      style={{
                                        left: position(prev.time) + '%',
                                        right: 100 - position(point.time) + '%',
                                      }}
                                    />
                                  )}
                                  <span
                                    title={
                                      new Date(point.time).toLocaleString(locale) + ' · ' + point.Action
                                    }
                                    className="absolute z-[1] top-1.5 h-4 w-1.5 rounded-full -translate-x-1/2"
                                    style={{
                                      left: position(point.time) + '%',
                                      backgroundColor: member?.accentHex || 'var(--accent-teal)',
                                    }}
                                  />
                                </React.Fragment>
                              );
                            })}
                          </span>
                        </button>
                      );
                    })}
                </div>
              );
            })}
          </div>
        </div>
        <footer className="flex items-center gap-2 border-t border-[var(--border-hairline)] px-4 py-3 text-[11px] text-[var(--text-muted)]">
          <Clock className="size-3.5 text-amber-500 shrink-0" />
          {t(
            '虚线标记超过 ' + waitWasteThresholdSec + ' 秒的记录间隔。仅显示可归属到任务的事件。',
            'Dashes mark gaps over ' +
              waitWasteThresholdSec +
              's between events. Only events traceable to a task are shown.',
          )}
        </footer>
      </section>
      {showInspector && (
        <>
          <div
            role="separator"
            aria-label={t('调整详情宽度', 'Resize details')}
            aria-orientation="vertical"
            aria-valuemin={22}
            aria-valuemax={50}
            aria-valuenow={Math.round(width)}
            tabIndex={0}
            className="hidden lg:flex w-2 shrink-0 items-center justify-center border-x border-[var(--border-hairline)] cursor-col-resize touch-none text-[var(--text-muted)] hover:bg-teal-500/20"
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const rect = container.current!.getBoundingClientRect();
              setWidth(clamp(((rect.right - e.clientX) * 100) / rect.width));
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                setWidth(clamp(width + (e.key === 'ArrowLeft' ? 2 : -2)));
              }
            }}
          >
            <GripVertical className="size-3" />
          </div>
          <aside
            style={{ '--inspector-width': width + '%' } as React.CSSProperties}
            className="shrink-0 lg:w-[var(--inspector-width)] lg:min-w-[275px] lg:overflow-auto bg-[var(--surface-panel)] p-4 space-y-4"
          >
            <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 space-y-3 text-xs">
              <div className="flex gap-2 items-center">
                <GitBranch className="size-4 text-teal-600 shrink-0" />
                <h2 className="text-sm font-semibold break-all">{current.Title}</h2>
              </div>
              <div className="text-[var(--text-secondary)] break-all">
                {agent?.name ?? current.Name} · {current.Model}
              </div>
              <code className="block break-all text-[var(--text-muted)]">{current.Branch}</code>
              <div className="flex justify-between border-y border-[var(--border-hairline)] py-2.5">
                <span>{status[current.Status] || current.Status}</span>
                <span>
                  {current.Files?.length ?? 0} {t('个文件', 'files')}
                </span>
              </div>
              {current.Commit && <code className="block break-all">{current.Commit}</code>}
              <div className="flex flex-wrap justify-between gap-3 items-center">
                {agent && (
                  <button
                    className="inline-flex items-center text-teal-700 dark:text-[#00C29F] hover:underline"
                    onClick={() => onOpenSandbox(agent.id, current.ID)}
                  >
                    {t('角色沙盒', 'Agent sandbox')}
                    <ArrowUpRight className="size-3.5" />
                  </button>
                )}
                <button
                  className="press-scale rounded-lg bg-teal-600 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E] px-3 py-1.5 font-semibold"
                  onClick={() => onSelectTask(current)}
                >
                  {t('查看评审', 'View review')}
                </button>
              </div>
            </div>
            <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 text-xs">
              <h3 className="font-semibold">
                {t('任务记录', 'Task events')} · {currentPoints.length}
              </h3>
              <ol className="mt-3 space-y-3">
                {currentPoints.map((point) => (
                  <li key={point.Hash} className="border-l-2 border-teal-500/60 pl-3">
                    <p>{point.Action}</p>
                    <time
                      dateTime={point.At}
                      title={point.At}
                      className="block mt-1 text-[11px] text-[var(--text-muted)] tabular-nums"
                    >
                      {new Date(point.time).toLocaleString(locale)}
                    </time>
                  </li>
                ))}
              </ol>
              {!currentPoints.length && (
                <p className="text-[var(--text-muted)]">{t('无关联时间记录', 'No linked timestamps')}</p>
              )}
            </div>
          </aside>
        </>
      )}
    </div>
  );
};
