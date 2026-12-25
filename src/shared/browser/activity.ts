// Background refreshes query the database. An untouched or hidden tab must not keep it awake.
const IDLE_AFTER_MS=3*60_000;
let lastInput=Date.now();
if(typeof window!=='undefined')for(const name of ['pointerdown','pointermove','keydown','scroll','touchstart','focus'])
  window.addEventListener(name,()=>{lastInput=Date.now();},{passive:true,capture:true});

export const userIsActive=()=>document.visibilityState==='visible'&&Date.now()-lastInput<IDLE_AFTER_MS;
