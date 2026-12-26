import React from 'react';
import { Search } from 'lucide-react';
import { ThemeMode, WorkspaceView } from '../types/council';
import { CouncilBrandIcon } from './ModelIcons';
import { BouncingDotTabs } from './BouncingDotTabs';
import { useI18n } from '../utils/i18n';

interface TopBarProps {
  activeView: WorkspaceView;
  theme?: ThemeMode;
  onSelectView: (view: WorkspaceView) => void;
  onOpenSummonModal: () => void;
  onOpenCommandPalette?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  theme = 'dark',
  onSelectView,
  onOpenSummonModal,
  onOpenCommandPalette,
}) => {
  const isDark = theme === 'dark';
  const { t } = useI18n();

  const navItems: { id: WorkspaceView; label: string }[] = [
    { id: 'deliberation', label: t('议事工作台', 'Deliberation') },
    { id: 'review', label: t('PR 评审', 'PR Review') },
    { id: 'sandbox', label: t('AI 沙盒', 'AI Sandbox') },
    { id: 'worktrees', label: t('执行甘特图', 'Agent Gantt') },
    { id: 'browser', label: t('内置浏览器', 'Browser') },
  ];

  return (
    <div className="shrink-0 px-1.5 pt-1.5 bg-[var(--surface-canvas)] relative z-30">
      <header className="h-[58px] rounded-[22px] bg-[var(--sidebar-surface)] border border-[var(--border-hairline)] px-3 sm:px-4 flex items-center justify-between gap-3 sm:gap-5">
        {/* Zone 1: Crisp geometric triad mark + AI Council wordmark */}
        <button
          type="button"
          onClick={() => onSelectView('deliberation')}
          className="group inline-flex items-center gap-2 font-display text-base sm:text-lg font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded-sm press-scale"
        >
          <CouncilBrandIcon className="w-5 h-5 text-zinc-900 dark:text-white shrink-0" />
          <span>AI Council</span>
        </button>

        {/* Zone 2: Soft fill-1 track containing Originkit Bouncing Dot Tabs */}
        <nav
          aria-label="Primary workspace navigation"
          className="hidden md:flex items-center h-[42px] px-4 rounded-[14px] bg-[var(--fill-1)] overflow-visible"
        >
          <BouncingDotTabs
            items={navItems}
            activeId={activeView}
            onChange={(id) => onSelectView(id as WorkspaceView)}
            dotColor={isDark ? '#00C29F' : '#0D9488'}
            activeColor={isDark ? '#F5F7FA' : '#18181B'}
            inactiveColor={isDark ? '#8B949E' : '#52525B'}
            dotSize={7}
            wordGap={22}
            dotGap={6}
            dotLead={2}
            arc={12}
            speed={80}
          />
        </nav>

        {/* Zone 3: Quick Jump ⌘K + Primary Summon CTA */}
        <div className="flex items-center gap-2 shrink-0">
          {onOpenCommandPalette && (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              title={t('打开命令面板 (⌘K / Ctrl+K)', 'Open Command Palette (⌘K / Ctrl+K)')}
              aria-label="Open command palette"
              className="press-scale inline-flex items-center gap-2 h-[38px] px-2.5 sm:px-3 rounded-[13px] bg-[var(--fill-1)] hover:bg-[var(--fill-2)] border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span className="hidden lg:inline">{t('快速跳转', 'Quick Jump')}</span>
              <kbd className="px-1.5 py-0.5 rounded-[7px] text-[10px] font-mono text-[var(--text-muted)] bg-[var(--surface-card)] border border-[var(--border-hairline)]">
                ⌘K
              </kbd>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSummonModal}
            className="press-scale h-[38px] px-3.5 sm:px-4 text-xs sm:text-[13px] font-medium rounded-[13px] bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-[#00C29F] dark:text-[#0B0C0E] dark:hover:bg-[#00d4ae] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
          >
            {t('召集议事', 'Summon Council')}
          </button>
        </div>
      </header>
    </div>
  );
};
