type TurnstileApi={
  render:(container:HTMLElement,options:{
    sitekey:string;
    action:string;
    execution:'execute';
    appearance:'execute';
    'before-interactive-callback':()=>void;
    callback:(token:string)=>void;
    'error-callback':()=>void;
    'expired-callback':()=>void;
    'timeout-callback':()=>void;
  })=>string;
  execute:(widgetId:string)=>void;
  remove:(widgetId:string)=>void;
};

declare global {
  interface Window {turnstile?:TurnstileApi}
}

type TurnstileConfig={turnstileSiteKey:string;turnstileRequired:boolean};
let configPromise:Promise<TurnstileConfig>|undefined;
let scriptPromise:Promise<TurnstileApi>|undefined;

async function config(){
  configPromise??=fetch('/api/config',{credentials:'same-origin',cache:'no-store'})
    .then(async response=>{
      if(!response.ok)throw new Error('Verification settings could not be loaded.');
      return await response.json() as TurnstileConfig;
    });
  try{return await configPromise;}
  catch(error){configPromise=undefined;throw error;}
}

async function api(){
  if(window.turnstile)return window.turnstile;
  scriptPromise??=new Promise<TurnstileApi>((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    const nonce=document.querySelector?.('script[nonce]')?.getAttribute('nonce');
    if(nonce)script.setAttribute('nonce',nonce);
    script.async=true;
    script.defer=true;
    script.onload=()=>window.turnstile?resolve(window.turnstile):reject(new Error('Verification failed to load.'));
    script.onerror=()=>reject(new Error('Verification failed to load. Check your connection and try again.'));
    document.head.appendChild(script);
  });
  try{return await scriptPromise;}
  catch(error){scriptPromise=undefined;throw error;}
}

export async function prepareTurnstile():Promise<void>{
  const settings=await config();
  if(settings.turnstileSiteKey)await api();
}

export async function getTurnstileToken(action:string,signal?:AbortSignal,anchor?:HTMLElement|null):Promise<string|null>{
  if(signal?.aborted)throw new DOMException('The operation was aborted.','AbortError');
  const active=(typeof document==='undefined'?undefined:document.activeElement) as (HTMLElement&{closest?:Function;matches?:Function})|undefined;
  const source=(anchor as (HTMLElement&{closest?:Function;matches?:Function})|undefined)||active;
  const form=(source?.matches?.('form')?source:source?.closest?.('form')) as (HTMLElement&{querySelector?:Function})|undefined;
  const actionButton=source?.matches?.('button[type="submit"],button.primary,button.account-primary,.admin-button.primary')
    ? source
    : form?.querySelector?.('button[type="submit"].primary,button.primary,button.account-primary,.admin-button.primary,button[type="submit"],button:not([type])') as HTMLElement|undefined;
  const actionGroup=actionButton?.closest?.('.dialog-actions,.composer-bottom,.search-actions,.edit-composer-bottom,.account-step-actions,.account-fields,.admin-login-form,.admin-access-form') as HTMLElement|undefined;
  const mountAfter=actionGroup||actionButton||form;
  const settings=await config();
  if(signal?.aborted)throw new DOMException('The operation was aborted.','AbortError');
  if(!settings.turnstileSiteKey){
    if(settings.turnstileRequired)throw new Error('Verification is temporarily unavailable. Try again later.');
    return null;
  }
  const turnstile=await api();
  const section=document.createElement('section');
  section.className='turnstile-verification-section';
  const card=document.createElement('div');
  card.className='turnstile-verification-card';
  const helper=document.createElement('p');
  helper.className='turnstile-verification-helper';
  helper.setAttribute('aria-live','polite');
  const container=document.createElement('div');
  container.className='turnstile-verification-widget';
  card.append(helper,container);
  section.appendChild(card);
  if(mountAfter?.parentElement)mountAfter.parentElement.insertBefore(section,mountAfter.nextSibling);
  else document.body.appendChild(section);

  return new Promise((resolve,reject)=>{
    let widgetId:string|undefined;
    let settled=false;
    const timer=window.setTimeout(()=>finish(new Error('Verification took too long. Try again.')),120_000);
    const abort=()=>finish(new DOMException('The operation was aborted.','AbortError'));
    signal?.addEventListener('abort',abort,{once:true});
    const finish=(error?:Error,token?:string)=>{
      if(settled)return;
      settled=true;
      window.clearTimeout(timer);
      signal?.removeEventListener('abort',abort);
      if(widgetId)turnstile.remove(widgetId);
      section.remove();
      if(error)reject(error);
      else resolve(token||null);
    };
    if(signal?.aborted){abort();return;}
    try{
      widgetId=turnstile.render(container,{
        sitekey:settings.turnstileSiteKey,
        action,
        execution:'execute',
        appearance:'execute',
        'before-interactive-callback':()=>{helper.textContent='Quick security check before continuing.';},
        callback:token=>finish(undefined,token),
        'error-callback':()=>finish(new Error('Verification failed. Check your connection and try again.')),
        'expired-callback':()=>finish(new Error('Verification expired. Try again.')),
        'timeout-callback':()=>finish(new Error('Verification timed out. Try again.')),
      });
      turnstile.execute(widgetId);
    }catch(error){
      finish(error instanceof Error?error:new Error('Verification failed. Try again.'));
    }
  });
}
