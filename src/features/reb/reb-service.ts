/** The one seam for the future AI API. Replace askReb with the real request; the interface stays the same. */
export type RebMessage={id:number;from:'you'|'reb';text:string};

export const REB_PLACEHOLDER='I’m not connected yet. This is a preview of how Reb will look and work.';

export async function askReb(_history:RebMessage[]):Promise<string>{
  await new Promise(resolve=>setTimeout(resolve,700));
  return REB_PLACEHOLDER;
}
