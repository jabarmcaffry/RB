import {createHash} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {mkdtemp,readFile,readdir,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

export async function streamObjectBodyToFile(body,destination,expectedBytes){
  if(!body||typeof body.transformToWebStream!=='function')throw Object.assign(new Error('Storage response does not expose a streaming body'),{code:'storage_stream_unavailable'});
  await pipeline(Readable.fromWeb(body.transformToWebStream()),createWriteStream(destination,{flags:'wx'}));
  const details=await stat(destination);
  if(details.size!==Number(expectedBytes))throw Object.assign(new Error('Stored upload size mismatch'),{code:'size_mismatch'});
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(destination))hash.update(chunk);
  return {byteSize:details.size,sha256:hash.digest('hex')};
}

export async function createWorkerTempDirectory(prefix,root=tmpdir()){
  const directory=await mkdtemp(join(root,prefix));
  try{await writeFile(join(directory,'.rebur-owner'),JSON.stringify({pid:process.pid}),{flag:'wx'});}
  catch(error){await rm(directory,{recursive:true,force:true});throw error;}
  return directory;
}

function processIsAlive(pid){
  try{process.kill(pid,0);return true;}
  catch(error){return error?.code==='EPERM';}
}

export async function cleanupAbandonedWorkerTempDirectories(root=tmpdir(),isProcessAlive=processIsAlive){
  const workerPrefixes=['rebur-media-','rebur-video-poster-','rebur-image-cleanup-'];
  const entries=await readdir(root,{withFileTypes:true});
  let removed=0;
  for(const entry of entries){
    if(!entry.isDirectory()||!workerPrefixes.some(prefix=>entry.name.startsWith(prefix)))continue;
    const directory=join(root,entry.name);
    let ownerPid=null;
    try{
      const owner=JSON.parse(await readFile(join(directory,'.rebur-owner'),'utf8'));
      if(Number.isSafeInteger(owner.pid)&&owner.pid>0)ownerPid=owner.pid;
    }catch{}
    if(ownerPid!==null&&isProcessAlive(ownerPid))continue;
    await rm(directory,{recursive:true,force:true});
    removed++;
  }
  return removed;
}
