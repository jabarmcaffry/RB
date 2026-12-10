import type {DraftBlock} from '../../domain/model';
import type {PostAudience} from '../../domain/settings';

type ComposerDraft={blocks:DraftBlock[];audience?:PostAudience};
type StoredDraft=ComposerDraft&{accountId:string;updatedAt:number};
const databaseName='rebur-drafts';
const storeName='composer';

function openDraftDatabase():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(databaseName,1);
    request.onupgradeneeded=()=>request.result.createObjectStore(storeName,{keyPath:'accountId'});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error||new Error('Could not open saved drafts.'));
  });
}

export async function loadComposerDraft(accountId:string):Promise<ComposerDraft|null>{
  const db=await openDraftDatabase();
  try{return await new Promise((resolve,reject)=>{const request=db.transaction(storeName,'readonly').objectStore(storeName).get(accountId);request.onsuccess=()=>resolve((request.result as StoredDraft|undefined)||null);request.onerror=()=>reject(request.error||new Error('Could not load the saved draft.'));});}
  finally{db.close();}
}

export async function saveComposerDraft(accountId:string,blocks:DraftBlock[],audience?:PostAudience):Promise<void>{
  const db=await openDraftDatabase();
  try{await new Promise<void>((resolve,reject)=>{const transaction=db.transaction(storeName,'readwrite');transaction.objectStore(storeName).put({accountId,blocks,audience,updatedAt:Date.now()} satisfies StoredDraft);transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error||new Error('Could not save the draft.'));transaction.onabort=()=>reject(transaction.error||new Error('Draft saving was interrupted.'));});}
  finally{db.close();}
}

export async function clearComposerDraft(accountId:string):Promise<void>{
  const db=await openDraftDatabase();
  try{await new Promise<void>((resolve,reject)=>{const request=db.transaction(storeName,'readwrite').objectStore(storeName).delete(accountId);request.onsuccess=()=>resolve();request.onerror=()=>reject(request.error||new Error('Could not clear the saved draft.'));});}
  finally{db.close();}
}
