import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

assert.ok(process.argv[2], 'Usage: node tests/desktop/recovery.mjs <payload>');
const payload = resolve(process.argv[2]);
const parent = resolve('work', 'audit-1229');
mkdirSync(parent, { recursive: true });
const evidence = mkdtempSync(resolve(parent, 'desktop-recovery-'));
const data = resolve(evidence, 'app-data');
const profile = resolve(evidence, 'webview');
const repo = resolve(evidence, 'repo');
const gh = resolve(evidence, 'gh');
for (const dir of [data, profile, repo, gh]) mkdirSync(dir);
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { windowsHide: true });
git('init', '-b', 'main');
git('-c', 'user.name=Council Fixture', '-c', 'user.email=fixture@localhost',
  '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'Fixture');

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

const reserved = createServer();
const port = await listen(reserved);
await new Promise((done) => reserved.close(done));
let shouldFail = true;
let budgetProbe = false;
const outputLimits = [];
const gateway = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  res.setHeader('Content-Type', 'application/json');
  if (budgetProbe) {
    const body = JSON.parse(raw);
    outputLimits.push(body.max_tokens);
    const done = body.messages.some((m) => m.role === 'tool');
    const message = done ? { content: '已读完目录，可以继续讨论' } : {
      content: '正在核对文件',
      tool_calls: [{ id: 'list', type: 'function', function: { name: 'workspace_list', arguments: '{}' } }],
    };
    return res.end(JSON.stringify({ choices: [{ message }], usage: { total_tokens: done ? 51 : 10400 } }));
  }
  if (shouldFail) {
    res.statusCode = 503;
    return res.end(JSON.stringify({ error: { message: 'Recovery fixture unavailable' } }));
  }
  res.end(JSON.stringify({ choices: [{ message: { content: '恢复后生成的汇总方案' } }], usage: { total_tokens: 7 } }));
});
const service = await listen(gateway);
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(GH_TOKEN|GITHUB_TOKEN|GH_CONFIG_DIR)$/i.test(key)) delete env[key];
}
const child = spawn(resolve(payload, 'council.exe'), [], {
  cwd: payload,
  env: {
    ...env,
    GH_CONFIG_DIR: gh,
    COUNCIL_TEST_DATA_DIR: data,
    WEBVIEW2_USER_DATA_FOLDER: profile,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`,
  },
});
const stopped = once(child, 'exit');
const url = `http://127.0.0.1:${port}`;
const report = { evidence, payload, checks: [], pageErrors: [] };
let browser, page;
try {
  const database = resolve(data, 'engine/council.db');
  for (let i = 0; i < 100; ++i) {
    assert.equal(child.exitCode, null);
    if (existsSync(database) && await fetch(url + '/json/version').then((r) => r.ok).catch(() => false)) break;
    await delay(200);
  }
  assert.ok(existsSync(database) && existsSync(resolve(profile, 'EBWebView')), 'Test data isolation failed');
  browser = await chromium.connectOverCDP(url);
  page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => report.pageErrors.push(error.message));
  const button = (name) => page.getByRole('button', { name, exact: true });
  const tab = (name) => page.getByRole('navigation', { name: 'Primary workspace navigation' }).getByRole('tab', { name, exact: true });
  const engine = async (Op, fields = {}) => {
    const result = await page.evaluate((request) => window.__TAURI_INTERNALS__.invoke('engine_request', { request }), { Op, ...fields });
    assert.equal(result.Error, '', Op);
    const workspace = result.State.Spaces[result.State.Current];
    return { workspace, session: workspace.Sessions?.find((s) => s.ID === workspace.ActiveSessionID) };
  };
  await page.waitForFunction(() => Boolean(window.__TAURI_INTERNALS__));
  await engine('import', { Path: repo, Text: '恢复回归工作区' });
  budgetProbe = true;
  await engine('gateway', { Base: `http://127.0.0.1:${service}/v1` });
  for (const maxTokens of [0, 50000, 10500, 10000]) {
    await engine('settings', { MaxRetries: 4, MaxTokens: maxTokens, MaxCalls: 12 });
    await engine('start', { Text: `工具预算验证 ${maxTokens}`, Seats: [0] });
    await page.reload();
    await button('继续 · 提案').click();
    if (maxTokens === 10000) await page.getByText('预算已用完', { exact: true }).waitFor();
    else await button('继续 · 质询').waitFor();
    const { session } = await engine('state');
    const msg = session.Messages.at(-1);
    report.checks.push({ maxTokens, calls: session.Calls, tokens: session.Tokens, text: msg.Text });
    if (maxTokens === 10000) {
      assert.equal(session.Calls, 1);
      assert.equal(session.Step, 0);
      assert.equal(msg.Mode, 'budget');
      assert.equal(msg.Retryable, false);
      assert.match(msg.Text, /正在核对文件/);
      assert.match(msg.Text, /10400.*10000/);
      assert.equal(await button('重试席位').count(), 0);
      assert.equal(await page.getByText('API Error').count(), 0);
      await page.screenshot({ path: resolve(evidence, 'budget-stop.png') });
      await button('调整 Token 预算').click();
      const dialog = page.getByRole('dialog');
      await dialog.locator('input[name="MaxTokens"]').fill('0');
      await dialog.getByRole('button', { name: '保存', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      await button('继续 · 提案').click();
      await button('继续 · 质询').waitFor();
      const { session: resumed } = await engine('state');
      assert.equal(resumed.ID, session.ID);
      assert.equal(resumed.Tokens, 20851);
      assert.equal(resumed.Messages.at(-1).Failed, false);
      report.checks.push('Changing the actual budget resumes the same stage in the same session');
    } else {
      assert.equal(msg.Failed, false, msg.Text);
      assert.equal(session.Calls, 2);
      assert.equal(session.Tokens, 10451);
      await page.getByText(/已读完目录，可以继续讨论/).first().waitFor();
    }
  }
  assert.deepEqual(outputLimits, [10000, 10000, 10000, 10000, 10000, 100, 10000, 10000, 10000]);
  budgetProbe = false;
  await engine('gateway', { Base: '' });
  await engine('start', { Text: '验证末席失败恢复', Seats: [0] });
  await engine('settings', { MaxRetries: 1 });
  for (let i = 0; i < 3; ++i) await engine('step');
  await engine('gateway', { Base: `http://127.0.0.1:${service}/v1` });
  const { session: failed } = await engine('step');
  assert.equal(failed.Step, 4);
  assert.equal(failed.Decision, '');
  assert.equal(failed.Messages.at(-1).Retryable, true);
  await engine('note', { Text: '失败后追加的说明' });
  await page.reload();
  const failureCard = page.getByRole('status').filter({ hasText: 'Recovery fixture unavailable' });
  await failureCard.getByRole('button', { name: /剩余 1 次/ }).waitFor();
  assert.equal(await button('继续 · 方案合并').count(), 1);
  assert.equal(await button('裁决通过').count(), 0);
  await page.screenshot({ path: resolve(evidence, 'failure-followed-by-note.png') });
  shouldFail = false;
  await failureCard.getByRole('button', { name: /剩余 1 次/ }).click();
  await button('裁决通过').click();
  const { workspace, session } = await engine('state');
  assert.equal(session.Approved, true);
  assert.equal(session.Decision, '恢复后生成的汇总方案');
  assert.equal(session.Calls, 5);
  report.checks.push('Retry from the earlier failure card after a later message, then approve the recovered decision');

  await engine('gateway', { Base: '' });
  const original = { ...workspace.Roles[0], Write: true, Run: true };
  await engine('roles', { Role: 0, Member: original });
  const { workspace: created } = await engine('task', { Role: 0, Text: '角色改名前创建的任务' });
  const task = created.Tasks[0];
  await engine('roles', { Role: 0, Member: { ...original, Name: 'Renamed' } });
  await engine('roles', { Role: -1, Member: original });
  await page.reload();
  await tab('执行甘特图').click();
  await page.getByRole('heading', { name: task.Title }).waitFor();
  await page.getByText(`Renamed · ${task.Model}`, { exact: true }).waitFor();
  await button('角色沙盒').click();
  await button('请求 AI 写入').waitFor();
  assert.equal(await tab('AI 沙盒').getAttribute('aria-selected'), 'true');
  await page.screenshot({ path: resolve(evidence, 'renamed-role-sandbox.png') });
  report.checks.push('Open the original sandbox from the worktree timeline after a rename and reuse of the old name');
  assert.deepEqual(report.pageErrors, []);
} catch (error) {
  report.error = String(error);
  await page?.screenshot({ path: resolve(evidence, 'failure.png'), timeout: 3000 }).catch(() => {});
  throw error;
} finally {
  writeFileSync(resolve(evidence, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser?.close().catch(() => {});
  if (child.exitCode === null && !child.signalCode) child.kill();
  await stopped;
  gateway.closeAllConnections();
  await new Promise((done) => gateway.close(done));
}
