import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';

test('the public canonical not-found route returns HTTP 404',async()=>{
  const vite=await createServer({server:{middlewareMode:true},appType:'custom'});
  try{
    type Loader=(args:{request:Request;params:Record<string,string|undefined>;context:unknown})=>Promise<Response>;
    const app=await vite.ssrLoadModule('/src/app/App.tsx') as {loader:Loader};
    const response=await app.loader({
      request:new Request('https://www.rebur.net/404?from=%2Fmissing'),
      params:{},
      context:{},
    });
    assert.equal(response.status,404);
    assert.deepEqual(await response.json(),{});
  }finally{
    await vite.close();
  }
});
