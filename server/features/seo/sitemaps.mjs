import {database} from '../../infrastructure/database.mjs';

const MAX_URLS_PER_SITEMAP=10_000;
const xmlEscape=value=>String(value).replace(/[&<>"']/g,char=>({
  '&':'&amp;',
  '<':'&lt;',
  '>':'&gt;',
  '"':'&quot;',
  "'":'&apos;',
})[char]);

function appOrigin(origin){
  try{
    const base=new URL(origin);
    if(!['http:','https:'].includes(base.protocol))throw new Error();
    return base.origin;
  }catch{
    throw Object.assign(new Error('Public app origin is not configured.'),{status:503,code:'sitemap_unavailable'});
  }
}

function safePageSize(value){
  return Number.isSafeInteger(value)&&value>0&&value<=MAX_URLS_PER_SITEMAP?value:MAX_URLS_PER_SITEMAP;
}

function urlset(entries){
  const urls=entries.map(({location,lastmod})=>`  <url><loc>${xmlEscape(location)}</loc>${lastmod?`<lastmod>${xmlEscape(lastmod)}</lastmod>`:''}</url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function sitemapIndex(locations){
  const entries=locations.map(location=>`  <sitemap><loc>${xmlEscape(location)}</loc></sitemap>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</sitemapindex>\n`;
}

async function indexableCounts(sql){
  const [counts]=await sql`
    select
      (select count(*)::text
       from public_profiles profile join user_accounts a on a.id=profile.account_id
       where not profile.private_account and profile.allow_crawling
         and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null) as profiles,
      (select count(*)::text
       from public_posts p
       join user_accounts a on a.id=p.account_id
       join public_profiles profile on profile.account_id=a.id
       left join public_posts qp on qp.id=p.quoted_post_id
       left join public_replies qr on qr.id=p.quoted_reply_id
       left join public_posts qrp on qrp.id=qr.post_id
       where p.short_id is not null and p.publication_state='published' and not p.search_only
         and not coalesce(qp.search_only,false) and not coalesce(qrp.search_only,false)
         and not profile.private_account and profile.allow_crawling and p.audience='everyone'
         and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null) as posts`;
  return {profiles:Number(counts?.profiles||0),posts:Number(counts?.posts||0)};
}

export async function buildPublicSitemap({origin=process.env.PUBLIC_APP_ORIGIN,sql:providedSql,pageSize:requestedPageSize}={}){
  const base=appOrigin(origin),pageSize=safePageSize(requestedPageSize),sql=providedSql||database();
  const counts=await indexableCounts(sql);
  const locations=[`${base}/sitemaps/pages.xml`];
  for(let page=1;page<=Math.ceil(counts.profiles/pageSize);page++)locations.push(`${base}/sitemaps/profiles/${page}.xml`);
  for(let page=1;page<=Math.ceil(counts.posts/pageSize);page++)locations.push(`${base}/sitemaps/posts/${page}.xml`);
  return sitemapIndex(locations);
}

export async function buildPublicSitemapShard({origin=process.env.PUBLIC_APP_ORIGIN,kind,page,sql:providedSql,pageSize:requestedPageSize}={}){
  const base=appOrigin(origin);
  if(kind==='pages')return urlset([{location:`${base}/`}]);
  const pageSize=safePageSize(requestedPageSize),offset=(page-1)*pageSize;
  if(!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(offset))throw Object.assign(new Error('Sitemap page not found.'),{status:404,code:'sitemap_not_found'});
  const sql=providedSql||database();
  let entries;
  if(kind==='profiles'){
    const rows=await sql`
      select lower(a.username) as username,
        to_char(profile.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as lastmod
      from public_profiles profile join user_accounts a on a.id=profile.account_id
      where not profile.private_account and profile.allow_crawling
        and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null
      order by lower(a.username),profile.account_id
      limit ${pageSize} offset ${offset}`;
    entries=rows.map(row=>({location:`${base}/@${encodeURIComponent(row.username)}`,lastmod:row.lastmod}));
  }else if(kind==='posts'){
    const rows=await sql`
      select lower(a.username) as username,p.short_id,
        to_char(coalesce(p.published_at,p.created_at) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as lastmod
      from public_posts p
      join user_accounts a on a.id=p.account_id
      join public_profiles profile on profile.account_id=a.id
      left join public_posts qp on qp.id=p.quoted_post_id
      left join public_replies qr on qr.id=p.quoted_reply_id
      left join public_posts qrp on qrp.id=qr.post_id
      where p.short_id is not null and p.publication_state='published' and not p.search_only
        and not coalesce(qp.search_only,false) and not coalesce(qrp.search_only,false)
        and not profile.private_account and profile.allow_crawling and p.audience='everyone'
        and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null
      order by coalesce(p.published_at,p.created_at) desc,p.id desc
      limit ${pageSize} offset ${offset}`;
    entries=rows.map(row=>({location:`${base}/@${encodeURIComponent(row.username)}/p/${encodeURIComponent(row.short_id)}`,lastmod:row.lastmod}));
  }else{
    throw Object.assign(new Error('Sitemap page not found.'),{status:404,code:'sitemap_not_found'});
  }
  if(!entries.length)throw Object.assign(new Error('Sitemap page not found.'),{status:404,code:'sitemap_not_found'});
  return urlset(entries);
}

export async function handlePublicSitemap(request,dependencies={}){
  if(!['GET','HEAD'].includes(request.method)){
    return new Response('Method not allowed',{status:405,headers:{allow:'GET, HEAD','cache-control':'no-store'}});
  }
  const pathname=new URL(request.url).pathname;
  let body;
  if(pathname==='/sitemaps.xml')body=await buildPublicSitemap(dependencies);
  else if(pathname==='/sitemaps/pages.xml')body=await buildPublicSitemapShard({...dependencies,kind:'pages'});
  else{
    const match=pathname.match(/^\/sitemaps\/(profiles|posts)\/(\d+)\.xml$/u);
    if(!match)return new Response('Not found',{status:404,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}});
    body=await buildPublicSitemapShard({...dependencies,kind:match[1],page:Number(match[2])});
  }
  return new Response(request.method==='HEAD'?'':body,{headers:{
    'content-type':'application/xml; charset=utf-8',
    'cache-control':'public, max-age=300',
    'x-content-type-options':'nosniff',
  }});
}
