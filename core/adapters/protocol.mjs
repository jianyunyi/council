export function endpoint(base, provider = '', models = false) {
  const url = new URL(base);
  const host = url.hostname.toLowerCase();
  const isPrivateOrLocal =
    ['127.0.0.1', 'localhost', '[::1]'].includes(host) ||
    /^10\.\d+\.\d+\.\d+$/.test(host) ||
    /^192\.168\.\d+\.\d+$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host) ||
    /\.(local|internal|lan)$/.test(host) ||
    !host.includes('.');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isPrivateOrLocal)) {
    throw Error('仅允许 HTTPS 或本机/内网 HTTP');
  }
  if (url.username || url.password) {
    throw Error('网关地址不能包含账号或密码');
  }

  let path = url.pathname.replace(/\/+$/, '');
  const explicit = path
    .match(/\/(chat\/completions|messages|api\/chat|api\/tags|models)$/i)?.[1]
    .toLowerCase();
  let dialect = 'openai';
  if (explicit === 'messages') dialect = 'anthropic';
  else if (explicit?.startsWith('api/')) dialect = 'ollama';
  else if (explicit !== 'chat/completions') {
    if (url.hostname === 'api.anthropic.com' || /^(claude|anthropic)$/i.test(provider)) {
      dialect = 'anthropic';
    } else if (provider === 'ollama') {
      dialect = 'ollama';
    }
  }
  if (explicit) path = path.slice(0, -explicit.length - 1);
  if (dialect === 'ollama') {
    path = path.replace(/\/(v1|api)$/i, '');
    url.pathname = path + (models ? '/api/tags' : '/api/chat');
  } else {
    if (!explicit && !path && (provider || dialect === 'anthropic')) path = '/v1';
    url.pathname =
      path + (models ? '/models' : dialect === 'anthropic' ? '/messages' : '/chat/completions');
  }
  return { url, dialect };
}

export function redactSecret(text, secret) {
  if (!text) return text;
  let out = secret ? String(text).split(secret).join('[REDACTED]') : String(text);
  return out
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [REDACTED]')
    .replace(
      /(\b(?:api[_ -]?key|authorization|(?:access[_ -]?|refresh[_ -]?)?token|password|secret)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi,
      '$1[REDACTED]'
    );
}

export function buildChatPayload({ systemPrefix = '', context = '', request = '', model = '', maxTokens = 2048 }, dialect = 'openai') {
  const userContent = JSON.stringify({ context, request });
  const user = { role: 'user', content: userContent };
  if (dialect === 'anthropic') {
    return { model, stream: true, system: systemPrefix, messages: [user], max_tokens: maxTokens };
  }
  if (dialect === 'ollama') {
    return { model, stream: true, messages: [{ role: 'system', content: systemPrefix }, user], options: { num_predict: maxTokens } };
  }
  return { model, stream: true, messages: [{ role: 'system', content: systemPrefix }, user], max_tokens: maxTokens, stream_options: { include_usage: true } };
}
