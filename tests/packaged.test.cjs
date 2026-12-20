const { test } = require('node:test');
const assert = require('node:assert/strict');
const { _electron: electron } = require('playwright');
const { mkdtemp, mkdir, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const net = require('node:net');
async function until(check) { for (let i=0; i<150; i++) { const result=await check(); if(result) return result; await new Promise(r=>setTimeout(r,100)); } throw new Error('Packaged smoke condition timed out'); }
for (const manager of ['npm', 'pnpm']) {
test(`portable Windows executable runs installed ${manager} and stops fixture server on quit`, {timeout:45000}, async () => {
  const temp = await mkdtemp(path.join(tmpdir(), 'Runway portable & spaces '));
  const project = path.join(temp,'project'), data = path.join(temp,'profile');
  await mkdir(project,{recursive:true});
  await writeFile(path.join(project,'package.json'),JSON.stringify({name:'portable-fixture',scripts:{dev:'node server.cjs'}}));
  if (manager === 'pnpm') await writeFile(path.join(project, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
  await writeFile(path.join(project,'server.cjs'),"const s=require('node:http').createServer((q,r)=>r.end('portable works'));s.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+s.address().port));");
  let desktop;
  let port;
  try {
    desktop = await electron.launch({ executablePath:path.resolve(process.env.RUNWAY_EXECUTABLE || 'release/Runway/Runway.exe'), args:[`--user-data-dir=${data}`] });
    const page = await desktop.firstWindow();
    const info = await desktop.evaluate(({app})=>({packaged:app.isPackaged,data:app.getPath('userData'),path:app.getAppPath()}));
    assert.equal(info.packaged,true);
    assert.equal(path.resolve(info.data).toLowerCase(),path.resolve(data).toLowerCase(),'Smoke must use isolated settings');
    await desktop.evaluate(({dialog},project)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[project]});},project);
    await page.getByRole('button',{name:'Add your first location'}).click();
    await until(async()=> (await page.evaluate(()=>window.runway.snapshot())).projects.length === 1);
    assert.equal((await page.evaluate(()=>window.runway.snapshot())).projects[0].packageManager, manager);
    await page.getByRole('button',{name:'Run dev',exact:true}).click();
    const run=await until(async()=> (await page.evaluate(()=>window.runway.snapshot())).runs.find(r=>r.url));
    port=Number(new URL(run.url).port);
    assert.equal(await (await fetch(run.url)).text(),'portable works');
    await until(async()=> (await page.locator('#output').textContent()).includes(run.url.replace(/\/$/,'')));
    await page.screenshot({path:path.resolve(`test-results/portable-${manager}-running.png`)});
    await desktop.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1,checkboxChecked:false});});
    await desktop.close(); desktop=undefined;
    assert.equal(await new Promise(resolve=>{const s=net.connect(port,'127.0.0.1');s.once('connect',()=>{s.destroy();resolve(false)});s.once('error',()=>resolve(true));}),true);
  } finally {
    if(desktop){try{await desktop.firstWindow().then(p=>p.evaluate(async()=>{const s=await window.runway.snapshot();for(const r of s.runs)await window.runway.stop(r.id)}));}catch{}await desktop.close();}
    await rm(temp,{recursive:true,force:true});
  }
});
}
