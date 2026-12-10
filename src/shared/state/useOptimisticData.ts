import {useEffect,useRef,useSyncExternalStore} from 'react';
import type {Data} from '../../domain/model';
import {createOptimisticStore} from './optimistic-actions';

export function useOptimisticState<S>(initial:S,scope:(state:S)=>unknown){
  const ref=useRef<ReturnType<typeof createOptimisticStore<S>>|null>(null);
  if(!ref.current)ref.current=createOptimisticStore(initial,scope);
  const store=ref.current;
  const data=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
  useEffect(()=>()=>store.cancel(),[store]);
  return [data,store.update,store] as const;
}

export function useOptimisticData(initial:Data){return useOptimisticState(initial,state=>state.current);}
