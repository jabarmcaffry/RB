export const relative=(n:number)=>{const h=Math.max(0,Math.floor((Date.now()-n)/3600000));return h<1?'Just now':h<24?`${h}h ago`:`${Math.floor(h/24)}d ago`;};
