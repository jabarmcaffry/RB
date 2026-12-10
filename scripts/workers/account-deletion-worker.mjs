import {processDueAccountDeletions} from '../../server/features/account/deletion.mjs';

const delay=milliseconds=>new Promise(resolve=>setTimeout(resolve,milliseconds));
while(true){
  try{
    const count=await processDueAccountDeletions();
    if(count)console.log(`Completed ${count} scheduled account deletion${count===1?'':'s'}.`);
  }catch(error){
    console.error('Scheduled account deletion failed:',error?.message||String(error));
  }
  await delay(60_000);
}
