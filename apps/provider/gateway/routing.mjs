export const zones = [
  {service:'merchant',app:'merchant',port:3101,binding:'MERCHANT'},
  {service:'food',app:'restaurant',port:3102,binding:'FOOD'},
  {service:'work',app:'work',port:3103,binding:'WORK'},
  {service:'learn',app:'learn',port:3104,binding:'LEARN'},
  {service:'car',app:'partner',port:3105,binding:'CAR'},
  {service:'rider',app:'rider',port:3106,binding:'RIDER'},
  {service:'pharmacy',app:'pharmacy',port:3107,binding:'PHARMACY'},
  {service:'gas',app:'gas',port:3108,binding:'GAS'},
];

/** Only known zones are routable. No request header can choose an upstream host. */
export function routeProviderRequest(url, referer) {
  const current = new URL(url);
  const zone = zones.find(zone => current.pathname === '/' + zone.service || current.pathname.startsWith('/' + zone.service + '/'));
  if (zone && [`/${zone.service}/manifest.webmanifest`, `/${zone.service}/manifest.json`].includes(current.pathname)) return {binding:'ROOT',port:3013,pathname:'/manifest.webmanifest'};
  if (zone && current.pathname === `/${zone.service}/sw.js`) return {binding:'ROOT',port:3013,pathname:'/sw.js'};
  if (zone) return {binding:zone.binding, port:zone.port, pathname:current.pathname};
  // Old screens use root-relative public assets; resolve those against their own zone.
  // Scripts and RSC already carry Next's basePath. Never forward API or document paths here.
  if (referer && /^\/(brand|icons|products|stores|store-upgrade|images|vehicles|fonts|sounds)\//.test(current.pathname)
      && /\.(png|jpe?g|svg|webp|avif|gif|ico|woff2?|mp3|wav)$/i.test(current.pathname)) {
    try {
      const source = new URL(referer);
      const owner = source.origin === current.origin && zones.find(zone => source.pathname === '/' + zone.service || source.pathname.startsWith('/' + zone.service + '/'));
      if (owner) return {binding:owner.binding, port:owner.port, pathname:'/' + owner.service + current.pathname};
    } catch { /* An invalid Referer grants no additional routing. */ }
  }
  return {binding:'ROOT',port:3013,pathname:current.pathname};
}
