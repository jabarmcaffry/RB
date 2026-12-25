// Neon only suspends its compute after several minutes without queries, so an idle
// worker must not poll. It sleeps until the web service wakes it or a job falls due.
export const MAX_IDLE_MS=6*60*60_000;

export function createIdleWaiter(){
  let woken=false,release=null;
  return {
    wake(){woken=true;release?.();},
    async wait(milliseconds){
      // A wake that arrived while the queue was being checked must not be lost.
      if(!woken)await new Promise(resolve=>{
        const timer=setTimeout(resolve,milliseconds);
        release=()=>{clearTimeout(timer);resolve();};
      });
      release=null;woken=false;
    },
    reset(){woken=false;},
  };
}

/** Milliseconds until the next retry or expired lease, capped as a safety net. */
export async function nextMediaJobDelay(sql){
  const [row]=await sql`select extract(epoch from (min(case when state='running' then coalesce(locked_at,now())+interval '10 minutes' else available_at end)-now()))*1000 as wait
    from job_outbox where job_type='process_upload' and state in ('queued','retry','running')`;
  if(row?.wait==null)return MAX_IDLE_MS;
  return Math.min(MAX_IDLE_MS,Math.max(1000,Math.ceil(Number(row.wait))));
}
