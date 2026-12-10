import {deleteObject} from '../../infrastructure/object-storage.mjs';

const profiles=['480p','720p','1080p'];
const masterPattern=/^approved\/[0-9a-f-]{36}\/(?:pending|review)\/[A-Za-z0-9_-]+\/master\.m3u8$|^approved\/[0-9a-f-]{36}\/pending\/hls\/master\.m3u8$/i;

export function isHlsMasterKey(key){return typeof key==='string'&&key.endsWith('/master.m3u8');}

export function hlsObjectKeys(masterKey){
  if(!isHlsMasterKey(masterKey))return [];
  const root=masterKey.slice(0,-'master.m3u8'.length);
  return [masterKey,...profiles.flatMap(profile=>[`${root}${profile}/index.m3u8`,`${root}${profile}/stream.ts`])];
}

export async function deleteHlsObjects(bucket,masterKey,dependencies={}){
  const remove=dependencies.remove||deleteObject;
  const keys=hlsObjectKeys(masterKey);
  for(const key of keys)await remove(bucket,key);
  return keys.length;
}

export function hlsRelativeObjectKey(masterKey,relativePath){
  if(!isHlsMasterKey(masterKey)||typeof relativePath!=='string')return null;
  const root=masterKey.slice(0,-'master.m3u8'.length);
  if(relativePath==='master.m3u8')return masterKey;
  if(!/^(?:480p|720p|1080p)\/(?:index\.m3u8|stream\.ts)$/.test(relativePath))return null;
  return `${root}${relativePath}`;
}
