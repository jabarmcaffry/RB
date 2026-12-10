import type {Attachment} from '../../features/media/media';

const databaseName = 'rebur-sandbox-media';
const storeName = 'files';

function openMediaDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(databaseName,1);
    request.onupgradeneeded=()=>request.result.createObjectStore(storeName);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error||new Error('Could not open local media storage.'));
  });
}

export async function saveLocalMedia(file:File):Promise<Attachment> {
  const id=`local-${crypto.randomUUID()}`;
  const db=await openMediaDatabase();
  try {
    await new Promise<void>((resolve,reject)=>{
      const transaction=db.transaction(storeName,'readwrite');
      transaction.objectStore(storeName).put(file,id);
      transaction.oncomplete=()=>resolve();
      transaction.onerror=()=>reject(transaction.error||new Error('Could not save media on this device.'));
      transaction.onabort=()=>reject(transaction.error||new Error('Local media storage is full or unavailable.'));
    });
    return {id,name:file.name,kind:file.type.startsWith('video/')||/\.(avi|m4v|mkv|mov|mp4|mpeg|mpg|ogv|webm|wmv)$/i.test(file.name)?'video':'image'};
  } finally {db.close();}
}

export async function readLocalMedia(id:string):Promise<Blob|undefined> {
  const db=await openMediaDatabase();
  try {
    return await new Promise((resolve,reject)=>{
      const request=db.transaction(storeName,'readonly').objectStore(storeName).get(id);
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
  } finally {db.close();}
}

export async function removeLocalMedia(id:string):Promise<void> {
  const db=await openMediaDatabase();
  try {
    await new Promise<void>((resolve,reject)=>{
      const transaction=db.transaction(storeName,'readwrite');
      transaction.objectStore(storeName).delete(id);
      transaction.oncomplete=()=>resolve();
      transaction.onerror=()=>reject(transaction.error);
      transaction.onabort=()=>reject(transaction.error);
    });
  } finally {db.close();}
}
