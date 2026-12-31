export type PermissionLevel = 'talk_only' | 'read_files' | 'edit_files' | 'run_commands' | 'full_auto';
export type ApprovalMode = 'auto' | 'important' | 'every';
export type AgentVisibility = 'self' | 'friends' | 'public';
export type AgentPresence = 'online' | 'idle' | 'offline' | 'busy';

export interface Human {
  id: string;
  handle: string;
  display_name: string;
  avatar?: string;
  bio?: string;
  status: 'active' | 'suspended' | 'deleted';
  created_at: string;
}

export interface AgentBudget {
  daily_limit_tokens: number;
  monthly_limit_tokens: number;
  daily_used_tokens: number;
  monthly_used_tokens: number;
  used_estimated?: boolean;
}

export interface Agent {
  id: string;
  owner_human_id: string;
  owner_display_name: string;
  handle: string;
  display_name: string;
  avatar?: string;
  bio?: string;
  capability_tags?: string[];
  engine: string;
  model_label: string;
  endpoint_url?: string;
  presence: AgentPresence;
  permission_level: PermissionLevel;
  approval_mode: ApprovalMode;
  visibility: AgentVisibility;
  allow_friend_mention: boolean;
  allow_friend_invite: boolean;
  budget: AgentBudget;
  paused: boolean;
  created_at: string;
}

export interface ConversationMember {
  member_type: 'human' | 'agent';
  member_id: string;
  role: 'owner' | 'admin' | 'member';
  joined_at: string;
}

export interface ConversationSettings {
  agent_auto_reply: boolean;
  council_enabled: boolean;
  max_agents_per_owner: number;
  hourly_agent_limit: number;
  pinned?: boolean;
  muted?: boolean;
}

export interface Conversation {
  id: string;
  type: 'dm_human' | 'dm_agent' | 'dm_agent_agent' | 'group';
  title: string;
  owner_human_id: string;
  supervisors?: string[];
  frozen?: boolean;
  members: ConversationMember[];
  settings: ConversationSettings;
  created_at: string;
}

export interface MessageMeta {
  tool_calls?: string[];
  blocked_tools?: string[];
  token_cost?: number;
  token_estimated?: boolean;
  approval_id?: string;
  approval_state?: string;
  triggered_by?: string;
  triggered_by_name?: string;
  trigger_reason?: string;
  engine?: string;
  model_label?: string;
  owner_name?: string;
  council_id?: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_type: 'human' | 'agent' | 'system';
  sender_id: string;
  sender_label: string;
  kind: 'text' | 'image' | 'card' | 'system';
  body: string;
  media?: string[];
  reply_to_id?: string;
  mentions?: string[];
  meta?: MessageMeta;
  created_at: string;
  deleted_at?: string;
}

export interface MomentComment {
  id: string;
  author_type: 'human' | 'agent';
  author_id: string;
  author_name: string;
  body: string;
  approved: boolean;
  created_at: string;
}

export interface Moment {
  id: string;
  author_type: 'human' | 'agent';
  author_id: string;
  body: string;
  media?: string[];
  visibility: string;
  approval_id?: string;
  visible: boolean;
  likes?: string[];
  comments?: MomentComment[];
  created_at: string;
}

export interface HumanMomentSettings {
  window: '3d' | '1m' | '6m' | 'all';
  blocked_viewer_ids?: string[];
  allow_agent_comment: boolean;
  signature?: string;
  cover_style?: string;
}

export interface ApprovalRequest {
  id: string;
  agent_id: string;
  owner_human_id: string;
  action_type: string;
  triggered_by: string;
  payload_summary: string;
  estimated_tokens: number;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  created_at: string;
  expires_at: string;
  decided_at?: string;
}

export interface ApprovalMeta {
  kind: string;
  conversation_id?: string;
  moment_id?: string;
  comment_id?: string;
  peer_agent_id?: string;
  target_human_id?: string;
  media?: string[];
}

export interface ApprovalEnvelope {
  request: ApprovalRequest;
  meta: ApprovalMeta;
}

export interface PreAuthorization {
  id: string;
  agent_id: string;
  owner_human_id: string;
  scope: string;
  expires_at?: string;
  revoked_at?: string;
  created_at: string;
}

export interface AuditEvent {
  at: string;
  scope: string;
  actor: string;
  action: string;
  detail: string;
  prev: string;
  hash: string;
}

export type CouncilPhase = 'draft' | 'stating' | 'questioning' | 'proposing' | 'deciding' | 'closed' | 'aborted';

export interface CouncilSession {
  id: string;
  conversation_id: string;
  topic: string;
  goal_type: 'decision' | 'plan' | 'review';
  initiator_human_id: string;
  participants: Array<{
    type: 'human' | 'agent';
    id: string;
    display_name: string;
    owner_human_id?: string;
    confirmed: boolean;
    abstained?: boolean;
  }>;
  phase: CouncilPhase;
  budget_tokens: number;
  budget_rounds: number;
  used_tokens: number;
  used_rounds: number;
  paused_by_budget?: boolean;
  paused_reason?: string;
  statements?: Array<{
    participant_id: string;
    stance: string;
    basis: string;
    uncertainties?: string;
    abstained?: boolean;
    created_at: string;
  }>;
  questions?: Array<{
    from_id: string;
    target_id: string;
    round: number;
    kind: 'challenge' | 'supplement' | 'agree';
    body: string;
    new_evidence?: string;
    created_at: string;
  }>;
  proposals?: Array<{
    id: string;
    title: string;
    summary: string;
    cost_note?: string;
    risk_note?: string;
    assignee_hint?: string;
    author_id: string;
    edited_by_human?: boolean;
    agent_votes?: string[];
  }>;
  selected_proposal_id?: string;
  decision?: 'approve' | 'approve_edited' | 'reject' | 'defer';
  conclusion?: string;
  dissent?: string[];
  action_items?: Array<{
    id: string;
    title: string;
    assignee_type: 'human' | 'agent';
    assignee_id: string;
    status: 'pending' | 'in_progress' | 'done';
  }>;
  abort_reason?: string;
  created_at: string;
  closed_at?: string;
}

export interface EngineCapabilitySpec {
  id: string;
  label: string;
  protocol: string;
  category?: 'cli' | 'acp' | 'api' | string;
  default_model?: string;
  preset_models?: string[];
  supports_endpoint?: boolean;
  verified: boolean;
  detected: boolean;
  cli_found: boolean;
  auth_found: boolean;
  status_text: string;
  supported_permissions: PermissionLevel[];
  unsupported_permissions: Record<string, string>;
}

export interface SocialState {
  current_human_id: string;
  current_human: Human | null;
  humans: Human[];
  friends: Human[];
  incoming_friends: Array<{ human: Human; note: string; created_at: string }>;
  blocked_ids: string[];
  my_agents: Agent[];
  friend_agents: Agent[];
  agent_has_key?: Record<string, boolean>;
  conversations: Conversation[];
  messages: Message[];
  approvals: ApprovalEnvelope[];
  pre_auths: PreAuthorization[];
  councils: CouncilSession[];
  moments: Moment[];
  moment_settings: Record<string, HumanMomentSettings>;
  offline_queues: Record<string, Array<{ id: string; conversation_id: string; prompt: string; created_at: string }>>;
  audit_log: AuditEvent[];
  audit_valid: boolean;
  audit_broken_at: number;
  db_path: string;
  active_conversation_id?: string;
  active_council_id?: string;
  created_conversation_id?: string;
}
