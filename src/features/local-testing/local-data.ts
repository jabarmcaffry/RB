import {loadData, seed, type Data} from '../../domain/model';

export const LOCAL_DATA_KEY = 'rebur.sandbox.v1';

export function freshLocalData(): Data {
  const data = structuredClone(seed);
  const tester = {id:'local-tester', name:'Local Tester', username:'tester', bio:'Testing on this device.', color:'sage'};
  data.people = [tester, ...data.people.map(person=>({...person, sample:false}))];
  data.current = tester.id;
  data.preferences = {[tester.id]:'for-you'};
  return data;
}

export function loadLocalData(): {data:Data; warning?:string} {
  if (!localStorage.getItem(LOCAL_DATA_KEY)) return {data:freshLocalData()};
  return loadData(LOCAL_DATA_KEY);
}
