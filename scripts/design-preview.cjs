// Development-only review fixtures. Never run scripts in existing projects.
const {mkdtemp,mkdir,writeFile} = require('node:fs/promises');
const {spawn} = require('node:child_process');
const path = require('node:path');
const {tmpdir} = require('node:os');
const net = require('node:net');
(async()=>{
  const port=9333;
  const available=await new Promise(resolve=>{const server=net.createServer();server.once('error',()=>resolve(false));server.listen(port,'127.0.0.1',()=>server.close(()=>resolve(true)));});
  if(!available) throw new Error('Review port 9333 is already in use. Close the previous review app first.');
  const temp=await mkdtemp(path.join(tmpdir(),'Runway design review '));
  const first=path.join(temp,'Web projects'),second=path.join(temp,'Experiments');
  const seeds=[['Storefront demo',first,{dev:'node server.cjs',build:'node -e "console.log(123)"',test:'node -e "console.log(456)"'}],['API demo',first,{dev:'node server.cjs',test:'node -e "console.log(456)"'}],['Design system demo',second,{dev:'node server.cjs',build:'node -e "console.log(123)"'}],['Background worker demo',second,{start:'node worker.cjs'}]];
  for(const [name,root,scripts] of seeds){const folder=path.join(root,name);await mkdir(folder,{recursive:true});await writeFile(path.join(folder,'package.json'),JSON.stringify({name,scripts}));await writeFile(path.join(folder,'server.cjs'),"const s=require('node:http').createServer((q,r)=>r.end('Design review fixture'));s.listen(0,'127.0.0.1',()=>console.log('Local: http://127.0.0.1:'+s.address().port));");await writeFile(path.join(folder,'worker.cjs'),"console.log('Worker running');setInterval(()=>{},1000);");}
  const config=path.join(temp,'config.json');
  await writeFile(config,JSON.stringify({userData:path.join(temp,'profile'),locations:[first,second],pickerLocations:[]}));
  const child=spawn(require('electron'),[path.resolve('.'),'--remote-debugging-address=127.0.0.1',`--remote-debugging-port=${port}`,`--runway-test=${config}`],{detached:true,stdio:'ignore',windowsHide:true});
  child.unref();
  await mkdir('test-results',{recursive:true});
  await writeFile('test-results/design-preview.json',JSON.stringify({pid:child.pid,port,temp,config},null,2));
  console.log(`Development preview PID ${child.pid}, loopback CDP port ${port}. Fixture folders only. Quit via tray or CDP after stopping fixture runs.`);
})().catch(error=>{console.error(error);process.exitCode=1;});
