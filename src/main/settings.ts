import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
export interface Settings { locations: string[]; favourites: string[]; selectedScripts: Record<string, string> }
export class SettingsStore {
  private blocked = false;
  private pending = Promise.resolve();
  constructor(public readonly file: string) {}
  async load(): Promise<Settings> {
    let raw: string;
    try { raw = await readFile(this.file, 'utf8'); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { locations: [], favourites: [], selectedScripts: {} };
      this.blocked = true; throw new Error(`Cannot read settings at ${this.file}. Check file permissions.`);
    }
    try {
      const value = JSON.parse(raw);
      if (!Array.isArray(value.locations) || !value.locations.every((v: unknown) => typeof v === 'string') || !Array.isArray(value.favourites) || !value.favourites.every((v: unknown) => typeof v === 'string') || !value.selectedScripts || typeof value.selectedScripts !== 'object' || Array.isArray(value.selectedScripts) || !Object.values(value.selectedScripts).every(v => typeof v === 'string')) throw new Error('Invalid settings');
      return value;
    } catch { this.blocked = true; throw new Error(`Settings are invalid at ${this.file}. Back up and rename this file, then restart Runway. The original file has been preserved.`); }
  }
  save(settings: Settings): Promise<void> {
    if (this.blocked) return Promise.reject(new Error('Settings could not be loaded. Repair the settings file and restart before saving.'));
    const data = JSON.stringify(settings, null, 2);
    const operation = this.pending.catch(() => {}).then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      const temp = `${this.file}.${randomUUID()}.tmp`;
      await writeFile(temp, data, { encoding: 'utf8', mode: 0o600 });
      await rename(temp, this.file);
    });
    this.pending = operation; return operation;
  }
}
