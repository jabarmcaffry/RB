import type {Data} from '../../domain/model';
import type {SupportTicket} from '../../domain/support';
import {createOptimisticStore,type Action,type Change} from '../../shared/state/optimistic-actions';

export type AppActionStore=ReturnType<typeof createOptimisticStore<Data>>;
// Support writes belong to the app's lifetime, so leaving Settings does not
// cancel a message. Account changes still cancel them with every other action.
export function supportActionsFor(store:AppActionStore,owner:string){
  const read=(data:Data)=>(data.supportTickets||[]).filter(ticket=>ticket.localOwner===owner);
  const replace=(data:Data,tickets:SupportTicket[]):Data=>({...data,supportTickets:[...(data.supportTickets||[]).filter(ticket=>ticket.localOwner!==owner),...tickets.map(ticket=>({...ticket,localOwner:owner}))]});
  const key=(value:string)=>`support:${owner}:${value}`;
  return {
    getRevision:store.getRevision,
    update(change:SupportTicket[]|Change<SupportTicket[]>){store.update(data=>replace(data,typeof change==='function'?change(read(data)):change));},
    run<T>(action:Action<SupportTicket[],T>){return store.run({...action,key:key(action.key),after:action.after?.map(key),apply:data=>replace(data,action.apply(read(data))),commit:action.commit?(data,result)=>replace(data,action.commit!(read(data),result)):undefined});},
  };
}
