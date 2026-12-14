import {database} from '../../infrastructure/database.mjs';

// Decide before serving the SPA shell; crawlers need not run JavaScript.
export async function postIndexingDirective(pathname,sql){
  const match=pathname.match(/^\/@[^/]+\/p\/([0-9A-Za-z]{10})(?:\/[^/]*)?\/?$/);
  if(!match)return null;
  try{
    sql??=database();
    const [post]=await sql`select p.id from public_posts p
      join user_accounts a on a.id=p.account_id join public_profiles profile on profile.account_id=a.id
      left join public_posts qp on qp.id=p.quoted_post_id
      left join public_replies qr on qr.id=p.quoted_reply_id
      left join public_posts qrp on qrp.id=qr.post_id
      where p.short_id=${match[1]} and p.publication_state='published' and not p.search_only
        and not coalesce(qp.search_only,false) and not coalesce(qrp.search_only,false)
        and not profile.private_account and profile.allow_crawling and p.audience='everyone'
        and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null`;
    return post?null:'noindex, nofollow, noimageindex';
  }catch{return 'noindex, nofollow, noimageindex';}
}

export async function profileIndexingDirective(pathname,sql){
  const match=pathname.match(/^\/@([^/]+)\/?$/u);
  if(!match)return null;
  try{
    sql??=database();
    const [profile]=await sql`select profile.account_id from public_profiles profile
      join user_accounts a on a.id=profile.account_id
      where lower(a.username)=lower(${match[1]})
        and a.status in ('active','warned') and a.beta_access='approved' and a.email_verified_at is not null
        and not profile.private_account and profile.allow_crawling`;
    return profile?null:'noindex, nofollow, noimageindex';
  }catch{return 'noindex, nofollow, noimageindex';}
}
