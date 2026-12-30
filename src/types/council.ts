export type WorkspaceView = 'deliberation' | 'review' | 'sandbox' | 'worktrees' | 'browser';

export type ThemeMode = 'light' | 'dark';

export type CouncilPhase = 'proposal' | 'review' | 'evaluation' | 'consensus';

export type AgentStatus = 'ready' | 'deliberating' | 'waiting-approval' | 'completed';

export type WorkspacePermission = 'read' | 'write-approved';

export interface SandboxFile {
  path: string;
  language: string;
  content: string;
  modified?: boolean;
}

export interface DiffLine {
  type: 'context' | 'add' | 'remove' | 'hunk';
  oldLine?: number;
  newLine?: number;
  content: string;
}

export interface SandboxDiffFile {
  filePath: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
}

export interface AgentSandbox {
  branch: string;
  runtimeLabel: string;
  previewTitle: string;
  previewEndpoint: string;
  previewStatus: string;
  uploadedToShared: boolean;
  files: SandboxFile[];
  diffs: SandboxDiffFile[];
  terminalLogs: string[];
}

export interface AgentMember {
  id: string;
  handle: string;
  name: string;
  role: string;
  model: string;
  provider: string;
  modelRoute: string;
  enabledInWorkspace: boolean;
  permission: WorkspacePermission;
  accentHex: string;
  avatarBgClass: string;
  avatarTextClass: string;
  status: AgentStatus;
  worktree: string;
  tokensUsed: number;
  avgLatencySec: number;
  sandbox: AgentSandbox;
  workspaces?: AgentSandbox[];
}

export interface SharedWorkspaceFile {
  id: string;
  path: string;
  stack: 'React / Next.js' | 'NestJS / Node.js' | 'Go Engine' | 'Tauri / Rust';
  lastEditedBy: string;
  updatedAt: string;
  writableBy: string[];
}

export interface ChannelItem {
  id: string;
  name: string;
  topic: string;
  unreadCount?: number;
  activePhase: CouncilPhase;
  linkedPrNumber?: number;
  isDirect?: boolean;
  isUserWorkspace?: boolean;
  workspaceId?: string;
  agentId?: string;
}

export interface UserWorkspace {
  id: string;
  name: string;
  description: string;
  rootPath: string;
  branch: string;
  primaryChannelId: string;
  accentHex: string;
  createdAt: string;
  sessions?: Array<{ id: string; topic: string; updatedAt?: string }>;
}

export interface MessageReplyRef {
  id: string;
  senderHandle: string;
  preview: string;
}

export interface AgentHandoffData {
  targetAgentId: string;
  targetHandle: string;
  targetName: string;
  targetModel: string;
  task: string;
  status: 'dispatched' | 'completed';
}

export interface AgentDelegatedFrom {
  agentId?: string;
  senderHandle: string;
  senderName: string;
  task: string;
}

export interface ToolCallTrace {
  id?: string;
  name: string;
  status: 'running' | 'done' | 'error';
  summary?: string;
  error?: string;
}

export interface DeliberationMessage {
  originalText?: string;
  id: string;
  channelId: string;
  senderType: 'human' | 'agent';
  senderName: string;
  senderHandle: string;
  model?: string;
  phase: CouncilPhase;
  timestamp: string;
  content: string;
  readReceipt?: 'sent' | 'read';
  pending?: boolean;
  replyTo?: MessageReplyRef;
  reaction?: string;
  stepsSummary?: string;
  workedFor?: string;
  steps?: StepItem[];
  toolCalls?: ToolCallTrace[];
  codeChange?: InlineCodeChange;
  artifact?: ArtifactCardData;
  approval?: ApprovalCardData;
  handoff?: AgentHandoffData;
  delegatedFrom?: AgentDelegatedFrom;
  isStreaming?: boolean;
  liveStreaming?: boolean;
  liveMeta?: {
    mode: 'live' | 'error' | 'demo' | 'budget';
    providerName?: string;
    modelUsed?: string;
    resolvedUrl?: string;
    errorReason?: string;
    attempts?: number;
    maxRetries?: number;
    retryable?: boolean;
  };
}

export interface SkillCommand {
  command: string;
  title: string;
  description: string;
  category: string;
}

export interface ReviewRecommendation {
  id: string;
  severity: 'critical' | 'warning' | 'suggestion';
  title: string;
  file: string;
  line: number;
  detail: string;
  proposedFix: string;
  applied?: boolean;
}

export interface PullRequestProgress {
  stage1Label: string;
  stage1Note: string;
  stage2Label: string;
  stage2Note: string;
  stage3Label: string;
  stage3Note: string;
  statusText: string;
  statusTone: 'success' | 'running' | 'warning' | 'error';
  routeProgress: number;
  countLabel: string;
  countValue: number;
  countUnit: string;
  checksPassed: number;
  checksTotal: number;
  metaRightLabel: string;
}

export interface PullRequestReviewEntry {
  agentHandle: string;
  model: string;
  summary: string;
  duration: string;
}

export interface PullRequestItem {
  id: string;
  number: number;
  title: string;
  branch: string;
  baseBranch: string;
  authorHandle: string;
  model: string;
  additions: number;
  deletions: number;
  updatedAt: string;
  status: 'open' | 'reviewing' | 'approved' | 'changes-requested';
  summary: string;
  findingsCount: number;
  recommendations: ReviewRecommendation[];
  diffs: SandboxDiffFile[];
  reviewTrail?: PullRequestReviewEntry[];
  source?: 'local' | 'github';
  taskStatus?: string;
  audit?: string;
  repo?: string;
  htmlUrl?: string;
  headSha?: string;
  changedFiles?: number;
  draft?: boolean;
  progress?: PullRequestProgress;
}

export interface WorktreeNode {
  id: string;
  label: string;
  branch: string;
  parentId: string | null;
  agentHandle: string;
  model: string;
  gitOp: 'branch' | 'commit' | 'pr' | 'merge';
  additions: number;
  deletions: number;
  timestamp: string;
  status: 'base' | 'active' | 'merged' | 'pending-approval';
  prNumber?: number;
  commitMessage: string;
}

export interface StepItem {
  id: string;
  label: string;
  status: 'done' | 'running' | 'pending';
  duration: string;
}

export interface InlineCodeChange {
  filePath: string;
  action: 'created' | 'modified' | 'preview';
  additions: number;
  deletions: number;
  snippet: string;
}

export interface ArtifactCardData {
  id: string;
  title: string;
  subtitle: string;
  targetView: WorkspaceView;
  actionLabel: string;
  meta: string;
}

export interface ApprovalCardData {
  id: string;
  title: string;
  description: string;
  targetBranch: string;
  agentHandle: string;
  model: string;
  riskNote: string;
  status: 'pending' | 'approved' | 'skipped';
}

