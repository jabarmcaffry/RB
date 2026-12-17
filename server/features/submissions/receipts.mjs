const conflict=()=>Object.assign(new Error('This submission ID is already in use. Refresh before trying again.'),{status:409,code:'submission_conflict'});
const canonicalBlocks=blocks=>(blocks||[]).map(block=>block.type==='text'?{type:'text',text:block.text}:{type:'media',position:block.position});
const canonicalMedia=items=>items.map(item=>({id:item.id,name:item.name,kind:item.kind,position:item.position})).sort((a,b)=>a.position-b.position);

// A retry uses the original ID. Return the original receipt without creating
// another post, notification, moderation case, or upload association.
export async function postReceipt(sql,accountId,{id,text,audience,ai,quoteId,replyQuoteId,contentBlocks,attachments}){
  const rows=await sql`select id,short_id,account_id,body,audience,ai_assisted,quoted_post_id,quoted_reply_id,content_blocks,publication_state from public_posts where id=${id}`;
  if(!rows.length)return null;
  const row=rows[0];
  if(row.account_id!==accountId||row.body!==text||row.audience!==audience||row.ai_assisted!==ai||row.quoted_post_id!==quoteId||row.quoted_reply_id!==replyQuoteId||JSON.stringify(canonicalBlocks(row.content_blocks))!==JSON.stringify(canonicalBlocks(contentBlocks)))throw conflict();
  const media=await sql`select pm.media_id id,pm.display_name name,pm.alt_text alt,pm.position,case when m.content_type like 'video/%' then 'video' else 'image' end kind from public_post_media pm join media_assets m on m.id=pm.media_id where pm.post_id=${id} order by pm.position`;
  if(JSON.stringify(canonicalMedia(media))!==JSON.stringify(canonicalMedia(attachments))||!['published','held'].includes(row.publication_state))throw conflict();
  return {post:{id,shortId:row.short_id,status:row.publication_state,quotedPost:quoteId,quotedReply:replyQuoteId},message:row.publication_state==='published'?'Post published.':'Your post is awaiting review.'};
}

export async function replyReceipt(sql,accountId,{id,postId,parentId,text}){
  const rows=await sql`select id,post_id,short_id,account_id,parent_id,body,created_at,publication_state from public_replies where id=${id}`;
  if(!rows.length)return null;
  const row=rows[0];
  if(row.account_id!==accountId||row.post_id!==postId||row.parent_id!==parentId||row.body!==text||!['published','held'].includes(row.publication_state))throw conflict();
  return {reply:{...row,shortId:row.short_id},status:row.publication_state,message:row.publication_state==='published'?'Reply published.':'Your reply is awaiting review.'};
}
