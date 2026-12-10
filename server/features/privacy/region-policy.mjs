import {AsyncLocalStorage} from 'node:async_hooks';
import {readFile} from 'node:fs/promises';
import {isIP} from 'node:net';
import {readApprovedObject} from '../../infrastructure/object-storage.mjs';
import {checkBirthday,defaultMinimumAge} from '../account/birthday.mjs';
import {createGeoIpReader,downloadLiteDatabase} from '../../infrastructure/geolocation.mjs';
import {normalizeLocation} from './location-normalization.mjs';

const regionScope=new AsyncLocalStorage();
const countryCode=/^[A-Z]{2}$/;
const subdivisionCode=/^[A-Z0-9]{1,3}$/;
const subdivisionRequired=new Set(['CA','US']);
// Apply a higher signup floor only where this service's coverage is established.
// Other platforms' product ages and consent ages are not account bans for Rebur.
const minimumAges=new Map([['AU',16]]);
const day=24*60*60*1000;
const maxDatabaseBytes=128*1024*1024;

export function accountLocation(){
  const resolve=regionScope.getStore();
  if(!resolve)return {status:'unknown',region:null};
  resolve();
  return resolve.location||{status:'unknown',region:null};
}

export function connectionIp(request,renderIngress){
  const value=renderIngress?request.headers['cf-connecting-ip']:request.socket?.remoteAddress;
  return typeof value==='string'&&isIP(value)?value:null;
}

export function createRegionPolicy({regions='',lookup,renderIngress=false,restrictAccounts=true}){
  const entries=regions.split(',').map(entry=>entry.trim().toUpperCase()).filter(Boolean);
  const valid=entries.every(entry=>/^[A-Z]{2}(?:-[A-Z0-9]{1,3})?$/.test(entry)&&!subdivisionRequired.has(entry));
  const allowed=new Set(valid?entries:[]);
  return {
    run(request,callback){
      // Resolve only if this request tries to use an account.
      let decision;
      const resolve=()=>{
        if(decision)return decision;
        if((restrictAccounts&&!allowed.size)||!lookup)return decision='region_check_unavailable';
        const ip=connectionIp(request,renderIngress);
        if(!ip)return decision='region_unconfirmed';
        try{
          const location=normalizeLocation(lookup(ip));
          const country=location?.country?.iso_code;
          const subdivision=location?.subdivisions?.[0]?.iso_code;
          if(!countryCode.test(country))return decision='region_unconfirmed';
          const hasSubdivision=typeof subdivision==='string'&&subdivisionCode.test(subdivision);
          if(!hasSubdivision&&subdivisionRequired.has(country))return decision='region_unconfirmed';
          const region=hasSubdivision?`${country}-${subdivision}`:country;
          resolve.location={status:'resolved',region};
          const available=allowed.has(region)||allowed.has(country);
          return decision=(!restrictAccounts||available)?(minimumAges.get(region)??minimumAges.get(country)??defaultMinimumAge):'region_unavailable';
        }catch{
          return decision='region_check_unavailable';
        }
      };
      resolve.restrictAccounts=restrictAccounts;
      return regionScope.run(resolve,callback);
    },
  };
}

export function assertAccountRegion(){
  const code=regionScope.getStore()?.();
  if(typeof code!=='number'&&regionScope.getStore()?.restrictAccounts===false)return defaultMinimumAge;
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
  return age>=-day&&age<=62*day;
}

export function configureRegionPolicy(environment=process.env){
  const {NODE_ENV,RENDER,REBUR_DEPLOY_ENV,REBUR_ACCOUNT_REGIONS,REBUR_GEOIP_DATABASE,REBUR_GEOIP_R2_KEY}=environment;
  const renderIngress=RENDER==='true';
  const deployment=REBUR_DEPLOY_ENV||(renderIngress||NODE_ENV==='production'?'production':'development');
  const suppliedSource=!!(REBUR_GEOIP_DATABASE?.trim()||REBUR_GEOIP_R2_KEY?.trim());
  const lite=!suppliedSource&&deployment==='production'&&environment.REBUR_GEOIP_SOURCE!=='disabled';
  const configured=!!(REBUR_ACCOUNT_REGIONS?.trim()||suppliedSource||lite);
  if(!configured){
    return {run:(_request,callback)=>callback()};
  }

  let database;
  if(suppliedSource||lite){
    const refresh=async()=>{
      let delay=day;
      try{
        const bytes=REBUR_GEOIP_DATABASE?await readFile(REBUR_GEOIP_DATABASE):REBUR_GEOIP_R2_KEY?await downloadDatabase(REBUR_GEOIP_R2_KEY):await downloadLiteDatabase();
        const next=createGeoIpReader(bytes);
        if(!['GeoLite2-City','GeoIP2-City','DBIP-City-Lite'].includes(next.metadata.databaseType)||!currentDatabase(next))throw new Error('Expected a current City GeoIP database');
        database=next;
        console.info('Rebur location database ready.');
      }catch{
        delay=15*60*1000;
        console.error('Rebur could not refresh the regional access database.');
      }
      setTimeout(refresh,delay).unref();
    };
    void refresh();
  }else console.error('Rebur account region checks are enabled without a GeoIP database.');

  return createRegionPolicy({
    renderIngress,regions:REBUR_ACCOUNT_REGIONS||'',restrictAccounts:!!REBUR_ACCOUNT_REGIONS?.trim(),
    lookup:ip=>{
      if(!database||!currentDatabase(database))throw new Error('GeoIP database unavailable');
      return database.get(ip);
    },
  });
}
