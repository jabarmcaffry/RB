const NO_AI='noai, noimageai';
const NO_USER_CONTENT=`noindex, nofollow, noimageindex, ${NO_AI}`;

const privateAppPath=(pathname)=>
  /^\/(?:search|for-you|following|saved|notifications|settings|analytics|local)(?:\/|$)/u.test(pathname)||
  pathname.startsWith('/api/')||pathname.startsWith('/admin');
const nonIndexablePublicPath=(pathname)=>/^\/(?:terms|privacy|guidelines)(?:\/|$)/u.test(pathname);

export function crawlerDirective(pathname){
  return privateAppPath(pathname)||nonIndexablePublicPath(pathname)?NO_USER_CONTENT:NO_AI;
}

export {NO_AI,NO_USER_CONTENT,nonIndexablePublicPath,privateAppPath};
