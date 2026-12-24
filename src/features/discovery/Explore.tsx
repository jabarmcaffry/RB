import {useState} from 'react';
import {Search,TrendingUp} from 'lucide-react';
import type {Data} from '../../domain/model';
import {topStories,trendingTerms} from './explore';
import './explore.css';

type Tab='for-you'|'trending'|'news';
type Props={data:Data;loading:boolean;age:(created:number)=>string;onOpen:(postId:string)=>void;onSearch:(term:string)=>void};

export function Explore({data,loading,age,onOpen,onSearch}:Props){
  const [tab,setTab]=useState<Tab>('for-you');
  const stories=topStories(data,Date.now(),tab==='news'?10:3),allTrends=trendingTerms(data,Date.now(),20),trends=allTrends.slice(0,tab==='trending'?20:5);
  const names=new Map(data.people.map(person=>[person.id,person.name]));
  const quiet=(text:string)=><p className="explore-empty">{loading?'Loading…':text}</p>;
  return <div className="explore">
    <div className="explore-tabs" role="tablist" aria-label="Explore">{([['for-you','For you'],['trending','Trending'],['news','News']] as const).map(([id,label])=><button key={id} type="button" role="tab" aria-selected={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</div>
    <div role="tabpanel">
      {tab!=='trending'&&<section className="explore-section" aria-labelledby="explore-news">
        <h2 id="explore-news">Today’s news</h2><p className="explore-source">What people are posting on Rebur</p>
        {stories.length?stories.map(story=><button type="button" className="explore-row" key={story.post.id} onClick={()=>onOpen(story.post.id)}>
          <strong>{story.title}</strong>
          <small>{[names.get(story.post.author),age(story.post.created),story.replies?`${story.replies} ${story.replies===1?'reply':'replies'}`:'',story.likes?`${story.likes} ${story.likes===1?'like':'likes'}`:''].filter(Boolean).join(' · ')}</small>
        </button>):quiet('No stories yet today.')}
        {tab==='for-you'&&data.posts.length>stories.length&&<button type="button" className="explore-more" onClick={()=>setTab('news')}>Show more</button>}
      </section>}
      {tab!=='news'&&<section className="explore-section" aria-labelledby="explore-trending">
        <h2 id="explore-trending">Trending</h2>
        {trends.length?<ol>{trends.map((trend,index)=><li key={trend.term}><button type="button" className="explore-row explore-trend" onClick={()=>onSearch(trend.term)}>
          <span><small>{index+1} · {trend.authors} people this week</small><strong>{trend.term}</strong><small>{trend.posts} {trend.posts===1?'post':'posts'}</small></span>
          {index<3?<TrendingUp size={18} aria-hidden="true"/>:<Search size={16} aria-hidden="true"/>}
        </button></li>)}</ol>:quiet('Topics appear here once a few people are talking about them.')}
        {tab==='for-you'&&allTrends.length>trends.length&&<button type="button" className="explore-more" onClick={()=>setTab('trending')}>Show more</button>}
      </section>}
    </div>
  </div>;
}
