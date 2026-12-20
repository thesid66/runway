import './style.css';
import { icon } from './icons';
import type { Snapshot, Project, Run } from '../shared';

const root = document.querySelector<HTMLDivElement>('#app')!;
const active = (run: Run) => ['starting', 'running', 'stopping'].includes(run.status);
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
let state: Snapshot;
let selectedProject = '';
let selectedRun = '';
let filter: 'all' | 'running' | 'favourites' | 'location' = 'all';
let location = '';
let query = '';
let settingsOpen = false;
let lastStructure = '';
let loading = false;
let refreshAgain = false;
let followOutput = true;
let outputCollapsed = true;
let outputOpened = false;
let otherScriptsOpen = false;
let helpOpen = false;
const busy = new Set<string>();
const pendingScripts = new Set<string>();
const markup = new Map<string, string>();

root.innerHTML = `<aside class="sidebar"><div class="brand"><div class="brand-mark">${icon('runway')}</div><div>Runway<span>Local workspace</span></div><span class="pilot">Pilot</span></div><div id="navigation"></div><div class="sidebar-bottom"><button class="nav-button" data-action="settings">${icon('settings')}<span>Manage locations</span></button><div class="local-note"><span class="dot"></span> On this computer</div></div></aside><main><header class="topbar"><div class="breadcrumb">Workspace ${icon('chevron')} <span id="breadcrumb-label">All projects</span></div><div class="runtime" id="runtime"></div></header><div class="page-heading"><div><div class="heading-line"><h1 id="page-title">All projects</h1><span class="count-pill" id="project-count">0</span></div><p id="page-description">Choose a project. Run a command. Get building.</p></div><button id="add-location" class="button" data-action="add">${icon('plus')} Add location</button></div><div id="notices"></div><section class="workspace"><div class="project-pane"><div class="project-toolbar"><label class="search">${icon('search')}<input id="search" type="search" placeholder="Find a project…" aria-label="Search projects" autocomplete="off"/><kbd>Ctrl K</kbd></label><button class="icon-button" data-action="rescan" id="rescan" title="Rescan locations" aria-label="Rescan locations">${icon('refresh')}</button></div><div class="list-label"><span>Projects</span><span id="list-count"></span></div><div id="project-list" class="project-list"></div><div class="list-footer" id="list-footer"></div></div><div id="project-detail" class="project-detail"></div></section><section id="console" class="console is-collapsed" aria-label="Command output"><div class="console-header"><div class="console-title">${icon('terminal')}<span>Output</span><span id="console-status"></span></div><div id="console-actions" class="console-actions"></div></div><div id="run-tabs" class="run-tabs" aria-label="Command runs"></div><div class="output-wrap"><pre id="output" tabindex="0" aria-label="Live command output"></pre><div id="output-empty" class="output-empty"></div></div><div class="console-footer"><span id="console-info">Select a script to get started</span><label><input id="follow" type="checkbox" checked/> Follow output</label></div></section><footer class="statusbar"><span id="status-summary"></span><span>Close to keep commands in the tray ${icon('info')}</span></footer></main><div id="announcements" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div><div id="toast" role="alert" hidden></div><dialog id="settings-dialog" aria-labelledby="settings-title"></dialog>`;
const element = (id: string) => document.getElementById(id)!;
const output = element('output');
const dialog = element('settings-dialog') as HTMLDialogElement;
function stableMarkup(id: string, html: string) {
  if (markup.get(id) === html) return;
  const container = element(id);
  const focused = document.activeElement instanceof HTMLButtonElement && container.contains(document.activeElement) ? { ...document.activeElement.dataset } : undefined;
  container.innerHTML = html;
  markup.set(id, html);
  if (focused) [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => Object.entries(focused).every(([key, value]) => button.dataset[key] === value))?.focus();
}
function captureFocus() {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !root.contains(focused)) return;
  const details = focused.tagName === 'SUMMARY' ? focused.parentElement?.id : undefined;
  if (!focused.id && !focused.dataset.action && !details) return;
  return { element: focused, id: focused.id, dataset: { ...focused.dataset }, details };
}
function restoreFocus(saved: ReturnType<typeof captureFocus>) {
  if (!saved || saved.element.isConnected) return;
  const replacement = saved.details ? document.getElementById(saved.details)?.querySelector('summary') : saved.id ? document.getElementById(saved.id) : [...root.querySelectorAll<HTMLElement>('[data-action]')].find(item => Object.entries(saved.dataset).every(([key, value]) => item.dataset[key] === value));
  replacement?.focus({ preventScroll: true });
}
function announceChanges(previous: Snapshot | undefined, next: Snapshot) {
  if (!previous) return;
  const changes: string[] = [];
  if (!previous.scanning && next.scanning) changes.push('Scanning project locations.');
  if (previous.scanning && !next.scanning) changes.push(`Scan complete. ${next.projects.length} projects found.`);
  for (const run of next.runs) if (previous.runs.find(item => item.id === run.id)?.status !== run.status) changes.push(`${run.projectName}, ${run.script}: ${run.status}${run.exitCode !== undefined ? `, exit code ${run.exitCode}` : ''}.`);
  if (changes.length) element('announcements').textContent = changes.join(' ');
}

function allProjects(): Project[] {
  const found = [...state.projects];
  for (const run of state.runs) if (active(run) && !found.some(project => project.id === run.projectId)) found.push({ id: run.projectId, path: run.projectPath, name: run.projectName, packageManager: 'npm', scripts: {} });
  return found;
}
function displayedProjects() {
  return allProjects().filter(project => {
    if (filter === 'running' && !state.runs.some(run => run.projectId === project.id && active(run))) return false;
    if (filter === 'favourites' && !state.settings.favourites.includes(project.id)) return false;
    if (filter === 'location') { const folder = location.replace(/[\\/]+$/, '').toLowerCase(); const target = project.path.toLowerCase(); if (target !== folder && !target.startsWith(folder + '\\') && !target.startsWith(folder + '/')) return false; }
    return `${project.name} ${project.path}`.toLowerCase().includes(query.toLowerCase());
  });
}
function chosenScript(project: Project) {
  const names = Object.keys(project.scripts);
  const saved = state.settings.selectedScripts[project.id];
  return names.includes(saved) ? saved : names.includes('dev') ? 'dev' : names.includes('start') ? 'start' : names[0];
}
function badge(status: string) { return `<span class="run-status ${esc(status)}"><span class="dot"></span>${esc(status[0].toUpperCase() + status.slice(1))}</span>`; }
function notify(error: unknown) {
  const toast = element('toast');
  const message = document.createElement('span');
  message.textContent = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(error);
  const dismiss = document.createElement('button');
  dismiss.type = 'button'; dismiss.className = 'icon-button'; dismiss.dataset.action = 'dismiss-error'; dismiss.setAttribute('aria-label', 'Dismiss error'); dismiss.innerHTML = icon('close');
  toast.replaceChildren(message, dismiss);
  toast.hidden = false;
}
async function refresh() {
  if (loading) { refreshAgain = true; return; }
  loading = true;
  try {
    do {
      refreshAgain = false;
      const previous = state;
      state = await window.runway.snapshot();
      announceChanges(previous, state);
      const signature = JSON.stringify({ ...state, runs: state.runs.map(({ logs, url, ...run }) => run) });
      if (signature !== lastStructure) { lastStructure = signature; render(); }
      else renderConsole();
    } while (refreshAgain);
  } catch (error) { notify(error); }
  finally { loading = false; }
}
function render() {
  const focused = captureFocus();
  const running = state.runs.filter(active);
  const projects = displayedProjects();
  const project = projects.find(item => item.id === selectedProject) ?? projects[0];
  if (project) selectedProject = project.id;
  else selectedProject = '';
  const titles = { all: 'All projects', running: 'Running', favourites: 'Favourites', location: location.split(/[\\/]/).filter(Boolean).at(-1) ?? 'Location' };
  element('page-title').textContent = titles[filter];
  element('breadcrumb-label').textContent = titles[filter];
  element('project-count').textContent = String(projects.length);
  element('page-description').textContent = filter === 'running' ? 'Your active projects. Stop, restart, or open their local address.' : filter === 'favourites' ? 'Your frequently used projects, ready to run.' : filter === 'location' ? location : 'Choose a project. Run a command. Get building.';
  element('runtime').innerHTML = `<span class="dot ${state.runtime.includes('not found') ? 'warning-dot' : ''}"></span>${esc(state.runtime.replace(' · system PATH', ''))}`;
  element('runtime').title = state.runtime;
  element('add-location').hidden = !state.settings.locations.length;
  const navItem = (key: string, title: string, symbol: string, count: number) => `<button class="nav-button ${filter === key ? 'selected' : ''}" data-action="filter" data-filter="${key}" ${filter === key ? 'aria-current="page"' : ''}>${icon(symbol)}<span>${title}</span><span class="nav-count">${count}</span></button>`;
  element('navigation').innerHTML = `<nav class="primary-nav" aria-label="Project filters">${navItem('all', 'All projects', 'grid', allProjects().length)}${navItem('running', 'Running', 'play', running.length)}${navItem('favourites', 'Favourites', 'star', state.projects.filter(project => state.settings.favourites.includes(project.id)).length)}</nav><div class="locations-heading"><span>Project locations</span></div><nav class="locations" aria-label="Project locations">${state.settings.locations.map(item => `<button class="nav-button ${filter === 'location' && location === item ? 'selected' : ''}" data-action="location" data-location="${esc(item)}" title="${esc(item)}">${icon('folder')}<span>${esc(item.split(/[\\/]/).filter(Boolean).at(-1) ?? item)}</span></button>`).join('') || '<p class="sidebar-hint">Your project folders<br/>will appear here.</p>'}</nav>`;
  element('list-count').textContent = `${projects.length} found`;
  const list = element('project-list');
  const scroll = list.scrollTop;
  list.innerHTML = projects.map(item => {
    const runs = running.filter(run => run.projectId === item.id);
    const favourite = state.settings.favourites.includes(item.id);
    return `<div class="project-row ${selectedProject === item.id ? 'selected' : ''}"><button class="project-select" data-action="project" data-id="${esc(item.id)}" aria-pressed="${selectedProject === item.id}"><span class="project-avatar ${runs.length ? 'is-running' : ''}">${icon(runs.length ? 'terminal' : 'folder')}</span><span class="project-text"><strong>${esc(item.name)}</strong><span title="${esc(item.path)}">${esc(item.path)}</span>${runs.length ? '<span class="project-running-label">Running</span>' : ''}</span></button><button class="icon-button favourite ${favourite ? 'is-favourite' : ''}" data-action="favourite" data-id="${esc(item.id)}" title="${favourite ? 'Remove from' : 'Add to'} favourites" aria-label="${favourite ? 'Remove' : 'Favourite'} ${esc(item.name)}" aria-pressed="${favourite}">${icon('star')}</button></div>`;
  }).join('') || `<div class="list-empty">${icon('search')}<strong>${query ? 'No matching projects' : filter === 'running' ? 'Nothing running yet' : filter === 'favourites' ? 'No favourites yet' : 'No projects yet'}</strong><p>${query ? 'Try another name or folder.' : filter === 'favourites' ? 'Use the star next to a project.' : filter === 'running' ? 'Run a script from All projects.' : 'Add a location containing your projects.'}</p></div>`;
  list.scrollTop = scroll;
  element('list-footer').innerHTML = state.scanning ? '<span class="dot warning-dot"></span> Scanning locations…' : `${icon('folder')} ${state.settings.locations.length} location${state.settings.locations.length === 1 ? '' : 's'} connected`;
  const rescan = element('rescan') as HTMLButtonElement;
  rescan.disabled = state.scanning; rescan.classList.toggle('spinning', state.scanning);
  element('notices').innerHTML = `${state.settingsError ? `<div class="notice error">${icon('info')}<div><strong>Saved settings could not be loaded</strong><p>${esc(state.settingsError)}</p><button class="button" data-action="reset">Back up and reset settings</button></div></div>` : ''}${state.warnings.length ? `<details class="notice"><summary>${state.warnings.length} location or project warning${state.warnings.length === 1 ? '' : 's'}</summary><div>${state.warnings.map(warning => `<p>${esc(warning)}</p>`).join('')}</div></details>` : ''}`;
  renderDetail(project);
  renderConsole();
  element('status-summary').innerHTML = `<span class="dot ${running.length ? '' : 'neutral-dot'}"></span>${running.length} command${running.length === 1 ? '' : 's'} running<span class="status-divider"></span>${state.projects.length} projects indexed`;
  if (settingsOpen) renderSettings();
  restoreFocus(focused);
}
function renderDetail(project?: Project) {
  const detail = element('project-detail');
  if (!project) {
    let title: string, description: string, action: string;
    if (query) { title = 'No matching projects'; description = `No projects match “${query}”. Try a different name or folder path.`; action = '<button class="button primary" data-action="clear-search">Clear search</button>'; }
    else if (state.scanning) { title = 'Finding your projects'; description = 'Looking for projects in your selected folders. Nothing runs automatically.'; action = ''; }
    else if (!state.settings.locations.length) { title = 'Add your project folders'; description = 'Choose where you build. Runway finds your projects so you can run them from here.'; action = `<button class="button primary" data-action="add">${icon('plus')} Add your first location</button><span class="welcome-footnote">Select one or more folders. Nothing runs until you choose Run.</span>`; }
    else if (filter === 'running' || filter === 'favourites') { title = filter === 'running' ? 'Nothing running yet' : 'Your favourites start here'; description = filter === 'running' ? 'Choose a project and run its usual command. Its output will open below.' : 'Use the star beside a project to keep it within easy reach.'; action = '<button class="button" data-action="filter" data-filter="all">Browse all projects</button>'; }
    else { title = 'No projects found here'; description = 'Runway looks for a package.json file inside your project folders. Add another location or rescan after creating a project.'; action = `<button class="button" data-action="add">${icon('plus')} Add another location</button>`; }
    detail.innerHTML = `<div class="welcome"><div class="welcome-mark">${icon(query ? 'search' : 'runway')}</div><h2>${esc(title)}</h2><p>${esc(description)}</p>${action}</div>`;
    return;
  }
  const scripts = Object.entries(project.scripts);
  const preferred = chosenScript(project);
  const projectRuns = state.runs.filter(run => run.projectId === project.id && active(run));
  const indexed = state.projects.some(item => item.id === project.id);
  const preferredRun = projectRuns.find(run => run.script === preferred);
  const otherScripts = scripts.filter(([name]) => name !== preferred);
  const quickLaunch = preferred ? `<section class="quick-launch" aria-label="Run this project"><div class="quick-launch-heading"><label for="script-picker">Run this project</label>${preferredRun ? badge(preferredRun.status) : ''}</div><div class="quick-launch-controls"><select class="script-picker" id="script-picker" aria-label="Script to run" data-project="${esc(project.id)}" ${pendingScripts.has(project.id) ? 'disabled' : ''}>${scripts.map(([name]) => `<option value="${esc(name)}" ${name === preferred ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select><button id="primary-run" class="button ${preferredRun ? 'stop-button' : 'primary'}" data-action="${preferredRun ? 'stop' : 'run'}" data-id="${esc(preferredRun?.id ?? project.id)}" data-script="${esc(preferred)}" ${preferredRun?.status === 'stopping' || pendingScripts.has(project.id) ? 'disabled' : ''} aria-label="${preferredRun ? 'Stop' : 'Run'} ${esc(preferred)}">${icon(preferredRun ? 'stop' : 'play')}${preferredRun ? 'Stop command' : 'Run project'}</button></div><code class="quick-command">${esc(project.scripts[preferred])}</code><p class="launch-hint">Runs <code>${esc(project.packageManager)} run ${esc(preferred)}</code> in this folder. Your choice is remembered.</p></section>` : `<div class="no-scripts">${icon('terminal')}<p>${indexed ? 'This project has no scripts in package.json.' : 'Its commands are still available in the output panel. Add its location again to discover scripts.'}</p></div>`;
  const alternatives = otherScripts.length ? `<details id="other-scripts" class="other-scripts" ${otherScriptsOpen ? 'open' : ''}><summary>Other scripts <span>(${otherScripts.length})</span></summary><div class="scripts">${otherScripts.map(([name, command]) => {
    const run = projectRuns.find(run => run.script === name);
    return `<div class="script-row"><div class="script-content"><span class="script-name">${icon('terminal')}<strong>${esc(name)}</strong>${run ? badge(run.status) : ''}</span><code title="${esc(command)}">${esc(command)}</code></div><button class="button ${run ? 'stop-button' : ''} script-run" data-action="${run ? 'stop' : 'run'}" data-id="${esc(run?.id ?? project.id)}" data-script="${esc(name)}" ${run?.status === 'stopping' ? 'disabled' : ''} aria-label="${run ? 'Stop' : 'Run'} ${esc(name)}">${icon(run ? 'stop' : 'play')}${run ? 'Stop' : 'Run'}</button></div>`;
  }).join('')}</div></details>` : '';
  detail.innerHTML = `<div class="detail-header"><div class="detail-name"><div class="detail-avatar">${icon('folder')}</div><div><h2>${esc(project.name)}</h2><span>${indexed ? esc(project.packageManager) + ' project' : 'Running outside indexed locations'}</span></div></div><button class="icon-button" data-action="folder" data-id="${esc(project.id)}" title="Open project folder" aria-label="Open project folder">${icon('external')}</button></div><div class="project-path" title="${esc(project.path)}">${icon('folder')}<span>${esc(project.path)}</span></div>${quickLaunch}${alternatives}<details id="task-help" class="task-help" ${helpOpen ? 'open' : ''}><summary>How do I run a project?</summary><ol class="help-steps"><li>Choose the script you usually run in a terminal. Often it is named <code>dev</code> or <code>start</code>.</li><li>Choose <strong>Run project</strong>. Its output opens below so you can follow progress.</li><li>When the command prints a local address, choose <strong>Open local URL</strong>. Use <strong>Stop</strong> when you are finished.</li></ol><p>Scripts come from this project’s package.json file. Install its dependencies before launching. Closing Runway keeps commands in the Windows tray; quit from the tray to stop them.</p></details>${!indexed ? '<div class="detail-note">Removing a location does not stop its commands.</div>' : ''}`;
}
function renderConsole() {
  if (!state) return;
  if (state.runs.length && !outputOpened) { outputOpened = true; outputCollapsed = false; }
  element('console').classList.toggle('is-collapsed', outputCollapsed);
  let runs = state.runs.filter(run => run.projectId === selectedProject);
  if (!selectedProject) runs = state.runs;
  let run = runs.find(item => item.id === selectedRun);
  if (!run) { run = runs.findLast(active) ?? runs.at(-1); selectedRun = run?.id ?? ''; }
  stableMarkup('run-tabs', runs.map(item => `<button class="run-tab ${item.id === selectedRun ? 'selected' : ''}" data-action="run-tab" data-id="${esc(item.id)}" aria-pressed="${item.id === selectedRun}"><span class="dot ${active(item) ? '' : item.status === 'failed' ? 'error-dot' : 'neutral-dot'}"></span>${esc(item.script)}<span class="run-tab-time">${new Date(item.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></button>`).join(''));
  stableMarkup('console-status', run ? badge(run.status) : '<span class="idle-label">No command selected</span>');
  stableMarkup('console-actions', `${run ? `${run.url && active(run) ? `<button class="button small" data-action="url" data-id="${esc(run.id)}" title="${esc(run.url)}">${icon('external')} Open local URL</button>` : ''}${!outputCollapsed ? `<button class="icon-button" data-action="clear" data-id="${esc(run.id)}" title="Clear output" aria-label="Clear output">${icon('trash')}</button>` : ''}<button class="button small" data-action="restart" data-id="${esc(run.id)}" ${run.status === 'stopping' ? 'disabled' : ''}>${icon('refresh')} Restart</button>${active(run) ? `<button class="button small stop-button" data-action="stop" data-id="${esc(run.id)}" ${run.status === 'stopping' ? 'disabled' : ''}>${icon('stop')} Stop</button>` : ''}` : ''}<button class="button small console-toggle" data-action="toggle-output" aria-expanded="${!outputCollapsed}" aria-controls="run-tabs output">${outputCollapsed ? 'Show output' : 'Hide output'}</button>`);
  const text = run?.logs ?? '';
  if (output.textContent !== text) { output.textContent = text; if (followOutput) output.scrollTop = output.scrollHeight; }
  stableMarkup('output-empty', text ? '' : `${icon('terminal')}<span>${run ? 'Waiting for command output…' : 'A quiet terminal. A good place to start.'}</span>${!run ? '<small>Run a project script to see its output here.</small>' : ''}`);
  element('output-empty').hidden = Boolean(text);
  element('console-info').textContent = run ? `${run.projectName} / ${run.script}${run.exitCode !== undefined ? ` · Exit ${run.exitCode}` : run.pid ? ` · PID ${run.pid}` : ''}${run.url ? ' · URL detected from output' : ''}` : 'Select a script to get started';
}
function renderSettings() {
  dialog.innerHTML = `<div class="modal-header"><div><h2 id="settings-title">Project locations</h2><p>Runway looks for projects inside these folders.</p></div><button class="icon-button" data-action="close-settings" title="Close" aria-label="Close locations">${icon('close')}</button></div><div class="modal-locations">${state.settings.locations.map(item => `<div class="modal-location">${icon('folder')}<span>${esc(item)}</span><button class="button small" data-action="remove" data-location="${esc(item)}" ${state.scanning ? 'disabled' : ''}>Remove</button></div>`).join('') || '<p class="muted">No locations added yet.</p>'}</div><div class="modal-note">${icon('info')}<p>Removing a location only removes it from this list. Your files stay where they are, and running commands keep going.</p></div><div class="modal-footer"><span>Settings are saved on this computer.</span><button class="button primary" data-action="add">${icon('plus')} Add locations</button></div>`;
}
root.addEventListener('click', async event => {
  const target = (event.target as Element).closest<HTMLButtonElement>('button[data-action]');
  if (!target || target.disabled) return;
  const { action, id = '', script = '', location: folder = '' } = target.dataset;
  const key = `${action}:${id}:${script}`;
  if (busy.has(key)) return;
  try {
    busy.add(key);
    if (action === 'filter') { filter = target.dataset.filter as typeof filter; render(); }
    else if (action === 'location') { filter = 'location'; location = folder; render(); }
    else if (action === 'project') { selectedProject = id; selectedRun = ''; otherScriptsOpen = false; render(); }
    else if (action === 'run-tab') { selectedRun = id; renderConsole(); }
    else if (action === 'settings') { settingsOpen = true; renderSettings(); dialog.showModal(); }
    else if (action === 'close-settings') { dialog.close(); settingsOpen = false; }
    else if (action === 'dismiss-error') { element('toast').hidden = true; }
    else if (action === 'clear-search') { query = ''; (element('search') as HTMLInputElement).value = ''; render(); (element('search') as HTMLInputElement).focus(); }
    else if (action === 'toggle-output') { outputCollapsed = !outputCollapsed; renderConsole(); }
    else {
      target.disabled = true;
      if (action === 'add') await window.runway.addLocation();
      else if (action === 'rescan') await window.runway.rescan();
      else if (action === 'remove') await window.runway.removeLocation(folder);
      else if (action === 'favourite') await window.runway.favourite(id);
      else if (action === 'run') {
        selectedProject = id;
        outputCollapsed = false;
        selectedRun = await window.runway.start(id, script);
        if (!state.settingsError) { await window.runway.chooseScript(id, script); }
      }
      else if (action === 'stop') await window.runway.stop(id);
      else if (action === 'restart') { const oldRun = state.runs.find(run => run.id === id); outputCollapsed = false; await window.runway.restart(id); selectedRun = ''; if (oldRun) selectedProject = oldRun.projectId; }
      else if (action === 'clear') await window.runway.clear(id);
      else if (action === 'folder') await window.runway.openFolder(id);
      else if (action === 'url') await window.runway.openUrl(id);
      else if (action === 'reset') await window.runway.resetSettings();
      await refresh();
      render();
    }
  } catch (error) { notify(error); }
  finally { busy.delete(key); if (target.isConnected) target.disabled = false; }
});
root.addEventListener('change', async event => {
  const target = event.target;
  if (!(target instanceof HTMLSelectElement) || target.id !== 'script-picker') return;
  const projectId = target.dataset.project!;
  if (pendingScripts.has(projectId)) return;
  pendingScripts.add(projectId);
  target.disabled = true;
  (element('primary-run') as HTMLButtonElement).disabled = true;
  try { await window.runway.chooseScript(projectId, target.value); await refresh(); }
  catch (error) { notify(error); }
  finally { pendingScripts.delete(projectId); render(); }
});
root.addEventListener('toggle', event => {
  if (!(event.target instanceof HTMLDetailsElement)) return;
  if (event.target.id === 'other-scripts') otherScriptsOpen = event.target.open;
  if (event.target.id === 'task-help') helpOpen = event.target.open;
}, true);
element('search').addEventListener('input', event => { query = (event.target as HTMLInputElement).value; render(); });
element('follow').addEventListener('change', event => { followOutput = (event.target as HTMLInputElement).checked; if (followOutput) output.scrollTop = output.scrollHeight; });
dialog.addEventListener('close', () => { settingsOpen = false; });
document.addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); (element('search') as HTMLInputElement).focus(); } });
if (window.runway) { window.runway.subscribe(() => { void refresh(); }); void refresh(); }
else { notify('The desktop connection is unavailable. Open Runway through its Windows application.'); }
