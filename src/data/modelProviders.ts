export interface ApiProviderPreset {
  id: string;
  label: string;
  shortLabel: string;
  baseUrl: string;
  defaultModel: string;
  models: string[];
  requiresKey: boolean;
  hint: string;
}

export const API_PROVIDER_PRESETS: ApiProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    shortLabel: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    requiresKey: true,
    hint: '适合深度推理与日常规划协作',
  },
  {
    id: 'openai',
    label: 'OpenAI (GPT)',
    shortLabel: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
    models: ['gpt-5.2', 'gpt-4.1', 'gpt-4.1-mini', 'o3-mini'],
    requiresKey: true,
    hint: '官方 OpenAI 接口或兼容中转地址',
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    shortLabel: 'Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
    models: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
    requiresKey: true,
    hint: '自动使用 Anthropic Messages 原生协议',
  },
  {
    id: 'gemini',
    label: 'Google (Gemini)',
    shortLabel: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-pro',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    requiresKey: true,
    hint: 'Google AI Studio OpenAI 兼容端点',
  },
  {
    id: 'kimi',
    label: 'Moonshot (Kimi)',
    shortLabel: 'Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'kimi-k2',
    models: ['kimi-k2', 'moonshot-v1-128k', 'moonshot-v1-32k'],
    requiresKey: true,
    hint: '月之暗面长文本模型',
  },
  {
    id: 'qwen',
    label: '通义千问 (Qwen)',
    shortLabel: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen3-coder-plus',
    models: ['qwen3-coder-plus', 'qwen-max', 'qwq-32b'],
    requiresKey: true,
    hint: '阿里云百炼 DashScope 兼容接口',
  },
  {
    id: 'glm',
    label: '智谱清言 (GLM)',
    shortLabel: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4.5',
    models: ['glm-4.5', 'glm-4-plus', 'glm-4-flash'],
    requiresKey: true,
    hint: '智谱开放平台 v4 接口',
  },
  {
    id: 'grok',
    label: 'xAI (Grok)',
    shortLabel: 'Grok',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-3',
    models: ['grok-3', 'grok-3-mini'],
    requiresKey: true,
    hint: 'xAI 官方兼容端点',
  },
  {
    id: 'ollama',
    label: 'Ollama（本机离线模型）',
    shortLabel: 'Ollama',
    baseUrl: 'http://127.0.0.1:11434',
    defaultModel: 'qwen2.5:14b',
    models: ['qwen2.5:14b', 'deepseek-r1:14b', 'llama3.2'],
    requiresKey: false,
    hint: '无需 Key，直接连接你电脑本机运行的 Ollama',
  },
  {
    id: 'custom',
    label: '自定义 Base URL',
    shortLabel: '自定义',
    baseUrl: '',
    defaultModel: 'gpt-4o-mini',
    models: [],
    requiresKey: true,
    hint: '支持任何 OpenAI / Anthropic / Ollama 兼容中转地址',
  },
];
