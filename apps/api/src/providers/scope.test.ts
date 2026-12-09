import test from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { providerReturnUrl, providerWorkspaceScope } from './scope.js';

test('payment returns stay in the selected provider zone and legacy callers retain their destination', async () => {
  const app = new Hono();
  app.use('*', providerWorkspaceScope);
  app.get('/', c => c.json({url:providerReturnUrl('/wallet?topup_return=123','https://customer.peebee.online/wallet')}));
  assert.equal((await (await app.request('/')).json()).url,'https://customer.peebee.online/wallet');
  for (const [service,path] of [['merchant','wallet'],['work','earnings'],['learn','account']]) {
    const response = await app.request('/',{headers:{'X-Provider-Service':service,'X-Provider-Account':'mine'}});
    assert.match((await response.json()).url,new RegExp('/'+service+'/'+path+'\\?topup_return=123$'));
  }
  assert.equal((await app.request('/',{headers:{'X-Provider-Service':'https://evil.test','X-Provider-Account':'mine'}})).status,400);
});
