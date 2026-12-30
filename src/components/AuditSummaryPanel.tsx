import React, { useMemo, useState } from 'react';
import { Check, Copy, ShieldCheck, AlertTriangle } from 'lucide-react';

async function copySummaryToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to textarea copy below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

interface AuditSession {
  ID?: string;
  Topic?: string;
  Direct?: boolean;
  Calls?: number;
  Tokens?: number;
  UsageKnown?: boolean;
  Approved?: boolean;
  Messages?: { Failed?: boolean }[];
}

interface AuditTask {
  ID?: string;
  Status?: string;
  Files?: string[];
}

interface AuditEvent {
  At: string;
  Issue?: string;
  Action: string;
  Detail?: string;
  Prev?: string;
  Hash: string;
}

interface AuditSummaryPanelProps {
  workspaceName?: string;
  sessions: AuditSession[];
  tasks: AuditTask[];
  events: AuditEvent[];
  maxCalls: number;
  maxTokens: number;
  maxRounds: number;
}

export const AuditSummaryPanel: React.FC<AuditSummaryPanelProps> = ({
  workspaceName = '工作区',
  sessions,
  tasks,
  events,
  maxCalls,
  maxTokens,
  maxRounds,
}) => {
  const [selectedAction, setSelectedAction] = useState<string>('ALL');
  const [copiedSummary, setCopiedSummary] = useState(false);

  const summary = useMemo(() => {
    const sharedSessions = sessions.filter((s) => !s.Direct);
    const directSessions = sessions.filter((s) => s.Direct);
    const approvedCount = sharedSessions.filter((s) => s.Approved).length;
    const totalCalls = sessions.reduce((sum, s) => sum + (s.Calls || 0), 0);
    const totalTokens = sessions.reduce((sum, s) => sum + (s.Tokens || 0), 0);
    const usageKnown = sessions.every((s) => s.UsageKnown === true);
    const totalMessages = sessions.reduce((sum, s) => sum + (s.Messages?.length || 0), 0);
    const failedMessages = sessions.reduce(
      (sum, s) => sum + (s.Messages?.filter((m) => m.Failed).length || 0),
      0
    );

    const taskByStatus = new Map<string, number>();
    const touchedFiles = new Set<string>();
    for (const t of tasks) {
      const st = t.Status || 'unknown';
      taskByStatus.set(st, (taskByStatus.get(st) || 0) + 1);
      for (const f of t.Files || []) touchedFiles.add(f);
    }

    const actionCounts = new Map<string, number>();
    let chainBroken = 0;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      actionCounts.set(ev.Action, (actionCounts.get(ev.Action) || 0) + 1);
      if (!ev.Hash || ev.Prev !== (i > 0 ? events[i - 1].Hash : '')) {
        chainBroken += 1;
      }
    }

    const sortedActions = [...actionCounts.entries()].sort((a, b) => b[1] - a[1]);
    const toolAuditCount = events.filter(
      (e) =>
        e.Action.startsWith('模型') ||
        e.Action === '查询沙盒状态' ||
        e.Action.startsWith('内置浏览器')
    ).length;

    return {
      sharedCount: sharedSessions.length,
      directCount: directSessions.length,
      approvedCount,
      totalCalls,
      totalTokens,
      usageKnown,
      totalMessages,
      failedMessages,
      totalTasks: tasks.length,
      mergedTasks: taskByStatus.get('merged') || 0,
      testedTasks: taskByStatus.get('tested') || 0,
      writtenTasks: taskByStatus.get('written') || 0,
      touchedFilesCount: touchedFiles.size,
      totalEvents: events.length,
      chainValid: chainBroken === 0,
      chainBroken,
      sortedActions,
      toolAuditCount,
      latestAt: events.at(-1)?.At || '—',
      tailHash: events.at(-1)?.Hash || '—',
    };
  }, [sessions, tasks, events]);

  const filteredEvents = useMemo(() => {
    const reversed = [...events].reverse();
    if (selectedAction === 'ALL') return reversed;
    return reversed.filter((e) => e.Action === selectedAction);
  }, [events, selectedAction]);

  const formatCap = (v: number) => (v === 0 ? '无限制' : String(v));
  const usageText = summary.usageKnown ? `${summary.totalTokens} tokens` :
    `Token 总量未知，已记录 ${summary.totalTokens}`;

  const handleCopySummary = () => {
    const lines = [
      `工作区总审计汇总 · ${workspaceName}`,
      `会话：总 ${summary.sharedCount + summary.directCount}（议事 ${summary.sharedCount}，已裁决 ${summary.approvedCount}，私聊 ${summary.directCount}）`,
      `消息：总 ${summary.totalMessages} 条（异常/失败 ${summary.failedMessages} 条）`,
      `累计消耗：请求 ${summary.totalCalls} 次，${usageText}`,
      `单会话预算策略：请求=${formatCap(maxCalls)}，Tokens=${formatCap(maxTokens)}，轮次=${formatCap(maxRounds)}`,
      `任务交付：总 ${summary.totalTasks}（已合入 ${summary.mergedTasks}，已测试 ${summary.testedTasks}，已写入 ${summary.writtenTasks}），涉及文件 ${summary.touchedFilesCount} 个`,
      `工具调用审计：${summary.toolAuditCount} 次`,
      `审计事件链：${summary.totalEvents} 条，链接连续性=${summary.chainValid ? '连续' : `异常(${summary.chainBroken})`}，最新时间=${summary.latestAt}`,
      `动作分布：${summary.sortedActions.map(([a, c]) => `${a}(${c})`).join(' / ') || '无'}`,
    ];
    void copySummaryToClipboard(lines.join('\n')).then((ok) => {
      if (ok) {
        setCopiedSummary(true);
        window.setTimeout(() => setCopiedSummary(false), 1800);
      }
    });
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Total Summary Header */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            {summary.chainValid ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-[#3ce085]" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-500" />
            )}
            <span className="font-semibold text-[var(--text-primary)]">
              工作区总审计汇总 · {workspaceName}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${
                summary.chainValid
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-[#3ce085]'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}
            >
              {summary.chainValid
                ? `事件链接连续 (${summary.totalEvents} 条)`
                : `事件链接异常 (${summary.chainBroken} 处)`}
            </span>
          </div>
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {copiedSummary ? (
              <>
                <Check className="w-3 h-3 text-emerald-600 dark:text-[#3ce085]" />
                <span>已复制汇总</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>复制总汇总</span>
              </>
            )}
          </button>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] p-2.5">
            <div className="text-[10.5px] text-[var(--text-muted)]">会话与消息</div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {summary.sharedCount + summary.directCount} 会话 · {summary.totalMessages} 条
            </div>
            <div className="mt-0.5 text-[10.5px] text-[var(--text-secondary)] tabular-nums">
              议事 {summary.sharedCount}（裁决 {summary.approvedCount}）/ 私聊 {summary.directCount}
            </div>
          </div>

          <div className="rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] p-2.5">
            <div className="text-[10.5px] text-[var(--text-muted)]">累计调用与消耗</div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {summary.totalCalls} 次 · {usageText}
            </div>
            <div className="mt-0.5 text-[10.5px] text-[var(--text-secondary)] tabular-nums">
              单会话上限：{formatCap(maxCalls)} 次 / {formatCap(maxTokens)} tokens
            </div>
          </div>

          <div className="rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] p-2.5">
            <div className="text-[10.5px] text-[var(--text-muted)]">任务与文件交付</div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {summary.totalTasks} 任务 · {summary.touchedFilesCount} 文件
            </div>
            <div className="mt-0.5 text-[10.5px] text-[var(--text-secondary)] tabular-nums">
              合入 {summary.mergedTasks} / 已测 {summary.testedTasks} / 已写 {summary.writtenTasks}
            </div>
          </div>

          <div className="rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] p-2.5">
            <div className="text-[10.5px] text-[var(--text-muted)]">工具与异常统计</div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              工具 {summary.toolAuditCount} 次 · 异常 {summary.failedMessages}
            </div>
            <div className="mt-0.5 text-[10.5px] font-mono text-[var(--text-secondary)] truncate" title={summary.tailHash}>
              尾哈希：{summary.tailHash.slice(0, 12)}
            </div>
          </div>
        </div>

        {/* Action Filter Chips */}
        {summary.sortedActions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => setSelectedAction('ALL')}
              className={`px-2 py-0.5 rounded-full text-[11px] font-medium border cursor-pointer ${
                selectedAction === 'ALL'
                  ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:border-[#00C29F]'
                  : 'bg-[var(--surface-card)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              全部 ({summary.totalEvents})
            </button>
            {summary.sortedActions.map(([action, count]) => (
              <button
                key={action}
                type="button"
                onClick={() => setSelectedAction((cur) => (cur === action ? 'ALL' : action))}
                className={`px-2 py-0.5 rounded-full text-[11px] border cursor-pointer ${
                  selectedAction === action
                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:border-[#00C29F]'
                    : 'bg-[var(--surface-card)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {action} ({count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Detailed Audit Event List */}
      <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
        {filteredEvents.length === 0 ? (
          <p className="text-[var(--text-muted)] py-4 text-center">暂无符合条件的审计事件</p>
        ) : (
          filteredEvents.map((e, idx) => (
            <div
              key={`${e.Hash}-${idx}`}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 py-2 break-all"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-[var(--text-primary)]">{e.Action}</span>
                <span className="font-mono tabular-nums text-[var(--text-muted)]">{e.At}</span>
              </div>
              {e.Detail && (
                <div className="mt-0.5 text-[11.5px] text-[var(--text-secondary)]">{e.Detail}</div>
              )}
              <div className="mt-1 font-mono text-[10px] text-[var(--text-muted)]">{e.Hash}</div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
