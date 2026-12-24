import {useEffect,useRef,useState} from 'react';
import {ArrowUp,Check,Copy,Lightbulb,Newspaper,PenLine,RotateCcw,Sparkles,SquarePen,TrendingUp} from 'lucide-react';
import {askReb,type RebMessage} from './reb-service';
import './reb.css';

const SUGGESTIONS=[
  {icon:Newspaper,label:'Summarize today’s news',prompt:'Summarize today’s news on Rebur.'},
  {icon:TrendingUp,label:'Explain what’s trending',prompt:'What is trending right now, and why?'},
  {icon:PenLine,label:'Help me write a post',prompt:'Help me write a post about '},
  {icon:Lightbulb,label:'Give me ideas',prompt:'Give me some interesting things to post about.'},
];

export function RebPage({name}:{name?:string}){
  const [messages,setMessages]=useState<RebMessage[]>([]),[draft,setDraft]=useState(''),[thinking,setThinking]=useState(false),[copied,setCopied]=useState(0);
  const next=useRef(1),chat=useRef(0),end=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{if(messages.length)end.current?.scrollIntoView({block:'end'});},[messages,thinking]);
  useEffect(()=>{const box=input.current;if(!box)return;box.style.height='auto';box.style.height=`${Math.min(box.scrollHeight,160)}px`;},[draft]);
  async function reply(history:RebMessage[]){
    const current=chat.current;setMessages(history);setThinking(true);
    const text=await askReb(history).catch(()=>'Something went wrong. Tap Try again.');
    if(current!==chat.current)return;
    setMessages([...history,{id:next.current++,from:'reb',text}]);setThinking(false);
  }
  function send(value=draft){
    const text=value.trim();if(!text||thinking)return;
    setDraft('');void reply([...messages,{id:next.current++,from:'you',text}]);
  }
  function suggest(prompt:string){
    // An unfinished prompt is left in the box for the person to complete.
    if(prompt.endsWith(' ')){setDraft(prompt);input.current?.focus();}else send(prompt);
  }
  function reset(){chat.current++;setMessages([]);setDraft('');setThinking(false);input.current?.focus();}
  return <div className="reb-page">
    <h1 className="sr-only">Reb, Rebur’s AI</h1>
    {messages.length>0&&<div className="reb-toolbar"><button type="button" onClick={reset}><SquarePen size={15}/>New chat</button></div>}
    {!messages.length?<div className="reb-welcome">
      <span className="reb-mark"><Sparkles size={28} aria-hidden="true"/></span>
      <h2>{name?`Hi ${name}, I’m Reb`:'Hi, I’m Reb'}</h2>
      <p>Rebur’s AI. Ask about what’s happening, or get help with what you want to say.</p>
      <div className="reb-suggestions">{SUGGESTIONS.map(({icon:Icon,label,prompt})=><button type="button" key={label} onClick={()=>suggest(prompt)}><Icon size={18} aria-hidden="true"/>{label}</button>)}</div>
    </div>:<div className="reb-thread" aria-live="polite">
      {messages.map((message,index)=>message.from==='you'
        ?<p className="reb-you" key={message.id}>{message.text}</p>
        :<div className="reb-answer" key={message.id}>
          <span className="reb-mark small"><Sparkles size={15} aria-hidden="true"/></span>
          <div><strong>Reb</strong><p>{message.text}</p>
            <div className="reb-actions">
              <button type="button" aria-label={copied===message.id?'Copied':'Copy answer'} onClick={()=>void navigator.clipboard?.writeText(message.text).then(()=>setCopied(message.id),()=>{})}>{copied===message.id?<Check size={15}/>:<Copy size={15}/>}</button>
              {index===messages.length-1&&<button type="button" aria-label="Try again" onClick={()=>void reply(messages.slice(0,-1))}><RotateCcw size={15}/></button>}
            </div>
          </div>
        </div>)}
      {thinking&&<div className="reb-answer" role="status"><span className="reb-mark small"><Sparkles size={15} aria-hidden="true"/></span><span className="reb-thinking" aria-label="Reb is thinking"><i/><i/><i/></span></div>}
      <div ref={end} className="reb-end"/>
    </div>}
    <div className="reb-dock">
      <form className="reb-composer" onSubmit={event=>{event.preventDefault();send();}}>
        <textarea ref={input} rows={1} value={draft} maxLength={4000} placeholder="Ask Reb anything" aria-label="Message Reb" onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();send();}}}/>
        <button type="submit" aria-label="Send" disabled={!draft.trim()||thinking}><ArrowUp size={19}/></button>
      </form>
      <small>Preview: Reb isn’t connected to an AI yet, and nothing you type is sent.</small>
    </div>
  </div>;
}
