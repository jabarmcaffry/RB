import {requireAuthOrigin} from './request-security.mjs';
import {signupBirthdayError} from './signup-birthday.mjs';
import {configureRegionPolicy} from '../privacy/region-policy.mjs';

// Vite serves the signup screens without the production API or its credentials.
// This check needs no database; use the same eligibility rules as real signup.
export function createDevelopmentAuthMiddleware(environment=process.env){
  const policy=configureRegionPolicy(environment);
  return (incoming,outgoing,next)=>{
    const url=new URL(incoming.url||'/',`http://${incoming.headers.host||'localhost'}`);
    if(url.pathname!=='/api/auth/signup/eligibility')return next();
    return policy.run(incoming,async()=>{
      const send=(body,status=200,headers={})=>{
        outgoing.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff',...headers});
        outgoing.end(JSON.stringify(body));
      };
      try{
        if(incoming.method!=='POST')return send({error:'Use POST for the birthday check.'},405,{allow:'POST'});
        const headers=new Headers();
        for(const [name,value] of Object.entries(incoming.headers))if(value!==undefined)headers.set(name,Array.isArray(value)?value.join('; '):value);
        const request=new Request(url,{method:'POST',headers});
        requireAuthOrigin(request,url.origin);
        if(headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return send({error:'Expected a JSON body.'},415);
        let size=0;const chunks=[];
        for await(const chunk of incoming){size+=chunk.length;if(size>16_384)return send({error:'Request body too large.'},413);chunks.push(chunk);}
        let data;
        try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return send({error:'Expected a JSON body.'},400);}
        if(!data||typeof data!=='object'||Array.isArray(data))return send({error:'Expected a JSON body.'},400);
        // Development runs over HTTP, so its age-block cookie must work there.
        const failure=signupBirthdayError(request,data.birthday,{cookieWriter:(name,value,age)=>`${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}`});
        if(failure){const cookie=failure.headers.get('set-cookie');return send(await failure.json(),failure.status,cookie?{'set-cookie':cookie}:{});}
        return send({eligible:true});
      }catch(error){return send({error:error.message||'Could not check your birthday.',...(error.code?{code:error.code}:{})},error.status||500);}
    });
  };
}
