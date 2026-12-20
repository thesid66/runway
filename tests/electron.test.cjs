const { test } = require('node:test');
const assert = require('node:assert/strict');
const { _electron: electron } = require('playwright');
const { mkdtemp, mkdir, writeFile, readFile, readdir, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const net = require('node:net');

async function eventually(check, timeout = 15000) {
  const start = Date.now();
  let error;
  while (Date.now() - start < timeout) {
    try { const result = await check(); if (result) return result; } catch (err) { error = err; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw error ?? new Error('Condition timed out');
}
async function portIsClosed(port) {
  return new Promise(resolve => { const socket = net.connect(port, '127.0.0.1'); socket.once('connect', () => { socket.destroy(); resolve(false); }); socket.once('error', () => resolve(true)); });
}
async function fixture(root, folder, name) {
  const project = path.join(root, folder);
  await mkdir(project, { recursive: true });
  await writeFile(path.join(project, 'package.json'), JSON.stringify({ name, scripts: { dev: 'node server.cjs', worker: 'node worker.cjs', build: 'node -e "console.log(42)"' } }));
  await writeFile(path.join(project, 'server.cjs'), "const http=require('node:http');const s=http.createServer((q,r)=>r.end('Runway fixture'));s.listen(0,'127.0.0.1',()=>{console.log('http://127.0.0.1:'+s.address().port);console.log('hello <img src=x onerror=alert(1)>');});setInterval(()=>console.log('heartbeat'),200);");
  await writeFile(path.join(project, 'worker.cjs'), "console.log('worker online');setInterval(()=>{},1000);");
  return project;
}

test('Electron pilot: multi-location picker, real scripts, persistence, isolated bridge, tray and safe quit', { timeout: 120000 }, async () => {
  const temp = await mkdtemp(path.join(tmpdir(), 'Runway desktop & spaces '));
  const userData = path.join(temp, 'data');
  const first = path.join(temp, 'First root'), second = path.join(temp, 'Second root');
  await fixture(first, 'app one', 'fixture-dashboard');
  await fixture(second, 'app two', 'fixture-worker');
  const config = path.join(temp, 'config.json');
  await writeFile(config, JSON.stringify({ userData, locations: [], pickerLocations: [[first, second]] }));
  let desktop;
  const errors = [];
  const launchedUrls = [];
  try {
    desktop = await electron.launch({ args: [path.resolve('.'), `--runway-test=${config}`] });
    const page = await desktop.firstWindow();
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForSelector('h1');
    await page.getByRole('button', { name: 'Add your first location' }).click();
    await page.getByRole('button', { name: 'fixture-dashboard', exact: false }).first().waitFor();
    await eventually(async () => (await page.evaluate(() => window.runway.snapshot())).projects.length === 2);
    let snapshot = await page.evaluate(() => window.runway.snapshot());
    assert.equal(snapshot.settings.locations.length, 2);
    assert.match(snapshot.runtime, /^Node\.js v/);
    const dashboard = snapshot.projects.find(project => project.name === 'fixture-dashboard');
    await page.getByRole('button', { name: 'Favourite fixture-dashboard', exact: true }).click();
    await eventually(async () => (await page.evaluate(() => window.runway.snapshot())).settings.favourites.includes(dashboard.id));
    await page.getByRole('searchbox', { name: 'Search projects' }).fill('fixture-worker');
    assert.equal(await page.locator('.project-row').count(), 1);
    await page.getByRole('searchbox', { name: 'Search projects' }).fill('not-a-project');
    await page.getByRole('button', { name: 'Clear search', exact: true }).click();
    assert.equal(await page.getByRole('searchbox', { name: 'Search projects' }).inputValue(), '');
    const projectButton = page.locator(`button[data-action="project"]`).filter({ hasText: 'fixture-dashboard' });
    await projectButton.focus(); await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'project', 'Project keyboard activation preserves focus');
    assert.equal(await page.locator('#console').evaluate(node => node.classList.contains('is-collapsed')), true);
    await page.getByText('How do I run a project?', {exact:true}).click();
    assert.match(await page.locator('#task-help').textContent(), /Open local URL/);
    const protectedDuringSave = await page.evaluate(() => {
      const picker = document.getElementById('script-picker');
      picker.value = 'worker'; picker.dispatchEvent(new Event('change', {bubbles:true}));
      const button = document.getElementById('primary-run');
      const disabled = button.disabled; button.click(); return disabled;
    });
    assert.equal(protectedDuringSave, true, 'Run is disabled synchronously while the script choice is pending');
    await eventually(async () => await page.locator('#primary-run').getAttribute('data-script') === 'worker' && !(await page.locator('#primary-run').isDisabled()));
    assert.equal((await page.evaluate(() => window.runway.snapshot())).runs.length, 0, 'Immediate click cannot launch the previous script');
    await page.getByRole('combobox', { name: 'Script to run' }).selectOption('dev');
    await eventually(async () => await page.locator('#primary-run').getAttribute('data-script') === 'dev' && !(await page.locator('#primary-run').isDisabled()));
    await page.evaluate(() => { const picker=document.getElementById('script-picker'); picker.value='missing'; picker.dispatchEvent(new Event('change',{bubbles:true})); });
    await eventually(async () => await page.locator('#script-picker').inputValue() === 'dev' && !(await page.locator('#primary-run').isDisabled()));
    assert.equal(await page.locator('#primary-run').getAttribute('data-script'),'dev','Rejected selection restores saved script and matching Run command');
    await page.getByRole('button',{name:'Dismiss error',exact:true}).click();
    await page.getByRole('button', { name: 'Run dev', exact: true }).click();
    const dev = await eventually(async () => (await page.evaluate(() => window.runway.snapshot())).runs.find(run => run.script === 'dev' && run.url));
    assert.equal(await page.locator('#announcements').getAttribute('aria-live'), 'polite');
    assert.match(await page.locator('#announcements').textContent(), /fixture-dashboard, dev:/);
    assert.equal(await page.locator('#console').evaluate(node => node.classList.contains('is-collapsed')), false);
    launchedUrls.push(dev.url);
    assert.equal(await (await fetch(dev.url)).text(), 'Runway fixture');
    assert.equal(await page.locator('#output img').count(), 0);
    await eventually(async () => (await page.locator('#output').textContent()).includes('<img src=x'));
    await page.locator('#console-actions button[data-action="restart"]').focus();
    const previousOutput = await page.locator('#output').textContent();
    await eventually(async () => (await page.locator('#output').textContent()) !== previousOutput);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'restart', 'Live output preserves keyboard focus');
    await page.evaluate(async ({id}) => { await window.runway.start(id, 'dev'); }, {id: dashboard.id});
    snapshot = await page.evaluate(() => window.runway.snapshot());
    assert.equal(snapshot.runs.length, 1, 'Duplicate start returns current run');
    await page.getByRole('combobox', { name: 'Script to run' }).selectOption('worker');
    await eventually(async () => (await page.evaluate(() => window.runway.snapshot())).settings.selectedScripts[dashboard.id] === 'worker');
    await page.getByRole('button', { name: 'Run worker', exact: true }).click();
    await eventually(async () => (await page.evaluate(() => window.runway.snapshot())).runs.filter(run => run.status === 'running').length === 2);
    await page.getByRole('button', { name: 'Manage locations' }).click();
    await page.locator('.modal-location').filter({ hasText: first }).getByRole('button', { name: 'Remove' }).click();
    await page.getByRole('button', { name: 'Close locations' }).click();
    await page.locator('button[data-filter="running"]').click();
    await eventually(async () => (await page.locator('.project-row').count()) === 1);
    assert.match(await page.locator('#project-detail').textContent(), /Running outside indexed locations/);
    await page.locator('.run-tab').filter({ hasText: 'dev' }).click();
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await eventually(async () => (await page.evaluate(() => window.runway.snapshot())).runs.find(run => run.id === dev.id).status === 'stopped');
    await eventually(() => portIsClosed(Number(new URL(dev.url).port)));
    // Restart the remaining worker even after its location has been removed.
    await page.locator('.run-tab').filter({ hasText: 'worker' }).click();
    await page.getByRole('button', { name: 'Restart', exact: true }).click();
    await eventually(async () => (await page.evaluate(() => window.runway.snapshot())).runs.filter(run => run.script === 'worker').length === 2);
    await desktop.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; window.close(); });
    assert.equal(await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), false);
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].show());
    const exposed = await page.evaluate(() => ({ node: typeof window.require, keys: Object.keys(window.runway) }));
    assert.equal(exposed.node, 'undefined');
    assert.equal(exposed.keys.includes('invoke'), false);
    const denied = await desktop.evaluate(async ({ BrowserWindow }, preloadPath) => {
      const other = new BrowserWindow({ show: false, webPreferences: { preload: preloadPath, contextIsolation: true, sandbox: true, nodeIntegration: false } });
      await other.loadURL('data:text/html,<title>Untrusted sender</title>');
      const result = await other.webContents.executeJavaScript('window.runway.snapshot().then(()=>false,()=>true)');
      other.destroy(); return result;
    }, path.resolve('dist/preload.cjs'));
    assert.equal(denied, true, 'Other webContents cannot use privileged IPC');
    await desktop.evaluate(({ app, dialog }) => { dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false }); app.quit(); });
    await eventually(async () => desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length === 1));
    snapshot = await page.evaluate(() => window.runway.snapshot());
    assert.equal(snapshot.runs.some(run => run.status === 'running'), true, 'Cancel quit keeps commands running');
    await page.screenshot({ path: path.resolve('test-results/desktop-running.png') });
    await page.evaluate(async () => { const s = await window.runway.snapshot(); for (const r of s.runs) await window.runway.stop(r.id); });
    // Start a new web server, then verify quit stops it and releases its port.
    const remaining = snapshot.projects.find(project => project.name === 'fixture-worker');
    await page.evaluate(({ id }) => window.runway.start(id, 'dev'), {id: remaining.id});
    const quitRun = await eventually(async () => (await page.evaluate(() => window.runway.snapshot())).runs.find(run => run.projectId === remaining.id && run.url));
    launchedUrls.push(quitRun.url);
    await page.screenshot({ path: path.resolve('test-results/desktop-1280.png') });
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1000, 680));
    const overflow = await page.evaluate(() => ({ x: document.documentElement.scrollWidth > innerWidth, y: document.documentElement.scrollHeight > innerHeight }));
    assert.deepEqual(overflow, {x:false,y:false});
    await page.screenshot({ path: path.resolve('test-results/desktop-minimum.png') });
    const closed = desktop.waitForEvent('close');
    await desktop.evaluate(({ app, dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }); app.quit(); });
    await closed;
    desktop = undefined;
    await eventually(() => portIsClosed(Number(new URL(quitRun.url).port)));
    const persisted = JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'));
    assert.deepEqual(persisted.locations, [second]);
    assert.ok(persisted.favourites.includes(dashboard.id));
    assert.equal(persisted.selectedScripts[dashboard.id], 'worker');
    assert.deepEqual(errors, []);
    // Relaunch from persisted state, not the initial test config.
    desktop = await electron.launch({ args: [path.resolve('.'), `--runway-test=${config}`] });
    const restored = await desktop.firstWindow();
    await eventually(async () => (await restored.evaluate(() => window.runway.snapshot())).projects.length === 1);
    assert.equal((await restored.evaluate(() => window.runway.snapshot())).settings.favourites.includes(dashboard.id), true);
  } finally {
    if (desktop) {
      try { for (const page of desktop.windows()) await page.evaluate(async () => { const s = await window.runway.snapshot(); for (const r of s.runs) await window.runway.stop(r.id); }); } catch {}
      await desktop.close();
    }
    for (const url of launchedUrls) assert.equal(await portIsClosed(Number(new URL(url).port)), true, `Fixture port ${url} should be released`);
    await rm(temp, { recursive: true, force: true });
  }
});

test('concurrent location changes rescan the latest settings and corrupt settings can be backed up and reset', { timeout: 60000 }, async () => {
  const temp = await mkdtemp(path.join(tmpdir(), 'Runway catalog races '));
  const userData = path.join(temp, 'data'), first = path.join(temp, 'first'), second = path.join(temp, 'second');
  await mkdir(userData, { recursive: true });
  await fixture(first, 'app', 'race-first');
  await fixture(second, 'app', 'race-second');
  for (let i=0; i<45; i++) await mkdir(path.join(second, `nested-${i}`, 'deeper'), {recursive:true});
  const original = '{invalid settings';
  await writeFile(path.join(userData, 'settings.json'), original);
  const config = path.join(temp, 'config.json');
  await writeFile(config, JSON.stringify({userData, locations: [], pickerLocations: [[first], [second]]}));
  let desktop;
  try {
    desktop = await electron.launch({args:[path.resolve('.'),`--runway-test=${config}`]});
    const page = await desktop.firstWindow();
    await page.getByRole('button',{name:'Back up and reset settings'}).waitFor();
    await desktop.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1,checkboxChecked:false});});
    await page.getByRole('button',{name:'Back up and reset settings'}).click();
    await eventually(async()=> !(await page.evaluate(()=>window.runway.snapshot())).settingsError);
    const backup = (await readdir(userData)).find(name => name.startsWith('settings.json.backup-'));
    assert.ok(backup);
    assert.equal(await readFile(path.join(userData,backup),'utf8'), original);
    await page.evaluate(async()=>{await Promise.all([window.runway.addLocation(),window.runway.addLocation()]);});
    let snapshot = await page.evaluate(()=>window.runway.snapshot());
    assert.equal(snapshot.settings.locations.length,2);
    assert.equal(snapshot.projects.length,2);
    await page.evaluate(async()=>{const s=await window.runway.snapshot();await Promise.all(s.settings.locations.map(location=>window.runway.removeLocation(location)));});
    snapshot = await page.evaluate(()=>window.runway.snapshot());
    assert.deepEqual(snapshot.settings.locations,[]);
    assert.deepEqual(snapshot.projects,[],'Catalog must match latest saved locations after concurrent removal');
  } finally {
    if(desktop) await desktop.close();
    await rm(temp,{recursive:true,force:true});
  }
});
