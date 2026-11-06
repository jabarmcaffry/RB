import {personalizedFeed,searchMultiplier,searchContext} from './ranking';
import {appendEllipsis,slicePreviewParts} from './text-preview';
import type { Data, Post, PostGroup, Reply } from './model';
import {isSearchOnly} from './model';

const words = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const terms = (text: string) => words(text);

export function buildSearchIndex(posts: Post[]) {
  const documents = new Map<string, { post: Post; length: number; phrase: string }>();
  const postings = new Map<string, Map<string, number>>();
  let totalLength = 0;
  for (const post of posts) {
    const tokens = terms(post.text);
    documents.set(post.id, { post, length: tokens.length, phrase: ` ${words(post.text).join(' ')} ` });
    totalLength += tokens.length;
    for (const token of tokens) {
      const matches = postings.get(token) || new Map<string, number>();
      matches.set(post.id, (matches.get(post.id) || 0) + 1);
      postings.set(token, matches);
    }
  }
  return { documents, postings, averageLength: totalLength / Math.max(1, posts.length) || 1 };
}

// BM25 rewards distinctive words and saturates repeated terms. Coverage and
// phrase matching help natural queries; bounded feedback refines similar matches.
export function searchPosts(data: Data, query: string, index = buildSearchIndex(data.posts)) {
  const tokens = [...new Set(terms(query))];
  if (!tokens.length) return [];
  const blocked = new Set(data.current ? data.blocks[data.current] || [] : []);
  const scores = new Map<string, { score: number; matched: number }>();
  for (const token of tokens) {
    const matches = index.postings.get(token);
    if (!matches) continue;
    const rarity = Math.log(1 + (index.documents.size - matches.size + 0.5) / (matches.size + 0.5));
    for (const [id, frequency] of matches) {
      const doc = index.documents.get(id)!;
      if (blocked.has(doc.post.author)) continue;
      const rank = scores.get(id) || { score: 0, matched: 0 };
      rank.score += rarity * frequency * 2.2 / (frequency + 1.2 * (0.25 + 0.75 * doc.length / index.averageLength));
      rank.matched++;
      scores.set(id, rank);
    }
  }
  const phrase = ` ${words(query).join(' ')} `;
  return [...scores].map(([id, rank]) => {
    const doc = index.documents.get(id)!;
    const exactPhrase = tokens.length > 1 && doc.phrase.includes(phrase);
    return { post: doc.post, coverage: rank.matched, score: rank.score * (exactPhrase ? 1.3 : 1) * searchMultiplier(data,doc.post,tokens,searchContext(query)) };
  }).sort((a, b) => b.coverage - a.coverage || b.score - a.score || b.post.created - a.post.created || a.post.id.localeCompare(b.post.id)).map(result => result.post);
}

// Index posts and their direct replies, then return the original post for display.
// Reply text never replaces the author's post or becomes a second post record.
export function buildConversationIndex(data:Data) {
  const blocked=new Set(data.current?data.blocks[data.current]||[]:[]);
  const repliesByPost=new Map<string,Reply[]>();
  for(const reply of data.replies){
    if(reply.parent||blocked.has(reply.author))continue;
    const replies=repliesByPost.get(reply.post)||[];
    replies.push(reply);repliesByPost.set(reply.post,replies);
  }
  const documents=data.posts.map(post=>({...post,text:[post.text,(post.quotedReplyData||data.replies.find(reply=>reply.id===post.quotedReply))?.text||'',...(repliesByPost.get(post.id)||[]).map(reply=>reply.text)].join('\n\n')}));
  return {index:buildSearchIndex(documents),posts:new Map(data.posts.map(post=>[post.id,post])),repliesByPost};
}

export function searchConversations(data:Data,query:string,conversation=buildConversationIndex(data)):Post[] {
  return searchPosts(data,query,conversation.index).map(post=>conversation.posts.get(post.id)!);
}

export function matchingReply(data:Data,post:Post,query:string,conversation=buildConversationIndex(data)):Reply|undefined {
  const tokens=[...new Set(terms(query))];
  if(!tokens.length)return;
  const coverage=(text:string)=>{const present=new Set(terms(text));return tokens.filter(token=>present.has(token)).length;};
  const postTerms=new Set(terms(post.text));
  const matches=(conversation.repliesByPost.get(post.id)||[]).map(reply=>{
    const replyTerms=new Set(terms(reply.text));
    return {reply,coverage:coverage(reply.text),additional:tokens.filter(token=>!postTerms.has(token)&&replyTerms.has(token)).length};
  }).filter(match=>match.additional>0).sort((a,b)=>b.additional-a.additional||b.coverage-a.coverage||a.reply.created-b.reply.created||a.reply.id.localeCompare(b.reply.id));
  return matches[0]?.reply;
}

type SurprisePrompt={text:string;authors:Set<string>;posts:Post[];postIds:Set<string>};
function openingPrompt(text:string):string{
  const firstPart=text.trim().split(/\n\s*\n/u,1)[0]?.split(/\r?\n/u,1)[0]?.trim()||'';
  const cleaned=firstPart.replace(/^\s{0,3}(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/u,'').replace(/^['"]+|['"]+$/gu,'').trim();
  const sentence=cleaned.match(/^.{8,240}?[.!?](?=\s|$)/u)?.[0];
  const prompt=(sentence||cleaned).trim();
  if(prompt.length<=180)return prompt;
  return prompt.slice(0,180).replace(/\s+\S*$/u,'').trim();
}
function surprisePrompts(data:Data,currentQuery=''):SurprisePrompt[]{
  const blocked=data.current?data.blocks[data.current]||[]:[];
  const current=words(currentQuery).join(' ');
  const prompts=new Map<string,SurprisePrompt>();
  for(const post of data.posts){
    if(isSearchOnly(data,post)||blocked.includes(post.author))continue;
    const text=openingPrompt(post.text);
    const key=words(text).join(' ');
    if(terms(text).length<3||!key||key===current)continue;
    const candidate=prompts.get(key)||{text,authors:new Set<string>(),posts:[],postIds:new Set<string>()};
    candidate.authors.add(post.author);
    if(!candidate.postIds.has(post.id)){candidate.posts.push(post);candidate.postIds.add(post.id);}
    prompts.set(key,candidate);
  }
  return [...prompts.values()];
}
export function surpriseCandidates(data: Data, currentQuery = '') {
  return surprisePrompts(data,currentQuery).map(prompt=>prompt.text);
}

export function chooseSurpriseCandidate(data:Data,candidates:string[],random=Math.random,now=Date.now()):string|undefined{
  if(!candidates.length)return;
  const promptByKey=new Map(surprisePrompts(data).map(prompt=>[words(prompt.text).join(' '),prompt]));
  const ranked=personalizedFeed(data,now);
  const rankById=new Map(ranked.map((post,index)=>[post.id,index]));
  const maxRank=Math.max(1,ranked.length-1);
  const weighted=candidates.map(text=>{
    const prompt=promptByKey.get(words(text).join(' '));
    const sources=prompt?.posts||[];
    const authors=prompt?.authors.size||0;
    const freshness=Math.max(0,...sources.map(post=>Math.pow(2,-Math.max(0,now-post.created)/(7*86_400_000))));
    const supporters=new Set<string>();
    for(const post of sources){
      for(const user of data.likes[post.id]||[])if(user!==post.author)supporters.add(user);
      for(const reply of data.replies)if(reply.post===post.id&&reply.author!==post.author)supporters.add(reply.author);
      for(const repost of data.reposts||[])if(repost.post===post.id&&repost.user!==post.author)supporters.add(repost.user);
    }
    const bestRank=Math.min(maxRank,...sources.map(post=>rankById.get(post.id)??maxRank));
    const personalization=1+.35*(1-bestRank/maxRank);
    return {text,weight:(1+.15*Math.min(3,Math.max(0,authors-1))+.08*Math.min(1,supporters.size/8)+.06*freshness)*personalization};
  });
  const total=weighted.reduce((sum,item)=>sum+item.weight,0);
  let target=Math.min(1-Number.EPSILON,Math.max(0,random()))*total;
  return weighted.find(item=>(target-=item.weight)<0)?.text||weighted.at(-1)?.text;
}

export function searchPreviewTarget(groups:PostGroup[],query:string):PostGroup|undefined{
  const wanted=new Set(terms(query));
  if(!wanted.size)return;
  let selected=-1,bestCoverage=0,bestMatches=0;
  for(let index=0;index<groups.length;index++){
    const group=groups[index];
    if(group.type!=='text')continue;
    const matches=terms(group.text).filter(word=>wanted.has(word));
    const coverage=new Set(matches).size;
    if(coverage>bestCoverage||(coverage===bestCoverage&&matches.length>bestMatches)){
      selected=index;bestCoverage=coverage;bestMatches=matches.length;
    }
  }
  return groups[selected]?.type==='text'?groups[selected]:undefined;
}

export function searchPreviewGroups(groups:PostGroup[],query:string):PostGroup[]{
  const target=searchPreviewTarget(groups,query);
  if(!target)return groups;
  const selected=groups.indexOf(target);
  let start=selected,end=selected+1;
  if(groups[0].type==='text'){
    if(groups[groups.length-1].type==='text'){
      if(groups[selected+1]?.type==='media'&&groups[selected+2]?.type==='text')end+=2;
      else if(groups[selected-1]?.type==='media'&&groups[selected-2]?.type==='text')start-=2;
    }else if(groups[selected+1]?.type==='media')end++;
  }else if(groups[selected-1]?.type==='media')start--;
  else if(groups[selected+1]?.type==='media')end++;
  return groups.slice(start,end);
}

export type SearchExcerptPart = {text:string;match:boolean};
// Use the same word normalization as ranking, preserving the author's spelling.
export function searchExcerpt(body:string,query:string,maxWords=32):SearchExcerptPart[]{
  const text=body.replace(/\r\n?/gu,'\n').replace(/[^\S\n]+/gu,' ').trim();
  const wanted=new Set(terms(query));
  const tokens=[...text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)].map(match=>({
    start:match.index,end:match.index+match[0].length,word:words(match[0]).join(''),
  }));
  const hits=tokens.flatMap((token,index)=>wanted.has(token.word)?[index]:[]);
  if(!hits.length)return [{text,match:false}];
  const windowSize=Math.max(1,Math.floor(maxWords));
  let startWord=0,bestCoverage=-1,bestHits=-1;
  for(const hit of hits){
    const start=Math.max(0,Math.min(hit-Math.floor(windowSize/2),tokens.length-windowSize)),window=tokens.slice(start,start+windowSize);
    const matches=window.filter(token=>wanted.has(token.word));
    const coverage=new Set(matches.map(token=>token.word)).size;
    if(coverage>bestCoverage||(coverage===bestCoverage&&matches.length>bestHits)){
      startWord=start;bestCoverage=coverage;bestHits=matches.length;
    }
  }
  const endWord=Math.min(tokens.length,startWord+windowSize);
  let start=startWord===0?0:tokens[startWord].start;
  const firstHit=hits.find(index=>index>=startWord&&index<endWord);
  if(firstHit!==undefined){
    const lineStart=text.lastIndexOf('\n',tokens[firstHit].start-1)+1;
    if(lineStart>0){
      start=lineStart;
      while(start>0){
        const previousEnd=start-1,previousStart=text.lastIndexOf('\n',previousEnd-1)+1;
        if(!hits.some(index=>tokens[index].start>=previousStart&&tokens[index].start<start))break;
        start=previousStart;
      }
    }
  }
  let end=endWord===tokens.length?text.length:tokens[endWord-1].end;
  while(end<text.length&&/[.!?,;:…]/u.test(text[end]))end++;
  const parts:SearchExcerptPart[]=[];
  if(start>0)parts.push({text:'…',match:false});
  let cursor=start;
  const firstToken=tokens.findIndex(token=>token.start>=start);
  for(const token of tokens.slice(Math.max(0,firstToken),endWord)){
    if(!wanted.has(token.word))continue;
    if(token.start>cursor)parts.push({text:text.slice(cursor,token.start),match:false});
    parts.push({text:text.slice(token.start,token.end),match:true});cursor=token.end;
  }
  if(cursor<end)parts.push({text:text.slice(cursor,end),match:false});
  if(end<text.length&&parts.length){
    const ending=appendEllipsis(parts.map(part=>part.text).join(''));
    return [...slicePreviewParts(parts,0,ending.length-1),{text:'…',match:false}];
  }
  return parts;
}
