import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const SUPPORTED_PLATFORMS = [
  'muse',
  'chatgpt',
  'claude',
  'claude_code',
  'codex',
  'grok',
  'cursor',
  'copilot',
  'deepseek',
  'gemini',
  'doubao',
  'qwen',
  'kimi',
  'trae',
  'workbuddy',
  'pi',
  'manus',
  'openclaw',
  'gemini_cli',
  'custom_acp',
  'openai_compatible',
  'other',
];

export const PERMISSION_LEVELS = [
  'talk_only',
  'read_files',
  'edit_files',
  'run_commands',
  'full_auto',
];

export const ENGINE_SPECS = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    protocol: 'acp / claude-agent-sdk',
    category: 'cli',
    defaultModel: 'claude-sonnet-4-5',
    commands: ['claude'],
    authPaths: [path.join(homedir(), '.claude')],
    supportedPermissions: ['talk_only', 'read_files', 'edit_files', 'run_commands', 'full_auto'],
    unsupportedPermissions: {},
    verified: true,
  },
  {
    id: 'codex',
    label: 'Codex CLI',
    protocol: 'acp / codex-sdk',
    category: 'cli',
    defaultModel: 'gpt-5.2',
    commands: ['codex'],
    authPaths: [path.join(homedir(), '.codex')],
    supportedPermissions: ['talk_only', 'read_files', 'edit_files', 'run_commands'],
    unsupportedPermissions: {
      full_auto: 'Codex 社交场景默认不允许绕过沙盒审批',
    },
    verified: true,
  },
  {
    id: 'gemini-cli',
    label: 'Gemini CLI',
    protocol: 'acp / gemini-cli',
    category: 'cli',
    defaultModel: 'gemini-2.5-pro',
    commands: ['gemini'],
    authPaths: [path.join(homedir(), '.gemini')],
    supportedPermissions: ['talk_only', 'read_files', 'edit_files', 'run_commands'],
    unsupportedPermissions: {
      full_auto: 'Gemini CLI 社交场景默认不允许绕过确认审批',
    },
    verified: true,
  },
  {
    id: 'kimi',
    label: 'Kimi CLI / Moonshot',
    protocol: 'kimi-cli / openai-compatible',
    category: 'cli',
    defaultModel: 'kimi-k2',
    commands: ['kimi'],
    authPaths: [path.join(homedir(), '.kimi')],
    supportedPermissions: ['talk_only', 'read_files', 'edit_files'],
    unsupportedPermissions: {
      run_commands: 'Kimi CLI 命令执行权限尚未实测，已禁用',
      full_auto: 'Kimi CLI 全自动权限尚未实测，已禁用',
    },
    verified: false,
  },
  {
    id: 'workbuddy',
    label: 'WorkBuddy',
    protocol: 'workbuddy-sdk',
    category: 'cli',
    defaultModel: 'workbuddy-default',
    commands: ['workbuddy'],
    authPaths: [path.join(homedir(), '.workbuddy')],
    supportedPermissions: ['talk_only', 'read_files', 'edit_files'],
    unsupportedPermissions: {
      run_commands: '当前适配器未映射宿主命令执行权限',
      full_auto: '当前适配器未映射全自动权限',
    },
    verified: false,
  },
  {
    id: 'pi',
    label: 'Pi',
    protocol: 'cli-pty',
    category: 'cli',
    defaultModel: 'pi-agent',
    commands: ['pi'],
    authPaths: [path.join(homedir(), '.pi')],
    supportedPermissions: ['talk_only', 'read_files'],
    unsupportedPermissions: {
      edit_files: '尚未实测文件写入权限映射，已禁用',
      run_commands: '尚未实测命令执行权限映射，已禁用',
      full_auto: '尚未实测全自动权限映射，已禁用',
    },
    verified: false,
  },
  {
    id: 'custom-acp',
    label: '自定义 ACP 引擎',
    protocol: 'acp-stdio',
    category: 'acp',
    defaultModel: 'custom-acp',
    commands: ['acp'],
    authPaths: [],
    supportedPermissions: ['talk_only', 'read_files'],
    unsupportedPermissions: {
      edit_files: '通用 ACP 默认仅开放对话与只读核验',
      run_commands: '通用 ACP 需按具体客户端能力单独适配命令权限',
      full_auto: '通用 ACP 暂不允许全自动授权',
    },
    verified: false,
  },
  {
    id: 'openai-compatible',
    label: '云端 / 本机模型 API（兼容全部主流模型）',
    protocol: 'http-openai-compatible / anthropic / ollama',
    category: 'api',
    defaultModel: 'gpt-4o-mini',
    commands: [],
    authPaths: [],
    supportedPermissions: ['talk_only'],
    unsupportedPermissions: {
      read_files: '纯接口协议无本机文件读取能力',
      edit_files: '纯接口协议无本机文件编辑能力',
      run_commands: '纯接口协议无终端/命令执行能力',
      full_auto: '纯接口协议仅支持 talk_only',
    },
    verified: true,
  },
];

async function commandAvailable(cmd) {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  try {
    const { stdout } = await execFileAsync(probe, [cmd], { timeout: 1500, windowsHide: true });
    return Boolean(stdout && stdout.trim());
  } catch {
    return false;
  }
}

/**
 * Detect locally installed/logged-in BYOA agent engines (§3.5 / §7.2).
 * Keys & credentials never leave the local machine (§7.1).
 */
export async function detectLocalEngines(customProbe) {
  const probeFn = customProbe ?? commandAvailable;
  const results = [];
  for (const spec of ENGINE_SPECS) {
    let cliFound = false;
    for (const cmd of spec.commands) {
      if (await probeFn(cmd)) {
        cliFound = true;
        break;
      }
    }
    const authFound = spec.authPaths.some((p) => existsSync(p));
    const detected = spec.id === 'openai-compatible' ? true : cliFound || authFound;
    results.push({
      id: spec.id,
      label: spec.label,
      protocol: spec.protocol,
      detected,
      cliFound,
      authFound,
      verified: spec.verified,
      statusText:
        spec.id === 'openai-compatible'
          ? '始终可用（仅 talk_only，无文件能力）'
          : detected
            ? spec.verified
              ? '已探测本机环境'
              : '已探测（适配器规划中 / 未实测）'
            : '未检测到本机登录或 CLI',
      supportedPermissions: spec.supportedPermissions,
      unsupportedPermissions: spec.unsupportedPermissions,
    });
  }
  return results;
}

/**
 * Validates that a requested permission level can be mapped cleanly to the selected engine (§6.1).
 */
export function validateEnginePermission(engineId, requestedPermission) {
  const spec = ENGINE_SPECS.find((s) => s.id === engineId);
  if (!spec) {
    return { allowed: false, reason: `未知引擎类型: ${engineId}` };
  }
  if (!PERMISSION_LEVELS.includes(requestedPermission)) {
    return { allowed: false, reason: `无效权限档位: ${requestedPermission}` };
  }
  if (spec.supportedPermissions.includes(requestedPermission)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: spec.unsupportedPermissions[requestedPermission] || `${spec.label} 不支持 ${requestedPermission}`,
  };
}
