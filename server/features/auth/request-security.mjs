export function requireAuthOrigin(request,trustedOrigin){
  if(['GET','HEAD','OPTIONS'].includes(request.method))return;
  const source=request.headers.get('origin');
  const site=request.headers.get('sec-fetch-site');
  if((source!==null&&source!==trustedOrigin)||(site!==null&&site!=='same-origin'&&site!=='none')){
    throw Object.assign(new Error('This request must come from Rebur.'),{status:403,code:'invalid_origin'});
  }
}
