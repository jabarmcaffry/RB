import {createGunzip} from 'node:zlib';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createWriteStream} from 'node:fs';
import {mkdtemp,readFile,rm,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// CC BY 4.0. Keep the app attribution link when using this source.
// Download the database, not a per-visitor lookup: no visitor IP is sent here.
export async function downloadLiteDatabase(now=new Date(),request=fetch){
  const month=now.toISOString().slice(0,7);
  const response=await request(`https://download.db-ip.com/free/dbip-city-lite-${month}.mmdb.gz`,{signal:AbortSignal.timeout(90_000),redirect:'error'});
  if(!response.ok||!response.body)throw new Error('Location database download failed');
  const directory=await mkdtemp(join(tmpdir(),'rebur-location-')),path=join(directory,'city.mmdb');
  let size=0;
  const limit=new Transform({transform(chunk,_encoding,done){size+=chunk.length;done(size>256*1024*1024?new Error('Location database exceeds size limit'):null,chunk);}});
  try{
    await pipeline(Readable.fromWeb(response.body),createGunzip(),limit,createWriteStream(path,{flags:'wx'}));
    return await readFile(path);
  }finally{await rm(path,{force:true});await rmdir(directory);}
}
