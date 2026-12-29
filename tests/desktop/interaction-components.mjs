import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { createServer } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { chromium } from 'playwright';

mkdirSync('work/windows-local-fixes', { recursive: true });
const evidence = mkdtempSync(resolve('work/windows-local-fixes/interaction-'));
const fixture = relative(process.cwd(), evidence).replaceAll('\\', '/');
writeFileSync(resolve(evidence, 'index.html'), '<html><body><div id="root"></div><script type="module" src="./fixture.jsx"></script></body></html>');
writeFileSync(resolve(evidence, 'fixture.jsx'), `
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { SettingsModal } from '/src/components/SettingsModal.tsx';
import { MorphSelect } from '/src/components/MorphSelect.tsx';
import { CopyStreamButton } from '/src/components/CopyStreamButton.tsx';
import { DEFAULT_PROVIDERS, DEFAULT_SETTINGS } from '/src/types/settings.ts';
function Fixture() {
  const [providers, setProviders] = useState([DEFAULT_PROVIDERS[0]]);
  const [category, setCategory] = useState('providers');
  const [settingsOpen, setSettingsOpen] = useState(location.hash !== '#menu');
  const [value, setValue] = useState('0');
  const card = React.useRef(null);
  const source = React.useRef(null);
  if (location.hash === '#copy') return <div ref={card}>
    <span ref={source}>示例文本</span>
    <CopyStreamButton text="示例文本" containerRef={card} sourceRef={source}/>
  </div>;
  window.calls ??= [];
  window.showAppearance = () => setCategory('appearance');
  const toggle = (id, connected) => {
    window.calls.push(connected);
    return new Promise((resolve, reject) => {
      window.finishAction = (success) => {
        if (success) {
          setProviders(rows => rows.map(row => row.id === id ? {...row, connected} : row));
          resolve();
        } else reject(Error('fixture rejected'));
      };
    });
  };
  return <>
    <SettingsModal isOpen={settingsOpen} initialCategory={category} onClose={() => setSettingsOpen(false)}
      theme="light" onToggleTheme={() => {}} settings={DEFAULT_SETTINGS} onUpdateSettings={() => {}}
      onResetSettings={() => {}} providers={providers} onToggleProvider={toggle} onUpdateProvider={() => {}}
      onAddProvider={async () => {}} onRemoveProvider={async () => {}} onSaveProvider={async () => {}}
      onFetchProviderModels={async () => ['model']} account={null} onOpenProfile={() => {}} onClearProfile={() => {}} />
    {!settingsOpen && <div style={{position:'fixed',right:20,bottom:14}}>
      <MorphSelect ariaLabel="Review model" placement="up" menuMinWidth={240} value={value}
        onChange={setValue} options={Array.from({length:14}, (_,i)=>({value:String(i),label:'Model '+i,description:'Review role '+i}))}/>
    </div>}
  </>;
}
createRoot(document.getElementById('root')).render(<Fixture />);
`);
const report = { status: 'failed', evidence, checks: [], errors: [] };
const server = await createServer({
  configFile: false, root: process.cwd(), plugins: [tailwindcss()], esbuild: { jsx: 'automatic' },
  server: { host: '127.0.0.1', port: 0 }, logLevel: 'error',
});
let browser;
try {
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/' + fixture + '/index.html';
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 780 }, reducedMotion: 'no-preference' });
  page.on('pageerror', error => report.errors.push(error.message));
  await page.goto(base + '#menu', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.getByRole('button', { name: 'Review model', exact: true }).click();
  await page.waitForTimeout(250);
  const bounds = await page.getByRole('listbox', {name:'Review model'}).boundingBox();
  report.menuBounds = bounds;
  await page.screenshot({ path: resolve(evidence, '01-menu.png') });
  assert.ok(bounds.y >= 8 && bounds.y + bounds.height <= 772, 'Menu must remain inside the viewport');
  assert.ok(bounds.x >= 8 && bounds.x + bounds.width <= 1092, 'Menu must fit horizontally');
  await page.getByRole('option', { name: 'Model 13', exact: false }).click();
  assert.ok(await page.getByRole('button', {name:'Review model'}).innerText().then(text=>text.includes('Model 13')));
  report.checks.push('Upward model selector remains in bounds and its last option is selectable');
  await page.setViewportSize({ width: 280, height: 240 });
  await page.getByRole('button', {name:'Review model'}).click();
  await page.waitForTimeout(250);
  const smallBounds = await page.getByRole('listbox', {name:'Review model'}).boundingBox();
  report.smallMenuBounds = smallBounds;
  assert.ok(smallBounds.x >= 8 && smallBounds.x + smallBounds.width <= 272 && smallBounds.y >= 8 && smallBounds.y + smallBounds.height <= 232, 'Menu must adapt to small windows');
  await page.getByRole('option', { name: 'Model 12' }).click();
  assert.match(await page.getByRole('button', {name:'Review model'}).innerText(), /Model 12/);
  report.checks.push('Small-window selector is constrained and scrollable');
  await page.setViewportSize({ width: 1100, height: 780 });
  await page.goto(base);
  const toggle = page.getByRole('button', {name:'Toggle DeepSeek',exact:true});
  await toggle.waitFor();
  await page.waitForTimeout(250);
  await toggle.evaluate(button => window.initialToggle = button);
  for (const [next, success] of [[true, false], [true, true], [false, true], [true, true]]) {
    const before = await toggle.getAttribute('aria-pressed');
    const label = await toggle.innerText();
    await toggle.click();
    await page.waitForTimeout(400);
    assert.equal(await toggle.getAttribute('aria-pressed'), before, 'Connection indicator must await saved state');
    assert.equal(await toggle.innerText(), label);
    assert.equal(await toggle.evaluate(button => getComputedStyle(button).opacity), '1');
    assert.equal(await toggle.isDisabled(), true);
    await page.evaluate(success => window.finishAction(success), success);
    await page.waitForTimeout(850);
    assert.equal(await toggle.getAttribute('aria-pressed'), success ? String(next) : before);
    assert.equal((await toggle.innerText()) !== label, success);
    assert.ok(await toggle.evaluate(button=>button === window.initialToggle), 'Provider action must preserve the button element');
    assert.equal(await toggle.isDisabled(), false);
  }
  assert.deepEqual(await page.evaluate(()=>window.calls), [true,true,false,true]);
  await toggle.focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(80);
  await page.evaluate(()=>window.finishAction(true));
  await page.waitForTimeout(850);
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
  const box = await toggle.boundingBox();
  await page.mouse.move(box.x + 25, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 85, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(()=>window.calls), [true,true,false,true,false,true]);
  await page.evaluate(()=>window.finishAction(true));
  await page.waitForFunction(() => window.initialToggle.getAttribute('aria-pressed') === 'true');
  report.checks.push('Provider connect, disconnect, failed save, keyboard and drag reconcile without remounting or early success');
  await page.evaluate(()=>window.showAppearance());
  await page.getByRole('button',{name:'Toggle DeepSeek'}).waitFor({state:'hidden'});
  assert.equal(await page.getByText(/重播开场动画|Replay Intro/).count(),0);
  await page.screenshot({ path: resolve(evidence, '02-appearance.png') });
  report.checks.push('Appearance settings no longer offer intro replay');
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto(base + '#copy');
  await page.reload();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {value: {writeText: async () => { throw Error('denied'); }}});
    document.execCommand = () => false;
  });
  const copy = page.getByRole('button', {name: 'Copy message'});
  await copy.click();
  await page.getByTitle('复制失败，请重试').waitFor();
  assert.equal(await copy.getByRole('status').innerText(), '复制失败');
  assert.equal(await page.locator('textarea, canvas').count(), 0);
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.copied = text; }; });
  await copy.click();
  await page.getByTitle('已复制').waitFor();
  assert.equal(await page.evaluate(() => window.copied), '示例文本');
  assert.equal(await page.locator('canvas, [role=status]').count(), 0);
  report.checks.push('Clipboard denial, cleanup, successful retry and reduced motion');
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
} catch (error) {
  report.error = error.stack;
  process.exitCode = 1;
} finally {
  await browser?.close();
  await server.close();
  writeFileSync(resolve(evidence, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
