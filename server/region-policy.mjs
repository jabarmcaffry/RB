import {AsyncLocalStorage} from 'node:async_hooks';
import {readFile} from 'node:fs/promises';
import {isIP} from 'node:net';
import {Reader} from 'maxmind';
import {readApprovedObject} from './storage.mjs';
import {checkBirthday,defaultMinimumAge} from './birthday.mjs';

const regionScope=new AsyncLocalStorage();
const countryCode=/^[A-Z]{2}$/;
const subdivisionCode=/^[A-Z0-9]{1,3}$/;
const subdivisionRequired=new Set(['CA','US']);
// Published account minimums from X, Instagram, and TikTok. See the regional review.
const minimumAges=new Map([['AU',16],['ID',16],['ES',14],['KR',14],['CA-QC',14],['US-FL',14]]);
const day=24*60*60*1000;
const maxDatabaseBytes=128*1024*1024;

export function connectionIp(request,renderIngress){
  const value=renderIngress?request.headers['cf-connecting-ip']:request.socket?.remoteAddress;
  return typeof value==='string'&&isIP(value)?value:null;
}

export function createRegionPolicy({regions,lookup,renderIngress=false}){
  const entries=regions.split(',').map(entry=>entry.trim().toUpperCase()).filter(Boolean);
  const valid=entries.every(entry=>/^[A-Z]{2}(?:-[A-Z0-9]{1,3})?$/.test(entry)&&!subdivisionRequired.has(entry));
  const allowed=new Set(valid?entries:[]);
  return {
    run(request,callback){
      // Resolve only if this request tries to use an account.
      let decision;
      return regionScope.run(()=>{
        if(decision)return decision;
        if(!allowed.size||!lookup)return decision='region_check_unavailable';
        const ip=connectionIp(request,renderIngress);
        if(!ip)return decision='region_unconfirmed';
        try{
          const location=lookup(ip);
          const country=location?.country?.iso_code;
          const subdivision=location?.subdivisions?.[0]?.iso_code;
          if(!countryCode.test(country))return decision='region_unconfirmed';
          const hasSubdivision=typeof subdivision==='string'&&subdivisionCode.test(subdivision);
          if(!hasSubdivision&&subdivisionRequired.has(country))return decision='region_unconfirmed';
          const region=hasSubdivision?`${country}-${subdivision}`:country;
          const available=allowed.has(region)||allowed.has(country);
          return decision=available?(minimumAges.get(region)??minimumAges.get(country)??defaultMinimumAge):'region_unavailable';
        }catch{
          return decision='region_check_unavailable';
        }
      },callback);
    },
  };
}

export function assertAccountRegion(){
  const code=regionScope.getStore()?.();
  if(code===undefined)return defaultMinimumAge;
  if(typeof code==='number')return code;
  const message={
    region_unavailable:'Rebur accounts aren’t available in your region yet. You can still browse as a guest.',
    region_unconfirmed:'We couldn’t confirm your region. You can still browse as a guest or contact support.',
    region_check_unavailable:'We can’t check account availability right now. Try again later or browse as a guest.',
  }[code];
  throw Object.assign(new Error(message),{code,status:code==='region_check_unavailable'?503:403});
}

export function assertRegionalAccountAge(birthday){
  const minimumAge=assertAccountRegion();
  if(minimumAge===defaultMinimumAge||checkBirthday(birthday,new Date(),minimumAge)==='eligible')return;
  throw Object.assign(new Error('Account access is restricted by the age requirements in your region. You can browse as a guest or contact support.'),{status:403,code:'region_age_restricted'});
}

export function regionalBirthDateCutoff(){
  const minimumAge=assertAccountRegion();
  if(minimumAge===defaultMinimumAge)return null;
  const today=new Date();
  const month=today.getUTCMonth();
  today.setUTCFullYear(today.getUTCFullYear()-minimumAge);
  if(today.getUTCMonth()!==month)today.setUTCDate(0);
  return today.toISOString().slice(0,10);
}

async function downloadDatabase(key){
  const {Body,ContentLength}=await readApprovedObject(key,{signal:AbortSignal.timeout(30_000)});
  if(!Body||ContentLength>maxDatabaseBytes){
    Body?.destroy();
    throw new Error('GeoIP database unavailable');
  }
  const chunks=[];
  let size=0;
  for await(const chunk of Body){
    size+=chunk.byteLength;
    if(size>maxDatabaseBytes)throw new Error('GeoIP database exceeds size limit');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks,size);
}

function currentDatabase(database){
  const age=Date.now()-database.metadata.buildEpoch.getTime();
  return age>=-day&&age<=30*day;
}

export function configureRegionPolicy(environment=process.env){
  const {NODE_ENV,RENDER,REBUR_DEPLOY_ENV,REBUR_ACCOUNT_REGIONS,REBUR_GEOIP_DATABASE,REBUR_GEOIP_R2_KEY}=environment;
  const renderIngress=RENDER==='true';
  const deployment=REBUR_DEPLOY_ENV||(renderIngress||NODE_ENV==='production'?'production':'development');
  const configured=!!(REBUR_ACCOUNT_REGIONS?.trim()||REBUR_GEOIP_DATABASE?.trim()||REBUR_GEOIP_R2_KEY?.trim());
  if(!configured){
    if(deployment==='production')console.error('Regional account checks are not configured. Rebur is using its standard birthday eligibility check.');
    return {run:(_request,callback)=>callback()};
  }

  let database;
  if(REBUR_GEOIP_DATABASE||REBUR_GEOIP_R2_KEY){
    const refresh=async()=>{
      let delay=day;
      try{
        const bytes=REBUR_GEOIP_DATABASE?await readFile(REBUR_GEOIP_DATABASE):await downloadDatabase(REBUR_GEOIP_R2_KEY);
        const next=new Reader(bytes);
        if(!['GeoLite2-City','GeoIP2-City'].includes(next.metadata.databaseType)||!currentDatabase(next))throw new Error('Expected a current City GeoIP database');
        database=next;
      }catch{
        delay=15*60*1000;
        console.error('Rebur could not refresh the regional access database.');
      }
      setTimeout(refresh,delay).unref();
    };
    void refresh();
  }else console.error('Rebur account region checks are enabled without a GeoIP database.');
  if(!REBUR_ACCOUNT_REGIONS?.trim())console.error('Rebur has no configured account regions.');

  return createRegionPolicy({
    renderIngress,regions:REBUR_ACCOUNT_REGIONS||'',
    lookup:ip=>{
      if(!database||!currentDatabase(database))throw new Error('GeoIP database unavailable');
      return database.get(ip);
    },
  });
}
