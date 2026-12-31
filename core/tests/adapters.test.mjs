import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectLocalEngines, validateEnginePermission, endpoint, redactSecret } from '../adapters/index.mjs';

test('detectLocalEngines reports truthful support and disables unsupported permissions', async () => {
  const engines = await detectLocalEngines(async (cmd) => cmd === 'claude');
  const claude = engines.find((e) => e.id === 'claude-code');
  const fallback = engines.find((e) => e.id === 'openai-compatible');
  assert.equal(claude.cliFound, true);
  assert.equal(fallback.detected, true);
  assert.deepEqual(fallback.supportedPermissions, ['talk_only']);
  assert.equal(validateEnginePermission('openai-compatible', 'talk_only').allowed, true);
  const denied = validateEnginePermission('openai-compatible', 'run_commands');
  assert.equal(denied.allowed, false);
  assert.match(denied.reason, /无终端|命令/);
});

test('endpoint rejects unsafe schemes and redactSecret masks bearer keys', () => {
  assert.throws(() => endpoint('http://example.com/v1'), /仅允许 HTTPS/);
  const { url, dialect } = endpoint('https://api.anthropic.com', 'claude');
  assert.equal(dialect, 'anthropic');
  assert.equal(url.pathname, '/v1/messages');
  const clean = redactSecret('Authorization: Bearer secret-abc', 'secret-abc');
  assert.ok(!clean.includes('secret-abc'));
});
