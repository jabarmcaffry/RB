import {randomBytes, scrypt as scryptCallback, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';

const scrypt=promisify(scryptCallback);

export async function hashPassword(password){
  const salt=randomBytes(16);
  const derived=await scrypt(password,salt,64,{N:65536,r:8,p:1,maxmem:128*1024*1024});
  return `scrypt$65536$8$1$${salt.toString('hex')}$${Buffer.from(derived).toString('hex')}`;
}

export async function verifyPassword(password,encoded){
  const parts=String(encoded||'').split('$');
  if(parts.length!==6||parts[0]!=='scrypt'||parts[1]!=='65536'||parts[2]!=='8'||parts[3]!=='1')return false;
  try{
    const expected=Buffer.from(parts[5],'hex');
    const actual=Buffer.from(await scrypt(password,Buffer.from(parts[4],'hex'),expected.length,{N:65536,r:8,p:1,maxmem:128*1024*1024}));
    return expected.length===actual.length&&timingSafeEqual(expected,actual);
  }catch{return false;}
}

export const verifyAccountPassword=verifyPassword;
