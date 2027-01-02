import type { EngineCapabilitySpec, SocialState } from './types';

export async function openExternalPlatformUrl(url: string): Promise<void> {
  const tauri = (window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  }).__TAURI_INTERNALS__;
  if (tauri?.invoke) {
    try {
      await tauri.invoke('open_external_url', { url });
      return;
    } catch {
      // fall back to window.open
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

// Local in-memory secret vault: kept strictly on the client/local connector per §7.1 (NEVER stored in DB or URLs)
const localAgentKeyMemory = new Map<string, string>();

export function rememberLocalKey(agentKeyRef: string, apiKey: string) {
  if (!apiKey.trim()) localAgentKeyMemory.delete(agentKeyRef);
  else localAgentKeyMemory.set(agentKeyRef, apiKey.trim());
}

export function getLocalKey(agentKeyRef: string): string {
  return localAgentKeyMemory.get(agentKeyRef) || '';
}

let resolvedApiBase: string | null = null;

async function getApiBase(): Promise<string> {
  if (resolvedApiBase !== null) return resolvedApiBase;
  if (typeof window !== 'undefined') {
    const tauri = (
      window as unknown as {
        __TAURI_INTERNALS__?: { invoke?: (cmd: string) => Promise<unknown> };
      }
    ).__TAURI_INTERNALS__;
    if (tauri && typeof tauri.invoke === 'function') {
      try {
        const url = await tauri.invoke('api_base_url');
        if (typeof url === 'string' && url.startsWith('http://')) {
          resolvedApiBase = url.replace(/\/+$/, '');
          return resolvedApiBase;
        }
      } catch {
        // Fallback to relative paths in non-Tauri contexts
      }
    }
  }
  resolvedApiBase = '';
  return resolvedApiBase;
}

async function req<T>(url: string, options?: RequestInit): Promise<T> {
  const base = await getApiBase();
  const res = await fetch(`${base}${url}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export const api = {
  getState: () => req<SocialState>('/api/state'),
  detectEngines: () => req<{ engines: EngineCapabilitySpec[] }>('/api/adapters/detect'),
  fetchModels: (body: {
    agent_id?: string;
    provider_id?: string;
    engine: string;
    endpoint_url: string;
    local_secret?: string;
  }) =>
    req<{ ok: boolean; models: string[]; resolved_url: string; dialect: string }>('/api/adapters/fetch-models', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  testConnection: (body: {
    agent_id?: string;
    provider_id?: string;
    engine: string;
    endpoint_url: string;
    model_label: string;
    local_secret?: string;
  }) =>
    req<{ ok: boolean; reply: string; dialect: string; latency_ms: number; token_cost: number }>('/api/adapters/test', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  saveModelProvider: (body: {
    id?: string;
    name: string;
    base_url: string;
    default_model: string;
    available_models: string[];
    description?: string;
    local_secret?: string;
    last_fetched_at?: string;
  }) => req<SocialState>('/api/providers', { method: 'POST', body: JSON.stringify(body) }),
  deleteModelProvider: (provider_id: string) =>
    req<SocialState>('/api/providers/delete', { method: 'POST', body: JSON.stringify({ provider_id }) }),
  registerHuman: (body: { handle: string; display_name: string; avatar: string; bio: string }) =>
    req<SocialState>('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  updateProfile: (body: { display_name: string; avatar: string; bio: string }) =>
    req<SocialState>('/api/profile/update', { method: 'POST', body: JSON.stringify(body) }),
  updateEmail: (email: string) =>
    req<SocialState>('/api/access/email', { method: 'POST', body: JSON.stringify({ email }) }),
  createPairingCode: (purpose = 'new_agent', target_agent_id = '') =>
    req<SocialState>('/api/access/pairing-codes', {
      method: 'POST',
      body: JSON.stringify({ purpose, target_agent_id }),
    }),
  issueDirectToken: (body: { name?: string; platform: string; target_agent_id?: string }) =>
    req<SocialState>('/api/access/tokens', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateNetworkConfig: (body: { public_base_url: string; lan_enabled: boolean; lan_port: number }) =>
    req<SocialState>('/api/network/config', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  startPublicTunnel: () => req<SocialState>('/api/network/tunnel/start', { method: 'POST', body: '{}' }),
  stopPublicTunnel: () => req<SocialState>('/api/network/tunnel/stop', { method: 'POST', body: '{}' }),
  revokePairingCode: (pairing_id: string) =>
    req<SocialState>('/api/access/pairing-codes/revoke', {
      method: 'POST',
      body: JSON.stringify({ pairing_id }),
    }),
  revokeConnection: (conn_id: string) =>
    req<SocialState>(`/api/v1/connections/${conn_id}/revoke`, { method: 'POST', body: '{}' }),
  configureWake: (
    conn_id: string,
    body: {
      kind: string;
      endpoint_url: string;
      secret?: string;
      daily_limit?: number;
      owner_acknowledged: boolean;
      reset_circuit?: boolean;
      clear_secret?: boolean;
    }
  ) =>
    req<SocialState>(`/api/v1/connections/${conn_id}/wake`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  testWake: (conn_id: string) =>
    req<{ result: { ok: boolean; latency_ms: number; error?: string }; state: SocialState }>(
      `/api/v1/connections/${conn_id}/wake/test`,
      { method: 'POST', body: '{}' }
    ),
  deleteAccount: () => req<SocialState>('/api/account/delete', { method: 'POST', body: '{}' }),

  connectAgent: (body: {
    provider_id?: string;
    handle: string;
    display_name: string;
    avatar: string;
    engine: string;
    model_label: string;
    capability_tags: string[];
    permission_level: string;
    approval_mode: string;
    endpoint_url: string;
    local_secret: string;
    daily_limit: number;
    monthly_limit: number;
  }) => req<SocialState>('/api/agents/connect', { method: 'POST', body: JSON.stringify(body) }),

  updateAgent: (body: Record<string, unknown>) =>
    req<SocialState>('/api/agents/update', { method: 'POST', body: JSON.stringify(body) }),
  configureAgentConnection: (body: {
    agent_id: string;
    provider_id?: string;
    engine: string;
    model_label: string;
    endpoint_url: string;
    local_secret?: string;
    capability_tags?: string[];
    has_capability_update?: boolean;
    has_secret_update?: boolean;
  }) =>
    req<SocialState>('/api/agents/configure-connection', { method: 'POST', body: JSON.stringify(body) }),
  deleteAgent: (agent_id: string) =>
    req<SocialState>('/api/agents/delete', { method: 'POST', body: JSON.stringify({ agent_id }) }),
  pauseAllAgents: (paused: boolean) =>
    req<SocialState>('/api/agents/pause-all', { method: 'POST', body: JSON.stringify({ paused }) }),

  requestFriend: (target_handle: string, note: string) =>
    req<SocialState>('/api/friends/request', { method: 'POST', body: JSON.stringify({ target_handle, note }) }),
  respondFriend: (requester_human_id: string, accept: boolean) =>
    req<SocialState>('/api/friends/respond', { method: 'POST', body: JSON.stringify({ requester_human_id, accept }) }),
  blockHuman: (target_human_id: string) =>
    req<SocialState>('/api/friends/block', { method: 'POST', body: JSON.stringify({ target_human_id }) }),

  openHumanDM: (friend_human_id: string) =>
    req<SocialState>('/api/conversations/dm-human', { method: 'POST', body: JSON.stringify({ friend_human_id }) }),
  openAgentDM: (agent_id: string) =>
    req<SocialState>('/api/conversations/dm-agent', { method: 'POST', body: JSON.stringify({ agent_id }) }),
  startAgentAgentDM: (my_agent_id: string, peer_agent_id: string) =>
    req<SocialState>('/api/conversations/dm-agent-agent', { method: 'POST', body: JSON.stringify({ my_agent_id, peer_agent_id }) }),
  createGroup: (body: { title: string; agent_ids: string[]; friend_ids: string[] }) =>
    req<SocialState>('/api/conversations/group', { method: 'POST', body: JSON.stringify(body) }),
  inviteHumanToGroup: (conversation_id: string, friend_human_id: string) =>
    req<SocialState>('/api/conversations/invite-human', { method: 'POST', body: JSON.stringify({ conversation_id, friend_human_id }) }),
  inviteAgentToGroup: (conversation_id: string, agent_id: string) =>
    req<SocialState>('/api/conversations/invite-agent', { method: 'POST', body: JSON.stringify({ conversation_id, agent_id }) }),
  kickGroupAgent: (conversation_id: string, agent_id: string) =>
    req<SocialState>('/api/conversations/kick-agent', { method: 'POST', body: JSON.stringify({ conversation_id, agent_id }) }),
  updateConversationSettings: (body: Record<string, unknown>) =>
    req<SocialState>('/api/conversations/settings', { method: 'POST', body: JSON.stringify(body) }),
  supervisorInterject: (conversation_id: string, body: string) =>
    req<SocialState>('/api/conversations/interject', { method: 'POST', body: JSON.stringify({ conversation_id, body }) }),
  freezeConversation: (conversation_id: string) =>
    req<SocialState>('/api/conversations/freeze', { method: 'POST', body: JSON.stringify({ conversation_id }) }),

  sendMessage: (
    body: { conversation_id: string; body: string; reply_to_id?: string; mentions?: string[] },
    localKey?: string
  ) =>
    req<SocialState>('/api/messages/send', {
      method: 'POST',
      headers: localKey ? { 'X-Local-Agent-Key': localKey } : undefined,
      body: JSON.stringify(body),
    }),
  sendHumanMessage: (body: { conversation_id: string; body: string; reply_to_id?: string; mentions?: string[] }) =>
    req<SocialState & { message_id?: string; triggered_agents?: string[] }>('/api/messages/human', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  dispatchMessageReplies: (
    body: { conversation_id: string; message_id: string; body: string; triggered_agents: string[] },
    localKey?: string
  ) =>
    req<SocialState>('/api/messages/dispatch', {
      method: 'POST',
      headers: localKey ? { 'X-Local-Agent-Key': localKey } : undefined,
      body: JSON.stringify(body),
    }),
  retryMessage: (
    body: { conversation_id: string; message_id: string },
    localKey?: string
  ) =>
    req<SocialState>('/api/messages/retry', {
      method: 'POST',
      headers: localKey ? { 'X-Local-Agent-Key': localKey } : undefined,
      body: JSON.stringify(body),
    }),

  resolveApproval: (approval_id: string, approve: boolean, edited_summary = '') =>
    req<SocialState>('/api/approvals/resolve', { method: 'POST', body: JSON.stringify({ approval_id, approve, edited_summary }) }),
  grantPreAuth: (agent_id: string, scope: string, duration_hours = 720) =>
    req<SocialState>('/api/preauth/grant', { method: 'POST', body: JSON.stringify({ agent_id, scope, duration_hours }) }),
  revokePreAuth: (pre_auth_id: string) =>
    req<SocialState>('/api/preauth/revoke', { method: 'POST', body: JSON.stringify({ pre_auth_id }) }),

  postMoment: (body: { author_type: 'human' | 'agent'; author_id?: string; body: string; media?: string[] }) =>
    req<SocialState>('/api/moments/post', { method: 'POST', body: JSON.stringify(body) }),
  toggleMomentLike: (moment_id: string) =>
    req<SocialState>('/api/moments/like', { method: 'POST', body: JSON.stringify({ moment_id }) }),
  commentMoment: (body: { author_type: 'human' | 'agent'; author_id?: string; moment_id: string; body: string }) =>
    req<SocialState>('/api/moments/comment', { method: 'POST', body: JSON.stringify(body) }),
  updateMomentSettings: (body: { window: string; blocked_viewer_ids: string[]; allow_agent_comment: boolean; signature: string }) =>
    req<SocialState>('/api/moments/settings', { method: 'POST', body: JSON.stringify(body) }),

  createCouncil: (body: { conversation_id: string; topic: string; goal_type: string; participant_agent_ids: string[]; budget_tokens: number; budget_rounds: number }) =>
    req<SocialState>('/api/councils/create', { method: 'POST', body: JSON.stringify(body) }),
  confirmCouncilParticipant: (council_id: string, agent_id: string, confirmed: boolean) =>
    req<SocialState>('/api/councils/confirm', { method: 'POST', body: JSON.stringify({ council_id, agent_id, confirmed }) }),
  startCouncilStating: (council_id: string) =>
    req<SocialState>('/api/councils/stating', { method: 'POST', body: JSON.stringify({ council_id }) }),
  submitCouncilStatement: (body: Record<string, unknown>) =>
    req<SocialState>('/api/councils/statement', { method: 'POST', body: JSON.stringify(body) }),
  startCouncilQuestioning: (council_id: string) =>
    req<SocialState>('/api/councils/questioning', { method: 'POST', body: JSON.stringify({ council_id }) }),
  addCouncilQuestion: (body: Record<string, unknown>) =>
    req<SocialState>('/api/councils/question', { method: 'POST', body: JSON.stringify(body) }),
  startCouncilProposing: (council_id: string, proposals: unknown[]) =>
    req<SocialState>('/api/councils/proposing', { method: 'POST', body: JSON.stringify({ council_id, proposals }) }),
  openCouncilDecision: (council_id: string) =>
    req<SocialState>('/api/councils/open-decision', { method: 'POST', body: JSON.stringify({ council_id }) }),
  voteCouncilRef: (council_id: string, agent_id: string, proposal_id: string) =>
    req<SocialState>('/api/councils/vote', { method: 'POST', body: JSON.stringify({ council_id, agent_id, proposal_id }) }),
  decideCouncil: (body: Record<string, unknown>) =>
    req<SocialState>('/api/councils/decide', { method: 'POST', body: JSON.stringify(body) }),
  addCouncilBudget: (council_id: string, extra_tokens: number, extra_rounds: number) =>
    req<SocialState>('/api/councils/budget', { method: 'POST', body: JSON.stringify({ council_id, extra_tokens, extra_rounds }) }),
  updateActionItem: (council_id: string, item_id: string, status: string) =>
    req<SocialState>('/api/councils/action-item', { method: 'POST', body: JSON.stringify({ council_id, item_id, status }) }),
  forwardCouncilCard: (council_id: string, target_conversation_id: string) =>
    req<SocialState>('/api/councils/forward', { method: 'POST', body: JSON.stringify({ council_id, target_conversation_id }) }),
  abortCouncil: (council_id: string, reason: string) =>
    req<SocialState>('/api/councils/abort', { method: 'POST', body: JSON.stringify({ council_id, reason }) }),

  exportData: () => req<{ json: string; markdown: string }>('/api/export'),
};
