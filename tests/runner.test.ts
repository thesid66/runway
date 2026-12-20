import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { Runner, loopbackUrl, type Run } from '../src/main/runner';
import { readProject } from '../src/main/catalog';
async function waitFor(check:()=>boolean, timeout=15000) { const start=Date.now(); while(!check()) {if(Date.now()-start>timeout) throw new Error('Timed out waiting for run'); await new Promise(r=>setTimeout(r,50));} }
async function isClosed(url:string) { const port=Number(new URL(url).port); return new Promise<boolean>(resolve=>{const socket=net.connect(port,'127.0.0.1'); socket.on('connect',()=>{socket.destroy();resolve(false)});socket.on('error',()=>resolve(true));}); }
test('restrict browser URLs to loopback HTTP(S)',()=>{assert.equal(loopbackUrl('https://evil.example'),undefined);assert.equal(loopbackUrl('file:///etc/passwd'),undefined);assert.equal(loopbackUrl('http://localhost:3000/'),'http://localhost:3000/');assert.equal(loopbackUrl('http://localhost@evil.example'),undefined);});

test('failed tree cleanup stays active, blocks restart and supports a successful retry', { timeout: 30000, skip: process.platform !== 'win32' }, async () => {
 const root = await mkdtemp(path.join(os.tmpdir(), 'runway-stop-failure-')), runner = new Runner();
 const systemRoot = process.env.SystemRoot;
 try {
  await writeFile(path.join(root, 'server.cjs'), `require('node:http').createServer((q,s)=>s.end('ok')).listen(0,'127.0.0.1',function(){console.log('http://127.0.0.1:'+this.address().port)})`);
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts: { dev: 'node server.cjs' } }));
  const run = await runner.start(await readProject(root), 'dev');
  await waitFor(() => !!runner.list().find(r => r.id === run.id)?.url);
  const url = runner.list().find(r => r.id === run.id)!.url!;
  process.env.SystemRoot = root;
  await assert.rejects(runner.stop(run.id), /taskkill/);
  assert.equal(runner.list()[0].status, 'stopping');
  assert.equal(await isClosed(url), false);
  await assert.rejects(runner.restart(run.id), /taskkill/);
  assert.equal(runner.list().length, 1);
  if (systemRoot === undefined) delete process.env.SystemRoot; else process.env.SystemRoot = systemRoot;
  await Promise.all([runner.stop(run.id), runner.stop(run.id)]);
  assert.equal(runner.list()[0].status, 'stopped');
  assert.equal(await isClosed(url), true);
 } finally {
  if (systemRoot === undefined) delete process.env.SystemRoot; else process.env.SystemRoot = systemRoot;
  await runner.stopAll(); await rm(root, { recursive: true, force: true });
 }
});
test('real npm servers support duplicate prevention, concurrency, restart and tree cleanup', {timeout:60000}, async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'runway-server-')), runner=new Runner();
 try {
  await writeFile(path.join(root,'server.cjs'),`require('node:http').createServer((q,s)=>s.end('ok')).listen(0,'127.0.0.1',function(){console.log('http://127.0.0.1:'+this.address().port)})`);
  await writeFile(path.join(root,'package.json'),JSON.stringify({name:'test-server',scripts:{dev:'node server.cjs',other:'node server.cjs',fail:'node -e "process.exit(7)"'}}));
  const project=await readProject(root), first=await runner.start(project,'dev');
  const get=(id:string):Run=>runner.list().find(r=>r.id===id)!;
  await waitFor(()=>!!get(first.id).url); const firstUrl=get(first.id).url!;
  assert.equal((await runner.start(project,'dev')).id,first.id); assert.equal(await isClosed(firstUrl),false);
  const other=await runner.start(project,'other');await waitFor(()=>!!get(other.id).url);assert.notEqual(get(other.id).url,firstUrl);
  const restarted=await runner.restart(first.id);assert.equal(await isClosed(firstUrl),true);await waitFor(()=>!!get(restarted.id).url);
  const newUrl=get(restarted.id).url!; await runner.stop(restarted.id);assert.equal(get(restarted.id).status,'stopped');assert.equal(await isClosed(newUrl),true);
  const fail=await runner.start(project,'fail'); await waitFor(()=>get(fail.id).status==='failed');assert.equal(get(fail.id).exitCode,7);
  await assert.rejects(runner.start(project,'--help'),/unsupported/);
  await writeFile(path.join(root,'package.json'),JSON.stringify({scripts:{}}));await assert.rejects(runner.start(project,'dev'),/no longer/);
 } finally {await runner.stopAll();await rm(root,{recursive:true,force:true});}
});
