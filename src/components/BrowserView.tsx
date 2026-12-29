import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  RotateCw,
  Plus,
  X,
  Lock,
  Globe,
  ExternalLink,
  Bookmark,
  BookmarkCheck,
  Monitor,
  Tablet,
  Smartphone,
  MessageSquarePlus,
  Home,
  Terminal,
  ShieldCheck,
  Search,
  Copy,
  Check,
  AlertCircle,
  Bot,
  ChevronDown,
} from 'lucide-react';
import { AgentMember } from '../types/council';
import { ModelBadgeIcon } from './ModelIcons';
import { useI18n } from '../utils/i18n';
import { NativeBrowserPage } from './NativeBrowserPage';

interface BrowserTab {
  id: string;
  title: string;
  url: string;
  history: string[];
  historyIndex: number;
  fixedLabel?: string;
}

export interface AiBrowserStep {
  id: string;
  label?: string;
  action: string;
  detail: string;
  url: string;
  title?: string;
  at: string;
}

interface BrowserBookmark {
  id: string;
  title: string;
  url: string;
  note?: string;
}

interface BrowserViewProps {
  agents: AgentMember[];
  covered?: boolean;
  openUrlRequest?: { url: string; nonce: number } | null;
  aiBrowserActive?: boolean;
  aiBrowserSteps?: AiBrowserStep[];
  browserPaused?: boolean;
  onBrowserControl?: (paused: boolean) => void;
  onSendToChat: (url: string, title: string) => void;
  onOpenSandbox: (agentId: string) => void;
}

type ViewportMode = 'desktop' | 'tablet' | 'mobile';

const BOOKMARKS_KEY = 'ai-council-browser-bookmarks-v2';
const LEGACY_BOOKMARKS_KEY = 'ai-council-browser-bookmarks-v1';

const DEFAULT_BOOKMARKS: BrowserBookmark[] = [
  {
    id: 'bm-home',
    title: '起始页',
    url: 'council://home',
    note: '快捷导航与沙盒预览',
  },
  {
    id: 'bm-bing',
    title: 'Bing 搜索',
    url: 'https://www.bing.com',
    note: '直连网页与技术文档搜索',
  },
  {
    id: 'bm-github-docs',
    title: 'GitHub Docs',
    url: 'https://docs.github.com',
    note: 'GitHub 开发与 API 文档',
  },
  {
    id: 'bm-mdn',
    title: 'MDN Web Docs',
    url: 'https://developer.mozilla.org/zh-CN/',
    note: 'Web 标准与前端开发文档',
  },
  {
    id: 'bm-tauri',
    title: 'Tauri Docs',
    url: 'https://v2.tauri.app',
    note: '桌面端安全架构文档',
  },
];

function normalizeUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, url: 'council://home' };

  if (trimmed.startsWith('council://')) {
    return { ok: true, url: trimmed };
  }

  // Reject unsafe protocols explicitly
  if (/^(javascript|vbscript|data|file):/i.test(trimmed)) {
    return { ok: false, error: '出于安全考虑，内置浏览器不支持此协议。' };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.username || parsed.password) return { ok: false, error: '请移除网址中的用户名或密码。' };
      return { ok: true, url: parsed.toString() };
    } catch {
      return { ok: false, error: '请输入有效的网址，例如 https://docs.github.com' };
    }
  }

  // Treat bare hostnames or localhost as URLs
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/.*)?$/i.test(trimmed)) {
    return { ok: true, url: `http://${trimmed}` };
  }

  if (trimmed.includes('.') && !/\s/.test(trimmed)) {
    if (trimmed.split('/')[0].includes('@')) return { ok: false, error: '请移除网址中的用户名或密码。' };
    try {
      const parsed = new URL(`https://${trimmed}`);
      return { ok: true, url: parsed.toString() };
    } catch {
      return { ok: false, error: '无法解析该地址，请检查格式。' };
    }
  }

  // Fallback to Bing search for plain text queries.
  return {
    ok: true,
    url: `https://www.bing.com/search?q=${encodeURIComponent(trimmed)}`,
  };
}

function deriveTitleFromUrl(url: string, agents: AgentMember[]): string {
  if (url === 'council://home') return '新标签页';
  if (url.startsWith('council://preview/')) {
    const id = url.replace('council://preview/', '');
    const ag = agents.find((a) => a.id === id);
    return ag ? `${ag.name} 沙盒预览` : '沙盒预览';
  }
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export const BrowserView: React.FC<BrowserViewProps> = ({
  agents,
  covered = false,
  openUrlRequest,
  aiBrowserActive = false,
  aiBrowserSteps = [],
  browserPaused = false,
  onBrowserControl,
  onSendToChat,
  onOpenSandbox,
}) => {
  const { t } = useI18n();
  const [tabs, setTabs] = useState<BrowserTab[]>([
    {
      id: 'tab-1',
      title: '新标签页',
      url: 'council://home',
      history: ['council://home'],
      historyIndex: 0,
    },
  ]);
  const [activeTabId, setActiveTabId] = useState('tab-1');
  const [addressDraft, setAddressDraft] = useState('council://home');
  const [addressError, setAddressError] = useState('');
  const [viewport, setViewport] = useState<ViewportMode>('desktop');
  const [reloadByTab, setReloadByTab] = useState<Record<string, number>>({});
  const [loadingByTab, setLoadingByTab] = useState<Record<string, boolean>>({});
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [aiLogOpen, setAiLogOpen] = useState(false);
  const aiControlActive = aiBrowserActive && !browserPaused;
  const aiSteps = aiBrowserSteps;
  const [bookmarks, setBookmarks] = useState<BrowserBookmark[]>(() => {
    try {
      const saved = window.localStorage.getItem(BOOKMARKS_KEY);
      if (saved) return JSON.parse(saved) as BrowserBookmark[];
      const legacy = window.localStorage.getItem(LEGACY_BOOKMARKS_KEY);
      if (legacy) {
        const parsed = (JSON.parse(legacy) as BrowserBookmark[]).filter(
          (b) => b.id !== 'bm-wiki' && b.id !== 'bm-osm'
        );
        const existingUrls = new Set(parsed.map((b) => b.url));
        const merged = [...DEFAULT_BOOKMARKS.filter((b) => !existingUrls.has(b.url))];
        return [...parsed, ...merged];
      }
    } catch {
      // Ignore storage error
    }
    return DEFAULT_BOOKMARKS;
  });

  const inputRef = useRef<HTMLInputElement>(null);
  const pendingHistoryTargetRef = useRef<Record<string, string>>({});
  const lastHandledRequestRef = useRef<number>(0);

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];
  const isInternal = activeTab.url.startsWith('council://');
  const isBookmarked = bookmarks.some((b) => b.url === activeTab.url);
  const iframeLoading = Boolean(loadingByTab[activeTab.id]);

  useEffect(() => {
    setAddressDraft(activeTab.url);
    setAddressError('');
  }, [activeTab.id, activeTab.url]);

  useEffect(() => {
    if (!openUrlRequest || openUrlRequest.nonce === lastHandledRequestRef.current) return;
    lastHandledRequestRef.current = openUrlRequest.nonce;
    const result = normalizeUrl(openUrlRequest.url);
    if (!result.ok) {
      setAddressError(result.error);
      return;
    }
    const targetUrl = result.url;
    const existing = tabs.find((t) => t.url === targetUrl);
    if (existing) {
      setActiveTabId(existing.id);
      return;
    }
    const id = `tab-${Date.now()}`;
    setTabs((prev) => [
      ...prev,
      {
        id,
        title: deriveTitleFromUrl(targetUrl, agents),
        url: targetUrl,
        history: [targetUrl],
        historyIndex: 0,
      },
    ]);
    setActiveTabId(id);
    if (!targetUrl.startsWith('council://')) {
      setLoadingByTab((prev) => ({ ...prev, [id]: true }));
    }
  }, [openUrlRequest, agents, tabs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(bookmarks));
    } catch {
      // Ignore storage error
    }
  }, [bookmarks]);

  const lastSyncedAiStepRef = useRef<string>('');
  useEffect(() => {
    const latest = aiSteps.at(-1);
    if (!latest || latest.id === lastSyncedAiStepRef.current) return;
    lastSyncedAiStepRef.current = latest.id;
    const nextUrl = latest.url || '';
    if (!nextUrl) return;
    const targetLabel = latest.label || 'browser-ai';
    const nextTitle = latest.title || deriveTitleFromUrl(nextUrl, agents);
    setTabs((prev) => {
      const aiTab = prev.find((t) => t.fixedLabel === targetLabel);
      if (aiTab) {
        return prev.map((t) => {
          if (t.id !== aiTab.id) return t;
          const history = t.url === nextUrl ? t.history : [...t.history.slice(0, t.historyIndex + 1), nextUrl];
          return { ...t, url: nextUrl, title: nextTitle, history, historyIndex: history.length - 1 };
        });
      }
      if (targetLabel === 'browser-ai') {
        return [
          ...prev,
          {
            id: 'tab-ai',
            fixedLabel: 'browser-ai',
            title: nextTitle,
            url: nextUrl,
            history: [nextUrl],
            historyIndex: 0,
          },
        ];
      }
      return prev;
    });
    if (targetLabel === 'browser-ai') {
      setActiveTabId('tab-ai');
    }
  }, [aiSteps, agents]);

  const navigateActiveTab = (rawUrl: string) => {
    const result = normalizeUrl(rawUrl);
    if (!result.ok) {
      setAddressError(result.error);
      return;
    }
    setAddressError('');
    const nextUrl = result.url;
    const nextTitle = deriveTitleFromUrl(nextUrl, agents);
    delete pendingHistoryTargetRef.current[activeTab.id];
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTab.id) return tab;
        const sliced = tab.history.slice(0, tab.historyIndex + 1);
        if (sliced[sliced.length - 1] === nextUrl) {
          return { ...tab, url: nextUrl, title: nextTitle };
        }
        const nextHistory = [...sliced, nextUrl];
        return {
          ...tab,
          url: nextUrl,
          title: nextTitle,
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
        };
      })
    );
    setLoadingByTab((prev) => ({ ...prev, [activeTab.id]: !nextUrl.startsWith('council://') }));
  };

  const handleGoBack = () => {
    if (activeTab.historyIndex <= 0) return;
    const nextIdx = activeTab.historyIndex - 1;
    const nextUrl = activeTab.history[nextIdx];
    pendingHistoryTargetRef.current[activeTab.id] = nextUrl;
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTab.id) return tab;
        return {
          ...tab,
          url: nextUrl,
          title: deriveTitleFromUrl(nextUrl, agents),
          historyIndex: nextIdx,
        };
      })
    );
    setLoadingByTab((prev) => ({ ...prev, [activeTab.id]: !nextUrl.startsWith('council://') }));
  };

  const handleGoForward = () => {
    if (activeTab.historyIndex >= activeTab.history.length - 1) return;
    const nextIdx = activeTab.historyIndex + 1;
    const nextUrl = activeTab.history[nextIdx];
    pendingHistoryTargetRef.current[activeTab.id] = nextUrl;
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTab.id) return tab;
        return {
          ...tab,
          url: nextUrl,
          title: deriveTitleFromUrl(nextUrl, agents),
          historyIndex: nextIdx,
        };
      })
    );
    setLoadingByTab((prev) => ({ ...prev, [activeTab.id]: !nextUrl.startsWith('council://') }));
  };

  const handleReload = () => {
    setReloadByTab((prev) => ({ ...prev, [activeTab.id]: (prev[activeTab.id] ?? 0) + 1 }));
    if (!isInternal) setLoadingByTab((prev) => ({ ...prev, [activeTab.id]: true }));
  };

  const handleNewTab = (initialUrl = 'council://home') => {
    const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newTab: BrowserTab = {
      id,
      title: deriveTitleFromUrl(initialUrl, agents),
      url: initialUrl,
      history: [initialUrl],
      historyIndex: 0,
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(id);
    if (!initialUrl.startsWith('council://')) {
      setLoadingByTab((prev) => ({ ...prev, [id]: true }));
    }
  };

  const handleCloseTab = (tabId: string) => {
    delete pendingHistoryTargetRef.current[tabId];
    setLoadingByTab((prev) => {
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
    if (tabs.length === 1) {
      navigateActiveTab('council://home');
      return;
    }
    const idx = tabs.findIndex((t) => t.id === tabId);
    const nextTabs = tabs.filter((t) => t.id !== tabId);
    setTabs(nextTabs);
    if (activeTabId === tabId) {
      const fallback = nextTabs[Math.max(0, idx - 1)] || nextTabs[0];
      setActiveTabId(fallback.id);
    }
  };

  const handleToggleBookmark = () => {
    if (isBookmarked) {
      setBookmarks((prev) => prev.filter((b) => b.url !== activeTab.url));
    } else {
      setBookmarks((prev) => [
        ...prev,
        {
          id: `bm-${Date.now()}`,
          title: activeTab.title,
          url: activeTab.url,
        },
      ]);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(activeTab.url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const previewAgent = activeTab.url.startsWith('council://preview/')
    ? agents.find((a) => a.id === activeTab.url.replace('council://preview/', ''))
    : undefined;

  const viewportWidthClass =
    viewport === 'mobile'
      ? 'w-full max-w-[390px] mx-auto border-x border-[var(--border-hairline)]'
      : viewport === 'tablet'
      ? 'w-full max-w-[768px] mx-auto border-x border-[var(--border-hairline)]'
      : 'w-full';

  return (
    <div className="h-full flex flex-col bg-[var(--surface-canvas)] overflow-hidden">
      {browserPaused && <div role="status" className="flex justify-between items-center gap-2 px-3 py-2 text-xs bg-[var(--surface-panel)]">
        <span>{t('你已接管浏览器，新的 AI 操作已暂停。', 'You have control. New AI actions are paused.')}</span>
        <button type="button" className="font-medium underline" onClick={() => onBrowserControl?.(false)}>{t('恢复 AI 控制', 'Resume AI control')}</button>
      </div>}
      {/* Tab Strip */}
      <div className="shrink-0 h-10 px-2 pt-1.5 bg-[var(--surface-panel)] border-b border-[var(--border-hairline)] flex items-end gap-1 overflow-x-auto no-scrollbar">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab.id;
          return (
            <div
              key={tab.id}
              onClick={() => setActiveTabId(tab.id)}
              role="tab"
              aria-selected={isActive}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveTabId(tab.id);
                }
              }}
              className={`group flex items-center gap-2 h-8 max-w-[200px] min-w-[116px] px-2.5 rounded-t-lg text-xs cursor-pointer transition-colors shrink-0 ${
                isActive
                  ? 'bg-[var(--surface-card)] text-[var(--text-primary)] font-medium border-t border-x border-[var(--border-hairline)] -mb-px'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] border border-transparent'
              }`}
            >
              {tab.url.startsWith('council://') ? (
                <ShieldCheck className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F] shrink-0" />
              ) : (
                <Globe className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              )}
              <span className="truncate flex-1">{tab.title}</span>
              <button
                type="button"
                aria-label={`关闭标签页 ${tab.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleCloseTab(tab.id);
                }}
                className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-panel)] opacity-70 group-hover:opacity-100 cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => handleNewTab('council://home')}
          title="新建标签页"
          aria-label="新建标签页"
          className="h-7 w-7 mb-0.5 rounded-md inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Navigation & Address Bar */}
      <div className="shrink-0 px-3 py-2 bg-[var(--surface-card)] border-b border-[var(--border-hairline)] flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={activeTab.historyIndex <= 0}
            onClick={handleGoBack}
            aria-label="后退"
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={activeTab.historyIndex >= activeTab.history.length - 1}
            onClick={handleGoForward}
            aria-label="前进"
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleReload}
            aria-label="刷新页面"
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <RotateCw className={`w-3.5 h-3.5 ${iframeLoading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => navigateActiveTab('council://home')}
            aria-label="返回起始页"
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigateActiveTab(addressDraft);
          }}
          className="flex-1 min-w-[200px] flex items-center gap-2 h-8 px-2.5 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-hairline)] focus-within:ring-2 focus-within:ring-teal-500/40"
        >
          {isInternal ? (
            <ShieldCheck className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F] shrink-0" />
          ) : activeTab.url.startsWith('https://') ? (
            <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-[#00C29F] shrink-0" />
          ) : (
            <Globe className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={addressDraft}
            onChange={(e) => setAddressDraft(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            placeholder="输入网址（如 https://docs.github.com）或搜索关键词"
            aria-label="浏览器地址栏"
            className="flex-1 min-w-0 bg-transparent text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleToggleBookmark}
            title={isBookmarked ? '取消收藏' : '添加书签'}
            aria-label={isBookmarked ? '取消收藏' : '添加书签'}
            className="text-[var(--text-muted)] hover:text-amber-500 cursor-pointer shrink-0"
          >
            {isBookmarked ? (
              <BookmarkCheck className="w-3.5 h-3.5 text-amber-500" />
            ) : (
              <Bookmark className="w-3.5 h-3.5" />
            )}
          </button>
        </form>

        {/* Viewport & Action Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <div className="hidden sm:inline-flex items-center p-0.5 rounded-md bg-[var(--surface-panel)] border border-[var(--border-hairline)]">
            {(
              [
                { id: 'desktop', icon: Monitor, label: '桌面视图' },
                { id: 'tablet', icon: Tablet, label: '平板视图' },
                { id: 'mobile', icon: Smartphone, label: '手机视图' },
              ] as const
            ).map((vp) => {
              const Icon = vp.icon;
              return (
                <button
                  key={vp.id}
                  type="button"
                  onClick={() => setViewport(vp.id)}
                  title={vp.label}
                  aria-label={vp.label}
                  className={`p-1 rounded cursor-pointer ${
                    viewport === vp.id
                      ? 'bg-[var(--surface-card)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleCopyUrl}
            title="复制链接"
            aria-label="复制链接"
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            {copiedUrl ? (
              <Check className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSendToChat(activeTab.url, activeTab.title)}
            title="引用当前页面到议事厅"
            className="press-scale inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs font-medium bg-[var(--surface-panel)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer whitespace-nowrap"
          >
            <MessageSquarePlus className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
            <span className="hidden sm:inline">引用到对话</span>
          </button>

          {!isInternal && (
            <button
              type="button"
              onClick={() => handleNewTab(activeTab.url)}
              title="在新标签页打开"
              aria-label="在新标签页打开"
              className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Bookmarks Bar */}
      <div className="shrink-0 px-3 py-1.5 bg-[var(--surface-panel)] border-b border-[var(--border-hairline)] flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {bookmarks.map((bm) => {
          const isCurrent = activeTab.url === bm.url;
          return (
            <button
              key={bm.id}
              type="button"
              onClick={() => navigateActiveTab(bm.url)}
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                isCurrent
                  ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] border border-transparent'
              }`}
            >
              {bm.url.startsWith('council://') ? (
                <ShieldCheck className="w-3 h-3 text-teal-600 dark:text-[#00C29F]" />
              ) : (
                <Globe className="w-3 h-3 text-[var(--text-muted)]" />
              )}
              <span>{bm.title}</span>
            </button>
          );
        })}
      </div>

      {addressError && (
        <div className="shrink-0 px-4 py-2 bg-rose-500/10 border-b border-rose-500/20 flex items-center gap-2 text-xs text-rose-600 dark:text-rose-400">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{addressError}</span>
        </div>
      )}

      {/* Viewport Content Area */}
      <div className="flex-1 min-h-0 overflow-hidden bg-[var(--surface-canvas)] flex flex-col">
        {activeTab.url === 'council://home' ? (
          <div className={`flex-1 min-h-0 overflow-y-auto p-6 sm:p-10 ${viewportWidthClass}`}>
            <div className="max-w-3xl mx-auto space-y-8">
              <div className="space-y-2">
                <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight text-[var(--text-primary)]">
                  {t('内置浏览器', 'Built-in Browser')}
                </h1>
                <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                  {t(
                    '在工作区内直接查阅参考文档、调试沙盒预览，并将页面链接一键引用到 AI 议事厅。',
                    'Browse reference docs, inspect sandbox previews, and cite links into AI Council.'
                  )}
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  navigateActiveTab(addressDraft === 'council://home' ? '' : addressDraft);
                }}
                className="flex items-center gap-2 h-11 px-3.5 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] focus-within:ring-2 focus-within:ring-teal-500/40"
              >
                <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                <input
                  type="text"
                  value={addressDraft === 'council://home' ? '' : addressDraft}
                  onChange={(e) => setAddressDraft(e.target.value)}
                  placeholder={t(
                    '输入 URL（如 https://docs.github.com）或搜索技术词条...',
                    'Enter URL (e.g. https://docs.github.com) or search docs...'
                  )}
                  className="flex-1 min-w-0 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
                <button
                  type="submit"
                  className="press-scale px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E] cursor-pointer shrink-0"
                >
                  {t('访问', 'Go')}
                </button>
              </form>

              {/* Quick Bookmarks Grid */}
              <section className="space-y-3">
                <h2 className="text-xs font-semibold text-[var(--text-muted)]">
                  {t('常用书签', 'Bookmarks')}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {bookmarks
                    .filter((b) => b.url !== 'council://home')
                    .map((bm) => (
                      <button
                        key={bm.id}
                        type="button"
                        onClick={() => navigateActiveTab(bm.url)}
                        className="group press-scale text-left p-3.5 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] hover:border-teal-600/50 dark:hover:border-[#00C29F]/50 cursor-pointer space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Globe className="w-4 h-4 text-teal-600 dark:text-[#00C29F] shrink-0" />
                            <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                              {bm.title}
                            </span>
                          </div>
                          <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                          {bm.url}
                        </div>
                        {bm.note && (
                          <div className="text-xs text-[var(--text-secondary)] truncate">
                            {bm.note}
                          </div>
                        )}
                      </button>
                    ))}
                </div>
              </section>

              {/* Agent Sandbox Local Previews */}
              <section className="space-y-3">
                <h2 className="text-xs font-semibold text-[var(--text-muted)]">
                  {t('AI 沙盒预览端点', 'AI Sandbox Preview Endpoints')}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {agents.map((ag) => (
                    <button
                      key={ag.id}
                      type="button"
                      onClick={() => navigateActiveTab(`council://preview/${ag.id}`)}
                      className="group press-scale text-left p-3.5 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] hover:border-teal-600/50 dark:hover:border-[#00C29F]/50 cursor-pointer flex items-center gap-3"
                    >
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${ag.avatarBgClass} ${ag.avatarTextClass}`}
                      >
                        <ModelBadgeIcon modelKey={ag.model} className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {ag.name} · {ag.sandbox.previewTitle}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)] truncate mt-0.5">
                          {ag.sandbox.previewEndpoint}
                        </div>
                      </div>
                    </button>
                  ))}
                  {agents.length === 0 && (
                    <div className="text-xs text-[var(--text-muted)] col-span-full">
                      {t('创建或打开工作区后，可在此直接预览各 AI 沙盒分支端点。', 'Create or open a workspace to inspect AI sandbox preview endpoints here.')}
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        ) : previewAgent ? (
          <div className={`flex-1 min-h-0 overflow-y-auto p-6 ${viewportWidthClass}`}>
            <div className="max-w-3xl mx-auto rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-hairline)] bg-[var(--surface-panel)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${previewAgent.avatarBgClass} ${previewAgent.avatarTextClass}`}
                  >
                    <ModelBadgeIcon modelKey={previewAgent.model} className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {previewAgent.sandbox.previewTitle}
                    </div>
                    <div className="text-xs font-mono text-[var(--text-muted)] truncate">
                      {previewAgent.sandbox.previewEndpoint} · {previewAgent.sandbox.previewStatus}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenSandbox(previewAgent.id)}
                  className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-zinc-900 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E] cursor-pointer shrink-0"
                >
                  <Terminal className="w-3.5 h-3.5" />
                  <span>打开完整沙盒</span>
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="text-xs text-[var(--text-secondary)]">
                  运行时：<span className="font-mono text-[var(--text-primary)]">{previewAgent.sandbox.runtimeLabel}</span> · 分支：<span className="font-mono text-[var(--text-primary)]">{previewAgent.sandbox.branch}</span>
                </div>

                {previewAgent.sandbox.files.slice(0, 2).map((file) => (
                  <div
                    key={file.path}
                    className="rounded-lg border border-[var(--border-hairline)] overflow-hidden"
                  >
                    <div className="px-3 py-1.5 bg-[var(--surface-panel)] border-b border-[var(--border-hairline)] text-[11px] font-mono text-[var(--text-secondary)]">
                      {file.path}
                    </div>
                    <pre className="p-3 text-xs font-mono leading-relaxed text-[var(--text-primary)] bg-[var(--surface-canvas)] overflow-x-auto max-h-64">
                      {file.content}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {/* Keep external NativeBrowserPage tabs alive across tab & view switches */}
        {tabs
          .filter((tab) => !tab.url.startsWith('council://'))
          .map((tab) => {
            const isTabActive = tab.id === activeTab.id;
            return (
              <div
                key={tab.id}
                className={isTabActive ? 'flex-1 min-h-0 flex flex-col' : 'hidden'}
              >
                <div className="shrink-0 px-3 py-1.5 bg-[var(--surface-panel)] border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span>独立网页视图 · 网页无法读取 Council 工作区</span>
                    {(aiControlActive || tab.fixedLabel === 'browser-ai') && aiSteps.length > 0 && (
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-teal-500/12 text-teal-700 dark:text-[#00C29F] font-medium">
                        <span className={`w-1.5 h-1.5 rounded-full bg-teal-500 dark:bg-[#00C29F] ${aiControlActive ? 'animate-pulse' : ''}`} />
                        <Bot className="w-3 h-3" />
                        <span className="truncate max-w-[260px]">
                          {aiControlActive ? 'AI 接管视图' : 'AI 操作记录'} · {aiSteps.at(-1)?.detail}
                        </span>
                      </span>
                    )}
                  </div>
                  {aiSteps.length > 0 && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setAiLogOpen((v) => !v)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <span>操作轨迹 ({aiSteps.length})</span>
                        <ChevronDown className={`w-3 h-3 transition-transform ${aiLogOpen ? 'rotate-180' : ''}`} />
                      </button>
                      {aiControlActive && (
                        <button
                          type="button"
                          onClick={() => onBrowserControl?.(true)}
                          className="px-2 py-0.5 rounded bg-zinc-900 text-white dark:bg-[#00C29F] dark:text-[#0B0C0E] font-medium cursor-pointer"
                        >
                          接管控制
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {aiLogOpen && aiSteps.length > 0 && (
                  <div className="shrink-0 max-h-28 overflow-y-auto px-3 py-2 bg-[var(--surface-card)] border-b border-[var(--border-hairline)] space-y-1 text-[11px]">
                    {[...aiSteps].reverse().map((step) => (
                      <div key={step.id} className="flex items-center justify-between gap-2 text-[var(--text-secondary)]">
                        <span className="truncate">
                          <strong className="font-mono text-teal-700 dark:text-[#00C29F]">{step.action}</strong> · {step.detail}
                        </span>
                        <span className="font-mono tabular-nums text-[10px] text-[var(--text-muted)] shrink-0">{step.at}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex-1 min-h-0 mx-2 mb-2">
                  <div className={`h-full bg-white dark:bg-zinc-950 ${viewportWidthClass}`}>
                    <NativeBrowserPage
                      url={tab.url}
                      reload={reloadByTab[tab.id] ?? 0}
                      active={isTabActive}
                      fixedLabel={tab.fixedLabel}
                      covered={covered || !isTabActive}
                      onPage={({ kind, url, title }) => {
                        if (kind === 'started') {
                          setLoadingByTab((prev) => ({ ...prev, [tab.id]: true }));
                        }
                        if (kind === 'popup' && url) handleNewTab(url);
                        if (kind === 'title' && title) {
                          setTabs((prev) => prev.map((t) => (t.id === tab.id ? { ...t, title } : t)));
                        }
                        if (kind === 'finished') {
                          setLoadingByTab((prev) => ({ ...prev, [tab.id]: false }));
                          if (!url) return;
                          const isHistoryNav = Boolean(pendingHistoryTargetRef.current[tab.id]);
                          delete pendingHistoryTargetRef.current[tab.id];
                          setTabs((prev) =>
                            prev.map((t) => {
                              if (t.id !== tab.id) return t;
                              if (isHistoryNav) {
                                const nextHistory = [...t.history];
                                nextHistory[t.historyIndex] = url;
                                return { ...t, url, history: nextHistory };
                              }
                              if (t.url === url) return t;
                              const history = [...t.history.slice(0, t.historyIndex + 1), url];
                              return { ...t, url, history, historyIndex: history.length - 1 };
                            })
                          );
                        }
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
};
