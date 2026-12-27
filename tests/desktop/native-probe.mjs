import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

const run = promisify(execFile);
assert.ok(process.argv[2], 'Usage: node tests/desktop/native-probe.mjs <council.exe>');
const executable = resolve(process.argv[2]);
const binary = readFileSync(executable);
assert.ok(binary.includes('COUNCIL_TEST_DATA_DIR'), 'Build must support isolated engine data');
const pe = binary.readUInt32LE(0x3c);
const subsystem = binary.readUInt16LE(pe + 4 + 20 + 68);
assert.equal(subsystem, 2, 'Release executable must use Windows GUI subsystem');
mkdirSync('work/windows-local-fixes', { recursive: true });
const evidence = mkdtempSync(resolve('work/windows-local-fixes/native-'));
const data = resolve(evidence, 'data');
const profile = resolve(evidence, 'profile');
mkdirSync(data); mkdirSync(profile);
const probe = createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening');
const port = probe.address().port; await new Promise(done => probe.close(done));
const app = spawn(executable, [], {
  cwd: dirname(executable), windowsHide: false,
  env: { ...process.env, COUNCIL_TEST_DATA_DIR: data, WEBVIEW2_USER_DATA_FOLDER: profile,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port + ' --remote-debugging-address=127.0.0.1' },
});
const report = { status: 'failed', executable, sha256: createHash('sha256').update(binary).digest('hex'), pid: app.pid, evidence, data, profile, port, subsystem, checks: [], native: [], errors: [] };
const inspect = async (action = 'inspect', folder, title) => {
  const args = ['-NoProfile', '-File', resolve('tests/desktop/native-window.ps1'), '-AppPid', String(app.pid), '-Action', action];
  if (folder) args.push('-Folder', folder);
  if (title) args.push('-Title', title);
  const result = await run('powershell.exe', args, { windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024 });
  const state = JSON.parse(result.stdout.replace(/^﻿/, ''));
  report.native.push({ action, at: new Date().toISOString(), ...state });
  return state;
};
let browser;
try {
  for (let i = 0; i < 150; ++i) {
    if (app.exitCode !== null) throw new Error('Application exited ' + app.exitCode);
    if (existsSync(resolve(data, 'engine/council.db')) && existsSync(resolve(profile, 'EBWebView')) &&
        await fetch('http://127.0.0.1:' + port + '/json/version').then(r => r.ok).catch(() => false)) break;
    await delay(200);
  }
  assert.ok(existsSync(resolve(data, 'engine/council.db')), 'Isolated database missing');
  assert.ok(existsSync(resolve(profile, 'EBWebView')), 'Isolated browser profile missing');
  browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
  const page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => report.errors.push(error.message));
  const state = await inspect('restore');
  assert.equal(state.windows.filter(w => w.visible && ['ConsoleWindowClass', 'CASCADIA_HOSTING_WINDOW_CLASS'].includes(w.className)).length, 0, 'Application descendant has a visible terminal');
  report.checks.push('GUI launch has no visible terminal window');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const modal = page.getByRole('dialog');
  const field = modal.getByLabel('工作区目录', { exact: true });
  const name = modal.getByLabel('工作区名称', { exact: true });
  await button('创建工作区').click();
  await field.fill(resolve(evidence, 'preserved-path'));
  await button('浏览…').click();
  const title = '选择或新建工作区文件夹';
  const native = await inspect('cancel', undefined, title);
  assert.equal(native.dialog.title, title);
  assert.ok(native.controls.some(control => control.enabled), 'Native new-folder button must be available');
  const waitForPicker = () => page.waitForFunction(() => !document.querySelector('[role="dialog"] fieldset').disabled);
  await waitForPicker();
  assert.equal(await field.inputValue(), resolve(evidence, 'preserved-path'), 'Cancel must preserve the entered path');
  report.checks.push('Native picker opens and cancel preserves path');
  const folder = resolve(evidence, 'selected-folder'); mkdirSync(folder);
  await button('浏览…').click();
  await inspect('select', folder, title);
  await waitForPicker();
  assert.equal((await field.inputValue()).toLowerCase(), folder.toLowerCase(), 'Selected folder must populate workspace path');
  report.checks.push('Native picker selects an existing directory');
  await page.screenshot({ path: resolve(evidence, 'selected-folder.png'), animations: 'disabled' });
  await button('浏览…').click();
  const created = await inspect('create', folder, title);
  await waitForPicker();
  assert.equal((await field.inputValue()).toLowerCase(), created.createdFolder.toLowerCase(), 'Native new folder must populate workspace path');
  report.checks.push('Native picker creates and selects a new directory');
  const workspaceName = 'Council 原生目录回归';
  await name.fill(workspaceName);
  await button('创建并进入工作区').click();
  await modal.waitFor({ state: 'hidden' });
  assert.ok(existsSync(join(created.createdFolder, '.git', 'HEAD')), 'Workspace directory must be initialized as a Git repository');
  report.checks.push('Selected directory initializes as a Council workspace and Git repository');
  const imported = resolve(evidence, 'import-repo');
  mkdirSync(imported);
  const importBranch = 'native-regression';
  await run('git.exe', ['init', '--initial-branch=' + importBranch, imported], { windowsHide: true });
  await button('导入 Git 仓库').click();
  await button('浏览…').click();
  await inspect('select', imported, '选择 Git 仓库根目录');
  await waitForPicker();
  assert.equal((await field.inputValue()).toLowerCase(), imported.toLowerCase(), 'Import directory must populate the workspace path');
  const importName = 'Council 原生导入回归';
  await name.fill(importName);
  await button('导入仓库').click();
  await modal.waitFor({ state: 'hidden' });
  await button(importName).waitFor();
  const importedWorkspace = page.locator('main');
  assert.ok((await importedWorkspace.innerText()).includes(importBranch), 'Imported workspace must display the repository branch');
  report.checks.push('Native picker imports a Git repository and preserves its branch');
  report.status = 'passed';
} catch (error) { report.errors.push(error.stack); process.exitCode = 1; }
finally {
  writeFileSync(resolve(evidence, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (browser) await browser.close();
  app.kill();
}
