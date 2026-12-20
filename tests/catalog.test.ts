import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { discover } from '../src/main/catalog';
import { SettingsStore } from '../src/main/settings';
test('multiple locations deduplicate overlap and exclude dependencies and hidden folders', async () => {
 const root = await mkdtemp(path.join(os.tmpdir(),'runway-catalog-'));
 try {
  for (const folder of ['one','two','one/node_modules/ignore','.hidden']) { await mkdir(path.join(root,folder),{recursive:true}); await writeFile(path.join(root,folder,'package.json'),JSON.stringify({name:folder,scripts:{dev:'node app.js'}})); }
  const result = await discover([root,path.join(root,'one')]); assert.deepEqual(result.projects.map(p=>p.name),['one','two']); assert.equal(result.warnings.length,0);
  await writeFile(path.join(root,'two','package.json'),'{'); assert.equal((await discover([root])).warnings.length,1);
 } finally { await rm(root,{recursive:true,force:true}); }
});
test('settings persist selections and refuse overwriting corrupt settings', async () => {
 const root = await mkdtemp(path.join(os.tmpdir(),'runway-settings-')), file = path.join(root,'settings.json');
 try { const store = new SettingsStore(file), settings = {locations:['D:\\Projects'],favourites:['x'],selectedScripts:{x:'dev'}}; assert.deepEqual((await store.load()).locations,[]); await store.save(settings); assert.deepEqual(await store.load(),settings); await writeFile(file,'broken'); await assert.rejects(store.load(),/preserved/); await assert.rejects(store.save(settings),/Repair/); assert.equal(await readFile(file,'utf8'),'broken'); } finally {await rm(root,{recursive:true,force:true});}
});
