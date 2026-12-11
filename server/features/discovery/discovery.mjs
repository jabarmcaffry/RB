import {createHash} from 'node:crypto';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const publicId=/^[0-9A-Za-z]{10}$/;
const invalid=message=>Object.assign(new Error(message),{status:400,code:'invalid_discovery_request'});

export function discoveryOptions(url) {
  const params=url.searchParams;
  const query=(params.get('q')||'').trim();
  if(query.length>200)throw invalid('Searches can be up to 200 characters.');
  const terms=[...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[])].slice(0,32);
  const following=params.get('feed')==='following';
  const saved=params.get('saved')==='1';
  const liked=params.get('liked')==='1';
  const postId=params.get('post')||null;
  if(postId&&!uuid.test(postId)&&!publicId.test(postId))throw invalid('Invalid post.');
  const authorId=params.get("author")||null;
  if(authorId&&!uuid.test(authorId))throw invalid("Invalid author.");
  const audience=params.get('audience');
  if(audience!==null&&(!authorId||!['everyone','followers','private'].includes(audience)))throw invalid('Invalid profile audience.');
  const requested=Number(params.get('limit')||50);
  if(!Number.isSafeInteger(requested)||requested<1)throw invalid('Invalid page size.');
  const limit=Math.min(100,requested);
  const scope=createHash('sha256').update(JSON.stringify([query,following,postId,authorId,saved,liked,audience])).digest('hex').slice(0,16);
  let cursor=null;
  if(params.has('cursor')){
    try{
      const encoded=params.get('cursor');if(encoded.length>512)throw 0;
      cursor=JSON.parse(Buffer.from(encoded,'base64url').toString('utf8'));
      if(cursor.scope!==scope||!uuid.test(cursor.id)||typeof cursor.at!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(cursor.at)||!Number.isFinite(Date.parse(cursor.at))||!Number.isFinite(cursor.rank)||cursor.rank<0)throw 0;
    }catch{throw invalid('This page link is invalid. Start the search again.');}
  }
  return {query,tsquery:terms.length?terms.join(' | '):null,following,saved,liked,postId,authorId,audience,limit,scope,cursor};
}

export function discoveryPage(rows,options) {
  const hasMore=rows.length>options.limit;
  const page=rows.slice(0,options.limit);
  const last=page.at(-1);
  const nextCursor=hasMore&&last?Buffer.from(JSON.stringify({at:last.cursor_at,id:last.id,rank:Number(last.search_rank),scope:options.scope})).toString('base64url'):null;
  return {posts:page.map(({cursor_at,search_rank,...post})=>post),nextCursor};
}
