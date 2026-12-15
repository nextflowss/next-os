// Deliberately no fetch/cache handler: never cache private app pages or data.
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("push",event=>{
 event.waitUntil(self.registration.showNotification("Next OS",{
  body:"Você tem uma nova atualização. Abra o aplicativo para consultar.",
  tag:"nextos-staff-update",icon:"/next-os-n-v4-192.png",data:{path:"/os/"}
 }));
});
self.addEventListener("notificationclick",event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
  for(const client of windows){
   const url=new URL(client.url);
   if(url.origin===self.location.origin&&(url.pathname==="/os"||url.pathname.startsWith("/os/"))&&typeof client.focus==="function")return client.focus();
  }
  return self.clients.openWindow("/os/");
 })());
});
