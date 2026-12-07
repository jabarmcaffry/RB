declare module '*.mjs' {
  export function handlePublicAccount(request:Request,url:URL,dependencies?:Record<string,unknown>):Promise<Response>;
  export function handlePublicAuth(request:Request,url:URL):Promise<Response>;
  export function handlePublicNotifications(request:Request,url:URL):Promise<Response>;
  export function listPublicPosts(request:Request,dependencies?:Record<string,unknown>):Promise<Response>;
  export function handlePublicSocial(request:Request,url:URL,dependencies?:Record<string,unknown>):Promise<Response>;
  export function handlePublicState(request:Request):Promise<Response>;
}
