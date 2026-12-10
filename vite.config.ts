import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';
import {localTestingEnabled,rejectLocalTesting} from './server/features/local-testing/local-testing.mjs';
import {createDevelopmentAuthMiddleware} from './server/features/auth/dev-auth.mjs';

const allowedHosts = ['rb-bjvc.onrender.com'];

export default defineConfig(({command,isPreview}) => {
  const localTesting=localTestingEnabled(process.env,command==='serve'&&!isPreview);
  return {
    define: {'__REBUR_LOCAL_TESTING_ENABLED__':JSON.stringify(localTesting)},
    plugins: [reactRouter(),{
      name:'local-testing-boundary',
      configureServer(server){
        server.middlewares.use((request,response,next)=>{if(!rejectLocalTesting(request,response,localTesting))next();});
        server.middlewares.use(createDevelopmentAuthMiddleware());
      },
      configurePreviewServer(server){server.middlewares.use((request,response,next)=>{if(!rejectLocalTesting(request,response,localTesting))next();});},
    }],
    server: { allowedHosts },
    preview: { allowedHosts },
  };
});
