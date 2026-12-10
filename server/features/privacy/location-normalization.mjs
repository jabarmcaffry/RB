const states='AL:Alabama|AK:Alaska|AZ:Arizona|AR:Arkansas|CA:California|CO:Colorado|CT:Connecticut|DE:Delaware|DC:District of Columbia|FL:Florida|GA:Georgia|HI:Hawaii|ID:Idaho|IL:Illinois|IN:Indiana|IA:Iowa|KS:Kansas|KY:Kentucky|LA:Louisiana|ME:Maine|MD:Maryland|MA:Massachusetts|MI:Michigan|MN:Minnesota|MS:Mississippi|MO:Missouri|MT:Montana|NE:Nebraska|NV:Nevada|NH:New Hampshire|NJ:New Jersey|NM:New Mexico|NY:New York|NC:North Carolina|ND:North Dakota|OH:Ohio|OK:Oklahoma|OR:Oregon|PA:Pennsylvania|RI:Rhode Island|SC:South Carolina|SD:South Dakota|TN:Tennessee|TX:Texas|UT:Utah|VT:Vermont|VA:Virginia|WA:Washington|WV:West Virginia|WI:Wisconsin|WY:Wyoming|PR:Puerto Rico|VI:U.S. Virgin Islands|GU:Guam';
const provinces='AB:Alberta|BC:British Columbia|MB:Manitoba|NB:New Brunswick|NL:Newfoundland and Labrador|NS:Nova Scotia|NT:Northwest Territories|NU:Nunavut|ON:Ontario|PE:Prince Edward Island|QC:Quebec|SK:Saskatchewan|YT:Yukon';
const key=value=>value?.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const names=new Map([...states.split('|').map(row=>['US',row]),...provinces.split('|').map(row=>['CA',row])].map(([country,row])=>{const [code,name]=row.split(':');return [country+':'+key(name),code];}));
export function normalizeLocation(location){
  if(!location)return location;
  const country=location.country?.iso_code,subdivision=location.subdivisions?.[0];
  const code=subdivision?.iso_code||names.get(country+':'+key(subdivision?.names?.en));
  return code?{...location,subdivisions:[{...subdivision,iso_code:code}]}:location;
}
