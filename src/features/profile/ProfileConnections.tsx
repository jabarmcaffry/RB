import {useEffect,useState} from 'react';
import {Check,ChevronRight,Plus} from 'lucide-react';
import {Avatar} from '../../shared/ui/Avatar';
import {VerifiedBadge} from '../../shared/ui/VerifiedBadge';
import {appFetch,isLocalMode} from '../../shared/runtime/app-mode';
import type {Data,Person} from '../../domain/model';
import {getSettings} from '../../domain/settings';

export type ConnectionList='followers'|'following';

export function ProfileConnections({data,profile,list,onOpen,onFollow}:{data:Data;profile:Person;list:ConnectionList;onOpen:(username:string)=>void;onFollow:(id:string)=>void}){
  const local=isLocalMode();
  const [people,setPeople]=useState<Person[]>([]);
  const [offset,setOffset]=useState<number|null>(0);
  const [loading,setLoading]=useState(!local),[error,setError]=useState('');
  const [page,setPage]=useState(0),[retry,setRetry]=useState(0);

  useEffect(()=>{
    if(local)return;
    const controller=new AbortController();
    setLoading(true);
    setError('');
    const path=`/api/profiles/${encodeURIComponent(profile.username)}/${list}?offset=${page}`;
    void appFetch(path,{signal:controller.signal}).then(async response=>{
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Could not load this list.');
      if(controller.signal.aborted)return;
      setPeople(current=>page?[...new Map([...current,...result.people].map(person=>[person.id,person])).values()]:result.people);
      setOffset(result.nextOffset);
    }).catch(reason=>{
      if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:'Could not load this list.');
    }).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[local,profile.username,list,page,retry]);

  const viewer=data.current;
  const blocked=(id:string)=>!!viewer&&((data.blocks[viewer]||[]).includes(id)||(data.blocks[id]||[]).includes(viewer));
  const canView=!blocked(profile.id)&&(!getSettings(data,profile.id).privateAccount||viewer===profile.id||!!viewer&&(data.follows[viewer]||[]).includes(profile.id));
  if(local&&!canView)return <p className="dialog-description">This list is available to approved followers.</p>;
  const visible=local?data.people.filter(person=>!blocked(person.id)&&(list==='followers'
    ?(data.follows[person.id]||[]).includes(profile.id)
    :(data.follows[profile.id]||[]).includes(person.id)
  )).sort((a,b)=>a.username.localeCompare(b.username)):people;

  return <div className="profile-connections">
    <p className="dialog-description">@{profile.username}</p>
    {visible.map(person=>{
      const following=!!viewer&&(data.follows[viewer]||[]).includes(person.id);
      return <div className="person-result connection-result" key={person.id}>
        <button type="button" className="connection-person" onClick={()=>onOpen(person.username)}>
          <Avatar person={person}/><span className="person-summary"><strong>{person.name}<VerifiedBadge verified={person.verified}/></strong><small>@{person.username}</small></span><ChevronRight size={17}/>
        </button>
        {person.id!==viewer&&<button type="button" className={`button secondary small-button connection-follow ${following?'is-following':''}`} aria-pressed={following} onClick={()=>onFollow(person.id)}>
          {following?<Check size={14}/>:<Plus size={14}/>}<span>{following?'Following':'Follow'}</span>
        </button>}
      </div>;
    })}
    {!loading&&!error&&!visible.length&&<p className="dialog-description">{list==='followers'?'No followers yet.':'Not following anyone yet.'}</p>}
    {loading&&<p role="status" className="dialog-description">Loading people…</p>}
    {error&&<div className="profile-connections-status"><p role="alert" className="form-error">{error}</p><button className="button secondary small-button" onClick={()=>setRetry(value=>value+1)}>Try again</button></div>}
    {!local&&!loading&&!error&&offset!==null&&offset>0&&<button className="button secondary small-button" onClick={()=>setPage(offset)}>Load more</button>}
  </div>;
}
