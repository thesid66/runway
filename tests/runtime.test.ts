import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveRuntime } from '../src/main/runner';

// Each case replaces PATH completely so a globally installed CLI cannot hide a failure.
async function withRuntime(nodeFolder: string, cliRelative: string | undefined, check: (node: string, cli?: string) => Promise<void>) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'runway runtime '));
  const previousPath = process.env.PATH;
  try {
    const folder = path.join(root, nodeFolder);
    const node = path.join(folder, process.platform === 'win32' ? 'node.exe' : 'node');
    await mkdir(folder, { recursive: true });
    await writeFile(node, '');
    const cli = cliRelative ? path.resolve(folder, cliRelative) : undefined;
    if (cli) {
      await mkdir(path.dirname(cli), { recursive: true });
      await writeFile(cli, '');
    }
    process.env.PATH = folder;
    await check(node, cli);
  } finally {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    await rm(root, { recursive: true, force: true });
  }
}

test('resolves pnpm 11 mjs beside Node in a path containing spaces', async () => {
  await withRuntime('Node Installation', 'node_modules/pnpm/bin/pnpm.mjs', async (node, cli) => {
    assert.deepEqual(await resolveRuntime('pnpm'), { node, cli });
  });
});

test('resolves portable Node bin with pnpm in the sibling node_modules directory', async () => {
  await withRuntime('node/bin', '../node_modules/pnpm/bin/pnpm.mjs', async (node, cli) => {
    assert.deepEqual(await resolveRuntime('pnpm'), { node, cli });
  });
});

test('preserves pnpm cjs resolution', async () => {
  await withRuntime('node', 'node_modules/pnpm/bin/pnpm.cjs', async (node, cli) => {
    assert.deepEqual(await resolveRuntime('pnpm'), { node, cli });
  });
});

test('reports an actionable error when pnpm is missing', async () => {
  await withRuntime('node', undefined, async () => {
    await assert.rejects(resolveRuntime('pnpm'), /pnpm CLI was not found.*Install pnpm.*restart Runway/i);
  });
});
