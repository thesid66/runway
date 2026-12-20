import { spawn, type ChildProcess } from 'node:child_process';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readProject, type Project, type PackageManager } from './catalog';

export interface Run { id: string; projectId: string; projectPath: string; projectName: string; script: string; status: 'starting'|'running'|'stopping'|'stopped'|'succeeded'|'failed'; logs: string; url?: string; pid?: number; exitCode?: number; startedAt: number }
const active = (run: Run) => ['starting','running','stopping'].includes(run.status);
export function loopbackUrl(value: string): string | undefined {
  try { const url = new URL(value); if (['http:','https:'].includes(url.protocol) && ['localhost','127.0.0.1','[::1]'].includes(url.hostname) && !url.username && !url.password) return url.href; } catch {} return undefined;
}
async function exists(file: string) { return access(file).then(() => true, () => false); }
export async function resolveRuntime(manager: PackageManager): Promise<{node: string; cli: string}> {
  const folders = (process.env.PATH ?? '').split(path.delimiter).map(s => s.replace(/^"|"$/g, ''));
  let node: string | undefined;
  for (const folder of folders) { const file = path.join(folder, process.platform === 'win32' ? 'node.exe' : 'node'); if (await exists(file)) { node = file; break; } }
  if (!node) throw new Error('Node.js was not found on PATH. Install Node.js, then restart Runway.');
  const candidates = manager === 'npm' ? ['node_modules/npm/bin/npm-cli.js'] : manager === 'pnpm' ? [
    'node_modules/pnpm/bin/pnpm.mjs', 'node_modules/pnpm/bin/pnpm.cjs',
    '../node_modules/pnpm/bin/pnpm.mjs', '../node_modules/pnpm/bin/pnpm.cjs',
    'node_modules/corepack/dist/pnpm.js'
  ] : ['node_modules/yarn/bin/yarn.js','node_modules/corepack/dist/yarn.js'];
  for (const folder of [path.dirname(node), ...folders]) for (const relative of candidates) { const cli = path.join(folder, relative); if (await exists(cli)) return { node, cli }; }
  throw new Error(`${manager} CLI was not found beside Node.js or on PATH. Install ${manager} globally and restart Runway.`);
}
export class Runner {
  private runs = new Map<string, Run>();
  private children = new Map<string, { child: ChildProcess; done: Promise<void> }>();
  private pending = new Set<string>();
  private stops = new Map<string, Promise<void>>();
  constructor(private onChange: () => void = () => {}) {}
  list(): Run[] { return [...this.runs.values()].map(run => ({...run})); }
  async start(project: Project, script: string): Promise<Run> {
    const key = `${project.id}\0${script}`;
    const duplicate = [...this.runs.values()].find(r => r.projectId === project.id && r.script === script && active(r));
    if (duplicate) return {...duplicate};
    if (this.pending.has(key)) throw new Error('This script is already starting. Select its running output.');
    this.pending.add(key);
    try {
      const fresh = await readProject(project.path);
      if (fresh.id !== project.id || !Object.hasOwn(fresh.scripts, script) || !script || script.startsWith('-') || /[\0\r\n]/.test(script)) throw new Error('This script is no longer available or its name is unsupported. Rescan the project and select a script.');
      const runtime = await resolveRuntime(fresh.packageManager);
      const run: Run = { id: randomUUID(), projectId: fresh.id, projectPath: fresh.path, projectName: fresh.name, script, status: 'starting', logs: '', startedAt: Date.now() };
      this.runs.set(run.id, run); this.onChange();
      const child = spawn(runtime.node, [runtime.cli, 'run', script], { cwd: fresh.path, windowsHide: true, stdio: ['ignore','pipe','pipe'], env: { ...process.env, PATH: `${path.dirname(runtime.node)}${path.delimiter}${process.env.PATH ?? ''}`, FORCE_COLOR: '0', ELECTRON_RUN_AS_NODE: undefined } });
      run.pid = child.pid;
      const append = (chunk: Buffer) => { run.logs = (run.logs + chunk.toString().replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')).slice(-200_000); for (const candidate of run.logs.slice(-4000).match(/https?:\/\/[^\s<>"']+/g) ?? []) { const url = loopbackUrl(candidate); if (url) run.url = url; } this.onChange(); };
      child.stdout?.on('data', append); child.stderr?.on('data', append);
      const done = new Promise<void>(resolve => {
        child.once('spawn', () => { if (run.status === 'starting') run.status = 'running'; this.onChange(); });
        child.once('error', error => { run.logs += `\nCould not launch: ${error.message}. Check the installed runtime.\n`; run.status = 'failed'; this.onChange(); });
        child.once('close', code => { run.exitCode = code ?? undefined; if (run.status !== 'stopping') run.status = code === 0 ? 'succeeded' : 'failed'; this.onChange(); resolve(); });
      });
      this.children.set(run.id, {child, done}); return {...run};
    } finally { this.pending.delete(key); }
  }
  async stop(id: string): Promise<void> {
    const pending = this.stops.get(id);
    if (pending) return pending;
    const stopping = this.stopRun(id);
    this.stops.set(id, stopping);
    try { await stopping; } finally { this.stops.delete(id); }
  }
  private async stopRun(id: string): Promise<void> {
    const run = this.runs.get(id), entry = this.children.get(id);
    if (!run || !entry || !active(run)) return;
    run.status = 'stopping'; this.onChange();
    if (entry.child.pid) {
      if (process.platform === 'win32') await new Promise<void>((resolve, reject) => {
        const killer = spawn(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(entry.child.pid), '/T', '/F'], { windowsHide: true });
        killer.once('error', () => reject(new Error('Could not run Windows taskkill. Check Task Manager before restarting.'))); killer.once('close', code => code === 0 ? resolve() : reject(new Error('Could not stop this process tree. Check Task Manager before restarting.')));
      });
      else entry.child.kill('SIGTERM');
    }
    await Promise.race([entry.done, new Promise<never>((_,reject) => { const timer = setTimeout(() => reject(new Error('Process did not stop. Check Task Manager before restarting.')), 10000); timer.unref(); })]);
    run.status = 'stopped'; this.onChange();
  }
  async restart(id: string): Promise<Run> { const run = this.runs.get(id); if (!run) throw new Error('Run not found. Select a project script.'); await this.stop(id); return this.start(await readProject(run.projectPath), run.script); }
  clear(id: string) { const run = this.runs.get(id); if (run) { run.logs = ''; this.onChange(); } }
  async stopAll() { await Promise.all(this.list().filter(active).map(run => this.stop(run.id))); }
}
