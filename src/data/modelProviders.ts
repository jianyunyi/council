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

export interface ParsedProviderImport {
  name?: string;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}

function normalizeImportedUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/[),.;]+$/, '');
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^(127\.0\.0\.1|localhost|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(trimmed)
      ? `http://${trimmed}`
      : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    let path = u.pathname.replace(/\/+$/, '');
    for (const suffix of ['/chat/completions', '/messages', '/models', '/api/chat', '/api/tags']) {
      if (path.toLowerCase().endsWith(suffix)) {
        path = path.slice(0, -suffix.length);
        break;
      }
    }
    u.pathname = path;
    u.search = '';
    u.hash = '';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return trimmed;
  }
}

function inferProviderName(baseUrl: string): string {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase().replace(/^api\./, '');
    if (!host) return '自定义供应商';
    if (host.includes('openrouter')) return 'OpenRouter';
    if (host.includes('deepseek')) return 'DeepSeek';
    if (host.includes('anthropic')) return 'Anthropic';
    if (host.includes('openai')) return 'OpenAI';
    if (host.includes('moonshot')) return 'Kimi (Moonshot)';
    if (host.includes('dashscope')) return '通义千问';
    if (host.includes('bigmodel')) return '智谱 GLM';
    if (host.includes('generativelanguage')) return 'Gemini';
    if (host.includes('siliconflow')) return 'SiliconFlow';
    if (host === '127.0.0.1' || host === 'localhost') return '本机模型服务';
    return host.split('.')[0] || host;
  } catch {
    return '自定义供应商';
  }
}

/**
 * Parses pasted provider links or snippets:
 * - Plain URL (`https://relay.example.com/v1`, `/v1/models`, `/v1/chat/completions`)
 * - Delimited `URL|sk-...` or `URL sk-...` or multi-line URL + Key
 * - JSON config (`base_url` / `baseUrl` / `endpoint`, `api_key` / `apiKey` / `key`, `name`, `model`)
 */
export function parseProviderImportInput(raw: string): ParsedProviderImport | null {
  const input = raw.trim();
  if (!input) return null;

  if (input.startsWith('{')) {
    try {
      const obj = JSON.parse(input) as Record<string, unknown>;
      const rawUrl = String(obj.base_url || obj.baseUrl || obj.apiBaseUrl || obj.endpoint || obj.url || '').trim();
      if (rawUrl) {
        const baseUrl = normalizeImportedUrl(rawUrl);
        return {
          name: String(obj.name || obj.provider || inferProviderName(baseUrl)).trim(),
          baseUrl,
          apiKey: String(obj.api_key || obj.apiKey || obj.key || obj.token || '').trim() || undefined,
          model: String(obj.default_model || obj.defaultModel || obj.model || '').trim() || undefined,
        };
      }
    } catch {
      // fall through to URL extraction
    }
  }

  const urlMatch = input.match(/https?:\/\/[^\s|,;"'<>]+/i);
  const keyMatch = input.match(/\b(sk-[A-Za-z0-9._-]{8,}|AIza[A-Za-z0-9_-]{12,}|Bearer\s+([^\s|,;"']+))/i);
  let baseUrl = '';
  if (urlMatch) {
    baseUrl = normalizeImportedUrl(urlMatch[0]);
  } else {
    const firstToken = input.split(/[\s|,]+/).find((p) => p.includes('.') || p.includes(':'));
    if (firstToken && !/^sk-/i.test(firstToken)) {
      baseUrl = normalizeImportedUrl(firstToken);
    }
  }
  const apiKey = keyMatch ? (keyMatch[2] || keyMatch[1] || '').trim() : undefined;
  if (!baseUrl && !apiKey) return null;
  return {
    name: baseUrl ? inferProviderName(baseUrl) : undefined,
    baseUrl: baseUrl || undefined,
    apiKey,
  };
}
