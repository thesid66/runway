import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

export type PackageManager = 'npm' | 'pnpm' | 'yarn';
export interface Project { id: string; path: string; name: string; scripts: Record<string, string>; packageManager: PackageManager }
const ignored = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', 'target']);
export const projectId = (folder: string) => process.platform === 'win32' ? folder.toLowerCase() : folder;
export async function readProject(folder: string): Promise<Project> {
  const canonical = await realpath(folder);
  const manifest = JSON.parse(await readFile(path.join(canonical, 'package.json'), 'utf8'));
  const scripts: Record<string, string> = Object.create(null);
  for (const [name, value] of Object.entries(manifest.scripts ?? {})) if (typeof value === 'string') scripts[name] = value;
  let packageManager: PackageManager = 'npm';
  if (typeof manifest.packageManager === 'string') {
    const name = manifest.packageManager.split('@')[0];
    if (!['npm', 'pnpm', 'yarn'].includes(name)) throw new Error(`Unsupported package manager ${name}. Use npm, pnpm or Yarn for this pilot.`);
    packageManager = name as PackageManager;
  } else {
    const names = new Set(await readdir(canonical));
    if (names.has('pnpm-lock.yaml')) packageManager = 'pnpm';
    else if (names.has('yarn.lock')) packageManager = 'yarn';
  }
  return { id: projectId(canonical), path: canonical, name: typeof manifest.name === 'string' ? manifest.name : path.basename(canonical), scripts, packageManager };
}
export async function discover(locations: string[]): Promise<{ projects: Project[]; warnings: string[] }> {
  const projects: Project[] = [], warnings: string[] = [], visited = new Set<string>();
  async function walk(folder: string) {
    try {
      const canonical = await realpath(folder), id = projectId(canonical);
      if (visited.has(id)) return;
      visited.add(id);
      const entries = await readdir(canonical, { withFileTypes: true });
      if (entries.some(e => e.name === 'package.json' && e.isFile())) {
        try { projects.push(await readProject(canonical)); } catch (error) { warnings.push(`${canonical}: ${String(error)}`); }
      }
      for (const entry of entries) if (entry.isDirectory() && !entry.isSymbolicLink() && !entry.name.startsWith('.') && !ignored.has(entry.name)) await walk(path.join(canonical, entry.name));
    } catch (error) { warnings.push(`Cannot scan ${folder}. Check that the folder exists and is accessible. ${String(error)}`); }
  }
  for (const location of locations) { if ((await stat(location).catch(() => null))?.isDirectory()) await walk(location); else warnings.push(`Location unavailable: ${location}. Reconnect the drive or remove this location.`); }
  return { projects: projects.sort((a,b) => a.name.localeCompare(b.name)), warnings };
}
