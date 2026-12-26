export interface FetchModelsResult {
  ok: true;
  models: string[];
  resolvedUrl: string;
}

export interface FetchModelsError {
  ok: false;
  error: string;
}

function buildCandidateModelUrls(rawBaseUrl: string): string[] {
  const trimmed = rawBaseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return [];

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : trimmed.startsWith('localhost') || trimmed.startsWith('127.0.0.1')
    ? `http://${trimmed}`
    : `https://${trimmed}`;

  if (/\/(models|tags)$/i.test(withProtocol)) {
    return [withProtocol];
  }

  const stripped = withProtocol.replace(/\/chat\/completions$/i, '');
  const candidates = [`${stripped}/models`];

  if (!/\/v\d+(beta)?$/i.test(stripped)) {
    candidates.push(`${stripped}/v1/models`);
  }

  if (/11434|ollama/i.test(stripped)) {
    const rootOrigin = stripped.replace(/\/v1$/i, '');
    candidates.push(`${rootOrigin}/api/tags`);
  }

  return Array.from(new Set(candidates));
}

function extractModelsFromPayload(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as Record<string, unknown>;

  const ids: string[] = [];

  // OpenAI / DeepSeek / Qwen / Moonshot / Grok / OpenRouter: { data: [{ id: "..." }] }
  if (Array.isArray(obj.data)) {
    for (const item of obj.data) {
      if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
        ids.push((item as { id: string }).id.trim());
      } else if (typeof item === 'string') {
        ids.push(item.trim());
      }
    }
  }

  // Ollama (/api/tags) or Google Gemini native ({ models: [{ name: "models/gemini-..." }] })
  if (Array.isArray(obj.models)) {
    for (const item of obj.models) {
      if (item && typeof item === 'object') {
        const rec = item as { id?: unknown; name?: unknown; model?: unknown };
        const raw =
          typeof rec.id === 'string'
            ? rec.id
            : typeof rec.model === 'string'
            ? rec.model
            : typeof rec.name === 'string'
            ? rec.name
            : '';
        if (raw) {
          ids.push(raw.replace(/^models\//, '').trim());
        }
      } else if (typeof item === 'string') {
        ids.push(item.trim());
      }
    }
  }

  // Bare array response
  if (Array.isArray(payload)) {
    for (const item of payload) {
      if (typeof item === 'string') ids.push(item.trim());
      else if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
        ids.push((item as { id: string }).id.trim());
      }
    }
  }

  return Array.from(new Set(ids.filter(Boolean))).sort((a, b) => a.localeCompare(b));
}

export async function fetchAvailableModelsFromApi(
  rawBaseUrl: string,
  apiKey?: string
): Promise<FetchModelsResult | FetchModelsError> {
  const candidates = buildCandidateModelUrls(rawBaseUrl);
  if (candidates.length === 0) {
    return { ok: false, error: '请先输入有效的 API Base URL（如 https://api.openai.com/v1）' };
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  const cleanKey = apiKey?.trim();
  if (cleanKey) {
    headers.Authorization = `Bearer ${cleanKey}`;
  }

  let lastError = '未能从该端点读取可用模型列表';

  for (const url of candidates) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 12000);
      const res = await fetch(url, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      window.clearTimeout(timer);

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            error: `鉴权失败 (HTTP ${res.status})：请检查 API Key 是否有效或具备读取模型列表权限`,
          };
        }
        lastError = `请求 ${url} 返回 HTTP ${res.status}`;
        continue;
      }

      const data = await res.json();
      const models = extractModelsFromPayload(data);
      if (models.length === 0) {
        lastError = `${url} 响应成功，但未解析出模型列表（期望 data[].id 或 models[].name）`;
        continue;
      }

      return { ok: true, models, resolvedUrl: url };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        lastError = `连接 ${url} 超时（>12s），请确认服务可达`;
      } else if (err instanceof TypeError) {
        lastError = `无法直连 ${url}（可能受浏览器 CORS 跨域策略限制，或本地地址未开启跨域/未启动）`;
      } else {
        lastError = err instanceof Error ? err.message : '未知网络错误';
      }
    }
  }

  return { ok: false, error: lastError };
}
