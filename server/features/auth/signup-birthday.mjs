import {assertAccountRegion} from '../privacy/region-policy.mjs';
import {checkBirthday,defaultMinimumAge} from '../account/birthday.mjs';
import {betaCookie,readCookie} from '../beta/membership.mjs';
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const invalidBirthday=()=>json({error:'Enter a valid birthday.',code:'invalid_birthday'},400);

export function signupBirthdayError(request,birthday,{cookieWriter=betaCookie}={}){
  const minimumAge=assertAccountRegion();
  const now=new Date();
  const result=checkBirthday(birthday,now);
  const baseCookie='rebur_signup_age_block';
  const regionalCookie=`${baseCookie}_${minimumAge}`;
  const regionalUnderage=minimumAge>defaultMinimumAge&&checkBirthday(birthday,now,minimumAge)==='underage';
  const blocked=readCookie(request,baseCookie)==='1'||(minimumAge>defaultMinimumAge&&readCookie(request,regionalCookie)==='1');
  if(result==='underage'||regionalUnderage||blocked){
    const response=json({error:'You aren’t eligible to create a Rebur account.',code:'signup_age_ineligible'},403);
    if(!blocked)response.headers.append('set-cookie',cookieWriter(result==='underage'?baseCookie:regionalCookie,'1',86400));
    return response;
  }
  if(result==='invalid')return invalidBirthday();
}
