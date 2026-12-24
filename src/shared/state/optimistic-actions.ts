export type Change<S>=(state:S)=>S;
export type Action<S,T>={
  key:string;
  after?:string[];
  apply:Change<S>;
  send:(signal:AbortSignal)=>Promise<T>;
  commit?:(state:S,result:T)=>S;
  success?:(result:T)=>void;
  failure?:(error:Error)=>void;
};

// Keep pending changes separate from confirmed state. Removing a failed change
// must not restore an old snapshot over newer clicks or unrelated updates.
export function createOptimisticStore<S>(initial:S,scope:(state:S)=>unknown){
  let base=initial,view=initial,generation=0,revision=0;
  const listeners=new Set<()=>void>();
  const pending:{apply:Change<S>;controller:AbortController;generation:number}[]=[];
  const tails=new Map<string,Promise<unknown>>();
  const emit=()=>{view=pending.reduce((state,action)=>action.apply(state),base);for(const listener of listeners)listener();};
  const cancel=()=>{generation++;revision++;for(const action of pending)action.controller.abort();pending.length=0;tails.clear();};
  const update=(change:S|Change<S>)=>{
    const next=typeof change==='function'?(change as Change<S>)(base):change;
    if(scope(next)!==scope(base))cancel();
    base=next;emit();
  };
  return {
    getSnapshot:()=>view,
    getConfirmed:()=>base,
    getRevision:()=>revision,
    subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
    update,
    cancel(){cancel();emit();},
    hasPending:(key:string)=>tails.has(key),
    run<T>(action:Action<S,T>):Promise<{ok:true;result:T}|{ok:false;error:Error}>{
      const dependencies=[action.key,...(action.after||[])].flatMap(key=>tails.has(key)?[tails.get(key)!]:[]);
      revision++;
      const operation={apply:action.apply,controller:new AbortController(),generation};
      pending.push(operation);emit();
      const remove=()=>{const index=pending.indexOf(operation);if(index>=0)pending.splice(index,1);};
      const current=()=>operation.generation===generation&&!operation.controller.signal.aborted;
      const task=Promise.allSettled(dependencies).then(async()=>{
        if(!current())return {ok:false as const,error:new Error('Action cancelled.')};
        let result:T;
        try{result=await action.send(operation.controller.signal);}catch(reason){
          const error=reason instanceof Error?reason:new Error('The action could not be saved.');
          if(current()){revision++;remove();emit();action.failure?.(error);}
          return {ok:false as const,error};
        }
        if(current()){
          revision++;
          if(action.commit)base=action.commit(base,result);
          else base=action.apply(base);
          remove();emit();action.success?.(result);
        }
        return {ok:true as const,result};
      }).finally(()=>{if(tails.get(action.key)===task)tails.delete(action.key);});
      tails.set(action.key,task);return task;
    },
  };
}

export async function actionRequest<T=any>(request:typeof fetch,path:string,init:RequestInit,signal?:AbortSignal):Promise<T>{
  const response=await request(path,{credentials:'same-origin',...init,signal,headers:{...(init.body?{'content-type':'application/json'}:{}),...init.headers}}).catch(reason=>{
    if(reason?.name==='AbortError')throw reason;
    throw new Error('Couldn’t reach Rebur. Check your connection and try again.');
  });
  const result=await response.json().catch(()=>{
    if(response.ok&&response.status!==204)throw new Error('Could not confirm your change. Please try again.');
    return {};
  });
  if(!response.ok)throw new Error(result.error||'Could not save your change. Please try again.');
  return result as T;
}
