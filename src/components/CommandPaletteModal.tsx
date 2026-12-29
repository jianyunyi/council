import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Hash,
  MessageCircle,
  Terminal,
  GitPullRequest,
  GitBranch,
  Globe,
  Sparkles,
  Sun,
  Moon,
  Settings,
  PanelLeft,
  PanelRight,
  Users,
  FolderPlus,
  FolderKanban,
  Slash,
  CornerDownLeft,
} from 'lucide-react';
import {
  AgentMember,
  ChannelItem,
  PullRequestItem,
  SkillCommand,
  ThemeMode,
  UserWorkspace,
  WorkspaceView,
} from '../types/council';
import { ModelRouteIcon, ModelBadgeIcon } from './ModelIcons';
import { useI18n } from '../utils/i18n';

export interface CommandPaletteActionItem {
  id: string;
  group: 'Workspaces' | 'Views' | 'Channels & DM' | 'Sandboxes' | 'Pull Requests' | 'Skills' | 'Actions';
  title: string;
  subtitle?: string;
  keywords?: string;
  shortcut?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  theme: ThemeMode;
  leftSidebarCollapsed: boolean;
  rightPanelCollapsed: boolean;
  userWorkspaces: UserWorkspace[];
  channels: ChannelItem[];
  agents: AgentMember[];
  pullRequests: PullRequestItem[];
  skills: SkillCommand[];
  onSelectWorkspace: (workspaceId: string) => void;
  onOpenCreateUserWorkspace: () => void;
  onSelectView: (view: WorkspaceView, agentId?: string) => void;
  onSelectChannel: (channelId: string) => void;
  onSelectPr: (prId: string) => void;
  onOpenDirectChat: (agentId: string) => void;
  onOpenCreateWorkspace: (agentId: string) => void;
  onInsertSkill: (command: string) => void;
  onOpenSummonModal: () => void;
  onOpenRoleManagerModal: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onToggleLeftSidebar: () => void;
  onToggleRightPanel: () => void;
}

const GROUP_ORDER: CommandPaletteActionItem['group'][] = [
  'Workspaces',
  'Views',
  'Channels & DM',
  'Sandboxes',
  'Pull Requests',
  'Skills',
  'Actions',
];

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  theme,
  leftSidebarCollapsed,
  rightPanelCollapsed,
  userWorkspaces,
  channels,
  agents,
  pullRequests,
  skills,
  onSelectWorkspace,
  onOpenCreateUserWorkspace,
  onSelectView,
  onSelectChannel,
  onSelectPr,
  onOpenDirectChat,
  onOpenCreateWorkspace,
  onInsertSkill,
  onOpenSummonModal,
  onOpenRoleManagerModal,
  onOpenSettings,
  onToggleTheme,
  onToggleLeftSidebar,
  onToggleRightPanel,
}) => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
    const id = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [isOpen]);

  const allItems = useMemo<CommandPaletteActionItem[]>(() => {
    const workspaceItems: CommandPaletteActionItem[] = userWorkspaces.map((ws) => ({
      id: `ws-${ws.id}`,
      group: 'Workspaces',
      title: ws.name,
      subtitle: `${ws.rootPath} · ${ws.branch}`,
      keywords: `workspace 我的工作区 ${ws.name} ${ws.rootPath}`,
      icon: <FolderKanban className="w-4 h-4" style={{ color: ws.accentHex }} />,
      onSelect: () => onSelectWorkspace(ws.id),
    }));

    const viewItems: CommandPaletteActionItem[] = [
      {
        id: 'view-deliberation',
        group: 'Views',
        title: 'Deliberation',
        subtitle: '多模型议事厅与私聊工作流',
        keywords: 'council stream chat 议事厅 对话',
        icon: <Hash className="w-4 h-4 text-teal-600 dark:text-[#00C29F]" />,
        onSelect: () => onSelectView('deliberation'),
      },
      {
        id: 'view-review',
        group: 'Views',
        title: 'PR Review',
        subtitle: '代码评审、Diff 对比与 GitHub 同步',
        keywords: 'pull request diff code review 评审',
        icon: <GitPullRequest className="w-4 h-4 text-violet-600 dark:text-[#BA88FF]" />,
        onSelect: () => onSelectView('review'),
      },
      {
        id: 'view-sandbox',
        group: 'Views',
        title: 'AI Sandbox',
        subtitle: '各模型隔离沙盒文件、终端与预览',
        keywords: 'terminal files workspace 沙盒 终端',
        icon: <Terminal className="w-4 h-4 text-violet-600 dark:text-[#BA88FF]" />,
        onSelect: () => onSelectView('sandbox'),
      },
      {
        id: 'view-worktrees',
        group: 'Views',
        title: 'Agent Gantt',
        subtitle: '多 Agent 并行执行甘特图与等待浪费诊断',
        keywords: 'gantt worktree timeline 甘特图 并行',
        icon: <GitBranch className="w-4 h-4 text-amber-600 dark:text-[#FF8D28]" />,
        onSelect: () => onSelectView('worktrees'),
      },
      {
        id: 'view-browser',
        group: 'Views',
        title: 'Browser',
        subtitle: '内置调试与文档引用浏览器',
        keywords: 'web preview docs 浏览器',
        icon: <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400" />,
        onSelect: () => onSelectView('browser'),
      },
    ];

    const channelItems: CommandPaletteActionItem[] = channels.map((ch) => {
      const dmAgent =
        ch.isDirect && ch.agentId ? agents.find((a) => a.id === ch.agentId) : undefined;
      return {
        id: `ch-${ch.id}`,
        group: 'Channels & DM',
        title: ch.isDirect ? `${dmAgent?.name ?? ch.name} (${ch.name})` : `#${ch.name}`,
        subtitle: ch.topic,
        keywords: `${ch.name} ${ch.topic} ${dmAgent?.model ?? ''}`,
        icon: ch.isDirect ? (
          <MessageCircle className="w-4 h-4 text-teal-600 dark:text-[#00C29F]" />
        ) : (
          <Hash className="w-4 h-4 text-[var(--text-muted)]" />
        ),
        onSelect: () => {
          if (ch.isDirect && ch.agentId) {
            onOpenDirectChat(ch.agentId);
          } else {
            onSelectChannel(ch.id);
            onSelectView('deliberation');
          }
        },
      };
    });

    const enabledAgents = agents.filter((a) => a.enabledInWorkspace);
    const sandboxItems: CommandPaletteActionItem[] = enabledAgents.flatMap((ag) => [
      {
        id: `sb-${ag.id}`,
        group: 'Sandboxes',
        title: `Open ${ag.name} Sandbox`,
        subtitle: `${ag.model} · ${ag.worktree}`,
        keywords: `${ag.handle} ${ag.model} ${ag.worktree} sandbox`,
        icon: <ModelBadgeIcon modelKey={ag.model} className="w-4 h-4" />,
        onSelect: () => onSelectView('sandbox', ag.id),
      },
      {
        id: `new-ws-${ag.id}`,
        group: 'Sandboxes',
        title: `New Workspace for ${ag.handle}`,
        subtitle: `为 ${ag.name} 创建独立 Git worktree 沙盒`,
        keywords: `create workspace worktree ${ag.name} ${ag.handle}`,
        icon: <FolderPlus className="w-4 h-4 text-teal-600 dark:text-[#00C29F]" />,
        onSelect: () => onOpenCreateWorkspace(ag.id),
      },
    ]);

    const prItems: CommandPaletteActionItem[] = pullRequests.map((pr) => ({
      id: `pr-${pr.id}`,
      group: 'Pull Requests',
      title: `PR #${pr.number} · ${pr.title}`,
      subtitle: `${pr.branch} → ${pr.baseBranch} · +${pr.additions} -${pr.deletions}`,
      keywords: `pr ${pr.number} ${pr.branch} ${pr.authorHandle} ${pr.repo ?? ''}`,
      icon: <GitPullRequest className="w-4 h-4 text-teal-600 dark:text-[#00C29F]" />,
      onSelect: () => {
        onSelectPr(pr.id);
        onSelectView('review');
      },
    }));

    const skillItems: CommandPaletteActionItem[] = skills.map((sk) => ({
      id: `skill-${sk.command}`,
      group: 'Skills',
      title: `${sk.command} · ${sk.title}`,
      subtitle: sk.description,
      keywords: `${sk.command} ${sk.title} ${sk.category}`,
      icon: <Slash className="w-4 h-4 text-violet-600 dark:text-[#BA88FF]" />,
      onSelect: () => onInsertSkill(sk.command),
    }));

    const actionItems: CommandPaletteActionItem[] = [
      {
        id: 'act-new-user-workspace',
        group: 'Actions',
        title: t('新建我的工作区', 'New Personal Workspace'),
        subtitle: t('创建新的个人项目工作区与独立上下文', 'Create a personal workspace with isolated context'),
        keywords: 'new workspace create 新建 工作区',
        icon: <FolderPlus className="w-4 h-4 text-teal-600 dark:text-[#00C29F]" />,
        onSelect: onOpenCreateUserWorkspace,
      },
      {
        id: 'act-summon',
        group: 'Actions',
        title: t('召集 AI 议事会话', 'Summon AI Council Session'),
        subtitle: t('发起新的多模型协作议事频道', 'Start a new multi-model deliberation channel'),
        keywords: 'new session summon council 新建',
        icon: <Users className="w-4 h-4 text-teal-600 dark:text-[#00C29F]" />,
        onSelect: onOpenSummonModal,
      },
      {
        id: 'act-left-sidebar',
        group: 'Actions',
        title: leftSidebarCollapsed
          ? t('展开左侧栏', 'Expand Left Sidebar')
          : t('折叠左侧栏至图标条', 'Collapse Left Sidebar'),
        subtitle: t('切换左侧工作区导航栏展开或图标条模式', 'Toggle left navigation rail'),
        keywords: 'toggle left sidebar collapse 折叠 左侧栏',
        shortcut: '⌘B',
        icon: <PanelLeft className="w-4 h-4 text-[var(--text-secondary)]" />,
        onSelect: onToggleLeftSidebar,
      },
      {
        id: 'act-right-panel',
        group: 'Actions',
        title: rightPanelCollapsed
          ? t('展开右侧评审栏', 'Expand Review Recommendations')
          : t('折叠右侧评审栏', 'Collapse Review Recommendations'),
        subtitle: t('切换 PR Review 右侧评审建议面板', 'Toggle right review findings inspector'),
        keywords: 'toggle right panel inspector collapse 折叠 右侧栏',
        shortcut: '⌘\\',
        icon: <PanelRight className="w-4 h-4 text-[var(--text-secondary)]" />,
        onSelect: onToggleRightPanel,
      },
      {
        id: 'act-theme',
        group: 'Actions',
        title: theme === 'dark' ? '切换为浅色主题 (Offloop Light)' : '切换为深色主题 (Krellix Dark)',
        subtitle: '切换界面明暗色彩方案',
        keywords: 'theme dark light 主题 深色 浅色',
        icon:
          theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-500" />
          ) : (
            <Moon className="w-4 h-4 text-sky-600" />
          ),
        onSelect: onToggleTheme,
      },
      {
        id: 'act-roles',
        group: 'Actions',
        title: '角色与模型管理',
        subtitle: '开关工作区模型接入与读写权限',
        keywords: 'roles models bridge permissions 模型',
        icon: <ModelRouteIcon className="w-4 h-4 text-teal-600 dark:text-[#00C29F]" />,
        onSelect: onOpenRoleManagerModal,
      },
      {
        id: 'act-settings',
        group: 'Actions',
        title: '打开偏好设置',
        subtitle: '配置界面密度、供应商网关与甘特图阈值',
        keywords: 'settings preferences 配置 设置',
        shortcut: '⌘,',
        icon: <Settings className="w-4 h-4 text-[var(--text-secondary)]" />,
        onSelect: onOpenSettings,
      },
    ];

    return [
      ...workspaceItems,
      ...viewItems,
      ...channelItems,
      ...sandboxItems,
      ...prItems,
      ...skillItems,
      ...actionItems,
    ];
  }, [
    userWorkspaces,
    channels,
    agents,
    pullRequests,
    skills,
    theme,
    leftSidebarCollapsed,
    rightPanelCollapsed,
    onSelectWorkspace,
    onOpenCreateUserWorkspace,
    onSelectView,
    onSelectChannel,
    onSelectPr,
    onOpenDirectChat,
    onOpenCreateWorkspace,
    onInsertSkill,
    onOpenSummonModal,
    onOpenRoleManagerModal,
    onOpenSettings,
    onToggleTheme,
    onToggleLeftSidebar,
    onToggleRightPanel,
  ]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    const tokens = q.split(/\s+/).filter(Boolean);
    return allItems.filter((item) => {
      const hay = `${item.group} ${item.title} ${item.subtitle ?? ''} ${item.keywords ?? ''}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (activeIndex >= filteredItems.length && filteredItems.length > 0) {
      setActiveIndex(filteredItems.length - 1);
    }
  }, [filteredItems.length, activeIndex]);

  useEffect(() => {
    if (!isOpen) return;
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  const executeItem = (item: CommandPaletteActionItem) => {
    onClose();
    item.onSelect();
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (filteredItems.length > 0) {
          setActiveIndex((i) => (i + 1) % filteredItems.length);
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (filteredItems.length > 0) {
          setActiveIndex((i) => (i - 1 + filteredItems.length) % filteredItems.length);
        }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const picked = filteredItems[activeIndex];
        if (picked) executeItem(picked);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, filteredItems, activeIndex, onClose]);

  if (!isOpen) return null;

  const grouped = GROUP_ORDER.map((groupName) => ({
    groupName,
    items: filteredItems
      .map((item, globalIndex) => ({ item, globalIndex }))
      .filter((entry) => entry.item.group === groupName),
  })).filter((g) => g.items.length > 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="全局命令面板"
      onClick={onClose}
      className="animate-backdrop-in fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-[12vh]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-xl rounded-[24px] bg-[var(--surface-card)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden flex flex-col max-h-[70vh]"
      >
        <div className="px-4 py-3 border-b border-[var(--border-hairline)] flex items-center gap-2.5 bg-[var(--surface-panel)]">
          <Search className="w-4 h-4 text-teal-600 dark:text-[#00C29F] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索视图、频道、@模型沙盒、PR 编号、/skill 或操作..."
            aria-label="命令搜索"
            className="flex-1 min-w-0 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded-[8px] text-[10px] font-mono text-[var(--text-muted)] bg-[var(--surface-card)] border border-[var(--border-hairline)] shrink-0">
            ESC
          </kbd>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-3">
          {grouped.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)] flex flex-col items-center gap-2">
              <Sparkles className="w-4 h-4 opacity-60" />
              <span>没有匹配「{query}」的指令或资源</span>
            </div>
          ) : (
            grouped.map((section) => (
              <div key={section.groupName}>
                <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                  {section.groupName}
                </div>
                <div className="space-y-0.5">
                  {section.items.map(({ item, globalIndex }) => {
                    const isActive = globalIndex === activeIndex;
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          itemRefs.current[globalIndex] = el;
                        }}
                        type="button"
                        onMouseEnter={() => setActiveIndex(globalIndex)}
                        onClick={() => executeItem(item)}
                        className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-[12px] text-left cursor-pointer transition-colors ${
                          isActive
                            ? 'bg-teal-600/10 dark:bg-[#00C29F]/15 text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--fill-1)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-[10px] bg-[var(--fill-1)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
                            {item.icon}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                              {item.title}
                            </div>
                            {item.subtitle && (
                              <div className="text-[11px] text-[var(--text-muted)] truncate">
                                {item.subtitle}
                              </div>
                            )}
                          </div>
                        </div>

                        {item.shortcut ? (
                          <kbd className="px-1.5 py-0.5 rounded-[8px] text-[10px] font-mono text-[var(--text-muted)] bg-[var(--fill-1)] border border-[var(--border-hairline)] shrink-0">
                            {item.shortcut}
                          </kbd>
                        ) : isActive ? (
                          <CornerDownLeft className="w-3.5 h-3.5 text-teal-600 dark:text-[#00C29F] shrink-0" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="px-4 py-2 border-t border-[var(--border-hairline)] bg-[var(--surface-panel)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <div className="flex items-center gap-3">
            <span>↑↓ 选择</span>
            <span>↵ 执行</span>
            <span>ESC 关闭</span>
          </div>
          <span className="font-mono tabular-nums">{filteredItems.length} 项</span>
        </div>
      </div>
    </div>
  );
};
