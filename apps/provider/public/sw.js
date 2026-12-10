// Provider responses, credentials and documents must never enter an offline cache.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});

const services = new Set(['merchant','food','rider','car','work','learn','gas','pharmacy','studio']);
const hosts = {'merchant.peebee.online':'merchant','restaurant.peebee.online':'food','food.peebee.online':'food','rider.peebee.online':'rider','car.peebee.online':'car','partner.peebee.online':'car','work.peebee.online':'work','learn.peebee.online':'learn','gas.peebee.online':'gas','pharmacy.peebee.online':'pharmacy'};
function notificationPath(data) {
  try {
    const target = new URL(data.url || '/', self.location.origin);
    const service = hosts[target.hostname] || (services.has(data.providerService) ? data.providerService : null);
    if (service) return '/' + service + (target.pathname === '/' ? '' : target.pathname) + target.search;
    if (target.origin === self.location.origin && services.has(target.pathname.split('/')[1])) return target.pathname + target.search;
  } catch { /* Invalid or ambiguous destinations return to the provider selector. */ }
  return '/';
}
self.addEventListener('push', event => {
  let data = {}; try { data = event.data?.json() || {}; } catch { /* use generic notification */ }
  event.waitUntil(Promise.all([
    self.registration.showNotification(data.title || 'Peebee Provider', {body:data.body || 'You have a new update.',
      icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',tag:data.tag || 'peebee-provider',data:{url:notificationPath(data)}}),
    self.clients.matchAll({type:'window',includeUncontrolled:true}).then(clients=>{
      const target=clients.find(client=>client.visibilityState==='visible'&&client.focused);
      target?.postMessage({type:'peebee-notification',tag:data.tag});
    }),
  ]));
});
self.addEventListener('notificationclick', event=>{
  event.notification.close();
  const target=new URL(event.notification.data?.url || '/',self.location.origin);
  if(target.origin!==self.location.origin)return;
  event.waitUntil((async()=>{
    for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true})) {
      if('navigate' in client)await client.navigate(target.href);
      if('focus' in client)return client.focus();
    }
    return self.clients.openWindow(target.href);
  })());
});
