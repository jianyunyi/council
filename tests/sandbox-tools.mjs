import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { respond } from "../adapter/bridge.mjs";
import { toReplyPreview } from "../src/replyPreview.mjs";

async function withGateway(t, handler) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    requests.push(body);
    handler(body, res, requests.length);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  return { requests, base: `http://127.0.0.1:${server.address().port}/v1` };
}

test("OpenAI sandbox tool calls roundtrip real results and count all request usage", async t => {
  const { requests, base } = await withGateway(t, (body, res, round) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    if (round === 1) {
      res.write('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"tool-a","function":{"name":"sandbox_","arguments":"{"}}]}}]}\n\n');
      res.end('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"status","arguments":"}"}}]},"finish_reason":"tool_calls"}],"usage":{"total_tokens":10}}\n\ndata: [DONE]\n\n');
    } else {
      assert.equal(body.messages[2].tool_calls[0].function.name, "sandbox_status");
      assert.equal(body.messages[3].role, "tool");
      assert.deepEqual(JSON.parse(body.messages[3].content), { available: false, reason: "Docker Desktop 未启动" });
      assert.equal(body.max_tokens, 90);
      res.end('data: {"choices":[{"delta":{"reasoning_content":"private","content":"Docker Desktop 未启动，测试未执行。"},"finish_reason":"stop"}],"usage":{"total_tokens":12}}\n\ndata: [DONE]\n\n');
    }
  });
  const calls = [], events = [];
  await respond({ Base: base, Tools: true, RoundLimit: 3, Limit: 100, TokenBudget: 100, Stage: "对话" }, event => events.push(event), async (name, args) => {
    calls.push({ name, args });
    return { available: false, reason: "Docker Desktop 未启动" };
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].tools.length, 11);
  assert.deepEqual(
    requests[0].tools.map((tool) => tool.function.name),
    [
      'sandbox_status',
      'sandbox_request_tests',
      'workspace_list',
      'workspace_read',
      'workspace_search',
      'web_fetch',
      'browser_navigate',
      'browser_snapshot',
      'browser_click',
      'browser_type',
      'browser_scroll',
    ]
  );
  assert.deepEqual(calls, [{ name: "sandbox_status", args: {} }]);
  assert.deepEqual(events.filter(event => event.ToolRound || event.AdditionalCall), [{ ToolRound: true, Usage: 10 }, { AdditionalCall: true }, { ToolRound: true, Usage: 12 }]);
  assert.equal(events.at(-1).Usage, 22);
  assert.equal(events.at(-1).Text, "Docker Desktop 未启动，测试未执行。");
  assert.ok(!JSON.stringify(events).includes("private"));
});

test("Anthropic sandbox status and denied execution use native tool result blocks", async t => {
  const { requests, base } = await withGateway(t, (body, res, round) => {
    res.setHeader("Content-Type", "application/json");
    if (round === 1) return res.end(JSON.stringify({ content: [{ type: "tool_use", id: "call-a", name: "sandbox_request_tests", input: { task_id: "task-a" } }], usage: { input_tokens: 3, output_tokens: 2 } }));
    assert.equal(body.tools[0].input_schema.type, "object");
    assert.equal(body.messages[2].content[0].type, "tool_result");
    assert.equal(body.messages[2].content[0].is_error, true);
    assert.match(body.messages[2].content[0].content, /尚未获用户裁决/);
    res.end(JSON.stringify({ content: [{ type: "text", text: "当前任务尚未获用户裁决，未执行。" }], usage: { input_tokens: 5, output_tokens: 2 } }));
  });
  const events = [];
  await respond({ Base: base, Provider: "claude", Tools: true, RoundLimit: 3, Limit: 100 }, event => events.push(event), async (name, args) => {
    assert.equal(name, "sandbox_request_tests");
    assert.deepEqual(args, { task_id: "task-a" });
    return { error: "当前任务尚未获用户裁决" };
  });
  assert.equal(requests.length, 2);
  assert.equal(events.at(-1).Usage, 12);
  assert.equal(events.at(-1).Text, "当前任务尚未获用户裁决，未执行。");
});

test("Ollama native tool calls preserve structured arguments and tool results", async t => {
  const { requests, base } = await withGateway(t, (body, res, round) => {
    res.setHeader("Content-Type", "application/x-ndjson");
    if (round === 1) return res.end(JSON.stringify({ message: { tool_calls: [{ function: { name: "sandbox_status", arguments: {} } }] }, done: true, prompt_eval_count: 2, eval_count: 1 }));
    assert.equal(body.messages[3].tool_name, "sandbox_status");
    assert.equal(JSON.parse(body.messages[3].content).available, true);
    res.end(JSON.stringify({ message: { content: "运行时可用" }, done: true, prompt_eval_count: 3, eval_count: 2 }));
  });
  const events = [];
  await respond({ Base: base, Provider: "ollama", Tools: true, RoundLimit: 3, Limit: 100 }, event => events.push(event), async () => ({ available: true }));
  assert.equal(requests.length, 2);
  assert.equal(events.at(-1).Usage, 8);
});

test("tool turns count prompt usage against the session budget only", async t => {
  for (const [budget, expected] of [[0, [10000, 10000, 10000]], [50000, [10000, 10000, 10000]], [13000, [10000, 7000, 1000]], [12000, [10000, 6000]]]) {
    const { base, requests } = await withGateway(t, (_, res, round) => {
      res.setHeader("Content-Type", "application/json");
      const message = round === 3 ? { content: "完成" } : {
        content: "读取中", tool_calls: [{ id: String(round), function: { name: "workspace_list", arguments: "{}" } }],
      };
      res.end(JSON.stringify({ choices: [{ message }], usage: { total_tokens: round === 3 ? 12 : 6000 } }));
    });
    const events = [];
    let dispatched = 0;
    await respond({ Base: base, Tools: true, RoundLimit: 4, Limit: 10000, TokenBudget: budget, AutoRetries: 4 },
      event => events.push(event), async () => { dispatched++; return {}; });
    assert.deepEqual(requests.map(r => r.max_tokens), expected);
    assert.equal(dispatched, expected.length - 1);
    assert.equal(Boolean(events.at(-1).BudgetStop), budget === 12000);
    assert.equal(events.at(-1).Usage, budget === 12000 ? 12000 : 12012);
    assert.equal(events.some(e => e.RetryAttempt), false);
  }
});

test("unknown tools and request budget exhaustion never dispatch a tool", async t => {
  for (const [name, rounds, error] of [["shell", 3, /未授权/], ["sandbox_status", 1, /请求上限/]]) {
    const { requests, base } = await withGateway(t, (_, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ choices: [{ message: { tool_calls: [{ id: "x", function: { name, arguments: "{}" } }] }, finish_reason: "tool_calls" }], usage: { total_tokens: 2 } }));
    });
    let called = false;
    await assert.rejects(respond({ Base: base, Tools: true, RoundLimit: rounds, Limit: 100 }, () => {}, async () => { called = true; }), error);
    assert.equal(called, false);
    assert.equal(requests.length, 1);
  }
});

test("tool call progress events stream running and done states and map into reply preview", async t => {
  const { base } = await withGateway(t, (_body, res, round) => {
    res.setHeader("Content-Type", "application/json");
    if (round === 1) {
      return res.end(JSON.stringify({
        choices: [{
          message: {
            tool_calls: [{
              id: "call-read-1",
              function: { name: "workspace_read", arguments: JSON.stringify({ path: "engine/main.go", start_line: 1, end_line: 20 }) },
            }],
          },
          finish_reason: "tool_calls",
        }],
        usage: { total_tokens: 10 },
      }));
    }
    res.end(JSON.stringify({
      choices: [{ message: { content: "已核对 main.go" }, finish_reason: "stop" }],
      usage: { total_tokens: 15 },
    }));
  });
  const events = [];
  await respond(
    { Base: base, Tools: true, RoundLimit: 3, Limit: 200, Stage: "对话" },
    event => events.push(event),
    async () => ({ path: "engine/main.go", content: "package main" })
  );
  const toolEvents = events.filter(e => e.ToolCall).map(e => e.ToolCall);
  assert.equal(toolEvents.length, 2);
  assert.deepEqual(
    toolEvents.map(e => [e.id, e.name, e.status, e.summary]),
    [
      ["call-read-1", "workspace_read", "running", "engine/main.go:1-20"],
      ["call-read-1", "workspace_read", "done", "engine/main.go:1-20"],
    ]
  );
  const preview = toReplyPreview({
    Who: "DeepSeek",
    Model: "deepseek-chat",
    Stage: "提案",
    Mode: "live",
    Text: "已核对 main.go",
    ToolCalls: [toolEvents[1]],
  }, true);
  assert.equal(preview.toolCalls.length, 1);
  assert.equal(preview.toolCalls[0].name, "workspace_read");
  assert.match(preview.stepsSummary, /1/);
  assert.ok(preview.steps.some(step => step.label.includes("workspace_read")));
});

test("inline code preview preserves the complete original message for copying", () => {
  const Text = "前言\r\n```js\r\nconst n = 1;\r\n```\r\n后文\n```go\nx := 2\n```\n";
  const message = { Text, Model: "fixture" };
  const preview = toReplyPreview(message, true);
  assert.equal(preview.originalText, Text);
  assert.equal(preview.codeChange.snippet, "const n = 1;");
  assert.ok(preview.content.includes("```go\nx := 2\n```"));
  assert.equal(toReplyPreview(message, false).content, Text);
});

test("multi-round bulky tool outputs collapse in later rounds while stripping internal metadata", async t => {
  const largeContent = "line\n".repeat(300);
  const { requests, base } = await withGateway(t, (body, res, round) => {
    res.setHeader("Content-Type", "application/json");
    if (round === 1) {
      return res.end(JSON.stringify({
        choices: [{ message: { tool_calls: [{ id: "r1", function: { name: "workspace_read", arguments: JSON.stringify({ path: "a.go" }) } }] }, finish_reason: "tool_calls" }],
        usage: { total_tokens: 10 },
      }));
    }
    if (round === 2) {
      assert.ok(body.messages[3].content.length > 600);
      assert.equal(body.messages[3]._round, undefined);
      return res.end(JSON.stringify({
        choices: [{ message: { tool_calls: [{ id: "r2", function: { name: "workspace_list", arguments: "{}" } }] }, finish_reason: "tool_calls" }],
        usage: { total_tokens: 10 },
      }));
    }
    // Round 3: round 1 bulky output is now >= 2 rounds old and should be collapsed
    const collapsed = JSON.parse(body.messages[3].content);
    assert.equal(collapsed.collapsed, true);
    assert.equal(collapsed.tool, "workspace_read");
    res.end(JSON.stringify({ choices: [{ message: { content: "完成检查" }, finish_reason: "stop" }], usage: { total_tokens: 10 } }));
  });
  const events = [];
  await respond({ Base: base, Tools: true, RoundLimit: 4, Limit: 500 }, e => events.push(e), async name =>
    name === "workspace_read" ? { path: "a.go", content: largeContent } : { files: ["a.go"] }
  );
  assert.equal(requests.length, 3);
  assert.equal(events.at(-1).Text, "完成检查");
});
