import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Terminal,
  FolderGit2,
  Plus,
  AtSign,
  Lock,
  Unlock,
  ArrowUpRight,
  MessageCircle,
} from 'lucide-react';
import {
  AgentMember,
  ChannelItem,
  ThemeMode,
  WorkspacePermission,
  WorkspaceView,
} from '../types/council';
import { SettingsCategory, UserAccount } from '../types/settings';
import { MagpieIcon, ModelBadgeIcon } from './ModelIcons';
import { AccountDock } from './AccountDock';
import { isAppReducedMotion } from '../utils/motion';

interface LeftSidebarProps {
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

const STATUS_LABEL: Record<AgentMember['status'], string> = {
  ready: 'Ready',
  deliberating: 'Active',
  'waiting-approval': 'Approval',
  completed: 'Done',
};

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
    initial={false}
    animate={{
      opacity: collapsed ? 0 : 1,
      x: collapsed ? -10 : 0,
    }}
    transition={
      reduced
        ? { duration: 0.01 }
        : {
            type: 'spring',
            stiffness: 300,
            damping: 26,
            delay: collapsed ? 0 : 0.05 + index * 0.035,
          }
    }
    aria-hidden={collapsed}
    className={`inline-block whitespace-nowrap ${
      collapsed ? 'pointer-events-none' : ''
    } ${className}`}
  >
    {children}
  </motion.span>
);

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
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
  onChangePermission,
  activeView,
  onSelectView,
  onOpenMagpieModal,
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
  const isCompact = density === 'compact';
  const prefersReduced = useReducedMotion();
  const reduced = Boolean(prefersReduced || isAppReducedMotion());
  const isCollapsed = collapsible ? collapsed : false;

  const enabledAgents = agents.filter((a) => a.enabledInWorkspace);
  const groupChannels = channels.filter((ch) => !ch.isDirect);

  const widthSpring =
    reduced || isResizing
      ? { duration: 0.01 }
      : { type: 'spring' as const, stiffness: 260, damping: 24 };
  const toggleSpring = reduced
    ? { duration: 0.01 }
    : { type: 'spring' as const, stiffness: 300, damping: 22 };
  const hlSpring = reduced
    ? { duration: 0.01 }
    : { type: 'spring' as const, stiffness: 380, damping: 28 };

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
      {/* Top Header: Real Shared Workspace Title + Magpie + Collapse Toggle */}
      <div className="relative flex items-center h-[44px] px-[6px] mb-1.5 shrink-0 overflow-hidden">
        <CascadeLabel
          collapsed={isCollapsed}
          index={0}
          reduced={reduced}
          className="mr-2 min-w-0 flex-1"
        >
          <span className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--text-primary)] tracking-tight truncate">
            <FolderGit2 className="w-4 h-4 text-teal-600 dark:text-[#00C29F] shrink-0" />
            <span className="truncate">Shared Workspace</span>
          </span>
          <span className="block text-[10.5px] text-[var(--text-muted)] truncate leading-tight mt-0.5">
            Tauri · React · NestJS · Go
          </span>
        </CascadeLabel>

        {!isCollapsed && (
          <motion.button
            type="button"
            initial={false}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, delay: 0.08 }}
            onClick={onOpenMagpieModal}
            title="Configure Magpie API Models"
            className="press-scale inline-flex items-center gap-1 px-2 py-1 rounded-[10px] text-[11px] font-medium bg-[var(--fill-2)] hover:bg-[var(--fill-3)] text-[var(--text-primary)] cursor-pointer shrink-0 mr-9"
          >
            <MagpieIcon className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F]" />
            <span>Magpie</span>
          </motion.button>
        )}

        {collapsible && onToggleCollapse && (
          <motion.button
            type="button"
            onClick={onToggleCollapse}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!isCollapsed}
            title={isCollapsed ? '展开侧边栏' : '收起侧边栏'}
            initial={false}
            animate={{ right: isCollapsed ? 4 : 0 }}
            transition={toggleSpring}
            className="press-scale absolute top-[4px] w-9 h-9 rounded-[12px] bg-[var(--fill-2)] hover:bg-[var(--fill-3)] text-[var(--text-primary)] grid place-items-center cursor-pointer"
          >
            <motion.svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              initial={false}
              animate={{ rotate: isCollapsed ? 180 : 0 }}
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
      </div>

      {/* Scrollable Workspace Directory (AI Roles & Channels) */}
      <div className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar ${isCompact ? 'space-y-3 py-0.5' : 'space-y-4 py-1'}`}>
        {/* AI Roles & Exclusive Sandboxes */}
        <div>
          {!isCollapsed && (
            <div className="px-2.5 mb-2 flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
              <CascadeLabel
                collapsed={isCollapsed}
                index={5}
                reduced={reduced}
                className="tabular-nums"
              >
                AI Roles ({enabledAgents.length})
              </CascadeLabel>
              <button
                type="button"
                onClick={onOpenMagpieModal}
                className="inline-flex items-center gap-0.5 text-[11px] font-medium text-teal-700 dark:text-[#00C29F] hover:underline cursor-pointer shrink-0"
              >
                <Plus className="w-3 h-3" />
                <span>Models</span>
              </button>
            </div>
          )}

          {isCollapsed ? (
            <div className="flex flex-col items-center gap-1 pt-1">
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
                    title={`${agent.name} (${agent.handle}) · 点击进入私聊`}
                    aria-label={`${agent.name} direct chat`}
                    className={`relative w-[44px] h-[44px] rounded-[14px] flex items-center justify-center cursor-pointer transition-colors border ${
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
                      className={`absolute bottom-1.5 right-1.5 w-1.5 h-1.5 rounded-full ${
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
                title="配置 Magpie 模型成员"
                aria-label="Configure Magpie models"
                className="w-[44px] h-[38px] rounded-[14px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)] cursor-pointer transition-colors"
              >
                <Plus className="w-[18px] h-[18px]" />
              </button>
            </div>
          ) : (
            <div className={isCompact ? 'space-y-1' : 'space-y-1.5'}>
              {enabledAgents.map((agent, idx) => {
                const isSelectedSandbox =
                  activeView === 'sandbox' && activeAgentId === agent.id;
                const isActiveDm =
                  activeView === 'deliberation' && activeChannelId === `dm-${agent.id}`;
                const workspaceCount = agent.workspaces?.length ?? 1;
                return (
                  <div
                    key={agent.id}
                    className={`group ${
                      isCompact ? 'p-2' : 'p-2.5'
                    } rounded-[14px] border transition-all duration-150 ${
                      isSelectedSandbox || isActiveDm
                        ? 'bg-[var(--fill-2)] border-teal-600/55 dark:border-[#00C29F]/55'
                        : 'bg-[var(--fill-1)] border-transparent hover:bg-[var(--fill-2)]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => onInspectAgent(agent.id)}
                        title={`查看 ${agent.name} 详情`}
                        aria-label={`View ${agent.name} details`}
                        className={`press-scale w-7 h-7 rounded-[9px] flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 hover:ring-2 hover:ring-teal-600/40 dark:hover:ring-[#00C29F]/40 cursor-pointer ${agent.avatarBgClass} ${agent.avatarTextClass}`}
                      >
                        <ModelBadgeIcon modelKey={agent.model} className="w-4 h-4" />
                      </button>

                      <CascadeLabel
                        collapsed={isCollapsed}
                        index={idx + 5}
                        reduced={reduced}
                        className="!block min-w-0 flex-1 overflow-hidden !whitespace-normal"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenDirectChat(agent.id)}
                            title={`点击进入与 ${agent.name} 的独立私聊工作区`}
                            className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:focus-visible:ring-[#00C29F] rounded-sm"
                          >
                            <span className="text-xs font-semibold text-[var(--text-primary)] truncate hover:underline">
                              {agent.handle}
                            </span>
                            <span
                              className={`text-[10px] font-medium shrink-0 ${
                                agent.status === 'waiting-approval'
                                  ? 'text-amber-700 dark:text-[#FF8D28]'
                                  : agent.status === 'deliberating'
                                  ? 'text-teal-700 dark:text-[#00C29F]'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {STATUS_LABEL[agent.status]}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenCreateWorkspace(agent.id)}
                            title={`为 ${agent.name} 创建新工作区`}
                            aria-label={`Create new workspace for ${agent.name}`}
                            className="press-scale inline-flex items-center justify-center w-5 h-5 rounded text-[var(--text-muted)] hover:text-teal-700 dark:hover:text-[#00C29F] hover:bg-[var(--fill-2)] cursor-pointer shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                          {agent.model} · {agent.role}
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
                          <span className="truncate">
                            {agent.worktree}
                            {workspaceCount > 1 ? ` (${workspaceCount})` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onChangePermission(
                                agent.id,
                                agent.permission === 'write-approved'
                                  ? 'read'
                                  : 'write-approved'
                              )
                            }
                            title="Toggle Shared Workspace Write Permission"
                            className={`inline-flex items-center gap-0.5 shrink-0 cursor-pointer hover:underline ${
                              agent.permission === 'write-approved'
                                ? 'text-teal-700 dark:text-[#00C29F]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {agent.permission === 'write-approved' ? (
                              <>
                                <Unlock className="w-2.5 h-2.5" />
                                <span>Write</span>
                              </>
                            ) : (
                              <>
                                <Lock className="w-2.5 h-2.5" />
                                <span>Read</span>
                              </>
                            )}
                          </button>
                        </div>
                      </CascadeLabel>
                    </div>

                    <div className={`${isCompact ? 'mt-1.5 pt-1.5' : 'mt-2 pt-2'} border-t border-[var(--border-hairline)] flex items-center justify-between gap-1`}>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenDirectChat(agent.id)}
                          className={`press-scale inline-flex items-center gap-1 px-2 py-1 rounded-[9px] text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                            isActiveDm
                              ? 'bg-teal-600/14 dark:bg-[#00C29F]/16 text-teal-700 dark:text-[#00C29F]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)]'
                          }`}
                        >
                          <MessageCircle className="w-3 h-3 text-teal-600 dark:text-[#00C29F]" />
                          <span>DM</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onMentionAgent(agent.handle)}
                          title={`Mention ${agent.handle} in chat`}
                          aria-label={`Mention ${agent.handle}`}
                          className="press-scale inline-flex items-center justify-center p-1 rounded-[9px] text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--fill-2)] cursor-pointer"
                        >
                          <AtSign className="w-3 h-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenSandbox(agent.id)}
                        className={`press-scale inline-flex items-center gap-1 px-2 py-1 rounded-[9px] text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                          isSelectedSandbox
                            ? 'bg-teal-600/12 dark:bg-[#00C29F]/15 text-teal-700 dark:text-[#00C29F]'
                            : 'bg-[var(--fill-2)] hover:bg-[var(--fill-3)] text-[var(--text-primary)]'
                        }`}
                      >
                        <Terminal className="w-3 h-3 text-violet-600 dark:text-[#BA88FF]" />
                        <span>Sandbox</span>
                        <ArrowUpRight className="w-2.5 h-2.5 opacity-60" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Council Channels */}
        <div className="pt-1 border-t border-[var(--border-hairline)]">
          {!isCollapsed && (
            <div className="px-2.5 mb-1.5 text-[11px] font-medium text-[var(--text-muted)]">
              <CascadeLabel collapsed={isCollapsed} index={8} reduced={reduced}>
                Council Channels
              </CascadeLabel>
            </div>
          )}

          <div className="relative flex flex-col gap-[2px]">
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
                  title={isCollapsed ? `#${ch.name}` : undefined}
                  aria-label={`#${ch.name}`}
                  className={`relative z-[1] flex items-center justify-between h-[42px] px-[11px] rounded-[14px] text-[13.5px] font-medium whitespace-nowrap cursor-pointer transition-colors duration-200 ${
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
                      className="absolute inset-0 rounded-[14px] bg-[var(--fill-2)] pointer-events-none"
                    />
                  )}

                  <span className="relative z-[1] flex items-center min-w-0">
                    <span className="w-[22px] h-[22px] shrink-0 grid place-items-center font-mono text-[14px] text-[var(--text-muted)]">
                      #
                    </span>
                    <CascadeLabel
                      collapsed={isCollapsed}
                      index={idx + 9}
                      reduced={reduced}
                      className="ml-3 truncate"
                    >
                      {ch.name}
                    </CascadeLabel>
                  </span>

                  {!isCollapsed && ch.unreadCount ? (
                    <span className="relative z-[1] text-xs font-mono tabular-nums text-teal-700 dark:text-[#00C29F] shrink-0">
                      {ch.unreadCount}
                    </span>
                  ) : null}

                  {isCollapsed && ch.unreadCount ? (
                    <span
                      aria-hidden="true"
                      className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-[#00C29F]"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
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
