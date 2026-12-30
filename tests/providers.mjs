import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { respond } from '../adapter/bridge.mjs';

async function gateway(t, handler) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const part of req) raw += part;
    requests.push({ url: req.url, headers: req.headers, body: raw && JSON.parse(raw) });
    handler(res, req);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  async function run(path, options = {}) {
    const events = [];
    await respond(
      { Base: base + path, Model: 'test', Stage: '提案', Role: '评审', Limit: 256, ...options },
      (event) => events.push(event),
    );
    return events;
  }
  return { base, requests, run };
}

test('offline simulation still streams the full answer without a provider', async () => {
  const events = [];
  await respond({ Stage: '提案', Text: '离线议题' }, (event) => events.push(event));
  const result = events.pop();
  assert.equal(result.Done, true);
  assert.match(result.Text, /离线议题/);
  assert.equal(result.Text, events.map((event) => event.Delta).join(''));
});

test('OpenAI accepts usage sent after the final choice', async (t) => {
  const { requests, run } = await gateway(t, (res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: {"choices":[{"delta":{"content":"done"},"finish_reason":"stop"}]}\n\n');
    res.end('data: {"choices":[],"usage":{"total_tokens":25}}\n\ndata: [DONE]');
  });
  const events = await run('/v1', { Provider: 'gpt' });
  assert.equal(requests[0].body.stream_options.include_usage, true);
  assert.equal(events.at(-1).Usage, 25);
});

test('Anthropic messages stream only public text and sum cumulative input and output once', async (t) => {
  const { requests, run } = await gateway(t, (res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(
      'event: message_start\r\ndata: {"type":"message_start","message":{"usage":{"input_tokens":9,"output_tokens":1}}}\r\n\r\n',
    );
    res.write(
      'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"private"}}\n\n',
    );
    const bytes = Buffer.from(
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"通过"}}\n\n',
    );
    const split = bytes.indexOf('通') + 1;
    res.write(bytes.subarray(0, split));
    res.write(bytes.subarray(split));
    res.end(
      'data: {"type":"message_delta","usage":{"output_tokens":4}}\n\ndata: {"type":"message_stop"}',
    );
  });
  const events = await run('/v1/', { Provider: 'claude', Key: 'test-key', Context: '材料' });
  assert.deepEqual(events, [{ Delta: '通过' }, { Done: true, Text: '通过', Usage: 13 }]);
  const { url, headers, body } = requests[0];
  assert.equal(url, '/v1/messages');
  assert.equal(headers['x-api-key'], 'test-key');
  assert.equal(headers.authorization, undefined);
  assert.equal(headers['anthropic-version'], '2023-06-01');
  assert.match(body.system, /评审/);
  assert.equal(body.messages.length, 1);
  assert.equal(body.messages[0].role, 'user');
  assert.match(body.messages[0].content, /材料/);
  assert.equal(body.max_tokens, 256);
});

test('Ollama native chat and model discovery use NDJSON and tags', async (t) => {
  const { requests, run } = await gateway(t, (res, req) => {
    if (req.method === 'GET')
      return res.end('{"models":[{"name":"llama:latest"},{"model":"qwen"},{"name":"qwen"}]}');
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    res.write('{"message":{"thinking":"private","content":"hello "},"done":false}\n');
    res.end('{"message":{"content":"world"},"done":true,"prompt_eval_count":4,"eval_count":2}');
  });
  const events = await run('/v1', { Provider: 'ollama' });
  assert.deepEqual(events, [
    { Delta: 'hello ' },
    { Delta: 'world' },
    { Done: true, Text: 'hello world', Usage: 6 },
  ]);
  assert.equal(requests[0].url, '/api/chat');
  assert.equal(requests[0].body.options.num_predict, 256);
  assert.equal(requests[0].body.stream, true);
  const models = await run('/api/chat', { Stage: 'models' });
  assert.equal(requests[1].url, '/api/tags');
  assert.deepEqual(JSON.parse(models[0].Text), ['llama:latest', 'qwen']);
});

test('full endpoints, configurable roots and legacy gateways preserve the intended paths', async (t) => {
  const { requests, run } = await gateway(t, (res, req) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET') return res.end('{"data":[{"id":"x"},"y"]}');
    if (req.url.endsWith('/messages'))
      return res.end(
        '{"content":[{"type":"thinking","text":"private"},{"type":"text","text":"ok"}],"usage":{"input_tokens":4,"output_tokens":1}}',
      );
    res.end(
      '{"choices":[{"message":{"reasoning_content":"private","content":"ok"}}],"usage":{"prompt_tokens":4,"completion_tokens":1}}',
    );
  });
  for (const [base, provider, path] of [
    ['/v1beta/openai/chat/completions/', 'gemini', '/v1beta/openai/chat/completions'],
    ['/proxy/v1/models', 'custom', '/proxy/v1/chat/completions'],
    ['/v1/messages', 'custom', '/v1/messages'],
    ['', 'claude', '/v1/messages'],
    ['', 'custom', '/v1/chat/completions'],
    ['/v1/magpie', '', '/v1/magpie/chat/completions'],
  ]) {
    const events = await run(base, { Provider: provider });
    assert.equal(requests.at(-1).url, path);
    assert.deepEqual(events, [{ Delta: 'ok' }, { Done: true, Text: 'ok', Usage: 5 }]);
  }
  const models = await run('/compatible-mode/v1/chat/completions', { Stage: 'models' });
  assert.equal(requests.at(-1).url, '/compatible-mode/v1/models');
  assert.deepEqual(JSON.parse(models[0].Text), ['x', 'y']);
});

test('gateway rejects public HTTP, redirects, incomplete responses and timeouts', async (t) => {
  await assert.rejects(respond({ Base: 'http://example.invalid' }), /HTTPS/);
  const { requests, run } = await gateway(t, (res, req) => {
    if (req.url.startsWith('/redirect')) {
      res.writeHead(307, { Location: '/unexpected' });
      return res.end();
    }
    if (req.url.startsWith('/stall')) return;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n');
  });
  await assert.rejects(run('/redirect'));
  assert.equal(requests.length, 1);
  await assert.rejects(run('/partial'), /中途断开/);
  await assert.rejects(run('/stall', { TimeoutSec: 1 }), /超时/);
});

test('gateway retries transient 503 up to AutoRetries, avoids retrying 401, and redacts API key in error detail', async (t) => {
  let count503 = 0;
  let count401 = 0;
  const { run } = await gateway(t, (res, req) => {
    if (req.url.startsWith('/auth-fail')) {
      count401++;
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end('{"error":{"message":"Invalid key sk-secret-999"}}');
    }
    count503++;
    if (count503 === 2) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      return res.end('data: {"choices":[{"delta":{"content":"recovered"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    }
    res.writeHead(503, { 'Content-Type': 'application/json' });
    return res.end('{"error":{"message":"upstream busy"}}');
  });

  await assert.rejects(
    run('/auth-fail/v1', { Key: 'sk-secret-999', AutoRetries: 2 }),
    (err) => {
      assert.match(err.message, /HTTP 401：Invalid key \[REDACTED\]/);
      assert.ok(!err.message.includes('sk-secret-999'));
      return true;
    },
  );
  assert.equal(count401, 1);

  const recovered = await run('/flaky/v1', { AutoRetries: 2 });
  assert.equal(count503, 2);
  assert.equal(recovered.some((e) => e.RetryAttempt === 1 && e.MaxRetries === 2), true);
  assert.equal(recovered.at(-1).Text, 'recovered');
});


test('gateway preserves upstream diagnostics from SSE, JSON, Ollama and model discovery', async (t) => {
  const { run } = await gateway(t, (res, req) => {
    if (req.url.startsWith('/stream')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      return res.end('event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Too busy test-secret Bearer abc123"},"input":"private information"}\n\n');
    }
    if (req.url.startsWith('/named')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      return res.end('event: error\ndata: {"message":"quota exceeded"}\n\n');
    }
    if (req.url.startsWith('/ollama')) return res.end('{"error":"model missing"}\n');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: { code: 'bad_model', message: 'Unknown model', request: 'private information' } }));
  });
  await assert.rejects(run('/stream/messages', { Key: 'test-secret' }), (err) => {
    assert.match(err.message, /Too busy/);
    assert.match(err.message, /overloaded_error/);
    assert.doesNotMatch(err.message, /test-secret|abc123|private information/);
    return true;
  });
  await assert.rejects(run('/named'), /quota exceeded/);
  await assert.rejects(run('/ollama/api/chat'), /model missing/);
  for (const Stage of ['提案', 'models']) {
    await assert.rejects(run('/json', { Stage }), (err) => {
      assert.match(err.message, /bad_model/);
      assert.match(err.message, /Unknown model/);
      assert.doesNotMatch(err.message, /private information/);
      return true;
    });
  }
});

test('HTTP diagnostics are bounded, omit unknown payloads and cannot turn 401 into a retry', async (t) => {
  const { requests, run } = await gateway(t, (res, req) => {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    if (req.url.startsWith('/unknown')) return res.end('{"request":"private information"}');
    res.end(JSON.stringify({ error: { message: '连接失败 api_key=third-party password:fake-secret ' + 'x'.repeat(300) }, input: 'private information' }));
  });
  await assert.rejects(run('/failure', { AutoRetries: 1 }), (err) => {
    assert.match(err.message, /HTTP 401.*连接失败/);
    assert.doesNotMatch(err.message, /third-party|fake-secret|private information/);
    assert.ok(err.message.length < 240);
    return true;
  });
  assert.equal(requests.length, 1);
  await assert.rejects(run('/unknown'), /^Error: 模型网关 HTTP 401$/);
});

test('both retry progress and final HTTP failure expose the diagnostic without credentials', async (t) => {
  const { base, requests } = await gateway(t, (res) => {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'busy', detail: 'Capacity exhausted. Authorization: Basic other-secret token=private-value test-secret' } }));
  });
  const retries = [];
  await assert.rejects(respond({ Base: base, Key: 'test-secret', AutoRetries: 1 },
    (event) => retries.push(event.Reason)), (err) => {
    assert.match(err.message, /已自动重试 1 次仍失败/);
    assert.equal(retries.length, 1);
    for (const reason of [...retries, err.message]) {
      assert.match(reason, /HTTP 503.*busy.*Capacity exhausted/);
      assert.doesNotMatch(reason, /other-secret|private-value|test-secret/);
    }
    return true;
  });
  assert.equal(requests.length, 2);
});

test('plain HTTP errors and error messages with numeric codes remain readable', async (t) => {
  const { run } = await gateway(t, (res, req) => {
    if (req.url.startsWith('/plain')) {
      res.writeHead(429);
      return res.end('Please retry in 15 seconds');
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: 401, message: 'Model access denied', request: 'private information' }));
  });
  await assert.rejects(run('/plain'), /HTTP 429.*Please retry in 15 seconds/);
  await assert.rejects(run('/code'), /^Error: 网关返回错误：401 · Model access denied$/);
});

test('missing, partial and invalid usage stay unknown while explicit zero is preserved', async (t) => {
  const samples = [
    ['gpt', { choices: [{ message: { content: 'ok' } }] }, null],
    ['gpt', { choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 7 } }, null],
    ['gpt', { choices: [{ message: { content: 'ok' } }], usage: { total_tokens: -1 } }, null],
    ['gpt', { choices: [{ message: { content: 'ok' } }], usage: { total_tokens: 0 } }, 0],
    ['claude', { content: [{ type: 'text', text: 'ok' }], usage: { output_tokens: 4 } }, null],
    ['claude', { content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 0, output_tokens: 0 } }, 0],
    ['ollama', { message: { content: 'ok' }, done: true, eval_count: 6 }, null],
    ['ollama', { message: { content: 'ok' }, done: true, eval_count: 0, prompt_eval_count: 0 }, 0],
  ];
  let fixture;
  const { run } = await gateway(t, (res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(fixture));
  });
  for (const [Provider, body, expected] of samples) {
    fixture = body;
    const events = await run('/v1', { Provider });
    assert.equal(events.at(-1).Usage, expected);
  }
});
