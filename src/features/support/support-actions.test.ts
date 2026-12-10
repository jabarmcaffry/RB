import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyData,type Data} from '../../domain/model';
import {createOptimisticStore} from '../../shared/state/optimistic-actions';
import {supportActionsFor} from './support-actions';
import type {SupportTicket} from '../../domain/support';

test('support actions survive navigation, preserve other owners, and roll back only the failed message',async()=>{
  const ticket:SupportTicket={id:'ticket',localOwner:'a',subject:'Help',category:'help',status:'open',createdAt:'2026-11-06T12:00:00Z',updatedAt:'2026-11-06T12:00:00Z',messages:[]};
  const store=createOptimisticStore<Data>({...emptyData(),current:'a',supportTickets:[ticket,{...ticket,id:'other',localOwner:'b'}]},state=>state.current),support=supportActionsFor(store,'a');
  let reject!:(error:Error)=>void;const response=new Promise<void>((_,b)=>{reject=b;});
  const task=support.run({key:'ticket',apply:items=>items.map(item=>({...item,messages:[...item.messages,{id:'message',sender:'user',body:'Please help.',createdAt:ticket.createdAt}]})),send:()=>response});
  assert.equal(store.getSnapshot().supportTickets![1].messages.length,1);
  store.update(current=>({...current,preferences:{a:'for-you'}}));
  const reopened=supportActionsFor(store,'a');assert.equal(reopened.getRevision(),support.getRevision());
  reject(Error('Offline'));await task;
  assert.deepEqual(store.getSnapshot().supportTickets!.map(item=>item.messages.length),[0,0]);assert.equal(store.getSnapshot().preferences?.a,'for-you');
});
