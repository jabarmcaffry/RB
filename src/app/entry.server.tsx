import {PassThrough} from 'node:stream';
import {createReadableStreamFromReadable} from '@react-router/node';
import {isbot} from 'isbot';
import {ServerRouter,type EntryContext, type RouterContextProvider} from 'react-router';
import {renderToPipeableStream,type RenderToPipeableStreamOptions} from 'react-dom/server';

export const streamTimeout=5_000;

export default function handleRequest(
  request:Request,
  responseStatusCode:number,
  responseHeaders:Headers,
  routerContext:EntryContext,
  _loadContext:RouterContextProvider,
) {
  if(request.method.toUpperCase()==='HEAD')return new Response(null,{status:responseStatusCode,headers:responseHeaders});

  return new Promise<Response>((resolve,reject)=>{
    let shellRendered=false;
    let timeout:ReturnType<typeof setTimeout>|undefined=setTimeout(()=>abort(),streamTimeout+1_000);
    const readyOption:keyof RenderToPipeableStreamOptions=
      (request.headers.get('user-agent')&&isbot(request.headers.get('user-agent')!))?'onAllReady':'onShellReady';
    const nonce=request.headers.get('x-rebur-csp-nonce')||undefined;
    const {pipe,abort}=renderToPipeableStream(
      <ServerRouter context={routerContext} url={request.url} nonce={nonce}/>,
      {
        nonce,
        [readyOption](){
          shellRendered=true;
          const body=new PassThrough({
            final(callback){
              clearTimeout(timeout);
              timeout=undefined;
              callback();
            },
          });
          pipe(body);
          responseHeaders.set('Content-Type','text/html');
          resolve(new Response(createReadableStreamFromReadable(body),{status:responseStatusCode,headers:responseHeaders}));
        },
        onShellError(error:unknown){reject(error);},
        onError(error:unknown){
          responseStatusCode=500;
          if(shellRendered)console.error(error);
        },
      },
    );
  });
}
