import type {Post,Reply} from '../../domain/model';

export type Submission={kind:'post';entry:Post}|{kind:'reply';entry:Reply};
export function orderSubmissions(rows:Submission[]):Submission[]{
  const byId=new Map(rows.map(row=>[row.entry.id,row])),visited=new Set<string>(),result:Submission[]=[];
  const visit=(row:Submission)=>{
    if(visited.has(row.entry.id))return;visited.add(row.entry.id);
    const parents=row.kind==='reply'?[row.entry.post,row.entry.parent]:[row.entry.quotedPost,row.entry.quotedReply];
    for(const id of parents){const parent=id?byId.get(id):undefined;if(parent)visit(parent);}
    result.push(row);
  };
  for(const row of rows)visit(row);return result;
}
function open():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{const request=indexedDB.open('rebur-outbox',1);request.onupgradeneeded=()=>request.result.createObjectStore('submissions',{keyPath:'key'});request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
}
export async function saveSubmission(submission:Submission){
  const db=await open();try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction('submissions','readwrite');tx.objectStore('submissions').put({...submission,key:`${submission.entry.author}/${submission.entry.id}`,owner:submission.entry.author});tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{db.close();}
}
export async function removeSubmission(owner:string,id:string){
  const db=await open();try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction('submissions','readwrite');tx.objectStore('submissions').delete(`${owner}/${id}`);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{db.close();}
}
export async function loadSubmissions(owner:string):Promise<Submission[]>{
  const db=await open();try{return await new Promise((resolve,reject)=>{const request=db.transaction('submissions','readonly').objectStore('submissions').getAll(IDBKeyRange.bound(`${owner}/`,`${owner}/\uffff`));request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}finally{db.close();}
}
