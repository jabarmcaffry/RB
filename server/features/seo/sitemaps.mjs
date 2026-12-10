const xmlEscape=value=>String(value).replace(/[&<>"']/g,char=>({
  '&':'&amp;',
  '<':'&lt;',
  '>':'&gt;',
  '"':'&quot;',
  "'":'&apos;',
})[char]);

export async function buildPublicSitemap({origin=process.env.PUBLIC_APP_ORIGIN}={}){
  let base;
  try{
    base=new URL(origin);
    if(!['http:','https:'].includes(base.protocol))throw new Error();
  }catch{
    throw Object.assign(new Error('Public app origin is not configured.'),{status:503,code:'sitemap_unavailable'});
  }

  const locations=[`${base.origin}/`,`${base.origin}/terms`,`${base.origin}/privacy`,`${base.origin}/guidelines`];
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
