self.addEventListener('push',event=>{
  let payload={title:'Rebur',body:'You have a new update.',url:'/'};
  try{payload={...payload,...event.data.json()};}catch{}
  event.waitUntil(self.registration.showNotification(payload.title,{body:payload.body,icon:'/logo.svg',badge:'/favicon.svg',data:{url:payload.url||'/'}}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL(event.notification.data?.url||'/',self.location.origin).href;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(windows=>{
    const same=windows.find(client=>new URL(client.url).origin===self.location.origin);
    return same?same.navigate(target).then(()=>same.focus()):self.clients.openWindow(target);
  }));
});
