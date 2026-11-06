// A post's text and media records are one review item, with one decision.
export function groupReviewCases(rows){
  const groups=new Map();
  for(const row of rows){
    const key=row.post_id?`post:${row.post_id}`:`case:${row.id}`;
    const group=groups.get(key)||[];
    group.push(row);groups.set(key,group);
  }
  const priorities=['urgent','high','normal','low'];
  return [...groups.values()].map(linked=>{
    const primary=linked.find(row=>row.target_kind==='post')||linked[0];
    const status=linked.some(row=>row.status==='escalated')?'escalated':linked.some(row=>row.status==='reviewing')?'reviewing':primary.status;
    return {...primary,linked_cases:linked,status,priority:priorities.find(priority=>linked.some(row=>row.priority===priority))||primary.priority};
  });
}
