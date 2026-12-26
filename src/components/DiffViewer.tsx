import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Columns2,
  Rows3,
  Copy,
  Check,
  FileDiff,
} from 'lucide-react';
import { DiffLine, SandboxDiffFile } from '../types/council';
import { useI18n } from '../utils/i18n';

export type DiffLayoutMode = 'unified' | 'split';

interface DiffViewerProps {
  diffs: SandboxDiffFile[];
  emptyMessage?: string;
  defaultLayout?: DiffLayoutMode;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  compactHeader?: boolean;
}

interface SplitRow {
  left?: DiffLine;
  right?: DiffLine;
  kind: 'context' | 'change' | 'hunk';
}

function buildSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.type === 'hunk') {
      rows.push({ kind: 'hunk', left: line, right: line });
      i += 1;
      continue;
    }

    if (line.type === 'context') {
      rows.push({ kind: 'context', left: line, right: line });
      i += 1;
      continue;
    }

    const removes: DiffLine[] = [];
    const adds: DiffLine[] = [];
    while (i < lines.length && lines[i].type === 'remove') {
      removes.push(lines[i]);
      i += 1;
    }
    while (i < lines.length && lines[i].type === 'add') {
      adds.push(lines[i]);
      i += 1;
    }

    const maxLen = Math.max(removes.length, adds.length);
    for (let k = 0; k < maxLen; k += 1) {
      rows.push({
        kind: 'change',
        left: removes[k],
        right: adds[k],
      });
    }
  }

  return rows;
}

export const DiffViewer: React.FC<DiffViewerProps> = ({
  diffs,
  emptyMessage = 'No diffs available.',
  defaultLayout = 'unified',
  collapsible = true,
  defaultCollapsed = false,
  compactHeader = false,
}) => {
  const { t } = useI18n();
  const [layout, setLayout] = useState<DiffLayoutMode>(defaultLayout);
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({});
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const totals = useMemo(
    () =>
      diffs.reduce(
        (acc, d) => {
          acc.additions += d.additions;
          acc.deletions += d.deletions;
          return acc;
        },
        { additions: 0, deletions: 0 }
      ),
    [diffs]
  );

  const isFileCollapsed = (filePath: string) =>
    collapsedMap[filePath] ?? defaultCollapsed;

  const toggleFile = (filePath: string) => {
    if (!collapsible) return;
    setCollapsedMap((prev) => ({
      ...prev,
      [filePath]: !(prev[filePath] ?? defaultCollapsed),
    }));
  };

  const handleCopyDiff = async (
    e: React.MouseEvent,
    file: SandboxDiffFile
  ) => {
    e.stopPropagation();
    const raw = file.lines
      .map((l) => {
        if (l.type === 'add') return `+${l.content}`;
        if (l.type === 'remove') return `-${l.content}`;
        if (l.type === 'hunk') return l.content;
        return ` ${l.content}`;
      })
      .join('\n');
    try {
      await navigator.clipboard?.writeText(raw);
      setCopiedPath(file.filePath);
      window.setTimeout(() => setCopiedPath(null), 1600);
    } catch {
      // Ignore clipboard restriction
    }
  };

  if (diffs.length === 0) {
    return (
      <div className="p-6 rounded-[14px] bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-sm text-[var(--text-secondary)] flex items-center gap-2.5">
        <FileDiff className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
        <span>{emptyMessage}</span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Shared Diff Toolbar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] font-mono tabular-nums">
          <span>
            {diffs.length} {diffs.length === 1 ? 'file' : 'files'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-emerald-600 dark:text-[#00C29F]">
            +{totals.additions}
          </span>
          <span className="text-rose-600 dark:text-rose-400">
            -{totals.deletions}
          </span>
        </div>

        <div
          role="group"
          aria-label="Diff view mode"
          className="inline-flex items-center p-0.5 rounded-[10px] bg-[var(--surface-panel)] border border-[var(--border-hairline)]"
        >
          <button
            type="button"
            onClick={() => setLayout('unified')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[11px] font-medium cursor-pointer transition-colors ${
              layout === 'unified'
                ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
            }`}
          >
            <Rows3 className="w-3 h-3" />
            <span>Unified</span>
          </button>
          <button
            type="button"
            onClick={() => setLayout('split')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[11px] font-medium cursor-pointer transition-colors ${
              layout === 'split'
                ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
            }`}
          >
            <Columns2 className="w-3 h-3" />
            <span>Split</span>
          </button>
        </div>
      </div>

      {/* File Cards */}
      <div className="space-y-3.5">
        {diffs.map((file) => {
          const collapsed = isFileCollapsed(file.filePath);
          const isCopied = copiedPath === file.filePath;
          const splitRows = layout === 'split' && !collapsed ? buildSplitRows(file.lines) : [];

          return (
            <div
              key={file.filePath}
              className="animate-message-in rounded-[14px] bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden"
            >
              <div
                className={`px-4 ${
                  compactHeader ? 'py-2' : 'py-2.5'
                } bg-[var(--surface-panel)] ${
                  collapsed ? '' : 'border-b border-[var(--border-hairline)]'
                } flex items-center justify-between gap-3`}
              >
                <button
                  type="button"
                  onClick={() => toggleFile(file.filePath)}
                  disabled={!collapsible}
                  className={`min-w-0 flex-1 flex items-center gap-2 text-left text-xs font-mono font-medium text-[var(--text-primary)] ${
                    collapsible ? 'cursor-pointer hover:opacity-85' : 'cursor-default'
                  }`}
                >
                  {collapsible &&
                    (collapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    ))}
                  <span className="truncate">{file.filePath}</span>
                </button>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs font-mono tabular-nums">
                    <span className="text-emerald-600 dark:text-[#00C29F]">
                      +{file.additions}
                    </span>{' '}
                    <span className="text-rose-600 dark:text-rose-400">
                      -{file.deletions}
                    </span>
                  </span>

                  <button
                    type="button"
                    onClick={(e) => handleCopyDiff(e, file)}
                    title={t('复制 Diff 内容', 'Copy diff content')}
                    aria-label={t(`复制 ${file.filePath} Diff`, `Copy diff for ${file.filePath}`)}
                    className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3 h-3 text-teal-600 dark:text-[#00C29F]" />
                        <span className="text-teal-700 dark:text-[#00C29F]">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span className="hidden sm:inline">Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {!collapsed && layout === 'unified' && (
                <div className="overflow-x-auto font-mono text-xs leading-6">
                  {file.lines.map((line, i) => (
                    <div
                      key={i}
                      className={`flex px-3 ${
                        line.type === 'add'
                          ? 'bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                          : line.type === 'remove'
                          ? 'bg-rose-500/10 text-rose-900 dark:text-rose-200'
                          : line.type === 'hunk'
                          ? 'bg-[var(--surface-panel)] text-[var(--text-muted)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      <span className="w-9 shrink-0 select-none text-[var(--text-muted)] tabular-nums text-right pr-3">
                        {line.oldLine ?? ''}
                      </span>
                      <span className="w-9 shrink-0 select-none text-[var(--text-muted)] tabular-nums text-right pr-3">
                        {line.newLine ?? ''}
                      </span>
                      <span className="w-4 shrink-0 select-none">
                        {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
                      </span>
                      <pre className="whitespace-pre">{line.content}</pre>
                    </div>
                  ))}
                </div>
              )}

              {!collapsed && layout === 'split' && (
                <div className="overflow-x-auto font-mono text-xs leading-6">
                  <div className="min-w-[640px] divide-y divide-[var(--border-hairline)]/40">
                    {splitRows.map((row, i) => {
                      if (row.kind === 'hunk') {
                        return (
                          <div
                            key={i}
                            className="px-3 py-0.5 bg-[var(--surface-panel)] text-[var(--text-muted)]"
                          >
                            {row.left?.content}
                          </div>
                        );
                      }
                      return (
                        <div key={i} className="grid grid-cols-2 divide-x divide-[var(--border-hairline)]">
                          <div
                            className={`flex px-2.5 min-w-0 ${
                              row.left?.type === 'remove'
                                ? 'bg-rose-500/10 text-rose-900 dark:text-rose-200'
                                : row.left
                                ? 'text-[var(--text-secondary)]'
                                : 'bg-[var(--surface-panel)]/45'
                            }`}
                          >
                            <span className="w-8 shrink-0 select-none text-[var(--text-muted)] tabular-nums text-right pr-2.5">
                              {row.left?.oldLine ?? ''}
                            </span>
                            <span className="w-3.5 shrink-0 select-none">
                              {row.left?.type === 'remove' ? '-' : ' '}
                            </span>
                            <pre className="whitespace-pre overflow-x-auto">
                              {row.left?.content ?? ''}
                            </pre>
                          </div>

                          <div
                            className={`flex px-2.5 min-w-0 ${
                              row.right?.type === 'add'
                                ? 'bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                                : row.right
                                ? 'text-[var(--text-secondary)]'
                                : 'bg-[var(--surface-panel)]/45'
                            }`}
                          >
                            <span className="w-8 shrink-0 select-none text-[var(--text-muted)] tabular-nums text-right pr-2.5">
                              {row.right?.newLine ?? ''}
                            </span>
                            <span className="w-3.5 shrink-0 select-none">
                              {row.right?.type === 'add' ? '+' : ' '}
                            </span>
                            <pre className="whitespace-pre overflow-x-auto">
                              {row.right?.content ?? ''}
                            </pre>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
