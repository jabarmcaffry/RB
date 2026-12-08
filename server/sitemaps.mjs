import {database} from './db.mjs';

const xmlEscape=value=>String(value).replace(/[&<>"']/g,char=>({
  '&':'&amp;',
  '<':'&lt;',
  '>':'&gt;',
  '"':'&quot;',
  "'":'&apos;',
})[char]);

export async function buildPublicSitemap({sql=database(),origin=process.env.PUBLIC_APP_ORIGIN}={}){
  let base;
  try{
    base=new URL(origin);
    if(!['http:','https:'].includes(base.protocol))throw new Error();
  }catch{
    throw Object.assign(new Error('Public app origin is not configured.'),{status:503,code:'sitemap_unavailable'});
  }

  const rows=await sql`
    select * from (
      select 'profile'::text kind,a.username,null::text post_id,profile.updated_at lastmod
      from public_profiles profile
      join user_accounts a on a.id=profile.account_id
      where not profile.private_account and profile.allow_crawling
        and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null
      union all
      select 'post'::text kind,a.username,p.id::text post_id,
        coalesce(p.edited_at,p.published_at,p.created_at) lastmod
      from public_posts p
      join user_accounts a on a.id=p.account_id
      join public_profiles profile on profile.account_id=a.id
      left join public_posts quoted_post on quoted_post.id=p.quoted_post_id
      left join public_replies quoted_reply on quoted_reply.id=p.quoted_reply_id
      left join public_posts quoted_reply_post on quoted_reply_post.id=quoted_reply.post_id
      where p.publication_state='published' and not p.search_only
        and not coalesce(quoted_post.search_only,false) and not coalesce(quoted_reply_post.search_only,false)
        and p.audience='everyone' and not profile.private_account and profile.allow_crawling
        and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null
        and not exists(
          select 1 from moderation_cases c
          left join public_post_media pm on pm.post_id=p.id
          where c.restricted and c.status<>'resolved'
            and ((c.target_kind='post' and c.target_id=p.id) or c.media_id=pm.media_id)
        )
    ) entries
    order by lastmod desc
    limit 49999
  `;
  const locations=[`${base.origin}/`];
  for(const entry of rows){
    const profile=`${base.origin}/@${encodeURIComponent(entry.username)}`;
    locations.push(entry.kind==='post'?`${profile}/p/${encodeURIComponent(entry.post_id)}`:profile);
  }
  const body=`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locations.map(location=>`  <url><loc>${xmlEscape(location)}</loc></url>`).join('\n')}\n</urlset>\n`;
  return body;
}

export async function handlePublicSitemap(request,dependencies={}){
  if(!['GET','HEAD'].includes(request.method)){
    return new Response('Method not allowed',{status:405,headers:{allow:'GET, HEAD','cache-control':'no-store'}});
  }
  const body=await buildPublicSitemap(dependencies);
  return new Response(body,{headers:{
    'content-type':'application/xml; charset=utf-8',
    'cache-control':'public, max-age=300',
    'x-content-type-options':'nosniff',
  }});
}
