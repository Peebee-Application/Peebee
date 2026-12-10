import test from 'node:test';
import assert from 'node:assert/strict';
import {zones,routeProviderRequest} from './routing.mjs';
test('every provider page, deep link and build asset stays in its zone',()=>{
  for(const zone of zones) for(const path of [`/${zone.service}`,`/${zone.service}/account?edit=1`,`/${zone.service}/_next/static/chunks/app.js`]) {
    assert.equal(routeProviderRequest('https://provider.peebee.online'+path).binding,zone.binding);
  }
  assert.equal(routeProviderRequest('https://provider.peebee.online/merchant-other').binding,'ROOT');
  for(const path of ['/login','/manifest.webmanifest','/sw.js','/_next/static/app.js','/help','/studio','/studio/live/helper','/studio/withdraw']) assert.equal(routeProviderRequest('https://provider.peebee.online'+path).binding,'ROOT');
});
test('public assets resolve inside the referring zone without proxying APIs or external origins',()=>{
  const local='https://provider.peebee.online';
  assert.deepEqual(routeProviderRequest(local+'/brand/logo.svg',local+'/food/menu'),{binding:'FOOD',port:3102,pathname:'/food/brand/logo.svg'});
  for(const referer of ['https://evil.test/food/menu','invalid']) assert.equal(routeProviderRequest(local+'/brand/logo.svg',referer).binding,'ROOT');
  for(const path of ['/v1/wallet','/account','/brand/script.js']) assert.equal(routeProviderRequest(local+path,local+'/gas/manager').binding,'ROOT');
});

test('all zones share one install identity and worker',()=>{
  for(const zone of zones) for(const [file,target] of [['manifest.webmanifest','manifest.webmanifest'],['manifest.json','manifest.webmanifest'],['sw.js','sw.js']]) {
    assert.deepEqual(routeProviderRequest('https://provider.peebee.online/'+zone.service+'/'+file),{binding:'ROOT',port:3013,pathname:'/'+target});
  }
});
