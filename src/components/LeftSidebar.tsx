import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Terminal,
  Plus,
  AtSign,
  Search,
  ChevronDown,
  ChevronRight,
  FolderKanban,
  SquarePen,
  MessageCircle,
} from 'lucide-react';
import {
  AgentMember,
  ChannelItem,
  ThemeMode,
  UserWorkspace,
  WorkspacePermission,
  WorkspaceView,
} from '../types/council';
import { SettingsCategory, UserAccount } from '../types/settings';
import { CouncilBrandIcon, ModelBadgeIcon } from './ModelIcons';
import { AccountDock } from './AccountDock';
import { EyeTracker } from './EyeTracker';
import { isAppReducedMotion } from '../utils/motion';
import { useI18n } from '../utils/i18n';

interface LeftSidebarProps {
  sessions?: Array<{
    id: string;
    topic: string;
    updatedAt?: string;
  }>;
  activeSessionId?: string;
  onSelectSession?: (sessionId: string, workspaceId?: string) => void;
  onCreateSession?: () => void;
  userWorkspaces: UserWorkspace[];
  activeWorkspaceId: string;
  onSelectWorkspace: (workspaceId: string) => void;
  onOpenCreateUserWorkspace: () => void;
  onImportWorkspace?: () => void;
  channels: ChannelItem[];
  activeChannelId: string;
  onSelectChannel: (channelId: string) => void;
  agents: AgentMember[];
  activeAgentId: string;
  onMentionAgent: (handle: string) => void;
  onOpenDirectChat: (agentId: string) => void;
  onOpenSandbox: (agentId: string) => void;
  onOpenCreateWorkspace: (agentId: string) => void;
  onInspectAgent: (agentId: string) => void;
  onChangePermission: (agentId: string, permission: WorkspacePermission) => void;
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  onOpenMagpieModal: () => void;
  onOpenCommandPalette?: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  account: UserAccount | null;
  connectedProviderCount: number;
  totalProviderCount: number;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenSettings: (category?: SettingsCategory) => void;
  onSignOut: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  collapsible?: boolean;
  expandedWidth?: number;
  isResizing?: boolean;
  density?: 'compact' | 'comfortable';
  layoutIdPrefix?: string;
}

interface CascadeLabelProps {
  collapsed: boolean;
  index: number;
  reduced: boolean;
  className?: string;
  children: React.ReactNode;
}

const CascadeLabel: React.FC<CascadeLabelProps> = ({
  collapsed,
  index,
  reduced,
  className = '',
  children,
}) => (
  <motion.span
    aria-hidden={collapsed}
    initial={false}
    animate={
      collapsed
        ? { opacity: 0, x: -6 }
        : { opacity: 1, x: 0 }
    }
    transition={
      reduced
        ? { duration: 0.01 }
        : {
            duration: collapsed ? 0.12 : 0.24,
            delay: collapsed ? 0 : Math.min(index * 0.018, 0.12),
            ease: [0.22, 1, 0.36, 1],
          }
    }
    className={`whitespace-nowrap overflow-hidden ${className}`}
  >
    {children}
  </motion.span>
);

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  sessions = [],
  activeSessionId = '',
  onSelectSession,
  onCreateSession,
  userWorkspaces,
  activeWorkspaceId,
  onSelectWorkspace,
  onOpenCreateUserWorkspace,
  onImportWorkspace,
  channels,
  activeChannelId,
  onSelectChannel,
  agents,
  activeAgentId,
  onMentionAgent,
  onOpenDirectChat,
  onOpenSandbox,
  onOpenCreateWorkspace,
  onInspectAgent,
  onChangePermission: _onChangePermission,
  activeView,
  onSelectView,
  onOpenMagpieModal,
  onOpenCommandPalette,
  theme,
  onToggleTheme,
  account,
  connectedProviderCount,
  totalProviderCount,
  onOpenAuth,
  onOpenSettings,
  onSignOut,
  collapsed = false,
  onToggleCollapse,
  collapsible = true,
  expandedWidth = 272,
  isResizing = false,
  density = 'comfortable',
  layoutIdPrefix = 'desktop-side',
}) => {
  const { t } = useI18n();
  const [eyeStyleIdx, setEyeStyleIdx] = useState(0);
  const [expandedWorkspaces, setExpandedWorkspaces] = useState(() => new Set([activeWorkspaceId]));
  const [agentsExpanded, setAgentsExpanded] = useState(true);
  const [threadsExpanded, setThreadsExpanded] = useState(true);

  const cycleEyeStyle = () => setEyeStyleIdx((prev) => (prev + 1) % 3);
  const isCompact = density === 'compact';
  const prefersReduced = useReducedMotion();
  const reduced = Boolean(prefersReduced || isAppReducedMotion());
  const isCollapsed = collapsible ? collapsed : false;

  const enabledAgents = agents.filter((a) => a.enabledInWorkspace);
  const groupChannels = channels.filter((ch) => !ch.isDirect && !ch.isUserWorkspace);
  const activeWorkspace =
    userWorkspaces.find((w) => w.id === activeWorkspaceId) || userWorkspaces[0];

  const activeDmAgent =
    activeView === 'deliberation' && activeChannelId.startsWith('dm-')
      ? enabledAgents.find((a) => `dm-${a.id}` === activeChannelId)
      : undefined;
  const activeSandboxAgent =
    activeView === 'sandbox'
      ? enabledAgents.find((a) => a.id === activeAgentId) || enabledAgents[0]
      : undefined;
  const heroAgent = activeSandboxAgent || activeDmAgent;

  const isSandboxMode = activeView === 'sandbox';

  useEffect(() => {
    setExpandedWorkspaces((open) => open.has(activeWorkspaceId) ? open : new Set([...open, activeWorkspaceId]));
  }, [activeWorkspaceId]);

  const toggleWorkspace = (id: string) => setExpandedWorkspaces((open) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const widthSpring =
    reduced || isResizing
      ? { duration: 0.01 }
      : { type: 'spring' as const, stiffness: 260, damping: 24 };
  const toggleSpring = reduced
    ? { duration: 0.01 }
    : { type: 'spring' as const, stiffness: 300, damping: 22 };
  const hlSpring = reduced
    ? { duration: 0.01 }
    : { type: 'spring' as const, stiffness: 420, damping: 32 };

  return (
    <motion.aside
      aria-label="Workspace navigation, AI roles, and channels"
      initial={false}
      animate={
        collapsible
          ? { width: isCollapsed ? 64 : expandedWidth }
          : { width: '100%' }
      }
      transition={widthSpring}
      className={`relative flex flex-col h-full bg-[var(--sidebar-surface)] border border-[var(--border-hairline)] p-[10px] select-none ${
        collapsible ? 'rounded-[24px]' : 'rounded-none border-y-0 border-l-0'
      }`}
    >
      {/* Top Bar: Eye Tracker + Minimal Utility Controls (Search / New WS / Collapse) */}
      <div
        className={`relative shrink-0 mb-1 overflow-hidden ${
          isCollapsed
            ? 'flex flex-col items-center gap-1.5 w-full'
            : 'flex items-center justify-between gap-1.5 h-[40px] px-[2px]'
        }`}
      >
        {isCollapsed ? (
          <>
            {collapsible && onToggleCollapse && (
              <motion.button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Expand sidebar"
                aria-expanded={false}
                title={t('展开侧边栏', 'Expand sidebar')}
                initial={false}
                className="press-scale w-[40px] h-[34px] rounded-[12px] bg-[var(--fill-2)] hover:bg-[var(--fill-3)] text-[var(--text-primary)] grid place-items-center cursor-pointer shrink-0"
              >
                <motion.svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  initial={false}
                  animate={{ rotate: 180 }}
                  transition={toggleSpring}
                  className="w-[18px] h-[18px] fill-none stroke-current"
                  strokeWidth={1.9}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M14.5 6.5 9 12l5.5 5.5" />
                </motion.svg>
              </motion.button>
            )}
            <EyeTracker
              collapsed={true}
              activeCount={enabledAgents.length}
              styleIdx={eyeStyleIdx}
              onCycleStyle={cycleEyeStyle}
            />
          </>
        ) : (
          <>
            <EyeTracker
              collapsed={false}
              activeCount={enabledAgents.length}
              styleIdx={eyeStyleIdx}
              onCycleStyle={cycleEyeStyle}
            />
            <div className="flex items-center gap-0.5 shrink-0">
              {onOpenCommandPalette && (
                <button
                  type="button"
                  onClick={onOpenCommandPalette}
                  title={t('快速搜索 (⌘K)', 'Quick Jump (⌘K)')}
                  aria-label={t('快速搜索', 'Quick Jump')}
                  className="press-scale w-7 h-7 rounded-[9px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)] grid place-items-center cursor-pointer transition-colors"
                >
                  <Search className="w-[15px] h-[15px]" />
                </button>
              )}
              <button
                type="button"
                onClick={onOpenCreateUserWorkspace}
                title={t('新建工作区', 'New workspace')}
                aria-label={t('新建工作区', 'Create user workspace')}
                className="press-scale w-7 h-7 rounded-[9px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)] grid place-items-center cursor-pointer transition-colors"
              >
                <SquarePen className="w-[15px] h-[15px]" />
              </button>
              {collapsible && onToggleCollapse && (
                <motion.button
                  type="button"
                  onClick={onToggleCollapse}
                  aria-label="Collapse sidebar"
                  aria-expanded={true}
                  title={t('收起侧边栏', 'Collapse sidebar')}
                  initial={false}
                  className="press-scale w-7 h-7 rounded-[9px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)] grid place-items-center cursor-pointer shrink-0 transition-colors"
                >
                  <motion.svg
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    initial={false}
                    animate={{ rotate: 0 }}
                    transition={toggleSpring}
                    className="w-[16px] h-[16px] fill-none stroke-current"
                    strokeWidth={1.9}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M14.5 6.5 9 12l5.5 5.5" />
                  </motion.svg>
                </motion.button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Scrollable Body */}
      <div
        className={`flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden no-scrollbar ${
          isCollapsed ? 'space-y-3 py-0.5' : isCompact ? 'space-y-2.5 py-0.5' : 'space-y-3 py-1'
        }`}
      >
        {isCollapsed ? (
          /* Collapsed Icon Rail */
          <>
            <div className="flex flex-col items-center gap-1 pb-2 border-b border-[var(--border-hairline)]">
              {userWorkspaces.map((ws) => {
                const isSelected =
                  ws.id === activeWorkspaceId &&
                  activeView === 'deliberation' &&
                  activeChannelId === ws.primaryChannelId;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => onSelectWorkspace(ws.id)}
                    title={`${ws.name} (${ws.rootPath})`}
                    aria-label={ws.name}
                    className={`relative w-[40px] h-[40px] rounded-[13px] flex items-center justify-center cursor-pointer transition-colors border ${
                      isSelected
                        ? 'bg-[var(--fill-2)] border-teal-600/60 dark:border-[#00C29F]/60 text-[var(--text-primary)]'
                        : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--fill-2)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <FolderKanban className="w-4 h-4" style={{ color: ws.accentHex }} />
                  </button>
                );
              })}
              <button
                type="button"
                onClick={onOpenCreateUserWorkspace}
                title={t('新建工作区', 'New workspace')}
                aria-label={t('新建工作区', 'Create user workspace')}
                className="w-[40px] h-[34px] rounded-[12px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)] cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {userWorkspaces.some((ws) => ws.id === activeWorkspaceId) && (
              <div className="flex flex-col items-center gap-1">
                {sessions.map((session) => (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => onSelectSession?.(session.id)}
                    title={session.topic}
                    aria-label={session.topic}
                    aria-current={session.id === activeSessionId ? 'page' : undefined}
                    className={`w-[40px] h-[40px] rounded-[13px] flex items-center justify-center cursor-pointer transition-colors border ${
                      session.id === activeSessionId
                        ? 'bg-[var(--fill-2)] border-teal-600/60 dark:border-[#00C29F]/60 text-teal-700 dark:text-[#00C29F]'
                        : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--fill-2)]'
                    }`}
                  >
                    <MessageCircle className="w-4 h-4" />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onCreateSession}
                  title={t('新建议事会话', 'Create deliberation session')}
                  aria-label={t('新建议事会话', 'Create deliberation session')}
                  className="w-[40px] h-[34px] rounded-[12px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)] cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex flex-col items-center gap-1 pt-0.5">
              {enabledAgents.map((agent) => {
                const isSelectedSandbox =
                  activeView === 'sandbox' && activeAgentId === agent.id;
                const isActiveDm =
                  activeView === 'deliberation' && activeChannelId === `dm-${agent.id}`;
                const active = isSelectedSandbox || isActiveDm;
                return (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => onOpenDirectChat(agent.id)}
                    title={t(`${agent.name} (${agent.handle}) · 点击进入私聊`, `${agent.name} (${agent.handle}) · Open DM`)}
                    aria-label={t(`${agent.name} 私聊`, `${agent.name} direct chat`)}
                    className={`relative w-[40px] h-[40px] rounded-[13px] flex items-center justify-center cursor-pointer transition-colors border ${
                      active
                        ? 'bg-[var(--fill-2)] border-teal-600/60 dark:border-[#00C29F]/60'
                        : 'border-transparent hover:bg-[var(--fill-2)]'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-[9px] flex items-center justify-center ${agent.avatarBgClass} ${agent.avatarTextClass}`}
                    >
                      <ModelBadgeIcon modelKey={agent.model} className="w-4 h-4" />
                    </span>
                    <span
                      aria-hidden="true"
                      className={`absolute bottom-1 right-1 w-1.5 h-1.5 rounded-full ${
                        agent.status === 'waiting-approval'
                          ? 'bg-amber-500'
                          : agent.status === 'deliberating'
                          ? 'bg-[#00C29F]'
                          : 'bg-zinc-400/70'
                      }`}
                    />
                  </button>
                );
              })}

              <button
                type="button"
                onClick={onOpenMagpieModal}
                title={t('配置模型成员', 'Configure model members')}
                aria-label={t('配置模型成员', 'Configure model members')}
                className="w-[40px] h-[36px] rounded-[13px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)] cursor-pointer transition-colors"
              >
                <Plus className="w-[18px] h-[18px]" />
              </button>
            </div>

            {groupChannels.length > 0 && <div className="pt-1 border-t border-[var(--border-hairline)] flex flex-col items-center gap-[2px]">
              {groupChannels.map((ch) => {
                const isSelected =
                  ch.id === activeChannelId && activeView === 'deliberation';
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      onSelectChannel(ch.id);
                      onSelectView('deliberation');
                    }}
                    title={`#${ch.name}`}
                    aria-label={`#${ch.name}`}
                    className={`relative w-[40px] h-[40px] rounded-[13px] flex items-center justify-center cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[var(--fill-2)] text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-1)]'
                    }`}
                  >
                    <span className="font-mono text-[14px]">#</span>
                    {ch.unreadCount ? (
                      <span
                        aria-hidden="true"
                        className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-[#00C29F]"
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>}
          </>
        ) : (
          /* Expanded Alma-Inspired Minimal Workspace Rail */
          <>
            <section aria-label={t('我的工作区', 'My workspaces')} className="px-1 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-x-2 px-1 text-[11px] text-[var(--text-muted)]">
                <span className="font-semibold">{t('我的工作区', 'Workspaces')}</span>
                <div className="flex gap-2">
                  {onImportWorkspace && <button type="button" title={t('导入 Git 仓库', 'Import Git repository')} aria-label={t('导入 Git 仓库', 'Import Git repository')}
                    onClick={onImportWorkspace} className="hover:underline cursor-pointer">{t('导入', 'Import')}</button>}
                  <button type="button" onClick={onOpenCreateUserWorkspace} className="text-teal-700 dark:text-[#00C29F] hover:underline cursor-pointer">
                    + {t('新增', 'New')}
                  </button>
                </div>
              </div>
              {userWorkspaces.map((ws) => {
                const isCurrent = ws.id === activeWorkspaceId;
                const expanded = expandedWorkspaces.has(ws.id);
                const threads = ws.sessions ?? (isCurrent ? sessions : []);
                return (
                  <div key={ws.id} className="min-w-0">
                    <div className="flex items-center gap-0.5">
                      <button type="button" onClick={() => toggleWorkspace(ws.id)} aria-expanded={expanded}
                        aria-label={expanded ? t('收起对话', 'Collapse conversations') + ' · ' + ws.name : t('展开对话', 'Expand conversations') + ' · ' + ws.name}
                        className="grid place-items-center w-6 h-7 shrink-0 rounded-md hover:bg-[var(--fill-1)] cursor-pointer">
                        <ChevronDown className={expanded ? 'w-3.5 h-3.5' : 'w-3.5 h-3.5 -rotate-90'} />
                      </button>
                      <button type="button" title={ws.rootPath} onClick={() => onSelectWorkspace(ws.id)}
                        className={'min-w-0 flex-1 flex items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-xs cursor-pointer hover:bg-[var(--fill-1)] ' + (isCurrent ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]')}>
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: ws.accentHex }} />
                        <span className="truncate">{ws.name}</span>
                      </button>
                      {isCurrent && onCreateSession && <button type="button" onClick={() => {
                        setExpandedWorkspaces((open) => new Set([...open, ws.id]));
                        onCreateSession();
                      }} title={t('新建议事会话', 'Create deliberation session')} aria-label={t('新建议事会话', 'Create deliberation session')}
                        className="grid place-items-center w-6 h-7 shrink-0 rounded-md text-teal-700 dark:text-[#00C29F] hover:bg-[var(--fill-1)] cursor-pointer">
                        <Plus className="w-3.5 h-3.5" />
                      </button>}
                    </div>
                    {expanded && <div className="ml-3.5 mb-1 pl-2 border-l border-[var(--border-hairline)] space-y-0.5">
                      {threads.length === 0 && <p className="px-2 py-1 text-[11px] text-[var(--text-muted)]">{t('暂无共享对话', 'No shared conversations')}</p>}
                      {threads.map((session) => {
                        const selected = isCurrent && session.id === activeSessionId;
                        return (
                          <button key={session.id} type="button" title={session.topic} onClick={() => onSelectSession?.(session.id, ws.id)}
                            aria-current={selected ? 'page' : undefined}
                            className={'w-full flex items-center gap-2 px-2 py-1.5 rounded-[10px] text-left cursor-pointer transition-colors ' + (selected ? 'bg-[var(--fill-2)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:bg-[var(--fill-1)]')}>
                            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[11.5px] font-medium">{session.topic}</span>
                              {session.updatedAt && <span className="block truncate mt-0.5 text-[10px] text-[var(--text-muted)]">{session.updatedAt}</span>}
                            </span>
                          </button>
                        );
                      })}
                    </div>}
                  </div>
                );
              })}
            </section>

            {/* 2. Alma-Style Segmented Mode Switcher + Centered Hero Avatar Medallion */}
            <div className="px-1 space-y-2.5">
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-[12px] bg-[var(--fill-1)]">
                <button
                  type="button"
                  onClick={() => {
                    if (activeWorkspace) {
                      onSelectWorkspace(activeWorkspace.id);
                    } else {
                      onSelectView('deliberation');
                    }
                  }}
                  className={`relative flex items-center justify-center gap-1.5 h-[30px] rounded-[10px] text-[12px] font-medium cursor-pointer transition-colors ${
                    !isSandboxMode
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {!isSandboxMode && (
                    <motion.span
                      layoutId={`${layoutIdPrefix}-mode-pill`}
                      transition={hlSpring}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[10px] bg-white dark:bg-[#2A2A2E] shadow-xs pointer-events-none"
                    />
                  )}
                  <span className="relative z-[1] inline-flex items-center gap-1.5 truncate">
                    <CouncilBrandIcon className="w-3.5 h-3.5 shrink-0" animated={false} />
                    <span className="truncate">{t('协同', 'Council')}</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenSandbox((heroAgent || enabledAgents[0])?.id || activeAgentId)}
                  className={`relative flex items-center justify-center gap-1.5 h-[30px] rounded-[10px] text-[12px] font-medium cursor-pointer transition-colors ${
                    isSandboxMode
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {isSandboxMode && (
                    <motion.span
                      layoutId={`${layoutIdPrefix}-mode-pill`}
                      transition={hlSpring}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[10px] bg-white dark:bg-[#2A2A2E] shadow-xs pointer-events-none"
                    />
                  )}
                  <span className="relative z-[1] inline-flex items-center gap-1.5 truncate">
                    <Terminal className="w-3.5 h-3.5 shrink-0 text-teal-600 dark:text-[#00C29F]" />
                    <span className="truncate">{t('沙盒', 'Sandbox')}</span>
                  </span>
                </button>
              </div>

              {/* Centered Hero Medallion (Circular Ring Avatar) */}
              <div className="flex flex-col items-center pt-1 pb-0.5">
                <button
                  type="button"
                  onClick={() => {
                    if (heroAgent) {
                      onInspectAgent(heroAgent.id);
                    } else {
                      onOpenMagpieModal();
                    }
                  }}
                  title={
                    heroAgent
                      ? t(`查看 ${heroAgent.name} 详情`, `View ${heroAgent.name} details`)
                      : t('管理 AI 团队成员', 'Manage AI Council members')
                  }
                  className="press-scale group relative w-[58px] h-[58px] rounded-full p-[3px] border border-[var(--border-hairline)] bg-[var(--surface-card)] hover:border-teal-600/45 dark:hover:border-[#00C29F]/45 grid place-items-center cursor-pointer transition-colors"
                >
                  {heroAgent ? (
                    <div
                      className={`w-full h-full rounded-full flex items-center justify-center ${heroAgent.avatarBgClass} ${heroAgent.avatarTextClass}`}
                    >
                      <ModelBadgeIcon modelKey={heroAgent.model} className="w-6 h-6" />
                    </div>
                  ) : (
                    <div className="w-full h-full rounded-full bg-[var(--fill-1)] flex items-center justify-center text-[var(--text-primary)]">
                      <CouncilBrandIcon className="w-7 h-7" />
                    </div>
                  )}
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-0.5 right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--sidebar-surface)] ${
                      heroAgent?.status === 'waiting-approval'
                        ? 'bg-amber-500'
                        : 'bg-[#00C29F]'
                    }`}
                  />
                </button>

                <div className="mt-1.5 text-center max-w-full px-2">
                  <div className="text-[11px] font-medium text-[var(--text-secondary)] truncate">
                    {heroAgent
                      ? `${heroAgent.name} · ${heroAgent.model}`
                      : t(`${enabledAgents.length} 位 AI 已启用`, `${enabledAgents.length} AI roles enabled`)}
                  </div>
                </div>
              </div>
            </div>

            {/* 3. Minimal Collapsible AI Roles List ("v AI 角色      管理") */}
            <div>
              <div className="px-2 mb-1 flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                <button
                  type="button"
                  onClick={() => setAgentsExpanded((v) => !v)}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                >
                  {agentsExpanded ? (
                    <ChevronDown className="w-3 h-3" />
                  ) : (
                    <ChevronRight className="w-3 h-3" />
                  )}
                  <CascadeLabel collapsed={isCollapsed} index={2} reduced={reduced}>
                    {t('AI 角色', 'Agents')}
                  </CascadeLabel>
                </button>

                <button
                  type="button"
                  onClick={onOpenMagpieModal}
                  className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                >
                  {t('管理', 'Manage')}
                </button>
              </div>

              {agentsExpanded && (
                <div className="space-y-0.5">
                  {enabledAgents.map((agent, idx) => {
                    const isSelectedSandbox =
                      activeView === 'sandbox' && activeAgentId === agent.id;
                    const isActiveDm =
                      activeView === 'deliberation' && activeChannelId === `dm-${agent.id}`;
                    const isActive = isSelectedSandbox || isActiveDm;

                    return (
                      <div
                        key={agent.id}
                        className={`group relative w-full max-w-full min-w-0 h-[36px] px-2 rounded-[10px] flex items-center justify-between gap-1.5 transition-colors duration-150 ${
                          isActive
                            ? 'bg-white dark:bg-[#27272B] text-[var(--text-primary)] shadow-2xs'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--fill-1)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenDirectChat(agent.id)}
                          aria-label={t(agent.name + ' 私聊', agent.name + ' direct chat')}
                          aria-pressed={isActive}
                          title={t(`${agent.name} (${agent.model}) · 点击进入私聊`, `${agent.name} (${agent.model}) · Direct chat`)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <span
                            className={`w-[22px] h-[22px] rounded-[7px] flex items-center justify-center shrink-0 ${agent.avatarBgClass} ${agent.avatarTextClass}`}
                          >
                            <ModelBadgeIcon modelKey={agent.model} className="w-3.5 h-3.5" />
                          </span>
                          <CascadeLabel
                            collapsed={isCollapsed}
                            index={idx + 3}
                            reduced={reduced}
                            className="flex items-center gap-1.5 min-w-0 flex-1"
                          >
                            <span className="text-[13px] font-medium truncate">
                              {agent.name}
                            </span>
                            {agent.status === 'waiting-approval' && (
                              <span
                                title={t('待审批', 'Awaiting approval')}
                                className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                              />
                            )}
                            {agent.status === 'deliberating' && (
                              <span
                                title={t('正在推演', 'Deliberating')}
                                className="w-1.5 h-1.5 rounded-full bg-[#00C29F] shrink-0"
                              />
                            )}
                          </CascadeLabel>
                        </button>

                        {/* Clean hover-revealed compact actions */}
                        <div
                          className={`flex items-center gap-0.5 shrink-0 transition-opacity duration-150 ${
                            isActive
                              ? 'opacity-100'
                              : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onMentionAgent(agent.handle)}
                            title={t(`在对话中 @${agent.name}`, `Mention ${agent.handle}`)}
                            aria-label={`Mention ${agent.handle}`}
                            className="w-6 h-6 rounded-[7px] grid place-items-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)] cursor-pointer"
                          >
                            <AtSign className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenSandbox(agent.id)}
                            title={t(`打开 ${agent.name} 沙盒`, `Open ${agent.name} sandbox`)}
                            aria-label={`Open ${agent.name} sandbox`}
                            className={`w-6 h-6 rounded-[7px] grid place-items-center cursor-pointer ${
                              isSelectedSandbox
                                ? 'text-teal-700 dark:text-[#00C29F] bg-teal-600/12 dark:bg-[#00C29F]/15'
                                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)]'
                            }`}
                          >
                            <Terminal className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenCreateWorkspace(agent.id)}
                            title={t(`为 ${agent.name} 新建沙盒分支`, `New sandbox branch for ${agent.name}`)}
                            aria-label={`Create new workspace for ${agent.name}`}
                            className="w-6 h-6 rounded-[7px] grid place-items-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 4. Minimal Conversation / Council Channels List (like Alma's recent chats) */}
            {groupChannels.length > 0 && <div className="pt-1 border-t border-[var(--border-hairline)]">
              <div className="px-2 mb-1 flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                <button
                  type="button"
                  onClick={() => setThreadsExpanded((v) => !v)}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                >
                  {threadsExpanded ? (
                    <ChevronDown className="w-3 h-3" />
                  ) : (
                    <ChevronRight className="w-3 h-3" />
                  )}
                  <CascadeLabel collapsed={isCollapsed} index={7} reduced={reduced}>
                    {t('议事频道', 'Council Channels')}
                  </CascadeLabel>
                </button>
              </div>

              {threadsExpanded && (
                <div className="relative flex flex-col gap-0.5">
                  {groupChannels.map((ch, idx) => {
                    const isSelected =
                      ch.id === activeChannelId && activeView === 'deliberation';
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          onSelectChannel(ch.id);
                          onSelectView('deliberation');
                        }}
                        aria-label={`#${ch.name}`}
                        className={`relative z-[1] w-full max-w-full min-w-0 overflow-hidden flex items-center justify-between h-[34px] px-2.5 rounded-[10px] text-[12.5px] font-medium whitespace-nowrap cursor-pointer transition-colors duration-150 ${
                          isSelected
                            ? 'text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-1)]'
                        }`}
                      >
                        {isSelected && (
                          <motion.span
                            layoutId={`${layoutIdPrefix}-channel-hl`}
                            transition={hlSpring}
                            aria-hidden="true"
                            className="absolute inset-0 rounded-[10px] bg-white dark:bg-[#27272B] shadow-2xs pointer-events-none"
                          />
                        )}

                        <span className="relative z-[1] flex items-center min-w-0">
                          <span className="w-4 shrink-0 font-mono text-[13px] text-[var(--text-muted)]">
                            #
                          </span>
                          <CascadeLabel
                            collapsed={isCollapsed}
                            index={idx + 8}
                            reduced={reduced}
                            className="ml-1.5 truncate"
                          >
                            {ch.name}
                          </CascadeLabel>
                        </span>

                        {ch.unreadCount ? (
                          <span className="relative z-[1] text-[11px] font-mono tabular-nums text-teal-700 dark:text-[#00C29F] shrink-0">
                            {ch.unreadCount}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>}
          </>
        )}
      </div>

      {/* Footer: Bottom-left Account, Login/Register & Settings dock */}
      <AccountDock
        variant="sidebar-footer"
        collapsed={isCollapsed}
        account={account}
        theme={theme}
        onToggleTheme={onToggleTheme}
        connectedProviderCount={connectedProviderCount}
        totalProviderCount={totalProviderCount}
        onOpenAuth={onOpenAuth}
        onOpenSettings={onOpenSettings}
        onSignOut={onSignOut}
      />
    </motion.aside>
  );
};
