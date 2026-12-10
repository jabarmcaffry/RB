import type {IncomingMessage, ServerResponse} from 'node:http';
export function localTestingEnabled(environment?:{REBUR_DEPLOY_ENV?:string}, development?:boolean):boolean;
export function rejectLocalTesting(request:IncomingMessage, response:ServerResponse, enabled:boolean):boolean;
