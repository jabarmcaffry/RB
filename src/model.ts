import {validBoosts,type Boost} from './boosts';
import {validSettings,type UserSettings} from './settings';
import type {Attachment} from './media';
import {validEngagement, type Engagement} from './ranking';
export type Person = { id: string; name: string; username: string; bio: string; color: string; sample?: boolean };
export type Post = { id: string; author: string; text: string; topic: string; created: number; edited?: boolean; ai?: boolean; quotedPost?: string; views?: number; viewDays?: Record<string,string>; attachment?: Attachment; attachments?: Attachment[] };
export const attachmentsOf=(post:Pick<Post,'attachment'|'attachments'>):Attachment[]=>post.attachments?.length?post.attachments:post.attachment?[post.attachment]:[];
export type Reply = { id: string; post: string; author: string; text: string; created: number; parent?: string; edited?: boolean };
export type Notice = { id: string; user: string; actor: string; post: string; text: string; read: boolean; created: number };
export type Report = { id: string; user: string; target: string; reason: string; created: number };
export type HomeTab = 'for-you' | 'home' | 'following';
export type Repost = { id?: string; user: string; post: string; created: number; comment?: string };
export type Data = { version: 1; people: Person[]; posts: Post[]; replies: Reply[]; likes: Record<string,string[]>; saves: Record<string,string[]>; follows: Record<string,string[]>; blocks: Record<string,string[]>; notices: Notice[]; reports: Report[]; current: string | null; dislikes?: Record<string,string[]>; engagement?: Engagement[]; boosts?:Boost[]; settings?:Record<string,Partial<UserSettings>>; preferences?: Record<string,HomeTab>; reposts?: Repost[] };
export const STORAGE_KEY = 'rebur.local.v1';
export const uid = () => crypto.randomUUID();
export const GUEST_ID_KEY = 'rebur.guest-id';
let sessionGuestId: string | undefined;
export function guestViewerId(): string {
  try {
    const saved=localStorage.getItem(GUEST_ID_KEY);
    if(saved)return `guest:${saved}`;
  } catch { /* Keep an ID for this session when storage is unavailable. */ }
  sessionGuestId ||= uid();
  try { localStorage.setItem(GUEST_ID_KEY,sessionGuestId); } catch { /* Session fallback. */ }
  return `guest:${sessionGuestId}`;
}
const legacyPostIds:Record<string,string>={
  slower:'77bceeec-776b-4759-8315-cfd812a358a0',career:'c2bb8d23-7f99-4721-b20d-56aad0dddc11',college:'ece5696d-b080-416a-b773-4b0697f57794',
  hobbies:'60820300-83fc-41b0-b4f1-221ad6358dbe',friends:'5a6ccc07-d528-44d2-adbb-2f6f22b06e52',tech:'d1af8a79-47af-4148-a105-7a737a1cd12f',
  remote:'1923dadc-3d38-481d-9d73-38639485ed34',quiet:'714f0274-6df5-4d32-8238-0683d0c7bb1e',learning:'a9fa54ab-6324-4355-a2fd-4514b93ed536'
};
export const migratePostId=(id:string)=>legacyPostIds[id]||id;
const migratePostIds=(data:Data):Data=>{
  const remapMap=(map:Record<string,string[]>)=>Object.entries(map).reduce<Record<string,string[]>>((result,[id,values])=>{
    const key=migratePostId(id);result[key]=[...new Set([...(result[key]||[]),...values])];return result;
  },{});
  return {
    ...data,
    posts:data.posts.map(post=>({...post,id:migratePostId(post.id),...(post.quotedPost?{quotedPost:migratePostId(post.quotedPost)}:{})})),
    reposts:(data.reposts||[]).map(repost=>({...repost,post:migratePostId(repost.post)})),
    replies:data.replies.map(reply=>({...reply,post:migratePostId(reply.post)})),
    likes:remapMap(data.likes),
    dislikes:remapMap(data.dislikes||{}),
    boosts:(data.boosts||[]).map(b=>({...b,post:migratePostId(b.post)})),
    engagement:(data.engagement||[]).map(e=>({...e,post:migratePostId(e.post)})),
    saves:Object.fromEntries(Object.entries(data.saves).map(([user,ids])=>[user,[...new Set(ids.map(migratePostId))]])),
    notices:data.notices.map(notice=>({...notice,post:migratePostId(notice.post)})),
    reports:data.reports.map(report=>({...report,target:migratePostId(report.target)}))
  };
};
const now = Date.now();
export const seed: Data = {
  version: 1, current: null, preferences: {},
  people: [
    {id:'alex',name:'Alex Morgan',username:'alex',bio:'Figuring things out, one good conversation at a time.',color:'sage',sample:true},
    {id:'maya',name:'Maya Chen',username:'maya',bio:'Designer. Weekend gardener. Always curious.',color:'peach',sample:true},
    {id:'jordan',name:'Jordan Ellis',username:'jordan',bio:'Taking the scenic route through work and life.',color:'lavender',sample:true},
    {id:'sam',name:'Sam Rivera',username:'sam',bio:'I like making things and asking too many questions.',color:'blue',sample:true},
    {id:'eli',name:'Eli Brooks',username:'eli',bio:'Learning to do a little less, a little better.',color:'sand',sample:true}
  ],
  posts: [
    {id:'77bceeec-776b-4759-8315-cfd812a358a0',author:'maya',text:'What’s one small habit that genuinely made your life better?\n\nFor me, it’s taking a walk without my phone. Just twenty minutes, no podcast, no step goal. I started noticing things in my neighborhood I’d walked past for years.\n\nIt sounds almost too simple, but that little bit of quiet has made the rest of my day feel less rushed. What’s your version of this?',topic:'Everyday life',created:now-86400000},
    {id:'c2bb8d23-7f99-4721-b20d-56aad0dddc11',author:'jordan',text:'I changed careers at 32. The hardest part wasn’t starting over.\n\nIt was letting go of the idea that the last ten years were wasted. I went from hospitality into product design, and it turns out understanding people is a skill that travels.\n\nI took evening classes while working, saved up a buffer, and made the switch slowly. For anyone considering a change: what’s holding you back?',topic:'Work & careers',created:now-172800000},
    {id:'ece5696d-b080-416a-b773-4b0697f57794',author:'alex',text:'Was college worth it for you? I want the complicated answer.\n\nI loved what I studied, but I’m still paying for it. Some days I think the friendships and opportunities were worth every penny. Other days, I wonder what an apprenticeship or trade school would have looked like.\n\nI’m less interested in a yes or no and more interested in what you’d tell your younger self about university, student loans, and choosing a path.',topic:'Education',created:now-259200000},
    {id:'60820300-83fc-41b0-b4f1-221ad6358dbe',author:'sam',text:'When did every hobby have to become a side hustle?\n\nI started making pottery last year. Almost immediately, people asked when I was going to open a shop. The truth is, I’m quite happy making slightly wonky mugs for my friends.\n\nIs anyone else trying to keep one part of their life just for the joy of it?',topic:'Creativity',created:now-43200000},
    {id:'5a6ccc07-d528-44d2-adbb-2f6f22b06e52',author:'eli',text:'Making friends as an adult takes a different kind of effort.\n\nI moved to a new city and kept waiting for friendships to happen naturally. What finally helped was showing up to the same tiny book club every month, even when I felt awkward.\n\nFamiliarity did what a dozen networking events couldn’t. How have you found your people?',topic:'Relationships',created:now-345600000},
    {id:'d1af8a79-47af-4148-a105-7a737a1cd12f',author:'maya',text:'What technology do you actually wish existed?\n\nNot another app that needs my attention. I’d love a repair guide that could help me fix anything in my house, using the tools I already own.\n\nWhat’s a small, unglamorous problem you wish someone would solve?',topic:'Technology',created:now-7200000},
    {id:'1923dadc-3d38-481d-9d73-38639485ed34',author:'sam',text:'Remote work gave me my commute back. I didn’t expect to miss it.\n\nI don’t miss traffic. I miss the clear boundary between being at work and being home. Now I take a short walk at the end of the day as a pretend commute, and it helps more than I expected.\n\nHow do you switch off when your office is also your living room?',topic:'Work & careers',created:now-100800000},
    {id:'714f0274-6df5-4d32-8238-0683d0c7bb1e',author:'eli',text:'A quiet weekend is still a good weekend.\n\nI used to feel like I needed an interesting answer to “What did you get up to?” Now I’m learning that cooking something nice, reading, and calling a friend is plenty.\n\nDoes anyone else feel pressure to make their free time look impressive?',topic:'Everyday life',created:now-129600000},
    {id:'a9fa54ab-6324-4355-a2fd-4514b93ed536',author:'jordan',text:'What did you learn outside a classroom that you still use every day?\n\nWorking in a restaurant taught me how to stay calm, ask better questions, and say when I need help. None of those showed up on a certificate.\n\nI’m curious which unexpected experiences ended up being your best education.',topic:'Education',created:now-190800000}
  ],
  replies:[
    {id:'r1',post:'77bceeec-776b-4759-8315-cfd812a358a0',author:'eli',text:'Putting my phone in another room while I eat breakfast. A tiny decision that makes the morning feel like it belongs to me.',created:now-72000000},
    {id:'r2',post:'77bceeec-776b-4759-8315-cfd812a358a0',author:'alex',text:'Preparing tomorrow’s lunch while I make dinner. Less decision-making when I’m already tired.',created:now-65000000},
    {id:'r3',post:'ece5696d-b080-416a-b773-4b0697f57794',author:'jordan',text:'I wish someone had told me that “worth it” could change over time. My degree wasn’t directly useful at first, but the way it taught me to think has been.',created:now-210000000},
    {id:'r4',post:'ece5696d-b080-416a-b773-4b0697f57794',author:'sam',text:'I took the trade school route. It suited me, but it wasn’t a shortcut—there was still a lot to learn. I’d tell my younger self to talk to people actually doing the work before choosing.',created:now-200000000},
    {id:'r5',post:'60820300-83fc-41b0-b4f1-221ad6358dbe',author:'maya',text:'Please keep making the wonky mugs. The things we do without an audience matter, too.',created:now-32000000},
    {id:'r6',post:'c2bb8d23-7f99-4721-b20d-56aad0dddc11',author:'alex',text:'“Understanding people is a skill that travels” is a really helpful way to look at it. I needed to read this today.',created:now-145000000},
    {id:'r7',post:'5a6ccc07-d528-44d2-adbb-2f6f22b06e52',author:'maya',text:'Regularity is so underrated. A weekly volunteering shift helped me find friends without putting pressure on every conversation.',created:now-290000000}
  ], likes:{}, saves:{}, follows:{}, blocks:{}, notices:[], reports:[]
};
export const excerptOf = (post: Post) => {
  const text=post.text.replace(/\s+/g,' ').trim();
  return text.length>100?text.slice(0,100)+'…':text||(post.quotedPost?'Repost':'Post');
};
export { searchPosts } from './search';
export function toggle(map: Record<string,string[]>, key: string, value: string) {
  const previous=map[key] || []; return {...map,[key]:previous.includes(value)?previous.filter(x=>x!==value):[...previous,value]};
}
export function replyThreadRoot(replies: Reply[], replyId: string): string | undefined {
  const byId=new Map(replies.map(reply=>[reply.id,reply]));
  let current=byId.get(replyId);
  if(!current)return undefined;
  const seen=new Set<string>();
  while(current.parent){
    if(seen.has(current.id))return undefined;
    seen.add(current.id);
    const parent=byId.get(current.parent);
    if(!parent||parent.post!==current.post)return current.id;
    current=parent;
  }
  return current.id;
}
export function replyPairConversation(replies: Reply[], rootId: string, parentId: string, authors: [string,string], selectedId: string): Reply[] {
  if(replyThreadRoot(replies,parentId)!==rootId)return [];
  const byParent=new Map<string,Reply[]>();
  const byId=new Map(replies.map(reply=>[reply.id,reply]));
  for(const reply of replies){
    if(!reply.parent)continue;
    byParent.set(reply.parent,[...(byParent.get(reply.parent)||[]),reply]);
  }
  const participants=new Set(authors);
  const selected=byId.get(selectedId);
  if(!selected||selected.parent!==parentId||selected.post!==byId.get(parentId)?.post)return [];
  const children=(id:string)=>(byParent.get(id)||[]).filter(reply=>reply.post===selected.post&&participants.has(reply.author));
  // Only the selected reply can open a deeper context. A leaf shows its
  // matching siblings, without opening the conversations under those siblings.
  // A reply with direct children opens them even when those children come from
  // someone outside the clicked pair (the exchange then becomes the selected
  // author plus the people who answered it). Only a true leaf shows siblings.
  const pairChildren=children(selectedId).length>0;
  const directChildren=(byParent.get(selectedId)||[]).filter(reply=>reply.post===selected.post);
  const hasConversation=pairChildren||directChildren.length>0;
  if(!pairChildren&&directChildren.length>0){
    participants.clear();
    participants.add(selected.author);
    directChildren.forEach(reply=>participants.add(reply.author));
  }
  const anchorId=hasConversation?selectedId:parentId;
  const conversation:Reply[]=[];
  const pathIds=new Set<string>();
  const path:Reply[]=[];
  let current=byId.get(anchorId);
  while(current&&current.id!==rootId&&!pathIds.has(current.id)){
    pathIds.add(current.id);
    path.unshift(current);
    current=current.parent?byId.get(current.parent):undefined;
  }
  conversation.push(...path);
  const visited=new Set<string>();
  const visit=(anchorId:string)=>{
    if(visited.has(anchorId))return;
    visited.add(anchorId);
    const parent=byId.get(anchorId);
    if(!parent)return;
    for(const reply of byParent.get(anchorId)||[]){
      // An outside participant starts another context: do not skip them and
      // pull matching authors back out of that unrelated branch.
      if(reply.post!==parent.post||!participants.has(reply.author))continue;
      conversation.push(reply);
      visit(reply.id);
    }
  };
  if(hasConversation)visit(selectedId);
  else conversation.push(...children(parentId));
  return conversation;
}
// Side focus: everything up to and including the chosen reply stays; below it, the view is
// exactly what regular focus would show, so it can repeat. It first tries regular focus on the
// reply itself. If that adds nothing new, it falls back to regular focus on the oldest direct
// child that isn't visible yet (a side conversation). Returns null when there is nothing to open.
export function sideFocus(shownIds: string[], replyId: string, replies: Reply[]): {ids:string[];child:Reply;count:number}|null {
  const index=shownIds.indexOf(replyId);
  if(index<0)return null;
  const prefix=shownIds.slice(0,index+1);
  const shown=new Set(shownIds);
  const byId=new Map(replies.map(reply=>[reply.id,reply]));
  const target=byId.get(replyId);
  const parent=target?.parent?byId.get(target.parent):undefined;
  const rootId=replyThreadRoot(replies,replyId);
  if(!target||!parent||!rootId)return null;
  const direct=replies.filter(r=>r.parent===replyId&&r.post===target.post).sort((a,b)=>a.created-b.created);
  if(!direct.length)return null;
  const build=(focus:Reply[])=>[...prefix,...focus.map(r=>r.id).filter(id=>!prefix.includes(id))];
  const viaReply=build(replyPairConversation(replies,rootId,parent.id,[target.author,parent.author],replyId));
  if(viaReply.some(id=>!shown.has(id)))return {ids:viaReply,child:direct[0],count:viaReply.length-prefix.length};
  const hidden=direct.find(r=>!shown.has(r.id));
  if(!hidden)return null;
  const viaChild=build(replyPairConversation(replies,rootId,replyId,[hidden.author,target.author],hidden.id));
  return viaChild.some(id=>!shown.has(id))?{ids:viaChild,child:hidden,count:viaChild.length-prefix.length}:null;
}
// Upgrade old repost records to independent posts without changing original engagement.
export function migrateReposts(data: Data): Data {
  const posts=[...data.posts];
  const reposts=(data.reposts||[]).map(repost=>{
    const id=repost.id||uid();
    if(!posts.some(post=>post.id===id))posts.push({id,author:repost.user,text:repost.comment||'',topic:'',created:repost.created,quotedPost:repost.post});
    return {...repost,id};
  });
  return {...data,posts,...(data.reposts?{reposts}:{})};
}
// A shared UTC calendar day keeps the daily boundary consistent for all viewers.
export function recordPostView(data: Data, id: string, viewer: string, now=Date.now()): Data {
  const post=data.posts.find(post=>post.id===id);
  if(!post||!viewer||!Number.isFinite(now))return data;
  const day=new Date(now).toISOString().slice(0,10);
  if(post.viewDays?.[viewer]===day)return data;
  const viewDays=Object.fromEntries(Object.entries(post.viewDays||{}).filter(([,value])=>value===day));
  return {...data,posts:data.posts.map(post=>post.id===id?{...post,views:(post.views||0)+1,viewDays:{...viewDays,[viewer]:day}}:post)};
}
export function removePost(data: Data, id: string): Data {
  const targets = new Set([id,...data.replies.filter(r=>r.post===id).map(r=>r.id)]);
  return {...data,boosts:(data.boosts||[]).filter(b=>b.post!==id),dislikes:Object.fromEntries(Object.entries(data.dislikes||{}).filter(([k])=>!targets.has(k))),engagement:(data.engagement||[]).filter(e=>e.post!==id),posts:data.posts.filter(p=>p.id!==id),reposts:(data.reposts||[]).filter(r=>r.id!==id),replies:data.replies.filter(r=>r.post!==id),likes:Object.fromEntries(Object.entries(data.likes).filter(([k])=>!targets.has(k))),saves:Object.fromEntries(Object.entries(data.saves).map(([k,v])=>[k,v.filter(x=>x!==id)])),notices:data.notices.filter(n=>n.post!==id)};
}
export function toggleRepost(data: Data, postId: string, created = Date.now(), comment?: string, id: string = uid()): Data {
  const user = data.current;
  if (!user) return data;
  const existing=(data.reposts||[]).find(r=>r.user===user&&r.post===postId);
  if(existing)return existing.id?removePost(data,existing.id):{...data,reposts:(data.reposts||[]).filter(r=>r!==existing)};
  const post = data.posts.find(p=>p.id===postId);
  if (!post || (data.blocks[user]||[]).includes(post.author)) return data;
  const text=comment?.trim()||'';
  return {...data,posts:[{id,author:user,text,topic:'',created,quotedPost:postId},...data.posts],reposts:[...(data.reposts||[]),{id,user,post:postId,created,...(text?{comment:text}:{})}]};
}

export function feedEntries(data: Data, following = false) {
  const blocked = data.current ? data.blocks[data.current]||[] : [];
  const followed = data.current ? data.follows[data.current]||[] : [];
  return data.posts.filter(post=>!blocked.includes(post.author)&&(!following||followed.includes(post.author)))
    .map(post=>({post,created:post.created}))
    .sort((a,b)=>b.created-a.created||a.post.id.localeCompare(b.post.id));
}
export function loadData(): {data: Data; warning?: string} {
  try { const saved=localStorage.getItem(STORAGE_KEY); if(!saved)return {data:structuredClone(seed)};
    const d=JSON.parse(saved) as Data;
    const strings=(v:unknown): v is string[] => Array.isArray(v)&&v.every(x=>typeof x==='string');
    const map=(v:unknown)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.values(v).every(strings);
    const validAttachment=(value:unknown):value is Attachment=>!!value&&typeof value==='object'&&typeof (value as Attachment).id==='string'&&typeof (value as Attachment).name==='string'&&['image','video'].includes((value as Attachment).kind);
    const validAttachments=(value:unknown):value is Attachment[]=>Array.isArray(value)&&value.length>0&&value.length<=8&&value.every(validAttachment);
    const validPreferences=(v:unknown)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.values(v).every(tab=>tab==='for-you'||tab==='home'||tab==='following');
    if(d.reposts!==undefined&&(!Array.isArray(d.reposts)||!d.reposts.every(r=>r&&(r.id===undefined||typeof r.id==='string')&&typeof r.user==='string'&&typeof r.post==='string'&&Number.isFinite(r.created)&&(r.comment===undefined||typeof r.comment==='string'))))throw new Error('Invalid reposts');
    if(d.version!==1||!Array.isArray(d.people)||!d.people.every(p=>typeof p.id==='string'&&typeof p.name==='string'&&typeof p.username==='string'&&typeof p.bio==='string')||!Array.isArray(d.posts)||!d.posts.every(p=>typeof p.id==='string'&&typeof p.author==='string'&&typeof p.text==='string'&&typeof p.topic==='string'&&Number.isFinite(p.created)&&(p.quotedPost===undefined||typeof p.quotedPost==='string')&&(p.attachment===undefined||validAttachment(p.attachment))&&(p.attachments===undefined||validAttachments(p.attachments))&&(p.views===undefined||(Number.isSafeInteger(p.views)&&p.views>=0))&&(p.viewDays===undefined||(p.viewDays!==null&&typeof p.viewDays==='object'&&!Array.isArray(p.viewDays)&&Object.values(p.viewDays).every(day=>typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)))))||!Array.isArray(d.replies)||!d.replies.every(r=>typeof r.id==='string'&&typeof r.post==='string'&&typeof r.author==='string'&&typeof r.text==='string'&&Number.isFinite(r.created)&&(r.parent===undefined||typeof r.parent==='string'))||![d.likes,d.saves,d.follows,d.blocks].every(map)||!Array.isArray(d.notices)||!d.notices.every(n=>typeof n.id==='string'&&typeof n.user==='string'&&typeof n.text==='string'&&typeof n.post==='string')||!Array.isArray(d.reports)||(d.preferences!==undefined&&!validPreferences(d.preferences))) throw new Error('Invalid data');
    if(d.boosts!==undefined&&!validBoosts(d.boosts))throw new Error('Invalid boost previews');
    if(d.settings!==undefined&&!validSettings(d.settings))throw new Error('Invalid settings');
    if(d.dislikes!==undefined&&!map(d.dislikes))throw new Error('Invalid dislikes');
    if(d.engagement!==undefined&&!validEngagement(d.engagement))throw new Error('Invalid engagement');
    d.dislikes=d.dislikes||{};d.engagement=d.engagement||[];
    d.preferences=Object.fromEntries(Object.entries(d.preferences||{}).map(([user,tab])=>[user,tab==='following'?'for-you':tab]));
    d.current=d.people.some(p=>p.id===d.current&&!p.sample)?d.current:null;
    return {data:migrateReposts(migratePostIds(d))};
  } catch {return {data:structuredClone(seed),warning:'Your saved data could not be read. Changes are not being saved. Export the stored data from Settings before resetting it.'};}
}
