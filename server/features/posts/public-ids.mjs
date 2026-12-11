import {randomInt} from 'node:crypto';

export const PUBLIC_ID_ALPHABET='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const PUBLIC_ID_LENGTH=10;

export function generatePublicId(){
  let id='';
  for(let index=0;index<PUBLIC_ID_LENGTH;index++)id+=PUBLIC_ID_ALPHABET[randomInt(PUBLIC_ID_ALPHABET.length)];
  return id;
}

export async function insertWithPublicIdRetry(insert,constraint,generate=generatePublicId,maxAttempts=5){
  for(let attempt=1;attempt<=maxAttempts;attempt++){
    const shortId=generate();
    try{return await insert(shortId);}
    catch(error){
      if(error?.code!=='23505'||error?.constraint!==constraint||attempt===maxAttempts)throw error;
    }
  }
  throw new Error('Public ID insertion exhausted its retry limit.');
}
