const wordPattern=/[\p{L}\p{N}]+/gu;

function openingText(post){
  const blocks=Array.isArray(post?.content_blocks)?post.content_blocks:Array.isArray(post?.blocks)?post.blocks:null;
  if(blocks){
    const first=blocks.find(block=>block?.type==='text'&&typeof block.text==='string');
    if(first)return first.text;
  }
  return typeof post?.text==='string'?post.text:'';
}

export function postTextSlug(text){
  const firstParagraph=String(text||'').replace(/\r\n?/g,'\n').split(/\n[\t ]*\n/u,1)[0];
  const words=(firstParagraph.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(wordPattern)||[]);
  const picked=[];
  for(const word of words){
    const candidate=[...picked,word].join('-');
    if(candidate.length>60)break;
    picked.push(word);
  }
  return picked.join('-').replace(/-+$/u,'');
}

export function postSlug(post){
  return postTextSlug(openingText(post));
}

export function canonicalPostPath(post,replyId,replies=[],allowInternalId=false){
  const id=String(post?.short_id||post?.shortId||post?.id||'');
  if(!/^[0-9A-Za-z]{10}$/u.test(id)&&!(allowInternalId&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(id)))return '/';
  const rawUsername=String(post?.username||'').replace(/^@/u,'').toLowerCase();
  if(!rawUsername)return '/';
  const username=`@${encodeURIComponent(rawUsername)}/`;
  const slug=postSlug(post);
  const path=`/${username}p/${encodeURIComponent(id)}${slug?`/${encodeURIComponent(slug)}`:''}`;
  if(!replyId)return path;
  const reply=replies.find(item=>item.id===replyId||item.short_id===replyId||item.shortId===replyId);
  if(!reply)return path;
  const publicReplyId=String(reply?.short_id||reply?.shortId||replyId);
  return `${path}?r=${encodeURIComponent(publicReplyId)}`;
}
