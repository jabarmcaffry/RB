import { AutoTextarea } from '../feed/PostContent';
import { postCharacterLimit } from '../../shared/runtime/app-mode';
import { PostComposerAuthor, ComposerMediaRow, PostAudienceSelect, ComposerMediaControls } from './ComposerControls';
import { type PostAudience } from '../../domain/settings';
import { PostMedia } from '../media/media';
import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { attachmentsOf, blocksSummary, type PostBlock, type Person, type Post } from '../../domain/model';

export type PostEdit={audience?:PostAudience;blocks?:PostBlock[]};
export function postContentSignature(blocks:PostBlock[]){
  return JSON.stringify(blocks.flatMap(block=>block.type==='media'?[['media',block.attachment.id]]:block.text.trim()?[['text',block.text.trim()]]:[]));
}
export function initialPostBlocks(post:Post):PostBlock[]{
  const stored:PostBlock[]=post.blocks?.length?post.blocks:attachmentsOf(post).map(attachment=>({type:'media' as const,attachment}));
  return stored.some(block=>block.type==='text')?stored:[{type:'text',text:post.text},...stored];
}
export function EditPostForm({post,author,dataSaver,onSave}:{post:Post;author?:Person;dataSaver:boolean;onSave:(edit:PostEdit)=>void}){
  const limit=postCharacterLimit();
  const [initialBlocks]=useState(()=>initialPostBlocks(post).map((block,index)=>({...block,key:index})));
  const [blocks,setBlocks]=useState(initialBlocks);
  const originalAudience=post.audience||'everyone';
  const [audience,setAudience]=useState(originalAudience);
  const {text,attachments}=blocksSummary(blocks);
  const textLength=Math.max(text.length,blocks.reduce((total,block)=>total+(block.type==='text'?block.text.length:0),0));
  const contentChanged=postContentSignature(initialBlocks)!==postContentSignature(blocks);
  const audienceChanged=audience!==originalAudience;
  const valid=(audienceChanged||contentChanged)&&textLength<=limit&&
    (text||attachments.length||post.quotedPost||post.quotedReply);
  const move=(index:number,direction:-1|1)=>setBlocks(current=>{
    const next=[...current],target=index+direction;
    [next[index],next[target]]=[next[target],next[index]];
    return next;
  });

  return <form className="composer notes-composer create-post-composer edit-post-composer" onSubmit={event=>{
    event.preventDefault();
    if(valid)onSave({
      ...(audienceChanged?{audience}:{}),
      ...(contentChanged?{blocks:blocks.flatMap((block):PostBlock[]=>block.type==='media'
        ?[{type:'media',attachment:block.attachment}]
        :block.text.trim()?[{type:'text',text:block.text.trim()}]:[])}:{}),
    });
  }}>
    <div className="edit-post-heading"><div><span className="edit-post-kicker">EDITING</span><h2>Edit post</h2></div><p>Update the text, attachments, or audience for this post.</p></div>
    <PostComposerAuthor person={author} audience={<PostAudienceSelect value={audience} onChange={setAudience}/>}/>
    <div className="composer-blocks">{blocks.map((block,index)=>{
      if(block.type==='media')return <ComposerMediaRow key={block.key} name={block.attachment.name}
        media={<PostMedia attachment={block.attachment} dataSaver={dataSaver} preview/>}>
        <ComposerMediaControls name={block.attachment.name} canMoveUp={index>0} canMoveDown={index<blocks.length-1}
          onMove={direction=>move(index,direction)} onRemove={()=>setBlocks(current=>current.filter(item=>item.key!==block.key))}/>
      </ComposerMediaRow>;
      return <div className="composer-text-block" key={block.key}>
        <AutoTextarea value={block.text} label={blocks.length===1?'Post text':`Post text ${index+1}`} placeholder="Write a post…"
          autoFocus={index===0} rows={blocks.length===1?6:1} maxLength={Math.max(block.text.length,limit-(textLength-block.text.length))}
          onChange={text=>setBlocks(current=>current.map(item=>item.key===block.key?{...block,text}:item))}/>
      </div>;
    })}</div>
    <div className="composer-toolbar edit-post-toolbar">
      <div className="composer-bottom">
        <small aria-live="polite">{textLength.toLocaleString()} / {limit.toLocaleString()} characters</small>
        <button className="button primary" disabled={!valid}>Save changes<ArrowRight size={15}/></button>
      </div>
    </div>
  </form>;
}
