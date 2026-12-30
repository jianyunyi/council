// Exercise the production UI with simulated desktop IPC. No GitHub request leaves this test.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } });
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.addInitScript(() => {
    window.isTauri = true;
    window.calls = [];
    sessionStorage.setItem('ai-council-intro-shown-v1', '1');
    const repo = 'example/project', login = 'reviewer';
    const task = {
      ID: 'task', Issue: 'session', Status: 'committed', Target: 'main', Branch: 'council/task',
      Name: 'Reviewer', Model: 'test', Title: 'Adjust output', Base: 'a'.repeat(40), Commit: 'b'.repeat(40),
      Files: ['check.mjs'], OwnerSeat: 0, Diff: '', Tree: 'c'.repeat(40),
      Provenance: { DecisionEvent: '1', CreatedEvent: '2', GeneratedEvent: '3', GeneratedDigest: '4', TestedEvent: '5', ReviewedEvent: '6', CommittedEvent: '7' },
    };
    const space = {
      Name: 'Fixture', Path: 'C:/fixture', Branch: 'main', Roles: [{ Name: 'Reviewer', Model: 'test', Read: true, Share: true }],
      Tasks: [task], ActiveSessionID: 'session', Sessions: [{ ID: 'session', Topic: 'Fixture', Step: 4, Tokens: 0, Calls: 2, UsageKnown: false, Approved: true, Round: 1 }],
      MaxRounds: 3, MaxTokens: 10000, MaxCalls: 12,
    };
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      invoke: async (op, args) => {
        if (op === 'github_account') return { login, repositories: [repo] };
        if (op === 'github_pulls') return { login, repo, pulls: [] };
        if (op !== 'engine_request') return 1;
        const { Op, ID, GitHub } = args.request;
        let Preview = '';
        if (Op.startsWith('github-')) {
          window.calls.push({ Op, ID, GitHub });
          if (Op === 'github-push') task.GitHub = { ...GitHub, PushEvent: 'push' };
          if (Op === 'github-pr') Object.assign(task.GitHub, { Number: 12, PREvent: 'pr' });
          if (Op === 'github-verify') Preview = '模拟核验完成';
          if (Op === 'github-merge') Object.assign(task.GitHub, { MergeEvent: 'merge', MergeSHA: 'f'.repeat(40) });
        }
        return structuredClone({ State: { Current: 0, Spaces: [space] }, Preview });
      },
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.getByRole('tab', { name: 'PR 评审', exact: true }).click();
  await page.getByLabel('GitHub 最近仓库').selectOption('example/project');
  await page.getByText(/暂无 Council 评审建议/).first().waitFor();
  const dialog = page.getByRole('dialog');
  mkdirSync('work/council-delivery', { recursive: true });
  for (const label of ['授权推送', '授权创建 PR', '授权 GitHub 合并']) {
    await button(label).click();
    const text = await dialog.innerText();
    for (const target of ['example/project', 'reviewer', 'council/task', 'main', 'b'.repeat(40)]) assert.ok(text.includes(target), target);
    if (label === '授权 GitHub 合并') {
      assert.match(text, /#12/);
      await page.screenshot({ path: 'work/council-delivery/github-confirmation.png' });
    }
    await button('取消').click();
    await button(label).click();
    await button('确认' + label).click();
    await dialog.waitFor({ state: 'hidden' });
    if (label === '授权创建 PR') {
      await button('核验 PR 来源').click();
      await page.getByText(/模拟核验完成/).waitFor();
    }
  }
  await page.getByText(/GitHub 已记录合并/).waitFor();
  const calls = await page.evaluate(() => window.calls);
  assert.deepEqual(calls.map((call) => call.Op), ['github-push', 'github-pr', 'github-verify', 'github-merge']);
  assert.deepEqual(calls.map((call) => call.GitHub.Number), [0, 0, 12, 12]);
  assert.ok(calls.every(({ ID, GitHub }) => ID === 'task' && GitHub.Head === 'b'.repeat(40) && GitHub.Login === 'reviewer'));
  assert.deepEqual(errors, []);
  console.log('Passed simulated delivery UI. Cancellation, push, PR, verification and merge bind the expected task, account and head.');
} finally {
  await browser?.close();
  await server.close();
}
