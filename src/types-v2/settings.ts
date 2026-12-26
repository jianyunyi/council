import { WorkspacePermission } from './council';

export type SettingsCategory =
  | 'commonly'
  | 'appearance'
  | 'chat'
  | 'providers'
  | 'sandbox'
  | 'gantt'
  | 'account';

export interface UserAccount {
  id: string;
  name: string;
  handle: string;
  email: string;
  role: string;
  createdAt: string;
}

export interface AiProviderConfig {
  id: string;
  name: string;
  modelKey: string;
  agentId?: string;
  endpoint: string;
  envRef: string;
  defaultModel: string;
  availableModels: string[];
  maxConcurrency: number;
  connected: boolean;
  isCustom?: boolean;
  description: string;
}

export interface WorkspaceSettings {
  // Appearance & Motion
  density: 'compact' | 'comfortable';
  fontSize: number;
  tabularNums: boolean;
  playIntroOnLaunch: boolean;
  reduceMotion: boolean;

  // Council Chat & @Mention
  defaultQuorumMode: 'quorum-4' | 'lead-only' | 'round-robin';
  streamImplicitSteps: boolean;
  inlineCodeDiff: boolean;
  sendOnEnter: boolean;
  readReceipts: boolean;
  replyLanguage: 'zh-CN' | 'en-US' | 'auto';

  // Sandbox & Permissions
  defaultPermission: WorkspacePermission;
  requirePrApproval: boolean;
  worktreeRoot: string;
  autoRunTests: boolean;
  terminalHistoryLimit: number;

  // Agent Gantt
  waitWasteThresholdSec: number;
  autoSuggestParallel: boolean;
  showCostDelta: boolean;

  // Magpie Gateway
  magpieBaseUrl: string;
  requestTimeoutSec: number;
  sseBufferSize: number;
}

export const DEFAULT_SETTINGS: WorkspaceSettings = {
  density: 'comfortable',
  fontSize: 13,
  tabularNums: true,
  playIntroOnLaunch: true,
  reduceMotion: false,

  defaultQuorumMode: 'quorum-4',
  streamImplicitSteps: true,
  inlineCodeDiff: true,
  sendOnEnter: true,
  readReceipts: true,
  replyLanguage: 'zh-CN',

  defaultPermission: 'read',
  requirePrApproval: true,
  worktreeRoot: '.council-sandboxes/',
  autoRunTests: true,
  terminalHistoryLimit: 2000,

  waitWasteThresholdSec: 5,
  autoSuggestParallel: true,
  showCostDelta: true,

  magpieBaseUrl: 'http://localhost:3100/v1/magpie',
  requestTimeoutSec: 60,
  sseBufferSize: 512,
};

export const DEFAULT_PROVIDERS: AiProviderConfig[] = [
  {
    id: 'prov-deepseek',
    name: 'DeepSeek',
    modelKey: 'deepseek',
    agentId: 'ag-deepseek',
    endpoint: 'magpie://deepseek-r1',
    envRef: 'MAGPIE_DEEPSEEK_KEY',
    defaultModel: 'DeepSeek R1',
    availableModels: ['DeepSeek R1', 'DeepSeek V3', 'DeepSeek Coder V2'],
    maxConcurrency: 4,
    connected: true,
    description: '擅长首版系统架构提案、Go 并发引擎与推理分析',
  },
  {
    id: 'prov-openai',
    name: 'OpenAI (GPT)',
    modelKey: 'gpt',
    agentId: 'ag-gpt',
    endpoint: 'magpie://openai-gpt41',
    envRef: 'MAGPIE_OPENAI_KEY',
    defaultModel: 'GPT-4.1',
    availableModels: ['GPT-4.1', 'GPT-4.1 Mini', 'o3-mini'],
    maxConcurrency: 6,
    connected: true,
    description: '擅长代码审查、边界缺陷定位与环形缓冲区优化',
  },
  {
    id: 'prov-anthropic',
    name: 'Anthropic (Claude)',
    modelKey: 'claude',
    agentId: 'ag-claude',
    endpoint: 'magpie://anthropic-claude37',
    envRef: 'MAGPIE_ANTHROPIC_KEY',
    defaultModel: 'Claude 3.7 Sonnet',
    availableModels: ['Claude 3.7 Sonnet', 'Claude 3.5 Haiku'],
    maxConcurrency: 4,
    connected: true,
    description: '擅长安全边界评估、Rust/Tauri 沙盒权限审查与长上下文重构',
  },
  {
    id: 'prov-moonshot',
    name: 'Moonshot (Kimi)',
    modelKey: 'kimi',
    agentId: 'ag-kimi',
    endpoint: 'magpie://moonshot-kimi-k2',
    envRef: 'MAGPIE_MOONSHOT_KEY',
    defaultModel: 'Kimi k2',
    availableModels: ['Kimi k2', 'Kimi Long 128k'],
    maxConcurrency: 3,
    connected: true,
    description: '擅长长文档检索、技术演进趋势评估与 MCP/WASI Skill 生态研判',
  },
  {
    id: 'prov-google',
    name: 'Google (Gemini)',
    modelKey: 'gemini',
    agentId: 'ag-gemini',
    endpoint: 'magpie://google-gemini25',
    envRef: 'MAGPIE_GEMINI_KEY',
    defaultModel: 'Gemini 2.5 Pro',
    availableModels: ['Gemini 2.5 Pro', 'Gemini 2.5 Flash'],
    maxConcurrency: 5,
    connected: false,
    description: '擅长多模态上下文索引、超长代码仓库全景分析',
  },
];

export const SETTINGS_STORAGE_KEY = 'ai-council-settings-v1';
export const PROVIDERS_STORAGE_KEY = 'ai-council-providers-v1';
export const ACCOUNT_STORAGE_KEY = 'ai-council-account-v1';
