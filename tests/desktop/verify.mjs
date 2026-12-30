import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as portServer } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

assert.ok(process.argv[2], 'Usage: node tests/desktop/verify.mjs <current payload> [previous payload]');
const payload = resolve(process.argv[2]);
const previous = process.argv[3] && resolve(process.argv[3]);
const executable = resolve(payload, 'council.exe');
const binary = readFileSync(executable);
assert.ok(binary.includes('COUNCIL_TEST_DATA_DIR'), 'This build does not support an isolated engine profile.');
mkdirSync('work/v3-desktop', { recursive: true });
const evidence = mkdtempSync(resolve('work/v3-desktop', 'run-'));
const engineRoot = resolve(evidence, 'app-data');
const database = resolve(engineRoot, 'engine', 'council.db');
const workspace = resolve(evidence, 'workspace');
const githubRepo = process.env.COUNCIL_TEST_GITHUB_REPO;
const isolatedGh = resolve(evidence, 'gh-config');
mkdirSync(engineRoot);
const alpha = '议题 A 版本迁移';
const beta = '议题 B 独立评审';
const privateText = '私聊内容仅供本席位 @gpt';
const orderPrompts = ['@DeepSeek 检查议事消息发送顺序', '检查私聊消息发送顺序'];
const orderGates = new Map(orderPrompts.map((prompt) => [prompt, {
  arrived: Promise.withResolvers(), stream: Promise.withResolvers(), finish: Promise.withResolvers(),
}]));
const report = {
  status: 'failed', evidence, executable, sha256: createHash('sha256').update(binary).digest('hex'),
  engineRoot, workspace, profiles: [], checks: [], pageErrors: [], consoleErrors: [],
  cspViolations: [], requests: [],
  providers: 'Built-in offline adapter and loopback HTTP SSE fixture only',
};

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

const partial = '第一段已到达';
const final = '，第二段已合并。';
const release = Promise.withResolvers();
const server = createServer(async (req, res) => {
  if (req.url === '/forward/models') {
    assert.equal(req.headers.authorization, 'Bearer upstream-fixture');
    res.writeHead(200, {'Content-Type':'application/json'});
    return res.end(JSON.stringify({data:[{id:'forwarded-model'}]}));
  }
  if (req.url === '/browser-tool/chat/completions') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const tool = body.messages.find(m => m.role === 'tool');
    const message = tool ? {content:tool.content.includes('用户已接管') ? 'control-paused' : tool.content.includes('Council protected A') ? 'control-ok' : 'control-error'} : {
      tool_calls:[{id:'native-nav',type:'function',function:{name:'browser_navigate',arguments:JSON.stringify({url:`http://127.0.0.1:${server.address().port}/browser/a`})}}],
    };
    res.writeHead(200, {'Content-Type':'application/json'});
    return res.end(JSON.stringify({choices:[{message,finish_reason:tool?'stop':'tool_calls'}],usage:{total_tokens:10}}));
  }
  if (req.url === '/task/chat/completions') {
    for await (const _ of req) { /* drain the fixture request */ }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    const content = JSON.stringify({ files: [
      { path: 'routing.md', designDocument: true, content: '# Worktree design document' },
      { path: 'existing-design.md', designDocument: true, content: 'Same content' },
      { path: 'ignored-design.md', designDocument: true, content: 'Ignored' },
      { path: 'README.md', designDocument: false, content: 'Usage notes' },
      { path: 'design-log.txt', designDocument: false, content: 'Build log' },
      { path: 'check.mjs', content: 'console.log("fixture complete")' },
    ], test: 'node check.mjs' });
    return res.end(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 11 } }));
  }
  if (req.url.startsWith('/browser/')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" });
    return res.end('<title>Council protected ' + (req.url === '/browser/a' ? 'A' : 'B') + '</title><h1>Top level loaded</h1><a href="/browser/b">Next page</a>');
  }
  if (req.url === '/v1/models') {
    assert.equal(req.headers.authorization, 'Bearer fixture-only-v3');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ data: [{ id: 'deepseek-chat' }, { id: 'gpt-4.1' }] }));
  }
  if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
    res.writeHead(404);
    return res.end();
  }
  let raw = '';
  req.setEncoding('utf8');
  for await (const part of req) raw += part;
  const body = JSON.parse(raw);
  const orderPrompt = [...orderGates.keys()].find((prompt) => raw.includes(prompt));
  if (orderPrompt) {
    const gate = orderGates.get(orderPrompt);
    orderGates.delete(orderPrompt);
    gate.arrived.resolve();
    await gate.stream.promise;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: '已收到顺序测试' } }] }) + '\n\n');
    await gate.finish.promise;
    res.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { total_tokens: 9 } }) + '\n\n');
    res.end('data: [DONE]\n\n');
    return;
  }
  report.requests.push({ model: body.model, stream: body.stream, includesAlpha: raw.includes(alpha), includesBeta: raw.includes(beta) });
  if (report.requests.length > 2) assert.equal(req.headers.authorization, 'Bearer fixture-only-v3');
  if (report.requests.length > 1) {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'Local service unavailable' }));
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  const send = (event) => res.write('data: ' + JSON.stringify(event) + '\n\n');
  send({ choices: [{ delta: { content: partial } }] });
  await release.promise;
  const site = 'http://127.0.0.1:' + server.address().port + '/browser/';
  const links = ' [参考页面](' + site + 'a) ' + site + 'b?source=chat#details。';
  send({ choices: [{ delta: { content: final + links }, finish_reason: 'stop' }], usage: { total_tokens: 37 } });
  res.end('data: [DONE]\n\n');
});

const button = (page, name) => page.getByRole('button', { name, exact: true });
const entry = (page, topic) => page.locator('button[title="' + topic + '"]');
const area = (page) => page.locator('main');
const capture = async (page, name) => {
  await page.screenshot({ path: resolve(evidence, name + '.png'), animations: 'disabled', timeout: 5000 });
};

async function runWindow(label, action, directory = payload, overrides = {}) {
  const app = resolve(directory, 'council.exe');
  if (app !== executable) {
    const source = readFileSync(app);
    assert.ok(source.includes('COUNCIL_TEST_DATA_DIR'), 'Previous build cannot isolate user data');
    report.previous = { executable: app, sha256: createHash('sha256').update(source).digest('hex') };
  }
  const profile = resolve(evidence, 'webview-' + label);
  mkdirSync(profile);
  const probe = portServer();
  const port = await listen(probe);
  await new Promise((done) => probe.close(done));
  const url = 'http://127.0.0.1:' + port;
  const env = { ...process.env };
  if (!githubRepo) {
    mkdirSync(isolatedGh, { recursive: true });
    for (const key of Object.keys(env)) {
      if (/^(GH_TOKEN|GITHUB_TOKEN|GH_CONFIG_DIR)$/i.test(key)) delete env[key];
    }
    env.GH_CONFIG_DIR = isolatedGh;
  }
  const child = spawn(app, [], {
    cwd: directory, windowsHide: false,
    env: {
      ...env,
      ...overrides,
      COUNCIL_TEST_DATA_DIR: engineRoot,
      WEBVIEW2_USER_DATA_FOLDER: profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port + ' --remote-debugging-address=127.0.0.1',
    },
  });
  let browser, page;
  try {
    for (let i = 0; i < 100; ++i) {
      if (child.exitCode !== null) throw Error('Council exited with ' + child.exitCode);
      if (existsSync(database) && existsSync(resolve(profile, 'EBWebView')) &&
          await fetch(url + '/json/version').then((res) => res.ok).catch(() => false)) break;
      await delay(200);
    }
    assert.ok(existsSync(database), 'Isolated SQLite file missing, aborting before UI input');
    assert.ok(existsSync(resolve(profile, 'EBWebView')), 'WebView profile isolation failed');
    report.profiles.push(profile);
    browser = await chromium.connectOverCDP(url, { timeout: 7000 });
    const context = browser.contexts()[0];
    page = context.pages()[0] ?? await context.waitForEvent('page', { timeout: 7000 });
    page.setDefaultTimeout(12000);
    page.on('pageerror', (error) => report.pageErrors.push(error.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') report.consoleErrors.push(msg.text());
    });
    await page.addInitScript(() => {
      window.cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        window.cspViolations.push([event.effectiveDirective, event.blockedURI]);
      });
    });
    await page.getByRole('navigation').first().waitFor();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('presentation').first().waitFor({ state: 'hidden' });
    await action(page, child.pid);
    report.cspViolations.push(...await page.evaluate(() => window.cspViolations));
  } catch (err) {
    release.resolve();
    if (page) await capture(page, 'failure-' + label).catch(() => {});
    throw err;
  } finally {
    await browser?.close().catch(() => {});
    if (child.exitCode === null && !child.signalCode) {
      const ended = once(child, 'exit');
      child.kill();
      await ended;
    }
  }
}

async function startSession(page, topic) {
  await button(page, '新建议事会话').click();
  await page.getByLabel('Deliberation Objective').fill(topic);
  await button(page, '开始议事').click();
  await entry(page, topic).waitFor();
  await area(page).locator('p').filter({ hasText: topic }).first().waitFor();
  assert.equal(await entry(page, topic).getAttribute('aria-current'), 'page');
}

async function sendMessage(page, text) {
  await page.getByRole('textbox', {name: 'Message composer'}).fill(text);
  await button(page, 'Send message').click();
  await area(page).locator('p').filter({hasText: text}).first().waitFor();
}

async function checkSendOrder(page, prompt) {
  const gate = orderGates.get(prompt);
  const mine = area(page).locator('p').filter({ hasText: prompt });
  try {
    await sendMessage(page, prompt);
    await area(page).getByText('等待席位回复', { exact: true }).waitFor();
    assert.equal(await mine.count(), 1);
    await Promise.race([gate.arrived.promise, delay(6000).then(() => { throw Error('Order fixture received no request'); })]);
    gate.stream.resolve();
    const response = area(page).getByText('已收到顺序测试', { exact: true });
    await response.waitFor();
    assert.ok(await response.evaluate((reply, text) => {
      const mine = [...document.querySelectorAll('main p')].find(p => p.textContent.includes(text));
      return mine && Boolean(mine.compareDocumentPosition(reply) & Node.DOCUMENT_POSITION_FOLLOWING);
    }, prompt));
  } finally {
    gate.stream.resolve();
    gate.finish.resolve();
  }
  await area(page).getByText('Live API', { exact: true }).last().waitFor();
  assert.equal(await mine.count(), 1, 'The pending message should reconcile with the saved message');
}

async function dragSeparator(page, separator, dx, dy) {
  await separator.hover();
  const box = await separator.boundingBox();
  assert.ok(box, 'Resize handle is outside the viewport');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await page.mouse.move(x + dx, y + dy, {steps: 6});
    // WebView2 can coalesce the last pointermove until the next animation frame.
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  } finally {
    await page.mouse.up();
  }
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => done())));
}

const paneValue = async (separator) => Number(await separator.getAttribute('aria-valuenow'));
const composerSeparator = (page) => page.getByRole('separator', {name: /调整(消息)?输入区高度/});
const terminalSeparator = (page) => page.getByRole('separator', {name: '调整终端高度'});
const editor = (page) => page.getByRole('textbox', {name: 'Message composer'});
const primaryTab = (page, name) => page.getByRole('navigation', {name: 'Primary workspace navigation'}).getByRole('tab', {name, exact: true});

// 0.3.6 stored MaxTokens=0 and displayed only usage. Upgrades must preserve that setting.
let tokenLimit = '10000';
async function checkSession(page, topic, hasProposal, legacyDisplay = false) {
  const main = area(page);
  const other = topic === alpha ? beta : alpha;
  await main.locator('p').filter({ hasText: topic }).first().waitFor();
  await button(page, hasProposal ? '继续 · 质询' : '继续 · 提案').waitFor();
  assert.equal(await entry(page, topic).getAttribute('aria-current'), 'page');
  assert.equal(await entry(page, other).getAttribute('aria-current'), null);
  const transcript = await main.innerText();
  assert.ok(!transcript.includes(other), 'Messages from the other session leaked');
  assert.equal(transcript.includes('最小可验证行为'), hasProposal);
  if (previous && !legacyDisplay && hasProposal) {
    assert.match(transcript, /总量未知（已记录 [1-9]\d*/);
    return;
  }
  const usage = transcript.match(/(\d+)\s*\/\s*12\s*·\s*(\d+)(?:\s*\/\s*(\d+|∞))? tokens/);
  assert.ok(usage, 'Missing request and token counters');
  assert.equal(Number(usage[1]), hasProposal ? 1 : 0);
  if (legacyDisplay) assert.equal(Number(usage[2]) > 0, hasProposal);
  else assert.equal(Number(usage[2]), 0, 'Offline simulation does not consume model tokens');
  if (legacyDisplay && !hasProposal && !usage[3]) tokenLimit = '∞';
  assert.equal(usage[3], legacyDisplay && tokenLimit === '∞' ? undefined : tokenLimit);
  if (hasProposal) assert.match(transcript, /Demo/);
}

try {
  const servicePort = await listen(server);
  await runWindow('first', async (page) => {
    await button(page, '创建工作区').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('工作区名称').fill('Council V3 回归');
    await dialog.getByLabel('工作区目录').fill(workspace);
    await button(dialog, '创建并进入工作区').click();
    await button(page, '新建议事会话').waitFor();
    assert.ok(existsSync(resolve(workspace, '.git')));
    report.checks.push('Workspace created from the desktop in an isolated Git directory');
    await startSession(page, alpha);
    await button(page, '继续 · 提案').click();
    await button(page, '继续 · 质询').waitFor();
    await area(page).getByText('Demo', { exact: true }).waitFor();
    await capture(page, '01-offline-proposal');
    await startSession(page, beta);
    await checkSession(page, beta, false, Boolean(previous));
    await capture(page, '02-new-session');
    await entry(page, alpha).click();
    await checkSession(page, alpha, true, Boolean(previous));
    await capture(page, '03-switch-back');
    report.checks.push('Two sessions have independent messages, stage, usage and active selection');
  }, previous || payload);
  if (!githubRepo && process.env.COUNCIL_TEST_GITHUB_ERRORS === '1') {
    const pathKey = Object.keys(process.env).find(key => /^path$/i.test(key));
    const withoutGh = process.env[pathKey].split(';').filter(dir =>
      !existsSync(resolve(dir.replaceAll('"', ''), 'gh.exe'))).join(';');
    for (const [label, overrides, reason] of [
      ['github-offline', { GH_TOKEN: 'fixture-only', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1,localhost' }, '无法连接 GitHub'],
      ['github-missing', { [pathKey]: withoutGh }, '未找到 GitHub CLI'],
    ]) {
      await runWindow(label, async page => {
        await primaryTab(page, 'PR 评审').click();
        const alert = page.getByRole('alert').filter({ hasText: reason });
        await alert.waitFor({ timeout: 20000 });
        assert.doesNotMatch(await alert.innerText(), /Failed to fetch|proxyconnect|fixture-only/i);
        assert.equal(await page.getByLabel('GitHub 仓库地址').count(), 0);
        await button(page, '刷新账号').waitFor();
        await capture(page, label);
        report.checks.push(label + ' displays the cause and offers account refresh');
      }, payload, overrides);
    }
  }
  await runWindow('private', async (page) => {
    await checkSession(page, alpha, true);
    if (previous) report.checks.push('Previous desktop data restored by the new version');
    await button(page, '收起对话 · Council V3 回归').click();
    assert.equal(await entry(page, alpha).count(), 0);
    await button(page, '展开对话 · Council V3 回归').click();
    await entry(page, beta).waitFor();
    await area(page).getByRole('tab', {name: /方案/}).click();
    const plans = page.getByRole('region', { name: '方案文档' });
    await plans.getByText(/当前还没有 AI 修改或完成的设计文档/).waitFor();
    assert.doesNotMatch(await plans.innerText(), /最小可验证行为|council[.]db|草稿|Demo/);
    assert.equal(await plans.getByRole('article').count(), 0);
    assert.equal(await editor(page).count(), 0);
    await capture(page, '01a-documents');
    await area(page).getByRole('tab', { name: '全部轮次' }).click();
    await editor(page).waitFor();
    report.checks.push('Plans exclude chat proposals, demos and the SQLite path. All rounds restores the composer');
    await button(page, 'DeepSeek 私聊').click();
    await button(page, 'Back to council channel').waitFor();
    assert.ok(!(await area(page).innerText()).includes(alpha));
    await sendMessage(page, privateText);
    await area(page).getByText('Demo', {exact: true}).waitFor();
    assert.equal(await area(page).getByText('deepseek-chat', {exact: true}).count(), 2);
    assert.equal(await button(page, '指派协办').count(), 0);
    await area(page).getByTitle('Reply to message').first().click();
    await sendMessage(page, '引用上一条消息');
    await area(page).getByRole('note', {name: '引用消息'}).getByText(privateText).waitFor();
    await area(page).getByText('Demo', {exact: true}).nth(1).waitFor();
    await capture(page, '03a-direct-reply');
    await button(page, 'GPT 私聊').click();
    await area(page).getByRole('heading', {name: /GPT /}).waitFor();
    assert.ok(!(await area(page).innerText()).includes(privateText));
    await button(page, 'DeepSeek 私聊').click();
    await area(page).getByRole('note').getByText(privateText).waitFor();
    report.checks.push('Private chat, isolated recipient, persisted quoted message and no delegation');
    await primaryTab(page, '内置浏览器').click();
    const target = 'http://127.0.0.1:' + servicePort + '/browser/b?from=quote#part';
    const address = page.getByLabel('浏览器地址栏');
    await address.fill(target);
    await address.press('Enter');
    await page.getByText('Council protected B', {exact:true}).waitFor();
    await button(page, '引用到对话').click();
    await editor(page).filter({hasText: 'Council protected B'}).waitFor();
    assert.ok((await editor(page).innerText()).includes(target));
    await button(page, 'Send message').click();
    await area(page).getByText('Demo', {exact:true}).nth(2).waitFor();
    await button(area(page), 'Council protected B').first().click();
    await page.getByRole('tab', {name: /Council protected B/}).waitFor();
    assert.equal(await address.inputValue(), target);
    await primaryTab(page, '议事工作台').click();
    await primaryTab(page, '内置浏览器').click();
    assert.equal(await address.inputValue(), target);
    await primaryTab(page, '议事工作台').click();
    report.checks.push('A quoted webpage keeps its query and fragment when reopened from chat and across view switches');
  });
  await runWindow('direct-restart', async (page) => {
    await area(page).getByRole('note').getByText(privateText).waitFor();
    await button(page, 'Back to council channel').click();
    await checkSession(page, alpha, true);
    assert.ok(!(await area(page).innerText()).includes(privateText));
    report.checks.push('Restart in private chat and return to the original deliberation');
    await page.evaluate(() => {
      localStorage.setItem('ai-council-pane-widths-v1', JSON.stringify({ leftWidth: 301, rightWidth: 333 }));
      localStorage.setItem('ai-council-theme-v1', JSON.stringify('light'));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    const splitter = page.getByRole('separator', {name: '调整左侧栏宽度'});
    await splitter.waitFor();
    assert.equal(await splitter.getAttribute('aria-valuenow'), '301');
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), false);
    await splitter.press('ArrowRight');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('ai-council-pane-widths-v1')).left === 311);
    await page.keyboard.press('Control+b');
    await splitter.waitFor({state:'hidden'});
    await page.reload({waitUntil: 'domcontentloaded'});
    await entry(page, alpha).waitFor();
    assert.equal(await splitter.count(), 0);
    await page.keyboard.press('Control+b');
    await splitter.waitFor();
    assert.equal(await splitter.getAttribute('aria-valuenow'), '311');
    await splitter.dblclick();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('ai-council-pane-widths-v1')).left === 272);
    report.checks.push('V3 theme and pane migration, keyboard resize, collapse, restore and reset');

    const stableSidebarWidth = async (side, width) => {
      await page.waitForFunction(({side, width}) => {
        const handles = [...document.querySelectorAll('[role="separator"]')];
        const handle = handles.find((node) => node.getAttribute('aria-label') === '调整' + side + '侧栏宽度');
        const pane = side === '左' ? handle?.previousElementSibling : handle?.nextElementSibling;
        return pane && Math.abs(pane.getBoundingClientRect().width - width) <= 1;
      }, {side, width});
    };
    await stableSidebarWidth('左', 272);
    const centerWidth = (await area(page).boundingBox()).width;
    await dragSeparator(page, splitter, 48, 0);
    const draggedLeft = await paneValue(splitter);
    assert.ok(draggedLeft >= 318 && draggedLeft <= 322, 'Left pane did not follow the drag, observed width ' + draggedLeft);
    await stableSidebarWidth('左', draggedLeft);
    assert.ok((await area(page).boundingBox()).width < centerWidth - 45);
    await splitter.dblclick();
    assert.equal(await paneValue(splitter), 272);
    await stableSidebarWidth('左', 272);

    // Exercise both responsive layouts regardless of the Windows display scale.
    await page.setViewportSize({width: 1120, height: 800});
    await primaryTab(page, 'PR 评审').click();
    const right = page.getByRole('separator', {name: '调整右侧栏宽度'});
    await right.waitFor({state: 'hidden'});
    await button(page, '文件与评审').waitFor();
    await page.setViewportSize({width: 1340, height: 800});
    await right.waitFor();
    const rightStart = await paneValue(right);
    await stableSidebarWidth('右', rightStart);
    const reviewWidth = (await area(page).boundingBox()).width;
    await dragSeparator(page, right, -42, 0);
    const draggedRight = await paneValue(right);
    assert.ok(draggedRight >= rightStart + 40, `Right pane did not follow the drag (${rightStart} to ${draggedRight})`);
    await stableSidebarWidth('右', await paneValue(right));
    assert.ok((await area(page).boundingBox()).width < reviewWidth - 39);
    await right.press('ArrowRight');
    assert.ok(await paneValue(right) < rightStart + 40);
    await right.dblclick();
    assert.equal(await paneValue(right), 332);
    await dragSeparator(page, right, -30, 0);
    const savedRight = await paneValue(right);
    assert.ok(savedRight >= 360);
    await page.waitForFunction((width) => JSON.parse(localStorage.getItem('ai-council-pane-widths-v1')).right === width, savedRight);
    await page.reload({waitUntil: 'domcontentloaded'});
    await primaryTab(page, 'PR 评审').click();
    await right.waitFor();
    assert.equal(await paneValue(right), savedRight);
    await stableSidebarWidth('右', savedRight);
    await capture(page, '03d-review-width');
    await right.dblclick();
    report.checks.push('Left and right sidebar pointer resizing, keyboard direction and reset');
    report.checks.push('Responsive review sidebar and saved width after reload');

    await primaryTab(page, '议事工作台').click();
    const composer = composerSeparator(page);
    await composer.waitFor();
    assert.equal(await composer.getAttribute('aria-orientation'), 'horizontal');
    const initialHeight = (await editor(page).boundingBox()).height;
    await dragSeparator(page, composer, 0, -110);
    const tallHeight = (await editor(page).boundingBox()).height;
    assert.ok(tallHeight > initialHeight + 80, 'Composer editor did not grow');
    await composer.press('ArrowDown');
    const chosenHeight = (await editor(page).boundingBox()).height;
    assert.ok(chosenHeight < tallHeight - 7);
    await capture(page, '03b-composer-height');
    await button(page, 'DeepSeek 私聊').click();
    await button(page, 'Back to council channel').waitFor();
    assert.ok(Math.abs((await editor(page).boundingBox()).height - chosenHeight) <= 1);
    await button(page, 'Back to council channel').click();
    await page.reload({waitUntil: 'domcontentloaded'});
    await composer.waitFor();
    assert.ok(Math.abs((await editor(page).boundingBox()).height - chosenHeight) <= 1);
    await composer.dblclick();
    assert.ok(Math.abs((await editor(page).boundingBox()).height - initialHeight) <= 1);
    report.checks.push('Composer height by drag and keyboard, shared in private chat, restored after reload and reset');

    await primaryTab(page, 'AI 沙盒').click();
    const terminal = terminalSeparator(page);
    const terminalLog = page.locator('#council-sandbox-terminal');
    await terminal.waitFor();
    const terminalStart = await paneValue(terminal);
    const startPosition = (await terminal.boundingBox()).y;
    await dragSeparator(page, terminal, 0, -54);
    const terminalHeight = await paneValue(terminal);
    assert.ok(terminalHeight >= terminalStart + 50);
    assert.ok((await terminal.boundingBox()).y < startPosition - 49);
    await terminal.press('ArrowDown');
    const reducedHeight = await paneValue(terminal);
    assert.ok(reducedHeight < terminalHeight - 7);
    await button(page, 'Collapse terminal drawer').click();
    await terminal.waitFor({state: 'hidden'});
    await page.getByRole('button', {name: /展开终端/}).click();
    assert.equal(await paneValue(terminal), reducedHeight);
    await primaryTab(page, '议事工作台').click();
    await page.reload({waitUntil: 'domcontentloaded'});
    await primaryTab(page, 'AI 沙盒').click();
    await terminal.waitFor();
    assert.equal(await paneValue(terminal), reducedHeight);
    await terminalLog.waitFor();
    assert.equal(await terminalLog.locator('input').count(), 0);
    assert.ok(await button(page, '运行测试').isDisabled());
    await capture(page, '03c-terminal-height');
    await terminal.dblclick();
    assert.equal(await paneValue(terminal), terminalStart);
    await primaryTab(page, '议事工作台').click();
    report.checks.push('Terminal height by drag and keyboard, restored after collapse and reload, and reset');
  });
  await runWindow('restart', async (page, appPid) => {
    await checkSession(page, alpha, true);
    await capture(page, '04-restarted');
    await entry(page, beta).click();
    await checkSession(page, beta, false);
    report.checks.push('Fresh WebView after app restart restored active session, history, usage and stage');
    const tabs = page.getByRole('navigation', { name: 'Primary workspace navigation' }).getByRole('tab');
    const names = ['议事工作台', 'PR 评审', 'AI 沙盒', '执行甘特图', '内置浏览器'];
    assert.deepEqual(await tabs.allInnerTexts(), names);
    for (const i of [1, 2, 3, 4, 0]) {
      await tabs.nth(i).click();
      await page.getByRole('tab', { name: names[i], exact: true, selected: true }).waitFor();
      if (i === 1) await page.getByRole('heading', { name: '暂无待审查的变更' }).waitFor();
    }
    report.checks.push('Five desktop tabs and empty review view');
    await primaryTab(page, 'PR 评审').click();
    if (githubRepo) {
      await page.getByRole('status').filter({ hasText: /@[\w-]+/ }).waitFor();
      await page.getByLabel('GitHub 最近仓库').waitFor();
      await page.getByLabel('GitHub 仓库地址').fill('org/../bad');
      await button(page, '连接同步').click();
      await page.getByRole('alert').filter({hasText: '仓库格式无效'}).waitFor();
      await page.getByLabel('GitHub 仓库地址').fill(githubRepo);
      await button(page, '连接同步').click();
      await page.getByRole('heading', { name: '暂无待审查的变更' }).waitFor({ state: 'hidden' });
      await page.getByText(`GitHub · ${githubRepo}`, { exact: true }).waitFor();
      const refreshed = page.getByText(/\d+ PRs · \d{2}:\d{2}:\d{2} 更新/);
      await refreshed.waitFor();
      if (process.env.COUNCIL_TEST_GITHUB_POLL === '1') {
        const initial = await refreshed.innerText();
        await page.waitForFunction((previous) => [...document.querySelectorAll('span')].some((el) =>
          /^\d+ PRs · \d{2}:\d{2}:\d{2} 更新$/.test(el.textContent) && el.textContent !== previous
        ), initial, { timeout: 55000 });
        report.checks.push('Authenticated GitHub poll updated timestamp');
      }
      await button(page, '刷新').click();
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some((el) => el.innerText === '刷新' && !el.disabled));
      await page.getByRole('button', { name: /^Code Diff/ }).click();
      await page.getByRole('button', { name: /^复制 .+ Diff$/ }).first().waitFor();
      assert.equal(await page.getByText('重新加载差异', { exact: true }).count(), 0);
      await page.getByRole('button', { name: '断开 GitHub 仓库同步' }).click();
      await page.getByRole('heading', { name: '暂无待审查的变更' }).waitFor();
      report.checks.push('Authenticated GitHub profile, repositories, PR sync, diffs and disconnect');
      await page.evaluate((repo) => localStorage.setItem('ai-council-github-sync-v1', JSON.stringify({repo, login: 'fixture-user-with-different-login'})), githubRepo);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await primaryTab(page, 'PR 评审').click();
      await page.getByLabel('GitHub 最近仓库').waitFor();
      assert.equal(await page.getByLabel('GitHub 仓库地址').inputValue(), '');
      await page.waitForFunction(() => !JSON.parse(localStorage.getItem('ai-council-github-sync-v1')).repo);
      report.checks.push('A saved repository for another GitHub account is cleared on profile refresh');
    } else {
      await button(page, '登录 GitHub').waitFor();
      assert.equal(await page.getByLabel('GitHub 仓库地址').count(), 0);
      await capture(page, '04c-github-sign-in');
      report.checks.push('GitHub sign-in is offered with no authenticated account');
    }
    await primaryTab(page, '内置浏览器').click();
    const address = page.getByLabel('浏览器地址栏');
    const origin = 'http://127.0.0.1:' + servicePort;
    await address.fill(origin + '/browser/a');
    await address.press('Enter');
    await page.locator('[data-native-browser]').waitFor();
    await page.getByText('Council protected A', {exact:true}).waitFor();
    const checkBounds = async (mode) => {
      const actual = JSON.parse(execFileSync('pwsh', ['-NoProfile', '-File', 'tests/desktop/browser-bounds.ps1', '-AppPid', String(appPid)], {windowsHide: true, encoding: 'utf8'}));
      const expected = await page.locator('[data-native-browser]').evaluate(el => {
        const r = el.getBoundingClientRect();
        return [r.left, r.top, r.right, r.bottom].map(edge => edge * devicePixelRatio);
      });
      (report.browserBounds ??= []).push({mode, actual, expected});
      assert.ok(expected.every((edge, i) => Math.abs(edge - actual[i]) <= 1), mode + ' WebView2 outside its pane');
    };
    await checkBounds('desktop');
    await capture(page, '04a-browser');
    await button(page, '手机视图').click();
    const phone = await page.locator('[data-native-browser]').boundingBox();
    assert.ok(phone.width >= 350 && phone.width <= 390);
    await checkBounds('mobile');
    await page.keyboard.press('Control+b');
    await checkBounds('mobile collapsed sidebar');
    await button(page, '平板视图').click();
    await checkBounds('tablet');
    await page.keyboard.press('Control+b');
    await button(page, '桌面视图').click();
    await checkBounds('desktop restored');
    report.checks.push('Native child window matches all four pane edges within one physical pixel across viewport and sidebar changes');
    await address.fill(origin + '/browser/b');
    await address.press('Enter');
    await page.getByText('Council protected B', {exact:true}).waitFor();
    await button(page, '后退').click();
    await page.getByText('Council protected A', {exact:true}).waitFor();
    await button(page, '新建标签页').click();
    await page.locator('[data-native-browser]').waitFor({state:'hidden'});
    await page.getByText('Council protected A', {exact:true}).click();
    await page.locator('[data-native-browser]').waitFor();
    await primaryTab(page, '议事工作台').click();
    report.checks.push('Native WebView2 loads a frame-denied page, forwards its title and supports viewport changes, back and tab switching');
    // Keep the 503 fixture deterministic for both new and migrated workspaces.
    await page.getByRole('button', { name: /^预算 · (摘要接力|完整上下文|极简接力)$/ }).click();
    const budget = page.getByRole('dialog');
    if (previous) {
      assert.equal(await budget.locator('input[name=MaxTokens]').inputValue(), tokenLimit === '∞' ? '0' : tokenLimit);
      await budget.locator('input[name=AutoRetry]').uncheck();
      await budget.locator('input[name=MaxRetries]').fill('1');
    } else {
      assert.equal(await budget.locator('input[name=AutoRetry]').isChecked(), false);
      assert.equal(await budget.locator('input[name=MaxRetries]').inputValue(), '1');
    }
    await button(budget, '保存').click();
    await budget.waitFor({ state: 'hidden' });
    await button(page, '管理').click();
    await button(page, '模型网关').click();
    await page.getByLabel('OpenAI 兼容网关地址').fill('http://example.invalid/v1');
    const notices = page.getByRole('region', {name: '通知'});
    for (let i = 1; i <= 3; i++) {
      await button(page, '保存网关').click();
      await notices.getByText('仅允许 HTTPS 或本机 HTTP', {exact:true}).nth(i - 1).waitFor();
    }
    await notices.locator('.tst-toast[data-front]').hover();
    await page.waitForFunction(() => {
      const cards = Array.from(document.querySelectorAll('.tst-toast'), card => card.getBoundingClientRect());
      return cards.length === 3 && cards.slice(1).every((card, i) => card.bottom < cards[i].top);
    });
    assert.equal(await button(notices, '关闭通知').count(), 3);
    await capture(page, '04b-toasts');
    for (let i = 2; i >= 0; i--) {
      await button(notices, '关闭通知').first().click();
      await page.waitForFunction(n => document.querySelectorAll('.tst-toast').length === n, i);
    }
    report.checks.push('Repeated gateway validation errors stack, expand on hover and dismiss without closing the form');
    await page.getByLabel('OpenAI 兼容网关地址').fill('http://127.0.0.1:' + servicePort + '/v1');
    await button(page, '保存网关').click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await button(page, '继续 · 提案').click();
    try {
      await area(page).getByText(partial, { exact: true }).first().waitFor({ timeout: 6000 });
      await capture(page, '05-streaming');
      report.checks.push('Initial SSE chunk rendered before the server sent the second chunk');
    } finally {
      release.resolve();
    }
    await button(page, '继续 · 质询').waitFor();
    await area(page).getByText('Live API', { exact: true }).waitFor();
    const main = await area(page).innerText();
    assert.ok(main.includes(partial + final), 'Final SSE output missing');
    assert.match(main, new RegExp(`37\\s*/\\s*${tokenLimit} tokens`));
    assert.deepEqual(report.requests, [{ model: 'deepseek-chat', stream: true, includesAlpha: false, includesBeta: true }]);
    await capture(page, '06-stream-complete');
    report.checks.push('Loopback response, Live API label, token count and session-scoped HTTP context');
    for (const [label, target, title] of [
      ['参考页面', '/browser/a', 'Council protected A'],
      [origin + '/browser/b?source=chat#details', '/browser/b?source=chat#details', 'Council protected B'],
    ]) {
      await button(area(page), label).click();
      await page.getByText(title, { exact: true }).waitFor();
      assert.equal(await address.inputValue(), origin + target);
      await primaryTab(page, '议事工作台').click();
    }
    report.checks.push('AI Markdown links and plain URLs open their exact destinations in the native browser');
    await button(page, '继续 · 质询').click();
    await area(page).getByText('API Error', { exact: true }).first().waitFor();
    const failureCard = area(page).getByRole('status').filter({ hasText: /HTTP 503.*Local service unavailable/ });
    await failureCard.getByRole('button', { name: /剩余 1 次/ }).waitFor();
    assert.equal((await failureCard.innerText()).split('Local service unavailable').length, 2);
    await button(page, '重试席位').waitFor();
    await area(page).getByText(/总量未知（已记录 37/).first().waitFor();
    await button(page, '审计').click();
    await page.getByRole('dialog').getByText(/Token 总量未知，已记录/).waitFor();
    await button(page.getByRole('dialog'), '关闭').click();
    await capture(page, '07-api-error');
    assert.equal(report.requests.length, 2);
    await entry(page, alpha).click();
    await checkSession(page, alpha, true);
    assert.doesNotMatch(await area(page).innerText(), /Live API|API Error/);
    report.checks.push('HTTP 503 detail appeared in the error card with a retry action and offline history stayed intact');
    await button(page, '打开设置').click();
    await page.getByRole('button', { name: /外观与动效/ }).first().click();
    await page.getByText('启动时播放开场动画', { exact: true }).waitFor();
    assert.equal(await page.getByText(/重播开场动画|Replay Intro/).count(), 0);
    report.checks.push('Production appearance settings have no manual intro replay');
    await page.getByRole('button', { name: /AI 模型供应商/ }).first().click();
    await button(page, '添加自定义供应商').click();
    const form = page.locator('form').filter({ hasText: '供应商名称' });
    await form.getByLabel('供应商名称').fill('Loopback V3');
    await form.getByLabel('API Base URL').fill('http://127.0.0.1:' + servicePort + '/v1');
    await form.locator('input[type=password]').fill('fixture-only-v3');
    await button(form, '获取可用模型').click();
    await form.getByText(/已获取可用模型/).waitFor();
    await button(form, '保存并接入工作区').click();
    await page.getByText('Loopback V3', { exact: true }).first().waitFor();
    await button(page, '关闭设置').click();
    await page.reload({waitUntil:'domcontentloaded'});
    await entry(page, alpha).waitFor();
    assert.match(await area(page).innerText(), /Loopback V3/);
    assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('fixture-only-v3')), false);
    await area(page).getByRole('button', {name: '提案', exact: true}).click();
    await area(page).getByText('已保存到当前议题').waitFor();
    await capture(page, '08-provider-checklist');
    report.checks.push('Custom provider discovery, save and reload, no fixture key in localStorage, expandable reply checklist');
    await button(page, '指派协办').click();
    await button(page, '发送指派').click();
    await area(page).getByText('API Error', {exact:true}).waitFor();
    assert.equal(report.requests.length, 3);
    assert.equal(report.requests[2].model, 'gpt-4.1');
    assert.equal(report.requests[2].includesBeta, false);
    assert.equal(report.requests[2].includesAlpha, true);
    await button(page, '重试席位').click();
    await area(page).getByText(/已记录缺席/).waitFor();
    assert.match(await area(page).getByRole('status').filter({ hasText: '已记录缺席' }).innerText(), /HTTP 503.*Local service unavailable/);
    assert.equal(await button(page, '重试席位').count(), 0);
    assert.equal(report.requests.length, 4);
    report.checks.push('Delegation to the second role and single retry after an HTTP error');
    await area(page).getByRole('tab', {name: '全部轮次', exact: true}).click();
    await checkSendOrder(page, orderPrompts[0]);
    await button(page, 'DeepSeek 私聊').click();
    await button(page, 'Back to council channel').waitFor();
    await checkSendOrder(page, orderPrompts[1]);
    report.checks.push('Council and direct chat show the outgoing message during the wait, before streamed text, and exactly once after saving');
  });
  await runWindow('workspace-tasks', async (page) => {
    await button(page, 'Back to council channel').click();
    await entry(page, alpha).waitFor();
    const root = resolve(evidence, 'second-workspace');
    const topic = '第二工作区隔离任务';
    await area(page).getByRole('button', { name: '新建工作区', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('工作区名称').fill('独立测试工作区');
    await dialog.getByLabel('工作区目录').fill(root);
    await button(dialog, '创建并进入工作区').click();
    await dialog.waitFor({ state: 'hidden' });
    writeFileSync(resolve(root, 'existing-design.md'), 'Same content');
    writeFileSync(resolve(root, '.gitignore'), 'ignored-design.md');
    execFileSync('git', ['-C', root, 'add', 'existing-design.md', '.gitignore'], { windowsHide: true });
    execFileSync('git', ['-C', root, '-c', 'user.name=Council Test', '-c', 'user.email=fixture@localhost', 'commit', '-m', 'Fixture'], { windowsHide: true });
    await startSession(page, topic);
    await entry(page, alpha).click();
    await area(page).getByRole('heading', { name: 'Council V3 回归' }).waitFor();
    assert.ok(!(await area(page).innerText()).includes(topic));
    await entry(page, topic).click();
    await area(page).getByRole('heading', { name: '独立测试工作区' }).waitFor();
    assert.ok(!(await area(page).innerText()).includes(alpha));
    report.checks.push('Expanded workspace trees switch directly between shared conversations without crossing histories');
    const engine = async (request) => {
      const result = await page.evaluate(request => window.__TAURI_INTERNALS__.invoke('engine_request', { request }), request);
      assert.equal(result.Error, '');
      return result.State.Spaces[result.State.Current];
    };
    const second = await engine({ Op: 'gateway', Base: '' });
    await engine({ Op: 'roles', Role: 0, Member: { ...second.Roles[0], Run: true, Write: true } });
    await page.reload({waitUntil: 'domcontentloaded'});
    for (const stage of ['提案', '质询', '独立评审', '方案合并']) await button(page, '继续 · ' + stage).click();
    await button(page, '裁决通过').click();
    await button(page, '＋ 创建任务').click();
    await page.getByPlaceholder('说明要在独立工作树中完成的改动').fill('Write test and design document');
    await button(page, '创建工作树').click();
    await button(page, '请求 AI 写入').waitFor();
    await engine({ Op:'gateway', Base:'http://127.0.0.1:' + servicePort + '/task' });
    await button(page, '请求 AI 写入').click();
    await page.locator('#council-sandbox-terminal').getByText(/node check[.]mjs/).first().waitFor();
    assert.equal(await button(page, '审查差异').count(), 0);
    const written = (await engine({Op:'state'})).Tasks[0];
    assert.equal(written.Status, 'written');
    assert.ok(existsSync(resolve(written.Dir, 'routing.md')) && !existsSync(resolve(root, 'routing.md')));
    assert.deepEqual(written.DesignFiles, ['routing.md']);
    await primaryTab(page, '议事工作台').click();
    await area(page).getByRole('tab', {name: /方案/}).click();
    await button(page, '查看正文').click();
    await page.getByText('# Worktree design document', { exact:true }).waitFor();
    const plans = page.getByRole('region', { name: '方案文档' });
    assert.equal(await plans.getByRole('article').count(), 1);
    assert.equal(await plans.locator('code').innerText(), resolve(written.Dir, 'routing.md'));
    assert.doesNotMatch(await plans.innerText(), /README|design-log|check[.]mjs|council[.]db|草稿|Demo/);
    await capture(page, '09-document-preview');
    report.checks.push('Approved decision creates an isolated Git worktree and the plan tab reads the generated document at its exact location');
    await primaryTab(page, 'AI 沙盒').click();
    const run = button(page, '运行测试');
    await run.click();
    const logs = page.locator('#council-sandbox-terminal');
    await logs.getByText(/隔离容器不可用|隔离容器测试失败|fixture complete/).first().waitFor({timeout:30000});
    const result = (await engine({Op:'state'})).Tasks[0];
    if (result.Status === 'tested') {
      assert.match(result.Output, /fixture complete/);
      report.checks.push('Authorized test completed in Docker');
    } else {
      assert.equal(result.Status, 'written');
      assert.match(await logs.innerText(), /隔离容器不可用|隔离容器测试失败/);
      assert.ok(await run.isEnabled());
      report.checks.push('Docker failure surfaced in the real task log and the written task stayed retryable');
    }
    await capture(page, '10-sandbox');
    await primaryTab(page, '执行甘特图').click();
    await page.getByText(written.Branch, {exact:true}).first().waitFor();
    await button(page, '角色沙盒').click();
    await page.locator('#council-sandbox-terminal').getByText(/node check[.]mjs/).first().waitFor();
    report.checks.push('Gantt task detail opens the matching sandbox with its recorded command');
    await primaryTab(page, 'PR 评审').click();
    await area(page).getByText('任务来源与操作记录', {exact:true}).waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(), /全部检查通过|All council checks passed/i);
    await button(page,'PR #1 进度').click();
    await page.getByText(result.Status === 'tested' ? '等待审查差异' : '等待隔离测试通过', {exact:true}).first().waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(), /14 of 21 passed|Live in|0:42/);
    await button(page,'关闭 PR 进度卡片').click();
    report.checks.push('Local review card reports task provenance and actual stage, without synthetic CI checks');
    await primaryTab(page, '议事工作台').click();
    await startSession(page, '审计跨会话检查');
    await button(page, '审计').click();
    await dialog.getByText(/1 任务 · [1-9]\d* 文件/).waitFor();
    await button(dialog, '关闭').click();
    report.checks.push('Workspace audit includes task files from a different session');
    await page.keyboard.press('Control+k');
    await page.getByLabel('命令搜索').fill('角色与模型管理');
    await dialog.getByText('角色与模型管理', {exact:true}).click();
    await button(dialog, '＋ 添加角色').click();
    await dialog.getByLabel('显示名称').fill('验收员');
    await dialog.getByLabel('模型 ID').fill('review-fixture');
    await dialog.getByLabel('职责').fill('核对任务记录');
    await dialog.getByLabel('Skill', {exact:true}).fill('只核对任务');
    assert.equal(await button(dialog, '保存角色').isDisabled(), true);
    await button(dialog, '审阅手写 Skill').click();
    await dialog.getByText('来源 手动输入', {exact:true}).waitFor();
    await dialog.locator('pre').filter({hasText:'只核对任务'}).waitFor();
    await dialog.getByLabel('我已审阅来源与完整内容，允许此角色使用该 Skill').check();
    await dialog.getByLabel('读取授权上下文').check();
    await button(dialog, '保存角色').click();
    await dialog.waitFor({state:'hidden'});
    await page.reload({waitUntil:'domcontentloaded'});
    await button(page, '管理').click();
    await button(dialog, '查看 验收员 详情').click();
    await button(page, '编辑角色与权限').click();
    assert.equal(await dialog.getByLabel('模型 ID').inputValue(), 'review-fixture');
    assert.equal(await dialog.getByLabel('Skill', {exact:true}).inputValue(), '只核对任务');
    await dialog.getByText('已审阅 · 手动输入', {exact:true}).waitFor();
    for (const label of ['写入独立工作树', '请求运行测试', '创建本地提交', '向远端分享']) {
      assert.equal(await dialog.getByLabel(label).isChecked(), false);
    }
    await button(dialog, '取消').click();
    report.checks.push('Command palette opens role manager and a new role preserves its model, skill and independent permissions on reload');
  });
  await runWindow('profile-proxy', async page => {
    await button(page,'打开设置').click();
    await page.getByRole('button',{name:/沙盒与权限/}).first().click();
    await page.getByText(/固定规则 · 始终需要用户确认/).waitFor();
    await page.getByText(/尚未接入，当前不生效/).first().waitFor();
    await page.getByRole('button',{name:/个人资料与备份/}).first().click();
    await button(page,'设置个人资料').click();
    const profile = page.getByRole('dialog',{name:'本地个人资料'});
    await profile.getByLabel('显示名称').fill('本地测试员');
    assert.equal(await profile.locator('input[type=password]').count(),0);
    await button(profile,'保存个人资料').click();
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:/本地测试员/}).first().click();
    await page.getByRole('menuitem',{name:'编辑个人资料'}).click();
    assert.equal(await profile.getByLabel('显示名称').inputValue(),'本地测试员');
    await profile.getByLabel('显示名称').fill('本机用户');
    await button(profile,'保存个人资料').click();
    await page.getByRole('button',{name:/本机用户/}).first().click();
    await page.getByRole('menuitem',{name:'清除本地资料'}).click();
    assert.equal(await page.evaluate(()=>localStorage.getItem('ai-council-account-v1')),null);
    report.checks.push('Fixed settings and local profile creation, reload, edit and clear without a password');
    const dialog = page.getByRole('dialog');
    const openGateway = async () => { await button(page,'管理').click(); await button(page,'模型网关').click(); };
    await openGateway();
    await dialog.getByLabel('OpenAI 兼容网关地址').fill(`http://127.0.0.1:${servicePort}/forward`);
    await dialog.getByLabel('API 密钥').fill('upstream-fixture');
    await button(dialog,'保存网关').click();
    await openGateway();
    await button(dialog,'刷新已保存网关的模型').click();
    await dialog.getByText(/forwarded-model/).waitFor();
    await button(dialog,'启动本机反代').click();
    const url=await dialog.getByLabel('本机 API 地址').inputValue();
    const token=await dialog.getByLabel('本次访问令牌').inputValue();
    assert.ok(url.startsWith('http://127.0.0.1:') && token.length >= 32);
    assert.equal(await page.evaluate(token=>JSON.stringify(localStorage).includes(token),token),false);
    const res = await fetch(url+'/models',{headers:{Authorization:'Bearer '+token}});
    assert.equal((await res.json()).data[0].id,'forwarded-model');
    await button(dialog,'停止本机反代').click();
    await button(dialog,'启动本机反代').waitFor();
    await assert.rejects(fetch(url+'/models'));
    report.checks.push('Custom upstream model discovery and loopback reverse proxy start, request and stop');
    await dialog.getByLabel('OpenAI 兼容网关地址').fill(`http://127.0.0.1:${servicePort}/browser-tool`);
    await button(dialog,'保存网关').click();
    await dialog.waitFor({state:'hidden'});
    const navigate = async expected => {
      const result = await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('engine_request',{request:{Op:'mention',Role:0,Text:'open fixture'}}));
      assert.equal(result.Error,'');
      const space = result.State.Spaces[result.State.Current];
      const last = space.Sessions.find(s=>s.ID===space.ActiveSessionID).Messages.at(-1);
      assert.equal(last.Text,expected);
    };
    await navigate('control-ok');
    await primaryTab(page, '内置浏览器').click();
    await button(page,'接管控制').click();
    await button(page,'恢复 AI 控制').waitFor();
    await navigate('control-paused');
    await page.reload({waitUntil:'domcontentloaded'});
    await primaryTab(page, '内置浏览器').click();
    await button(page,'恢复 AI 控制').click();
    await button(page,'恢复 AI 控制').waitFor({state:'hidden'});
    await navigate('control-ok');
    report.checks.push('Native browser navigated, rejected a new AI operation after takeover, and resumed after reload and explicit consent');
  });
  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.consoleErrors, []);
  assert.deepEqual(report.cspViolations, []);
  report.status = 'passed';
} catch (error) {
  report.error = error.stack || String(error);
  process.exitCode = 1;
} finally {
  release.resolve();
  server.close();
  server.closeAllConnections();
  const json = JSON.stringify(report, null, 2);
  writeFileSync(resolve(evidence, 'result.json'), json + '\n');
  console.log(json);
}
