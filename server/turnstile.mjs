const siteverifyUrl='https://challenges.cloudflare.com/turnstile/v0/siteverify';

export function turnstileRequired(env=process.env){
  return env.NODE_ENV==='production';
}

export async function verifyTurnstile(request,token,action,{
  fetchImpl=fetch,
  secret=process.env.TURNSTILE_SECRET_KEY,
  siteKey=process.env.TURNSTILE_SITE_KEY,
  required=turnstileRequired(),
  trustedHosts=[process.env.PUBLIC_APP_ORIGIN,process.env.ADMIN_ORIGIN]
    .filter(Boolean)
    .map(value=>new URL(value).hostname.toLowerCase()),
}={}){
  if(!secret||!siteKey){
    if(required)throw Object.assign(new Error('Turnstile is not configured.'),{status:503,code:'turnstile_unavailable'});
    return;
  }
  if(typeof token!=='string'||token.length<1||token.length>2048){
    throw Object.assign(new Error('Complete the verification check and try again.'),{status:403,code:'turnstile_failed'});
  }

  let response;
  try{
    response=await fetchImpl(siteverifyUrl,{
      method:'POST',
      headers:{'content-type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({secret,response:token}),
      signal:AbortSignal.timeout(10_000),
    });
  }catch{
    throw Object.assign(new Error('Verification is temporarily unavailable. Try again.'),{status:503,code:'turnstile_unavailable'});
  }
  if(!response.ok)throw Object.assign(new Error('Verification is temporarily unavailable. Try again.'),{status:503,code:'turnstile_unavailable'});

  let result;
  try{result=await response.json();}catch{
    throw Object.assign(new Error('Verification is temporarily unavailable. Try again.'),{status:503,code:'turnstile_unavailable'});
  }
  const expectedHost=new URL(request.url).hostname.toLowerCase();
  if(result?.success!==true||typeof result.action!=='string'||result.action!==action||typeof result.hostname!=='string'||result.hostname.toLowerCase()!==expectedHost||!trustedHosts.includes(expectedHost)){
    throw Object.assign(new Error('Complete the verification check and try again.'),{status:403,code:'turnstile_failed'});
  }
}
