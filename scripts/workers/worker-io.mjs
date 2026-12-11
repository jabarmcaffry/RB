import {createHash} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {stat} from 'node:fs/promises';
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
