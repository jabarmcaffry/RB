type Timer=ReturnType<typeof setTimeout>;
type Clock={set:(fn:()=>void,delay:number)=>Timer;clear:(timer:Timer)=>void};

// Coalesce browser activity and serialize writes so an older save cannot win.
export function createStateWriter(write:(payload:string,signal:AbortSignal)=>Promise<Response>,report:(error:string)=>void,clock:Clock={set:(fn,delay)=>setTimeout(fn,delay),clear:timer=>clearTimeout(timer)}){
  let pending:string|undefined,saved:string|undefined,timer:Timer|undefined,running=false,disposed=false,retry=0;
  const controller=new AbortController();
  const schedule=(delay:number)=>{if(!disposed&&timer===undefined)timer=clock.set(()=>{timer=undefined;void flush();},delay);};
  const flush=async()=>{
    if(disposed||running||pending===undefined||pending===saved)return;
    const payload=pending;running=true;
    let delay=1500;
    try{
      const response=await write(payload,controller.signal);
      if(!response.ok){
        if(response.status===429){
          const seconds=Number(response.headers.get('retry-after'));
          delay=Number.isFinite(seconds)&&seconds>0?seconds*1000:60_000;
          throw new Error('Your changes are waiting to sync. Rebur will retry shortly.');
        }
        const result=await response.json().catch(()=>({}));
        throw new Error(result.error||'Could not save account data to Rebur.');
      }
      saved=payload;retry=0;if(!disposed)report('');
    }catch(error){
      if(!disposed){report(error instanceof Error?error.message:'Could not save account data to Rebur.');delay=Math.max(delay,Math.min(60_000,5000*2**retry++));}
    }finally{
      running=false;
      if(!disposed&&pending!==saved)schedule(delay);
    }
  };
  return {
    update(payload:string){if(disposed||pending===payload)return;pending=payload;if(!running)schedule(1500);},
    dispose(){disposed=true;controller.abort();if(timer!==undefined)clock.clear(timer);},
  };
}
