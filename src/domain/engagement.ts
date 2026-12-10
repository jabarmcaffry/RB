export type Engagement={post:string;viewer:string;context:string;kind:'impression'|'click'|'read'|'share'|'dwell';at:number;position?:number;durationMs?:number};
export function validEngagement(value:unknown):value is Engagement[]{
  return Array.isArray(value)&&value.length<=5000&&value.every(e=>e&&typeof e.post==='string'&&typeof e.viewer==='string'&&typeof e.context==='string'&&e.context.length<=500&&['impression','click','read','share','dwell'].includes(e.kind)&&Number.isFinite(e.at)&&(e.position===undefined||(Number.isSafeInteger(e.position)&&e.position>=0))&&(e.kind==='dwell'?Number.isSafeInteger(e.durationMs)&&e.durationMs!>=1000:e.durationMs===undefined));
}
