import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile, rename, access } from 'node:fs/promises';
import { discover, type Project } from './catalog';
import { SettingsStore, type Settings } from './settings';
import { Runner } from './runner';
import type { Snapshot } from '../shared';

app.setName('Runway');
app.setAppUserModelId('local.runway.desktop');
const testArg = !app.isPackaged && process.argv.find(arg => arg.startsWith('--runway-test='));
type TestConfig = { userData: string; locations: string[]; pickerLocations: string[][] };
let testConfig: TestConfig | undefined;
let win: BrowserWindow;
let tray: Tray;
let quitting = false;
let quitPending = false;
let projects: Project[] = [];
let settings: Settings = { locations: [], favourites: [], selectedScripts: {} };
let scanning = false;
let warnings: string[] = [];
let settingsError: string | undefined;
let runtime = 'Checking installed Node.js…';
let store: SettingsStore;
let settingsPath: string;
let recoveryBackup: string | undefined;
let scanPromise: Promise<void> | undefined;
let saving: Promise<unknown> = Promise.resolve();
const launches = new Set<Promise<unknown>>();
let publishTimer: NodeJS.Timeout | undefined;
const pagePath = path.join(__dirname, 'ui/index.html');
const pageUrl = pathToFileURL(pagePath).href;
const active = (status: string) => ['starting', 'running', 'stopping'].includes(status);
function publish() {
  if (quitting) return;
  if (publishTimer) return;
  publishTimer = setTimeout(() => {
    publishTimer = undefined;
    if (win && !win.isDestroyed()) win.webContents.send('runway:changed');
    const count = runner.list().filter(run => active(run.status)).length;
    if (tray && !tray.isDestroyed()) tray.setToolTip(`Runway${count ? ` • ${count} running` : ' • Local project manager'}`);
  }, 80);
}
const runner = new Runner(publish);
function snapshot(): Snapshot { return { projects, runs: runner.list(), settings, scanning, warnings, settingsError, runtime }; }
function projectFor(id: unknown) {
  const project = projects.find(project => project.id === id);
  if (!project) throw new Error('Project is no longer indexed. Rescan its location first.');
  return project;
}
function runFor(id: unknown) {
  if (typeof id !== 'string') throw new Error('Invalid run.');
  const run = runner.list().find(run => run.id === id);
  if (!run) throw new Error('Run no longer exists.');
  return run;
}
function stringArg(value: unknown) { if (typeof value !== 'string' || value.length > 32768) throw new Error('Invalid argument.'); return value; }
function persist(update: (previous: Settings) => Settings): Promise<void> {
  const task = saving.then(async () => {
    if (settingsError) throw new Error('Resolve the settings error before changing saved preferences.');
    const next = update(settings);
    await store.save(next);
    settings = next;
    publish();
  });
  saving = task.catch(() => {});
  return task;
}
function scan(): Promise<void> {
  if (scanPromise) return scanPromise;
  scanning = true;
  publish();
  scanPromise = (async () => {
    try {
      // A directory picker can resolve while another request is already scanning.
      // Publish only a catalog built from the latest saved locations.
      for (;;) {
        const locations = [...settings.locations];
        const result = await discover(locations);
        if (JSON.stringify(locations) !== JSON.stringify(settings.locations)) continue;
        projects = result.projects; warnings = result.warnings;
        break;
      }
    }
    finally { scanning = false; scanPromise = undefined; publish(); }
  })();
  return scanPromise;
}
function handle(channel: string, action: (...args: any[]) => unknown) {
  ipcMain.handle(`runway:${channel}`, (event, ...args: unknown[]) => {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== pageUrl) throw new Error('Untrusted app request.');
    return action(...args);
  });
}
function showWindow() { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
async function requestQuit() {
  if (quitPending || quitting) return;
  quitPending = true;
  try {
    await Promise.allSettled([...launches]);
    const count = runner.list().filter(run => active(run.status)).length;
    if (count) {
      showWindow();
      const result = await dialog.showMessageBox(win, { type: 'question', title: 'Quit Runway?', message: `Stop ${count} running command${count === 1 ? '' : 's'} and quit?`, detail: 'Closing the window keeps your commands running in the tray.', buttons: ['Cancel', 'Stop commands and quit'], defaultId: 0, cancelId: 0, noLink: true });
      if (result.response !== 1) return;
      await runner.stopAll();
      if (runner.list().some(run => active(run.status))) throw new Error('Some commands are still running. Stop them before quitting.');
    }
    await saving;
    quitting = true;
    if (publishTimer) { clearTimeout(publishTimer); publishTimer = undefined; }
    tray.destroy();
    app.quit();
  } catch (error) { await dialog.showMessageBox(win, { type: 'error', title: 'Could not quit safely', message: error instanceof Error ? error.message : String(error) }); }
  finally { quitPending = false; }
}
function registerHandlers() {
  handle('snapshot', snapshot);
  handle('rescan', scan);
  handle('addLocation', async () => {
    if (scanning) throw new Error('Wait for the current scan to finish.');
    if (settingsError) throw new Error('Resolve the settings error first.');
    const picked = testConfig ? testConfig.pickerLocations.shift() ?? [] : (await dialog.showOpenDialog(win, { title: 'Choose project locations', buttonLabel: 'Add locations', properties: ['openDirectory', 'multiSelections'] })).filePaths;
    if (!picked.length) return;
    await persist(previous => ({ ...previous, locations: [...new Set([...previous.locations, ...picked.map(item => path.resolve(item))])] }));
    await scan();
  });
  handle('removeLocation', async (location: unknown) => {
    if (scanning) throw new Error('Wait for the current scan to finish.');
    const value = stringArg(location);
    await persist(previous => ({ ...previous, locations: previous.locations.filter(item => item !== value) }));
    await scan();
  });
  handle('favourite', async (id: unknown) => {
    const project = projectFor(id);
    await persist(previous => ({ ...previous, favourites: previous.favourites.includes(project.id) ? previous.favourites.filter(item => item !== project.id) : [...previous.favourites, project.id] }));
  });
  handle('chooseScript', async (id: unknown, value: unknown) => {
    const project = projectFor(id), script = stringArg(value);
    if (!Object.hasOwn(project.scripts, script)) throw new Error('Script no longer exists. Rescan the project.');
    await persist(previous => ({ ...previous, selectedScripts: { ...previous.selectedScripts, [project.id]: script } }));
  });
  handle('start', async (id: unknown, value: unknown) => {
    if (quitPending) throw new Error('A quit request is in progress.');
    const project = projectFor(id), script = stringArg(value);
    const launch = runner.start(project, script);
    launches.add(launch);
    try { return (await launch).id; } finally { launches.delete(launch); }
  });
  handle('stop', async (id: unknown) => { await runner.stop(runFor(id).id); });
  handle('restart', async (id: unknown) => {
    if (quitPending) throw new Error('A quit request is in progress.');
    const launch = runner.restart(runFor(id).id); launches.add(launch);
    try { await launch; } finally { launches.delete(launch); }
  });
  handle('clear', (id: unknown) => { runner.clear(runFor(id).id); });
  handle('openFolder', async (id: unknown) => {
    const project = projects.find(project => project.id === id);
    const run = runner.list().find(run => run.projectId === id);
    const target = project?.path ?? run?.projectPath;
    if (!target) throw new Error('Project folder is unavailable.');
    const error = await shell.openPath(target);
    if (error) throw new Error(error);
  });
  handle('openUrl', async (id: unknown) => {
    const run = runFor(id);
    if (!run.url || !active(run.status)) throw new Error('No active local URL is available.');
    const url = new URL(run.url);
    if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.username || url.password) throw new Error('Only local development URLs can be opened.');
    await shell.openExternal(url.href);
  });
  handle('resetSettings', async () => {
    if (!settingsError) return;
    const result = await dialog.showMessageBox(win, { type: 'warning', title: 'Reset saved settings?', message: 'Back up the unreadable settings and start fresh?', detail: 'Your project files and running commands will be kept.', buttons: ['Cancel', 'Back up and reset'], defaultId: 0, cancelId: 0 });
    if (result.response !== 1) return;
    if (!recoveryBackup) {
      const backup = `${settingsPath}.backup-${Date.now()}`;
      await rename(settingsPath, backup);
      recoveryBackup = backup;
    } else {
      // A previous replacement write may have failed; never overwrite its backup.
      await access(recoveryBackup);
    }
    const fresh: Settings = { locations: [], favourites: [], selectedScripts: {} };
    store = new SettingsStore(settingsPath);
    await store.save(fresh);
    settings = fresh; settingsError = undefined; recoveryBackup = undefined;
    await scan();
  });
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) showWindow(); });
  app.on('before-quit', event => { if (!quitting) { event.preventDefault(); void requestQuit(); } });
  app.on('window-all-closed', () => {});
  void app.whenReady().then(async () => {
    if (testArg) {
      testConfig = JSON.parse(await readFile(testArg.slice('--runway-test='.length), 'utf8'));
      app.setPath('userData', path.resolve(testConfig!.userData));
    }
    settingsPath = path.join(app.getPath('userData'), 'settings.json');
    store = new SettingsStore(settingsPath);
    try { settings = await store.load(); }
    catch (error) { settingsError = error instanceof Error ? error.message : String(error); }
    if (testConfig && !settingsError && !settings.locations.length && testConfig.locations.length) { settings.locations = testConfig.locations; await store.save(settings); }
    try { const { stdout } = await promisify(execFile)('node.exe', ['--version'], { windowsHide: true, timeout: 5000 }); runtime = `Node.js ${stdout.trim()} · system PATH`; }
    catch { runtime = 'Node.js not found on PATH'; }
    win = new BrowserWindow({ width: 1440, height: 920, minWidth: 1000, minHeight: 680, title: 'Runway', backgroundColor: '#16191e', autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png'), show: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false } });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    win.on('close', event => { if (!quitting) { event.preventDefault(); win.hide(); } });
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')));
    tray.setToolTip('Runway • Local project manager');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Runway', click: showWindow }, { type: 'separator' }, { label: 'Quit Runway…', click: () => { void requestQuit(); } }]));
    tray.on('click', showWindow);
    Menu.setApplicationMenu(null);
    registerHandlers();
    await win.loadFile(pagePath);
    win.show();
    await scan();
  }).catch(error => { dialog.showErrorBox('Runway could not start', error instanceof Error ? error.message : String(error)); quitting = true; app.quit(); });
}
