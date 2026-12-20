import type { Project } from './main/catalog';
import type { Settings } from './main/settings';
import type { Run } from './main/runner';
export type { Project, Settings, Run };
export interface Snapshot { projects: Project[]; runs: Run[]; settings: Settings; scanning: boolean; warnings: string[]; settingsError?: string; runtime: string; }
export interface RunwayAPI {
  snapshot(): Promise<Snapshot>;
  addLocation(): Promise<void>;
  removeLocation(location: string): Promise<void>;
  rescan(): Promise<void>;
  favourite(projectId: string): Promise<void>;
  chooseScript(projectId: string, script: string): Promise<void>;
  start(projectId: string, script: string): Promise<string>;
  stop(runId: string): Promise<void>;
  restart(runId: string): Promise<void>;
  clear(runId: string): Promise<void>;
  openFolder(projectId: string): Promise<void>;
  openUrl(runId: string): Promise<void>;
  resetSettings(): Promise<void>;
  subscribe(callback: () => void): () => void;
}
declare global { interface Window { runway: RunwayAPI; } }
