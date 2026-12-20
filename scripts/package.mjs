import { cp, mkdir, rename, writeFile, rm } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
const target = path.resolve('release/Runway');
await mkdir(target,{recursive:true});
async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
const sourceExecutable = path.resolve('node_modules/electron/dist/electron.exe');
const targetExecutable = path.join(target, 'Runway.exe');
const [sourceHash, targetHash] = await Promise.all([digest(sourceExecutable), digest(targetExecutable).catch(error => { if (error.code === 'ENOENT') return undefined; throw error; })]);
const sameRuntime = sourceHash === targetHash;
await cp('node_modules/electron/dist', target, {recursive:true, filter: source => !sameRuntime || path.resolve(source) !== sourceExecutable});
// Windows may retain an image-file handle briefly after exit. Keep the identical
// runtime executable instead of replacing it for an application-code-only rebuild.
if (!sameRuntime) await rename(path.join(target,'electron.exe'),targetExecutable);
else await rm(path.join(target, 'electron.exe'), {force:true});
const appDir = path.join(target,'resources/app');
await mkdir(appDir,{recursive:true});
const appDist = path.resolve(appDir, 'dist');
if (!appDist.startsWith(target + path.sep)) throw new Error('Refusing to replace build files outside the portable app directory.');
await rm(appDist,{recursive:true,force:true});
await cp('dist',appDist,{recursive:true});
await writeFile(path.join(appDir,'package.json'),JSON.stringify({name:'runway-local',productName:'Runway',version:'0.1.0',main:'dist/main.cjs'}));
console.log(`Portable app: ${path.join(target,'Runway.exe')}`);
