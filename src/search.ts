import {searchMultiplier,searchContext} from './ranking';
import type { Data, Post, PostGroup } from './model';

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

const discoveryStop = new Set(['that','this','these','those','they','them','their','there','here','have','has','had','been','being','were','will','would','could','should','when','where','which','who','what','some','any','every','other','another','else','just','really','quite','still','more','most','less','much','many','very','also','only','than','then','from','into','over','under','through','while','after','before','because','without','with','about','even','ever','never','always','almost','already','finally','actually','genuinely','something','anything','everything','nothing','someone','anyone','everyone','people','things','thing','think','thought','know','want','wanted','wish','like','good','better','best','made','make','making','take','taking','took','getting','started','starting','going','went','come','comes','sounds','feel','felt','look','looked','tell','told','asked','trying','tried','help','helps','helped','part','kind','last','first','years','year','days','day','time','back']);

export function surpriseCandidates(data: Data, currentQuery = '') {
  const blocked = data.current ? data.blocks[data.current] || [] : [];
  const visible = data.posts.filter(post => !blocked.includes(post.author));
  const candidates = [...new Set(visible.flatMap(post => terms(post.text)))];
  const descriptive = candidates.filter(term => term.length >= 4 && !discoveryStop.has(term) && /\p{L}/u.test(term));
  const choices = descriptive.length ? descriptive : candidates;
  const current = words(currentQuery).join(' ');
  const alternatives = choices.filter(term => term !== current);
  return alternatives.length ? alternatives : choices;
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
  if(start>0)parts.push({text:'… ',match:false});
  let cursor=start;
  const firstToken=tokens.findIndex(token=>token.start>=start);
  for(const token of tokens.slice(Math.max(0,firstToken),endWord)){
    if(!wanted.has(token.word))continue;
    if(token.start>cursor)parts.push({text:text.slice(cursor,token.start),match:false});
    parts.push({text:text.slice(token.start,token.end),match:true});cursor=token.end;
  }
  if(cursor<end)parts.push({text:text.slice(cursor,end),match:false});
  if(end<text.length)parts.push({text:text.slice(0,end).trimEnd().endsWith('.')?'..':'...',match:false});
  return parts;
}
