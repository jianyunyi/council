import { useState, useEffect } from 'react';
import { PanelLeft, Users, X } from 'lucide-react';
import {
  COUNCIL_AGENTS,
  COUNCIL_CHANNELS,
  INITIAL_MESSAGES,
  PULL_REQUESTS,
  SHARED_WORKSPACE_FILES,
  SKILL_COMMANDS,
  WORKTREE_NODES,
} from './data/mockCouncilData';
import {
  AgentMember,
  AgentSandbox,
  DeliberationMessage,
  MessageReplyRef,
  PullRequestItem,
  SharedWorkspaceFile,
  ThemeMode,
  WorkspacePermission,
  WorkspaceView,
  WorktreeNode,
} from './types/council';
import { TopBar } from './components/TopBar';
import { LeftSidebar } from './components/LeftSidebar';
import { RightPanel } from './components/RightPanel';
import { DeliberationView } from './components/DeliberationView';
import { ReviewView } from './components/ReviewView';
import { SandboxView } from './components/SandboxView';
import { WorktreeView } from './components/WorktreeView';
import { DesignSpecView } from './components/DesignSpecView';
import { NewSessionModal } from './components/NewSessionModal';
import { RoleManagerModal } from './components/RoleManagerModal';
import { AgentDetailModal } from './components/AgentDetailModal';
import { CreateWorkspaceModal } from './components/CreateWorkspaceModal';

const MOBILE_NAV_TABS: { id: WorkspaceView; label: string }[] = [
  { id: 'deliberation', label: 'Deliberation' },
  { id: 'review', label: 'PR Review' },
  { id: 'sandbox', label: 'Sandbox' },
  { id: 'worktrees', label: 'Agent Gantt' },
  { id: 'design-spec', label: 'Design Spec' },
];

export default function App({onExit}: {onExit: () => void}) {
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [activeView, setActiveView] = useState<WorkspaceView>('deliberation');
  const [activeChannelId, setActiveChannelId] = useState<string>(COUNCIL_CHANNELS[0].id);
  const [activePrId, setActivePrId] = useState<string>(PULL_REQUESTS[0].id);
  const [activeAgentId, setActiveAgentId] = useState<string>(COUNCIL_AGENTS[0].id);

  const [channels, setChannels] = useState(COUNCIL_CHANNELS);
  const [agents, setAgents] = useState<AgentMember[]>(COUNCIL_AGENTS);
  const [pullRequests, setPullRequests] = useState<PullRequestItem[]>(PULL_REQUESTS);
  const [worktrees, setWorktrees] = useState<WorktreeNode[]>(WORKTREE_NODES);
  const [messages, setMessages] = useState<DeliberationMessage[]>(INITIAL_MESSAGES);

  const [composerDraft, setComposerDraft] = useState('');
  const [selectedModel, setSelectedModel] = useState('all-seats');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingStepIndex, setStreamingStepIndex] = useState(0);
  const [queuedPrompts, setQueuedPrompts] = useState<string[]>([]);
  const [replyingTo, setReplyingTo] = useState<MessageReplyRef | null>(null);

  // Responsive drawers & modals
  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);
  const [summonModalOpen, setSummonModalOpen] = useState(false);
  const [roleManagerModalOpen, setRoleManagerModalOpen] = useState(false);
  const [inspectedAgentId, setInspectedAgentId] = useState<string | null>(null);
  const [createWorkspaceAgentId, setCreateWorkspaceAgentId] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const activeChannel =
    channels.find((c) => c.id === activeChannelId) || channels[0];
  const activePr =
    pullRequests.find((p) => p.id === activePrId) || pullRequests[0];
  const inspectedAgent = inspectedAgentId
    ? agents.find((a) => a.id === inspectedAgentId) || null
    : null;

  const handleSelectView = (view: WorkspaceView, agentId?: string) => {
    if (agentId) {
      setActiveAgentId(agentId);
    }
    setActiveView(view);
    setLeftDrawerOpen(false);
    setRightDrawerOpen(false);
  };

  const handleMentionAgent = (handle: string) => {
    setComposerDraft((prev) =>
      prev.includes(handle) ? prev : `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${handle} `
    );
    setActiveView('deliberation');
    setLeftDrawerOpen(false);
    setRightDrawerOpen(false);
  };

  const handleOpenDirectChat = (agentId: string) => {
    const dmChannel = channels.find((c) => c.isDirect && c.agentId === agentId);
    const targetId = dmChannel ? dmChannel.id : `dm-${agentId}`;
    setActiveChannelId(targetId);
    setChannels((prev) =>
      prev.map((c) => (c.id === targetId ? { ...c, unreadCount: 0 } : c))
    );
    setReplyingTo(null);
    setActiveView('deliberation');
    setLeftDrawerOpen(false);
    setRightDrawerOpen(false);
  };

  const handleBackToCouncil = () => {
    const firstGroup = channels.find((c) => !c.isDirect) || COUNCIL_CHANNELS[0];
    setActiveChannelId(firstGroup.id);
    setReplyingTo(null);
    setActiveView('deliberation');
  };

  const handleToggleReaction = (messageId: string, emoji: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? { ...m, reaction: m.reaction === emoji ? undefined : emoji }
          : m
      )
    );
  };

  const handleToggleModelInWorkspace = (agentId: string) => {
    setAgents((prev) =>
      prev.map((a) =>
        a.id === agentId ? { ...a, enabledInWorkspace: !a.enabledInWorkspace } : a
      )
    );
  };

  const handleChangePermission = (agentId: string, permission: WorkspacePermission) => {
    setAgents((prev) =>
      prev.map((a) => (a.id === agentId ? { ...a, permission } : a))
    );
  };

  const handleInspectSharedFile = (file: SharedWorkspaceFile) => {
    const owner = agents.find((a) => a.handle === file.lastEditedBy);
    if (owner) {
      setActiveAgentId(owner.id);
    }
    setActiveView('sandbox');
    setLeftDrawerOpen(false);
  };

  const triggerSimulatedCouncilReply = (userPrompt: string, channelId: string) => {
    setIsStreaming(true);
    setStreamingStepIndex(0);

    const targetChannel = channels.find((c) => c.id === channelId);
    const directAgent =
      targetChannel?.isDirect && targetChannel.agentId
        ? agents.find((a) => a.id === targetChannel.agentId)
        : undefined;

    const enabled = agents.filter((a) => a.enabledInWorkspace);
    const mentionedAgent = enabled.find((a) =>
      userPrompt.toLowerCase().includes(a.handle.toLowerCase())
    );
    const responder = directAgent || mentionedAgent || enabled[0] || agents[0];

    setTimeout(() => setStreamingStepIndex(1), 420);
    setTimeout(() => setStreamingStepIndex(2), 860);

    setTimeout(() => {
      const now = new Date();
      const timestamp = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`;

      const hasSkill = userPrompt.includes('/');
      const replyMsg: DeliberationMessage = {
        id: `msg-${Date.now()}`,
        channelId,
        senderType: 'agent',
        senderName: responder.name,
        senderHandle: responder.handle,
        model:
          directAgent || selectedModel === 'all-seats'
            ? responder.model
            : selectedModel,
        phase: hasSkill ? 'evaluation' : 'review',
        timestamp,
        readReceipt: 'read',
        workedFor: 'Worked for 16s',
        stepsSummary: 'Carried out 3/3 tasks',
        steps: [
          {
            id: `st-${Date.now()}-1`,
            label: `Read Shared Workspace files via ${responder.modelRoute}`,
            status: 'done',
            duration: '2.1s',
          },
          {
            id: `st-${Date.now()}-2`,
            label: hasSkill
              ? 'Executed requested Council /skill inside sandbox'
              : `Updated code inside isolated worktree ${responder.worktree}`,
            status: 'done',
            duration: '9.8s',
          },
          {
            id: `st-${Date.now()}-3`,
            label: 'Verified tests & staged diff for Shared Workspace review',
            status: 'done',
            duration: '4.1s',
          },
        ],
        content: directAgent
          ? `收到，已通过 Magpie API 在私聊通道内由 **${responder.model}** 处理你的指令，并在专属沙盒 \`${responder.worktree}\` 生成如下变更预览：`
          : `已通过 Magpie API 调用 **${responder.model}** 完成对「${userPrompt}」的分析，并在专属沙盒 \`${responder.worktree}\` 生成代码变更，待用户与 Council 审查后上传共享工作区：`,
        codeChange: {
          filePath: responder.sandbox.files[0]?.path || 'services/go-engine/worker_pool.go',
          action: 'modified',
          additions: 14,
          deletions: 3,
          snippet:
            responder.sandbox.files[0]?.content.split('\n').slice(0, 4).join('\n') ||
            '// Verified sandbox update',
        },
        artifact: {
          id: `art-${Date.now()}`,
          title: `Sandbox Artifact Ready (${responder.worktree})`,
          subtitle: `${responder.sandbox.runtimeLabel} · Ready to upload to PR #142`,
          targetView: 'sandbox',
          actionLabel: 'Inspect Sandbox',
          meta: `${responder.handle} · ${responder.model}`,
        },
      };

      setMessages((prev) => [...prev, replyMsg]);
      setIsStreaming(false);

      setQueuedPrompts((prevQueue) => {
        if (prevQueue.length === 0) return prevQueue;
        const [nextPrompt, ...rest] = prevQueue;
        setTimeout(() => handleSendMessage(nextPrompt), 350);
        return rest;
      });
    }, 1350);
  };

  const handleSendMessage = (text: string) => {
    if (isStreaming) {
      setQueuedPrompts((prev) => [...prev, text]);
      return;
    }

    const now = new Date();
    const timestamp = `${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;

    const humanMsg: DeliberationMessage = {
      id: `msg-u-${Date.now()}`,
      channelId: activeChannelId,
      senderType: 'human',
      senderName: 'You',
      senderHandle: '@Lead',
      phase: activeChannel.activePhase,
      timestamp,
      readReceipt: 'read',
      replyTo: replyingTo || undefined,
      content: text,
    };

    setReplyingTo(null);
    setMessages((prev) => [...prev, humanMsg]);
    triggerSimulatedCouncilReply(text, activeChannelId);
  };

  const handleApprovalDecision = (
    messageId: string,
    decision: 'approved' | 'skipped' | 'chat'
  ) => {
    if (decision === 'chat') {
      setComposerDraft('@kimi 关于 WASI Skill Manifest 的沙盒边界：');
      return;
    }

    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.approval
          ? {
              ...m,
              approval: {
                ...m.approval,
                status: decision,
              },
            }
          : m
      )
    );

    if (decision === 'approved') {
      setAgents((prev) =>
        prev.map((ag) =>
          ag.id === 'ag-kimi'
            ? {
                ...ag,
                status: 'completed',
                permission: 'write-approved',
                sandbox: { ...ag.sandbox, uploadedToShared: true },
              }
            : ag
        )
      );
      setWorktrees((prev) =>
        prev.map((wt) =>
          wt.id === 'wt-kimi' ? { ...wt, status: 'merged', gitOp: 'merge' } : wt
        )
      );
      setChannels((prev) =>
        prev.map((ch) =>
          ch.id === activeChannelId ? { ...ch, activePhase: 'consensus' } : ch
        )
      );
    }
  };

  const handleApprovePr = (prId: string) => {
    setPullRequests((prev) =>
      prev.map((pr) => (pr.id === prId ? { ...pr, status: 'approved' } : pr))
    );
  };

  const handleApplyRecommendation = (prId: string, recId: string) => {
    setPullRequests((prev) =>
      prev.map((pr) =>
        pr.id === prId
          ? {
              ...pr,
              recommendations: pr.recommendations.map((r) =>
                r.id === recId ? { ...r, applied: true } : r
              ),
            }
          : pr
      )
    );
  };

  const handlePushToPr = (agent: AgentMember) => {
    setPullRequests((prev) =>
      prev.map((pr) =>
        pr.number === 142
          ? {
              ...pr,
              updatedAt: 'just now',
              additions: pr.additions + 6,
            }
          : pr
      )
    );
    setAgents((prev) =>
      prev.map((ag) =>
        ag.id === agent.id
          ? {
              ...ag,
              status: 'completed',
              sandbox: { ...ag.sandbox, uploadedToShared: true },
            }
          : ag
      )
    );
  };

  const handleCreateSession = ({
    topic,
    branch,
    selectedAgentIds,
  }: {
    topic: string;
    branch: string;
    selectedAgentIds: string[];
  }) => {
    const newChId = `ch-${Date.now()}`;
    const slug =
      topic
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 22) || 'council-session';

    const newChannel = {
      id: newChId,
      name: slug,
      topic,
      activePhase: 'proposal' as const,
      linkedPrNumber: 142,
    };

    const chosenHandles = agents
      .filter((a) => selectedAgentIds.includes(a.id))
      .map((a) => a.handle)
      .join(' ');

    const now = new Date();
    const timestamp = `${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;

    const starterMsg: DeliberationMessage = {
      id: `msg-init-${Date.now()}`,
      channelId: newChId,
      senderType: 'human',
      senderName: 'You',
      senderHandle: '@Lead',
      phase: 'proposal',
      timestamp,
      content: `${chosenHandles} 在共享工作树 \`${branch}\` 启动多模型议事：${topic}`,
    };

    setChannels((prev) => [newChannel, ...prev]);
    setMessages((prev) => [...prev, starterMsg]);
    setActiveChannelId(newChId);
    setActiveView('deliberation');
    triggerSimulatedCouncilReply(topic, newChId);
  };

  const handleCreateAiWorkspace = ({
    agentId,
    workspaceName,
    branch,
    runtimeLabel,
    initialFilePath,
  }: {
    agentId: string;
    workspaceName: string;
    branch: string;
    runtimeLabel: string;
    initialFilePath: string;
  }) => {
    const target = agents.find((a) => a.id === agentId);
    if (!target) return;

    const ext = initialFilePath.split('.').pop()?.toLowerCase() || 'ts';
    const language =
      ext === 'go' ? 'go' : ext === 'rs' ? 'rust' : ext === 'tsx' ? 'tsx' : 'typescript';
    const scaffoldCode =
      language === 'go'
        ? `package engine\n\n// ${workspaceName} (${target.handle})\nfunc InitWorkspace() string {\n\treturn "${branch}"\n}`
        : language === 'rust'
        ? `// ${workspaceName} (${target.handle})\npub fn init_workspace() -> &'static str {\n    "${branch}"\n}`
        : `// ${workspaceName} (${target.handle})\nexport function initWorkspace() {\n  return { branch: '${branch}', model: '${target.model}' };\n}`;

    const newSandbox: AgentSandbox = {
      branch,
      runtimeLabel,
      previewTitle: workspaceName,
      previewEndpoint: `sandbox://tauri.local/${branch}`,
      previewStatus: 'Initialized · Ready',
      uploadedToShared: false,
      files: [
        {
          path: initialFilePath,
          language,
          modified: true,
          content: scaffoldCode,
        },
      ],
      diffs: [
        {
          filePath: initialFilePath,
          additions: scaffoldCode.split('\n').length,
          deletions: 0,
          lines: [
            { type: 'hunk', content: `@@ -0,0 +1,${scaffoldCode.split('\n').length} @@` },
            ...scaffoldCode.split('\n').map((line, idx) => ({
              type: 'add' as const,
              newLine: idx + 1,
              content: line,
            })),
          ],
        },
      ],
      terminalLogs: [
        `$ git worktree add ../${branch} -b ${branch}`,
        `$ sandbox-init --agent=${target.handle} --runtime="${runtimeLabel}"`,
        `✓ Isolated workspace "${workspaceName}" ready`,
      ],
    };

    setAgents((prev) =>
      prev.map((ag) => {
        if (ag.id !== agentId) return ag;
        const existingList = ag.workspaces ?? [ag.sandbox];
        const filtered = existingList.filter((w) => w.branch !== branch);
        return {
          ...ag,
          worktree: branch,
          sandbox: newSandbox,
          workspaces: [newSandbox, ...filtered],
        };
      })
    );

    const newWorktreeNode: WorktreeNode = {
      id: `wt-${Date.now()}`,
      label: workspaceName,
      branch,
      parentId: 'wt-main',
      agentHandle: target.handle,
      model: target.model,
      gitOp: 'branch',
      additions: scaffoldCode.split('\n').length,
      deletions: 0,
      timestamp: 'just now',
      status: 'active',
      commitMessage: `chore(sandbox): initialize ${branch} for ${target.handle}`,
    };

    setWorktrees((prev) => [...prev, newWorktreeNode]);
    setActiveAgentId(agentId);
    setActiveView('sandbox');
    setLeftDrawerOpen(false);
  };

  const handleSwitchAiWorkspace = (agentId: string, branch: string) => {
    setAgents((prev) =>
      prev.map((ag) => {
        if (ag.id !== agentId) return ag;
        const list = ag.workspaces ?? [ag.sandbox];
        const found = list.find((w) => w.branch === branch);
        if (!found) return ag;
        return {
          ...ag,
          worktree: found.branch,
          sandbox: found,
        };
      })
    );
  };

  const channelMessages = messages.filter(
    (m) => m.channelId === activeChannelId
  );

  const dmFallbackAgent =
    activeChannel.isDirect && activeChannel.agentId
      ? agents.find((a) => a.id === activeChannel.agentId)
      : undefined;

  const displayMessages =
    channelMessages.length > 0
      ? channelMessages
      : [
          {
            id: `seed-${activeChannelId}`,
            channelId: activeChannelId,
            senderType: 'agent' as const,
            senderName: dmFallbackAgent ? dmFallbackAgent.name : 'DeepSeek',
            senderHandle: dmFallbackAgent ? dmFallbackAgent.handle : '@deepseek',
            model: dmFallbackAgent ? dmFallbackAgent.model : 'DeepSeek R1',
            phase: activeChannel.activePhase,
            timestamp: '14:05',
            workedFor: 'Worked for 12s',
            stepsSummary: 'Carried out 2/2 tasks',
            steps: [
              {
                id: 'seed-s1',
                label: dmFallbackAgent
                  ? `Mounted Shared Workspace context (${dmFallbackAgent.modelRoute})`
                  : `Synced Shared Workspace context for #${activeChannel.name}`,
                status: 'done' as const,
                duration: '5s',
              },
              {
                id: 'seed-s2',
                label: dmFallbackAgent
                  ? `Prepared isolated sandbox ${dmFallbackAgent.worktree}`
                  : `Linked PR #${activeChannel.linkedPrNumber ?? 139}`,
                status: 'done' as const,
                duration: '7s',
              },
            ],
            content: dmFallbackAgent
              ? `你好，这里是 **${dmFallbackAgent.name}** (${dmFallbackAgent.model}) 的 1 对 1 私聊工作线。我可以读取 Shared Workspace 的全部文件，并在专属沙盒 \`${dmFallbackAgent.worktree}\` 为你起草代码或执行 /skill 命令。`
              : `已在频道 #${activeChannel.name} 就绪，当前议题：${activeChannel.topic}。使用 @deepseek / @gpt / @claude / @kimi 或 /skill 命令发起讨论与沙盒编码。`,
          },
        ];

  const isStandaloneWorktreeRoute = activeView === 'worktrees';

  return (
    <div className="h-dvh flex flex-col overflow-hidden bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      <TopBar
        activeView={activeView}
        onSelectView={(v) => handleSelectView(v)}
        onOpenSummonModal={() => setSummonModalOpen(true)}
      />
      <div className="tools justify-between">
        <span>设计演示 · 示例数据</span>
        <button onClick={onExit}>返回工作台</button>
      </div>

      {/* Mobile & Tablet Workspace Drawer Bar (< xl) */}
      <div
        className={`${
          isStandaloneWorktreeRoute ? 'md:hidden' : 'xl:hidden'
        } shrink-0 border-b border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-1.5 flex items-center justify-between gap-2`}
      >
        {!isStandaloneWorktreeRoute && (
          <button
            type="button"
            onClick={() => setLeftDrawerOpen(true)}
            aria-label="Open AI roles and channels drawer"
            className="md:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer shrink-0"
          >
            <PanelLeft className="w-4 h-4" />
            <span>AI Roles</span>
          </button>
        )}

        <div className="flex md:hidden items-center gap-1 overflow-x-auto no-scrollbar">
          {MOBILE_NAV_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleSelectView(t.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === t.id
                  ? 'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {!isStandaloneWorktreeRoute && (
          <>
            <div className="hidden md:block text-xs text-[var(--text-muted)]">
              {activeChannel.isDirect ? `DM · ${activeChannel.name}` : `#${activeChannel.name}`}
            </div>

            <button
              type="button"
              onClick={() => setRightDrawerOpen(true)}
              aria-label="Open shared workspace and PR inspector drawer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer shrink-0"
            >
              <Users className="w-4 h-4 text-teal-600 dark:text-[#00C29F]" />
              <span>{activeView === 'review' ? 'Findings' : 'Shared & PRs'}</span>
            </button>
          </>
        )}
      </div>

      {/* Main Responsive Workspace Grid (Full-width standalone route for Worktrees) */}
      <div
        className={`flex-1 min-h-0 grid grid-cols-1 ${
          isStandaloneWorktreeRoute
            ? ''
            : 'md:grid-cols-[260px_1fr] xl:grid-cols-[260px_1fr_340px]'
        }`}
      >
        {!isStandaloneWorktreeRoute && (
          <div className="hidden md:block min-h-0 overflow-hidden">
            <LeftSidebar
            channels={channels}
            activeChannelId={activeChannelId}
            onSelectChannel={(id) => {
              setActiveChannelId(id);
              setReplyingTo(null);
              setChannels((prev) =>
                prev.map((c) => (c.id === id ? { ...c, unreadCount: 0 } : c))
              );
            }}
            agents={agents}
            activeAgentId={activeAgentId}
            onMentionAgent={handleMentionAgent}
            onOpenDirectChat={handleOpenDirectChat}
            onOpenSandbox={(id) => handleSelectView('sandbox', id)}
            onOpenCreateWorkspace={(id) => setCreateWorkspaceAgentId(id)}
            onInspectAgent={(id) => setInspectedAgentId(id)}
            onChangePermission={handleChangePermission}
            activeView={activeView}
            onSelectView={(v) => handleSelectView(v)}
            onOpenRoleManagerModal={() => setRoleManagerModalOpen(true)}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          />
          </div>
        )}

        <main className="min-w-0 min-h-0 overflow-hidden">
          {activeView === 'deliberation' && (
            <DeliberationView
              channel={activeChannel}
              messages={displayMessages}
              agents={agents}
              skills={SKILL_COMMANDS}
              composerDraft={composerDraft}
              onComposerDraftChange={setComposerDraft}
              selectedModel={selectedModel}
              onSelectModel={setSelectedModel}
              isStreaming={isStreaming}
              streamingStepIndex={streamingStepIndex}
              queuedPrompts={queuedPrompts}
              replyingTo={replyingTo}
              onSetReplyingTo={setReplyingTo}
              onToggleReaction={handleToggleReaction}
              onSendMessage={handleSendMessage}
              onApprovalDecision={handleApprovalDecision}
              onNavigateView={handleSelectView}
              onInspectAgent={(id) => setInspectedAgentId(id)}
              onBackToCouncil={activeChannel.isDirect ? handleBackToCouncil : undefined}
            />
          )}

          {activeView === 'review' && (
            <ReviewView
              pullRequest={activePr}
              onApprovePr={handleApprovePr}
              onApplyRecommendation={handleApplyRecommendation}
              onNavigateView={(v) => handleSelectView(v)}
            />
          )}

          {activeView === 'sandbox' && (
            <SandboxView
              agents={agents}
              activeAgentId={activeAgentId}
              onSelectAgent={setActiveAgentId}
              onPushToPr={handlePushToPr}
              onChangePermission={handleChangePermission}
              onInspectAgent={(id) => setInspectedAgentId(id)}
              onSwitchWorkspace={handleSwitchAiWorkspace}
              onOpenCreateWorkspace={(id) => setCreateWorkspaceAgentId(id)}
            />
          )}

          {activeView === 'worktrees' && (
            <WorktreeView
              nodes={worktrees}
              agents={agents}
              onOpenSandbox={(id) => handleSelectView('sandbox', id)}
              onNavigateReview={(prNumber) => {
                const found = pullRequests.find((p) => p.number === prNumber);
                if (found) setActivePrId(found.id);
                handleSelectView('review');
              }}
              onNavigateView={(v) => handleSelectView(v)}
              onInspectAgent={(id) => setInspectedAgentId(id)}
            />
          )}

          {activeView === 'design-spec' && (
            <DesignSpecView
              theme={theme}
              onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              onNavigateView={(v) => handleSelectView(v)}
            />
          )}
        </main>

        {!isStandaloneWorktreeRoute && (
          <div className="hidden xl:block min-h-0 overflow-hidden">
            <RightPanel
              activeView={activeView}
              pullRequests={pullRequests}
              activePr={activePr}
              onSelectPr={setActivePrId}
              sharedFiles={SHARED_WORKSPACE_FILES}
              onInspectSharedFile={handleInspectSharedFile}
              onApplyRecommendation={handleApplyRecommendation}
              onSelectView={(v) => handleSelectView(v)}
            />
          </div>
        )}
      </div>

      {/* Mobile Left Slide-Over Drawer */}
      {!isStandaloneWorktreeRoute && leftDrawerOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="animate-backdrop-in fixed inset-0 bg-black/50"
            onClick={() => setLeftDrawerOpen(false)}
          />
          <div className="animate-drawer-left relative w-72 max-w-[85vw] h-full z-10">
            <button
              type="button"
              onClick={() => setLeftDrawerOpen(false)}
              aria-label="Close left drawer"
              className="absolute top-3 right-3 z-20 p-1.5 rounded-md bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
            <LeftSidebar
              channels={channels}
              activeChannelId={activeChannelId}
              onSelectChannel={(id) => {
                setActiveChannelId(id);
                setReplyingTo(null);
                setChannels((prev) =>
                  prev.map((c) => (c.id === id ? { ...c, unreadCount: 0 } : c))
                );
                setLeftDrawerOpen(false);
              }}
              agents={agents}
              activeAgentId={activeAgentId}
              onMentionAgent={handleMentionAgent}
              onOpenDirectChat={handleOpenDirectChat}
              onOpenSandbox={(id) => handleSelectView('sandbox', id)}
              onOpenCreateWorkspace={(id) => {
                setLeftDrawerOpen(false);
                setCreateWorkspaceAgentId(id);
              }}
              onInspectAgent={(id) => {
                setLeftDrawerOpen(false);
                setInspectedAgentId(id);
              }}
              onChangePermission={handleChangePermission}
              activeView={activeView}
              onSelectView={(v) => handleSelectView(v)}
              onOpenRoleManagerModal={() => {
                setLeftDrawerOpen(false);
                setRoleManagerModalOpen(true);
              }}
              theme={theme}
              onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            />
          </div>
        </div>
      )}

      {/* Tablet & Mobile Right Slide-Over Drawer */}
      {!isStandaloneWorktreeRoute && rightDrawerOpen && (
        <div className="fixed inset-0 z-40 xl:hidden flex justify-end">
          <div
            className="animate-backdrop-in fixed inset-0 bg-black/50"
            onClick={() => setRightDrawerOpen(false)}
          />
          <div className="animate-drawer-right relative w-80 max-w-[88vw] h-full z-10">
            <button
              type="button"
              onClick={() => setRightDrawerOpen(false)}
              aria-label="Close right drawer"
              className="absolute top-3 right-3 z-20 p-1.5 rounded-md bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
            <RightPanel
              activeView={activeView}
              pullRequests={pullRequests}
              activePr={activePr}
              onSelectPr={(id) => {
                setActivePrId(id);
                setRightDrawerOpen(false);
              }}
              sharedFiles={SHARED_WORKSPACE_FILES}
              onInspectSharedFile={handleInspectSharedFile}
              onApplyRecommendation={handleApplyRecommendation}
              onSelectView={(v) => handleSelectView(v)}
            />
          </div>
        </div>
      )}

      <NewSessionModal
        isOpen={summonModalOpen}
        agents={agents}
        onClose={() => setSummonModalOpen(false)}
        onCreateSession={handleCreateSession}
      />

      <RoleManagerModal
        isOpen={roleManagerModalOpen}
        agents={agents}
        onClose={() => setRoleManagerModalOpen(false)}
        onToggleModelInWorkspace={handleToggleModelInWorkspace}
        onChangePermission={handleChangePermission}
        onInspectAgent={(id) => setInspectedAgentId(id)}
      />

      <AgentDetailModal
        agent={inspectedAgent}
        sharedFiles={SHARED_WORKSPACE_FILES}
        onClose={() => setInspectedAgentId(null)}
        onEnterWorkspace={(id) => handleSelectView('sandbox', id)}
        onStartChat={handleOpenDirectChat}
        onMentionInCouncil={(handle) => {
          const firstGroup = channels.find((c) => !c.isDirect);
          if (firstGroup && activeChannel.isDirect) {
            setActiveChannelId(firstGroup.id);
          }
          handleMentionAgent(handle);
        }}
        onChangePermission={handleChangePermission}
      />

      <CreateWorkspaceModal
        isOpen={createWorkspaceAgentId !== null}
        agents={agents}
        initialAgentId={createWorkspaceAgentId}
        onClose={() => setCreateWorkspaceAgentId(null)}
        onCreateWorkspace={handleCreateAiWorkspace}
      />
    </div>
  );
}
