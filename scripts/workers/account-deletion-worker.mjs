import {processDueAccountDeletions} from '../../server/features/account/deletion.mjs';
import {cleanupExpiredAccountRecords} from '../../server/features/account/retention.mjs';

const delay=milliseconds=>new Promise(resolve=>setTimeout(resolve,milliseconds));
let nextRetentionCleanup=0;
while(true){
  try{
    const count=await processDueAccountDeletions();
    if(count)console.log('Completed '+count+' scheduled account deletion(s).');
  }catch(error){
    console.error('Scheduled account deletion failed:',error?.message||String(error));
  }
  if(Date.now()>=nextRetentionCleanup){
    try{
      const counts=await cleanupExpiredAccountRecords();
      const removed=Object.values(counts).reduce((sum,value)=>sum+value,0);
      if(removed)console.log('Expired privacy records cleaned:',counts);
      nextRetentionCleanup=Date.now()+24*60*60_000;
    }catch(error){
      console.error('Expired privacy-record cleanup failed:',error?.message||String(error));
      nextRetentionCleanup=Date.now()+15*60_000;
    }
  }
  // Deletions are scheduled days ahead; frequent checks would keep the database awake for nothing.
  await delay(6*60*60_000);
}