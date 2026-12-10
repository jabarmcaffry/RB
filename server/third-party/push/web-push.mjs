import webpush from 'web-push';
export const generateVapidKeys=()=>webpush.generateVAPIDKeys();
export function configureWebPush({subject,publicKey,privateKey}){webpush.setVapidDetails(subject,publicKey,privateKey);return webpush;}
