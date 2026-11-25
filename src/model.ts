import type {PrivacyState} from './privacy';
import {validBoosts,type Boost} from './boosts';
import {appendEllipsis} from './text-preview';
import {validLocalSupportTickets,type SupportTicket} from './support-model';
import {getSettings,validSettings,type PostAudience,type UserSettings} from './settings';
import type {Attachment} from './media';
import {validEngagement, type Engagement} from './ranking';
export type Person = { id: string; name: string; firstName?:string|null; lastName?:string|null; username: string; usernameChangedAt?:number; bio: string; color: string; avatarId?:string|null; avatarReview?:'pending'|'unavailable'|null; sample?: boolean; followers?:number; followingCount?:number; postCount?:number };
export type PostBlock = { type: 'text'; text: string } | { type: 'media'; attachment: Attachment };
export type PostGroup = { type: 'text'; text: string } | { type: 'media'; attachments: Attachment[] };
export type Post = { delivery?:'sending'|'failed'; deliveryError?:string; id: string; author: string; text: string; topic: string; created: number; edited?: boolean; ai?: boolean; serverBacked?: boolean; searchOnly?: boolean; serverLikeCount?:number; serverRankingLikeCount?:number; serverFollowedEndorsed?:boolean; serverLiked?:boolean; serverRepostCount?:number; serverRepostedByViewer?:boolean; serverRepostId?:string; quotedPost?: string; quotedReply?:string; quotedReplyData?:Reply; audience?:PostAudience; views?: number; viewDays?: Record<string,string>; attachment?: Attachment; attachments?: Attachment[]; blocks?: PostBlock[] };
export const attachmentsOf=(post:Pick<Post,'attachment'|'attachments'>):Attachment[]=>post.attachments?.length?post.attachments:post.attachment?[post.attachment]:[];
export type DraftBlock={id:string;type:'text';text:string;keep?:boolean}|{id:string;type:'media';file:File;uploadId?:string};
export const PREVIEW_LINES=6;
// Ordered content of a post: text paragraphs and media groups, in the order the author placed them.
// Consecutive media items count as one group; empty text is dropped; posts without stored blocks are text, then media.
export function postGroups(post: Pick<Post,'text'|'attachment'|'attachments'|'blocks'>): PostGroup[] {
  const blocks:PostBlock[]=post.blocks?.length?post.blocks:[...(post.text?.trim()?[{type:'text' as const,text:post.text}]:[]),...attachmentsOf(post).map(attachment=>({type:'media' as const,attachment}))];
  const groups:PostGroup[]=[];
  for(const block of blocks){
    const last=groups[groups.length-1];
    if(block.type==='text'){
      const text=block.text.trim();
      if(!text)continue;
      if(last?.type==='text')last.text+='\n'+text;else groups.push({type:'text',text});
    }else if(last?.type==='media')last.attachments=[...last.attachments,block.attachment];
    else groups.push({type:'media',attachments:[block.attachment]});
  }
  return groups;
}
// Feed preview: everything up to, but not including, the second media group.
export function previewGroups(groups: PostGroup[]): PostGroup[] {
  const kept:PostGroup[]=[];
  let mediaGroups=0;
  for(const group of groups){
    if(group.type==='media'&&++mediaGroups>1)break;
    kept.push(group);
  }
  return kept;
}
// Keeps the composer tidy: adjacent text merges, stray empty text boxes go, and there is always a box to type below the last item.
export function normalizeDraft(blocks:DraftBlock[]):DraftBlock[]{
  const merged:DraftBlock[]=[];
  for(const block of blocks){
    const last=merged[merged.length-1];
    if(block.type==='text'&&last?.type==='text'){merged[merged.length-1]={...last,text:last.text&&block.text?`${last.text}\n${block.text}`:last.text||block.text,keep:undefined};continue;}
    merged.push(block);
  }
  const kept=merged.filter((block,index)=>block.type==='media'||block.text||block.keep||index===merged.length-1);
  if(!kept.length||kept[kept.length-1].type==='media')kept.push({id:uid(),type:'text',text:''});
  return kept;
}
// Keeps the flat fields (text, attachments) that search, excerpts and media cleanup rely on in step with blocks.
export function blocksSummary(blocks: PostBlock[]): { text: string; attachments: Attachment[] } {
  return {text:blocks.flatMap(block=>block.type==='text'&&block.text.trim()?[block.text.trim()]:[]).join('\n'),attachments:blocks.flatMap(block=>block.type==='media'?[block.attachment]:[])};
}
export type Reply = { delivery?:'sending'|'failed'; deliveryError?:string; views?:number; id: string; post: string; author: string; text: string; created: number; parent?: string; edited?: boolean; serverBacked?:boolean; serverLikeCount?:number; serverLiked?:boolean; serverRepostCount?:number; serverRepostedByViewer?:boolean; serverRepostId?:string };
export type FollowRequest={requester:string;recipient:string;created:number};
export type Notice = { id: string; user: string; actor: string; post: string; text: string; read: boolean; created: number;kind?:'reply'|'post'|'like'|'mention'|'repost'|'follow'|'followRequest' };
export type Report = { id: string; user: string; target: string; targetKind?:'post'|'reply'|'profile'; reason: string; created: number };
export type HomeTab = 'for-you' | 'home' | 'following';
export type Repost = { id?: string; user: string; post: string; created: number; comment?: string };
export type Data = { supportTickets?:SupportTicket[]; version: 1; people: Person[]; posts: Post[]; replies: Reply[]; likes: Record<string,string[]>; saves: Record<string,string[]>; follows: Record<string,string[]>; blocks: Record<string,string[]>; notices: Notice[]; reports: Report[]; current: string | null; privacy?:PrivacyState;personalizationRestricted?:boolean;analyticsRestricted?:boolean;activityRestricted?:boolean; autoplayRestricted?:boolean; dislikes?: Record<string,string[]>; engagement?: Engagement[]; boosts?:Boost[]; settings?:Record<string,Partial<UserSettings>>; preferences?: Record<string,HomeTab>; reposts?: Repost[];followRequests?:FollowRequest[] };
export const STORAGE_KEY = 'rebur.local.v1';
export const uid = () => crypto.randomUUID();
let sessionGuestId: string | undefined;
export function guestViewerId(): string {
  sessionGuestId ||= uid();
  return `guest:${sessionGuestId}`;
}
export function emptyData():Data{return {version:1,people:[],posts:[],replies:[],likes:{},saves:{},follows:{},blocks:{},notices:[],reports:[],current:null,dislikes:{},engagement:[],settings:{},preferences:{},reposts:[],followRequests:[]};}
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
    {id:'alex',name:'Alex Morgan',username:'alex',bio:'Interested in education, work, and community.',color:'sage',sample:true},
    {id:'maya',name:'Maya Chen',username:'maya',bio:'Designer and weekend gardener.',color:'peach',sample:true},
    {id:'jordan',name:'Jordan Ellis',username:'jordan',bio:'Product design and career development.',color:'lavender',sample:true},
    {id:'sam',name:'Sam Rivera',username:'sam',bio:'Pottery, technology, and remote work.',color:'blue',sample:true},
    {id:'eli',name:'Eli Brooks',username:'eli',bio:'Books, community, and everyday routines.',color:'sand',sample:true}
  ],
  posts: [
    {id:'77bceeec-776b-4759-8315-cfd812a358a0',author:'maya',text:'What daily habit has had the greatest impact on your routine?\n\nI started taking a walk without my phone. Twenty minutes without a podcast or step goal gives me time to notice my neighborhood and clear my head.\n\nWhat habit has made a difference for you?',topic:'Everyday life',created:now-86400000},
    {id:'c2bb8d23-7f99-4721-b20d-56aad0dddc11',author:'jordan',text:'I changed careers at 32. The hardest part wasn’t starting over.\n\nIt was letting go of the idea that the last ten years were wasted. I went from hospitality into product design, and it turns out understanding people is a skill that travels.\n\nI took evening classes while working, saved up a buffer, and made the switch slowly. For anyone considering a change: what’s holding you back?',topic:'Work & careers',created:now-172800000},
    {id:'ece5696d-b080-416a-b773-4b0697f57794',author:'alex',text:'Was college worth it for you? I’m interested in the tradeoffs.\n\nI enjoyed what I studied, but I’m still paying off my loans. The friendships and opportunities mattered to me, though I sometimes wonder what an apprenticeship or trade school would have been like.\n\nWhat advice would you give someone choosing between university, trade school, and work?',topic:'Education',created:now-259200000},
    {id:'60820300-83fc-41b0-b4f1-221ad6358dbe',author:'sam',text:'Does a hobby need to become a side business?\n\nI started making pottery last year. People soon began asking when I would open a shop. I enjoy making mugs for friends and don’t plan to sell them.\n\nHow do you decide whether to monetize a hobby?',topic:'Creativity',created:now-43200000},
    {id:'5a6ccc07-d528-44d2-adbb-2f6f22b06e52',author:'eli',text:'Making friends as an adult takes effort.\n\nAfter moving to a new city, I joined a monthly book club. Seeing the same people regularly helped me get to know them.\n\nWhat has helped you meet people in a new city?',topic:'Relationships',created:now-345600000},
    {id:'d1af8a79-47af-4148-a105-7a737a1cd12f',author:'maya',text:'What technology do you actually wish existed?\n\nNot another app that needs my attention. I’d love a repair guide that could help me fix anything in my house, using the tools I already own.\n\nWhat’s a small, unglamorous problem you wish someone would solve?',topic:'Technology',created:now-7200000},
    {id:'1923dadc-3d38-481d-9d73-38639485ed34',author:'sam',text:'Remote work removed my commute, but I miss the transition between work and home.\n\nA short walk at the end of the day helps me mark the end of work.\n\nHow do you separate work time from personal time when working from home?',topic:'Work & careers',created:now-100800000},
    {id:'714f0274-6df5-4d32-8238-0683d0c7bb1e',author:'eli',text:'A quiet weekend is still a good weekend.\n\nI used to feel like I needed an interesting answer to “What did you get up to?” Now I’m learning that cooking something nice, reading, and calling a friend is plenty.\n\nDoes anyone else feel pressure to make their free time look impressive?',topic:'Everyday life',created:now-129600000},
    {id:'a9fa54ab-6324-4355-a2fd-4514b93ed536',author:'jordan',text:'What did you learn outside a classroom that you still use every day?\n\nWorking in a restaurant taught me how to stay calm, ask better questions, and say when I need help. None of those showed up on a certificate.\n\nWhich experiences have shaped how you approach education and work?',topic:'Education',created:now-190800000}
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
  return text.length>100?appendEllipsis(text.slice(0,100)):text||((post.quotedPost||post.quotedReply)?'Repost':'Post');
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
// Direct replies to one reply (same post), oldest first. Deeper replies are reached by opening a child.
export function directReplies(replies: Reply[], parentId: string): Reply[] {
  const parent=replies.find(reply=>reply.id===parentId);
  if(!parent)return [];
  return replies.filter(reply=>reply.parent===parentId&&reply.post===parent.post&&reply.id!==parentId).sort((x,y)=>x.created-y.created);
}
export function replyDescendantCount(replies: Reply[], parentId: string): number {
  const parent=replies.find(reply=>reply.id===parentId);
  if(!parent)return 0;
  const childrenByParent=new Map<string,Reply[]>();
  for(const reply of replies){
    if(!reply.parent||reply.post!==parent.post||reply.id===reply.parent)continue;
    const children=childrenByParent.get(reply.parent)||[];
    children.push(reply);
    childrenByParent.set(reply.parent,children);
  }
  const seen=new Set([parentId]);
  const pending=[...(childrenByParent.get(parentId)||[])];
  let count=0;
  while(pending.length){
    const reply=pending.pop()!;
    if(seen.has(reply.id))continue;
    seen.add(reply.id);
    count++;
    pending.push(...(childrenByParent.get(reply.id)||[]));
  }
  return count;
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
  if (!post || (post.audience&&post.audience!=='everyone') || (data.blocks[user]||[]).includes(post.author)) return data;
  const text=comment?.trim()||'';
  return {...data,posts:[{id,author:user,text,topic:'',created,quotedPost:postId,audience:getSettings(data,user).postAudience},...data.posts],reposts:[...(data.reposts||[]),{id,user,post:postId,created,...(text?{comment:text}:{})}]};
}
export function toggleReplyRepost(data:Data,replyId:string,created=Date.now(),comment='',id:string=uid()):Data{
  const user=data.current;
  if(!user)return data;
  const existing=data.posts.find(post=>post.author===user&&post.quotedReply===replyId);
  if(existing)return removePost(data,existing.id);
  const reply=data.replies.find(reply=>reply.id===replyId),parent=data.posts.find(post=>post.id===reply?.post);
  if(!reply||!parent||(parent.audience&&parent.audience!=='everyone')||getSettings(data,parent.author).privateAccount||getSettings(data,reply.author).privateAccount)return data;
  if([reply.author,parent.author].some(author=>(data.blocks[user]||[]).includes(author)||(data.blocks[author]||[]).includes(user)))return data;
  return {...data,posts:[{id,author:user,text:comment.trim(),topic:'',created,quotedReply:replyId,audience:getSettings(data,user).postAudience},...data.posts]};
}
export function requestFollow(data:Data,requester:string,recipient:string,created=Date.now()):Data{
  if(requester===recipient||!data.people.some(person=>person.id===requester)||!data.people.some(person=>person.id===recipient)||
    (data.blocks[requester]||[]).includes(recipient)||(data.blocks[recipient]||[]).includes(requester)||
    (data.follows[requester]||[]).includes(recipient))return data;
  const requests=data.followRequests||[];
  if(requests.some(request=>request.requester===requester&&request.recipient===recipient))return data;
  if(getSettings(data,recipient).privateAccount)return {...data,followRequests:[...requests,{requester,recipient,created}]};
  return {...data,follows:{...data.follows,[requester]:[...(data.follows[requester]||[]),recipient]}};
}
export function cancelFollowRequest(data:Data,requester:string,recipient:string):Data{
  const requests=data.followRequests||[];
  if(!requests.some(request=>request.requester===requester&&request.recipient===recipient))return data;
  return {...data,followRequests:requests.filter(request=>request.requester!==requester||request.recipient!==recipient),notices:data.notices.filter(notice=>!(notice.kind==='followRequest'&&notice.actor===requester&&notice.user===recipient))};
}
export function resolveFollowRequest(data:Data,recipient:string,requester:string,approve:boolean):Data{
  if(!(data.followRequests||[]).some(request=>request.requester===requester&&request.recipient===recipient))return data;
  const next=cancelFollowRequest(data,requester,recipient);
  if(!approve||(data.blocks[recipient]||[]).includes(requester)||(data.blocks[requester]||[]).includes(recipient))return next;
  const following=data.follows[requester]||[];
  return following.includes(recipient)?next:{...next,follows:{...next.follows,[requester]:[...following,recipient]}};
}
export function toggleFollow(data:Data,requester:string,recipient:string,created=Date.now()):Data{
  if((data.follows[requester]||[]).includes(recipient)){
    return {...data,follows:{...data.follows,[requester]:data.follows[requester].filter(id=>id!==recipient)}};
  }
  if((data.followRequests||[]).some(request=>request.requester===requester&&request.recipient===recipient))return cancelFollowRequest(data,requester,recipient);
  return requestFollow(data,requester,recipient,created);
}

export function isSearchOnly(data:Data,post:Post):boolean{
  if(post.searchOnly)return true;
  const source=post.quotedPost?data.posts.find(item=>item.id===post.quotedPost):post.quotedReply?data.posts.find(item=>item.id===(data.replies.find(reply=>reply.id===post.quotedReply)||post.quotedReplyData)?.post):undefined;
  return !!source?.searchOnly;
}
export function feedEntries(data: Data, following = false) {
  const blocked = data.current ? data.blocks[data.current]||[] : [];
  const followed = data.current ? data.follows[data.current]||[] : [];
  return data.posts.filter(post=>!isSearchOnly(data,post)&&!blocked.includes(post.author)&&(!following||followed.includes(post.author)))
    .map(post=>({post,created:post.created}))
    .sort((a,b)=>b.created-a.created||a.post.id.localeCompare(b.post.id));
}
export function loadData(storageKey = STORAGE_KEY): {data: Data; warning?: string} {
  try { const saved=localStorage.getItem(storageKey); if(!saved)return {data:structuredClone(seed)};
    const d=JSON.parse(saved) as Data;
    const strings=(v:unknown): v is string[] => Array.isArray(v)&&v.every(x=>typeof x==='string');
    const map=(v:unknown)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.values(v).every(strings);
    const validAttachment=(value:unknown):value is Attachment=>!!value&&typeof value==='object'&&typeof (value as Attachment).id==='string'&&typeof (value as Attachment).name==='string'&&['image','video'].includes((value as Attachment).kind);
    const validAttachments=(value:unknown):value is Attachment[]=>Array.isArray(value)&&value.length>0&&value.length<=8&&value.every(validAttachment);
    const validPreferences=(v:unknown)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.values(v).every(tab=>tab==='for-you'||tab==='home'||tab==='following');
    if(d.reposts!==undefined&&(!Array.isArray(d.reposts)||!d.reposts.every(r=>r&&(r.id===undefined||typeof r.id==='string')&&typeof r.user==='string'&&typeof r.post==='string'&&Number.isFinite(r.created)&&(r.comment===undefined||typeof r.comment==='string'))))throw new Error('Invalid reposts');
    if(d.version!==1||!Array.isArray(d.people)||!d.people.every(p=>typeof p.id==='string'&&typeof p.name==='string'&&typeof p.username==='string'&&typeof p.bio==='string'&&(p.avatarId==null||typeof p.avatarId==='string'))||!Array.isArray(d.posts)||!d.posts.every(p=>typeof p.id==='string'&&typeof p.author==='string'&&typeof p.text==='string'&&typeof p.topic==='string'&&Number.isFinite(p.created)&&(p.quotedPost===undefined||typeof p.quotedPost==='string')&&(p.quotedReply===undefined||typeof p.quotedReply==='string')&&!(p.quotedPost&&p.quotedReply)&&(p.audience===undefined||p.audience==='everyone'||p.audience==='followers'||p.audience==='private')&&(p.attachment===undefined||validAttachment(p.attachment))&&(p.attachments===undefined||validAttachments(p.attachments))&&(p.views===undefined||(Number.isSafeInteger(p.views)&&p.views>=0))&&(p.viewDays===undefined||(p.viewDays!==null&&typeof p.viewDays==='object'&&!Array.isArray(p.viewDays)&&Object.values(p.viewDays).every(day=>typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)))))||!Array.isArray(d.replies)||!d.replies.every(r=>typeof r.id==='string'&&typeof r.post==='string'&&typeof r.author==='string'&&typeof r.text==='string'&&Number.isFinite(r.created)&&(r.views===undefined||(Number.isSafeInteger(r.views)&&r.views>=0))&&(r.parent===undefined||typeof r.parent==='string'))||![d.likes,d.saves,d.follows,d.blocks].every(map)||!Array.isArray(d.notices)||!d.notices.every(n=>typeof n.id==='string'&&typeof n.user==='string'&&typeof n.text==='string'&&typeof n.post==='string'&&(n.kind===undefined||['reply','post','like','mention','repost','follow','followRequest'].includes(n.kind)))||!Array.isArray(d.reports)||(d.followRequests!==undefined&&(!Array.isArray(d.followRequests)||!d.followRequests.every(request=>typeof request.requester==='string'&&typeof request.recipient==='string'&&Number.isFinite(request.created))))||(d.preferences!==undefined&&!validPreferences(d.preferences))) throw new Error('Invalid data');
    if(d.supportTickets!==undefined&&!validLocalSupportTickets(d.supportTickets))throw new Error('Invalid local support requests');
    if(d.boosts!==undefined&&!validBoosts(d.boosts))throw new Error('Invalid boost previews');
    if(d.settings!==undefined&&!validSettings(d.settings))throw new Error('Invalid settings');
    if(d.dislikes!==undefined&&!map(d.dislikes))throw new Error('Invalid dislikes');
    if(d.engagement!==undefined&&!validEngagement(d.engagement))throw new Error('Invalid engagement');
    d.dislikes=d.dislikes||{};d.engagement=d.engagement||[];d.followRequests=d.followRequests||[];
    d.preferences=Object.fromEntries(Object.entries(d.preferences||{}).map(([user,tab])=>[user,tab==='following'?'for-you':tab]));
    d.current=d.people.some(p=>p.id===d.current&&!p.sample)?d.current:null;
    return {data:migrateReposts(migratePostIds(d))};
  } catch {return {data:structuredClone(seed),warning:'Your saved data could not be read. Changes are not being saved. Export the stored data from Settings before resetting it.'};}
}
