import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectLocalEngines, validateEnginePermission, buildChatPayload } from '@council/core/adapters';

test('council-social consumes shared @council/core adapters and enforces permission boundaries', async () => {
  const detected = await detectLocalEngines(async () => false);
  const fallback = detected.find((e) => e.id === 'openai-compatible');
  assert.ok(fallback?.detected);
  assert.equal(validateEnginePermission('openai-compatible', 'edit_files').allowed, false);

  const body = buildChatPayload({
    systemPrefix: '系统边界',
    context: '前序对话',
    request: '你好',
    model: 'gpt-5.2',
  });
  assert.deepEqual(Object.keys(JSON.parse(body.messages[1].content)), ['context', 'request']);
});
