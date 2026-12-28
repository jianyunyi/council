import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowUpDown,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Container,
  FileText,
  FlaskConical,
  FolderTree,
  Globe,
  Keyboard,
  Loader2,
  MousePointerClick,
  Search,
  Wrench,
} from 'lucide-react';
import { ToolCallTrace } from '../types/council';
import { useI18n } from '../utils/i18n';
import { ScrambleText } from './ScrambleText';

interface ToolMeta {
  Icon: React.FC<{ className?: string }>;
  zh: string;
  en: string;
  badgeClass: string;
}

const TOOL_META_MAP: Record<string, ToolMeta> = {
  workspace_list: {
    Icon: FolderTree,
    zh: '浏览目录',
    en: 'List Files',
    badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300',
  },
  workspace_read: {
    Icon: FileText,
    zh: '读取文件',
    en: 'Read File',
    badgeClass: 'bg-blue-500/12 text-blue-700 dark:text-blue-300',
  },
  workspace_search: {
    Icon: Search,
    zh: '检索代码',
    en: 'Search Code',
    badgeClass: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300',
  },
  web_fetch: {
    Icon: Globe,
    zh: '抓取网页',
    en: 'Web Fetch',
    badgeClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  },
  browser_navigate: {
    Icon: Compass,
    zh: '打开页面',
    en: 'Navigate',
    badgeClass: 'bg-teal-500/14 text-teal-700 dark:text-[#00C29F]',
  },
  browser_snapshot: {
    Icon: Camera,
    zh: '页面快照',
    en: 'Snapshot',
    badgeClass: 'bg-cyan-500/12 text-cyan-700 dark:text-cyan-300',
  },
  browser_click: {
    Icon: MousePointerClick,
    zh: '点击元素',
    en: 'Click',
    badgeClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-300',
  },
  browser_type: {
    Icon: Keyboard,
    zh: '输入文本',
    en: 'Type Input',
    badgeClass: 'bg-orange-500/12 text-orange-700 dark:text-orange-300',
  },
  browser_scroll: {
    Icon: ArrowUpDown,
    zh: '滚动页面',
    en: 'Scroll',
    badgeClass: 'bg-purple-500/12 text-purple-700 dark:text-purple-300',
  },
  sandbox_status: {
    Icon: Container,
    zh: '沙盒状态',
    en: 'Sandbox Status',
    badgeClass: 'bg-violet-500/12 text-violet-700 dark:text-violet-300',
  },
  sandbox_request_tests: {
    Icon: FlaskConical,
    zh: '沙盒测试',
    en: 'Run Tests',
    badgeClass: 'bg-fuchsia-500/12 text-fuchsia-700 dark:text-fuchsia-300',
  },
};

const FALLBACK_META: ToolMeta = {
  Icon: Wrench,
  zh: '调用工具',
  en: 'Tool Call',
  badgeClass: 'bg-[var(--fill-2)] text-[var(--text-secondary)]',
};

export function getToolMeta(name: string): ToolMeta {
  return TOOL_META_MAP[name] ?? FALLBACK_META;
}

export const ToolBadgeIcon: React.FC<{ name: string; className?: string }> = ({
  name,
  className = 'w-3.5 h-3.5',
}) => {
  const { Icon } = getToolMeta(name);
  return <Icon className={className} />;
};

interface ToolCallStripProps {
  toolCalls: ToolCallTrace[];
  live?: boolean;
  compact?: boolean;
  embedded?: boolean;
}

export const ToolCallStrip: React.FC<ToolCallStripProps> = ({
  toolCalls,
  live = false,
  compact = false,
  embedded = false,
}) => {
  const { locale, t } = useI18n();
  const [expanded, setExpanded] = useState(() => live || toolCalls.length <= 3);

  if (!toolCalls.length) return null;

  const runningCount = toolCalls.filter((item) => item.status === 'running').length;
  const errorCount = toolCalls.filter((item) => item.status === 'error').length;
  const showRows = live || expanded;

  const containerClass = embedded
    ? 'pt-2 border-t border-[var(--border-hairline)]'
    : `${compact ? 'mb-2 px-3 py-2' : 'mb-2.5 px-3.5 py-2.5'} rounded-[18px] bg-[var(--surface-card)] dark:bg-white/[0.06] border border-[var(--border-hairline)]`;

  return (
    <div className={containerClass}>
      {!embedded && (
        <button
          type="button"
          onClick={() => !live && setExpanded((v) => !v)}
          aria-expanded={showRows}
          className={`w-full flex items-center justify-between gap-2 text-[12px] ${
            live ? 'cursor-default' : 'cursor-pointer'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 min-w-0 font-medium">
            {!live &&
              (showRows ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              ))}
            <Wrench className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F] shrink-0" />
            <span
              className={
                runningCount > 0
                  ? 'streaming-think-text font-medium truncate'
                  : 'text-[var(--text-secondary)] truncate'
              }
            >
              {runningCount > 0
                ? t(`正在调用工具 (${toolCalls.length})`, `Running tools (${toolCalls.length})`)
                : t(`已调用工具 (${toolCalls.length})`, `Used ${toolCalls.length} tools`)}
            </span>
          </span>
          <span className="flex items-center gap-1 shrink-0">
            {toolCalls.slice(0, 5).map((tc, idx) => {
              const meta = getToolMeta(tc.name);
              return (
                <span
                  key={`${tc.id || tc.name}-${idx}`}
                  title={`${locale === 'en-US' ? meta.en : meta.zh}${tc.summary ? ` · ${tc.summary}` : ''}`}
                  className={`w-4.5 h-4.5 rounded-md inline-flex items-center justify-center ${meta.badgeClass}`}
                >
                  <ToolBadgeIcon name={tc.name} className="w-2.5 h-2.5" />
                </span>
              );
            })}
            {errorCount > 0 && (
              <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-rose-500/12 text-rose-700 dark:text-rose-400">
                {errorCount} err
              </span>
            )}
          </span>
        </button>
      )}

      {showRows && (
        <div className={`${embedded ? '' : 'mt-2 pt-2 border-t border-[var(--border-hairline)]'} space-y-1.5`}>
          {toolCalls.map((tc, idx) => {
            const meta = getToolMeta(tc.name);
            const label = locale === 'en-US' ? meta.en : meta.zh;
            const isRunning = tc.status === 'running';
            const isError = tc.status === 'error';
            const decompilePhrase = tc.summary
              ? `${label} · ${tc.name} · ${tc.summary}`
              : `${label} · ${tc.name}`;

            return (
              <motion.div
                key={`${tc.id || tc.name}-${idx}`}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                className={`flex items-start justify-between gap-2 text-[12px] leading-[18px] ${
                  isError ? 'text-rose-700 dark:text-rose-300' : ''
                }`}
              >
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <span className="mt-0.5 shrink-0">
                    {isRunning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600 dark:text-[#00C29F]" />
                    ) : isError ? (
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00C29F]" />
                    )}
                  </span>

                  <span
                    className={`w-4.5 h-4.5 mt-px rounded-[6px] inline-flex items-center justify-center shrink-0 ${meta.badgeClass}`}
                  >
                    <ToolBadgeIcon name={tc.name} className="w-2.5 h-2.5" />
                  </span>

                  <div className="min-w-0 flex-1">
                    <ScrambleText
                      phrases={[decompilePhrase]}
                      cycle={false}
                      showCaret={isRunning}
                      flickerMs={38}
                      charStepMs={13}
                      jitterMs={95}
                      className="text-[12px] leading-[18px] whitespace-pre-wrap break-words block"
                    />
                    {isError && tc.error && (
                      <div className="mt-0.5 font-mono text-[11px] text-rose-700 dark:text-rose-400 break-words">
                        {tc.error}
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
};
