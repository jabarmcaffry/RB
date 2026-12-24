/** Stories and trends for the Search page, derived only from public posts already loaded. Nothing is invented. */
import type {Data,Post} from '../../domain/model';

const HOUR=3_600_000,DAY=24*HOUR;
const STOP=new Set('about above after again against also always another anyone anything around because been before being below best better between both cant could didnt does doesnt doing dont down during each enough even ever every everyone everything feel feels find first from getting give goes going good great had has have having here hers him himself his how however into isnt its itself just keep know last less like liked little look lot made make makes making many maybe mean might more most much must myself need never new next not nothing now off often once one only onto other others our ours out over own people person please post posts put rather really right said same say says see seem should since some someone something sometimes still such sure take than thank thanks that thats the their theirs them themselves then there these they thing things think this those though through time today together too took true try trying under until upon used using very want wants was way ways week well went were what whats when where whether which while who whole whom whose why will with without wont work would year years yes yet you your youre yours yourself able actually almost already amount answer ask asked asking away begin began believe big bigger biggest called change changed come comes coming day days easy end enjoy enjoying especially everyday friend friends fun happy hard help helped helpful helps home hour hours house idea important instead kind later learn learned learning left life long looking love loved making mind minute minutes month months move nice question questions reason share shared sharing simple small start started starting stop talk talking tell thought thoughts trust wish wonder wondering work worked working works'.split(' '));

export type Story={post:Post;title:string;replies:number;likes:number};
export type Trend={term:string;posts:number;authors:number};

const isPublic=(post:Post)=>(post.audience??'everyone')==='everyone'&&!post.searchOnly&&post.publicationState!=='held'&&!post.delivery;

export function storyTitle(text:string,limit=110){
  const line=text.replace(/https?:\/\/\S+/g,'').split('\n').map(part=>part.trim()).find(Boolean)||'';
  if(line.length<=limit)return line;
  const cut=line.slice(0,limit),space=cut.lastIndexOf(' ');
  return `${cut.slice(0,space>limit*.6?space:limit).trimEnd()}…`;
}

/** Most engaged posts of the last day; widens to three days when the last day is quiet. */
export function topStories(data:Data,now=Date.now(),limit=5):Story[]{
  const replies=new Map<string,number>();
  for(const reply of data.replies)replies.set(reply.post,(replies.get(reply.post)||0)+1);
  const stories=(window:number)=>data.posts.filter(post=>isPublic(post)&&now-post.created<=window&&storyTitle(post.text)).map(post=>{
    const story={post,title:storyTitle(post.text),replies:replies.get(post.id)||0,likes:post.serverLikeCount??data.likes[post.id]?.length??0};
    const score=(1+story.likes+2*story.replies+2*(post.serverRepostCount||0))/Math.pow(2+(now-post.created)/HOUR,.6);
    return {story,score};
  }).sort((a,b)=>b.score-a.score||b.story.post.created-a.story.post.created).slice(0,limit).map(item=>item.story);
  const today=stories(DAY);
  return today.length>=3?today:stories(3*DAY);
}

/** Hashtags and words that at least two different people used this week. */
export function trendingTerms(data:Data,now=Date.now(),limit=10):Trend[]{
  const found=new Map<string,{posts:Set<string>;authors:Set<string>}>();
  for(const post of data.posts){
    if(!isPublic(post)||now-post.created>7*DAY)continue;
    const text=post.text.replace(/https?:\/\/\S+|@[\p{L}\p{N}_]+/gu,' ').toLowerCase();
    for(const term of new Set(text.match(/#?[\p{L}\p{N}]+/gu)||[])){
      if(!term.startsWith('#')&&(term.length<4||/^\d+$/.test(term)||STOP.has(term)))continue;
      const entry=found.get(term)||{posts:new Set<string>(),authors:new Set<string>()};
      entry.posts.add(post.id);entry.authors.add(post.author);found.set(term,entry);
    }
  }
  return [...found].filter(([,entry])=>entry.authors.size>=2)
    .map(([term,entry])=>({term,posts:entry.posts.size,authors:entry.authors.size}))
    .sort((a,b)=>b.authors-a.authors||Number(b.term.startsWith('#'))-Number(a.term.startsWith('#'))||b.posts-a.posts||a.term.localeCompare(b.term))
    .slice(0,limit);
}
