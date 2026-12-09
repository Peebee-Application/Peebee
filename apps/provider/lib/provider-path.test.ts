import test from 'node:test';
import assert from 'node:assert/strict';

function store(): Storage {
  const values: Record<string,string> = {};
  return new Proxy(values, {get(target,key) {
    if (key === 'getItem') return (name: string) => target[name] ?? null;
    if (key === 'setItem') return (name: string,value: string) => {target[name]=value;};
    if (key === 'removeItem') return (name: string) => {delete target[name];};
    return target[String(key)];
  }}) as unknown as Storage;
}

test('real fuel credentials stay per tab; practice restores separately; changing identity clears stale workspaces', async () => {
  const previousEnv=process.env.NEXT_PUBLIC_PROVIDER_SERVICE;
  const previousWindow=globalThis.window;
  const previousLocal=globalThis.localStorage;
  const previousSession=globalThis.sessionStorage;
  const local=store(), session=store();
  Object.assign(globalThis,{localStorage:local,sessionStorage:session,window:{localStorage:local,sessionStorage:session}});
  process.env.NEXT_PUBLIC_PROVIDER_SERVICE='gas';
  try {
    const paths=await import('@peebee/shared/provider-path');
    local.setItem('peebee_provider_user_id','old-person');
    local.setItem('peebee_merchant_token','old-token');
    local.setItem('peebee-theme','dark');
    session.setItem(paths.PROVIDER_WORKSPACE_KEY,JSON.stringify({type:'gas',id:'old-station'}));
    session.setItem('peebee_gas_token','old-station-token');
    session.setItem('peebee_partner_mode','owner');
    paths.prepareProviderIdentity('new-person');
    assert.equal(local.getItem('peebee_merchant_token'),null);
    assert.equal(session.getItem('peebee_gas_token'),null);
    assert.equal(session.getItem('peebee_partner_mode'),null);
    assert.equal(paths.providerCarStorage(),session);
    assert.equal(session.getItem(paths.PROVIDER_WORKSPACE_KEY),null);
    assert.equal(local.getItem('peebee-theme'),'dark');
    assert.equal(paths.providerFuelStorage(),session);
    local.setItem('peebee_practice_server',JSON.stringify({role:'gas'}));
    assert.equal(paths.providerFuelStorage(),local);
    local.removeItem('peebee_practice_server');
    assert.equal(paths.providerFuelStorage(),session);
    assert.equal(paths.providerPath('/manager'),'/gas/manager');
    assert.equal(paths.providerPath('/gas/manager'),'/gas/manager');
    assert.equal(paths.providerPath('https://example.test/help'),'https://example.test/help');
    session.setItem(paths.PROVIDER_WORKSPACE_KEY,JSON.stringify({type:'merchant',id:'other-service'}));
    assert.deepEqual(paths.providerWorkspaceHeaders(),{'X-Provider-Service':'gas'});
    session.setItem(paths.PROVIDER_WORKSPACE_KEY,JSON.stringify({type:'gas',id:'my-station'}));
    assert.equal(paths.providerWorkspaceHeaders()['X-Provider-Account'],'my-station');
  } finally {
    Object.assign(globalThis,{window:previousWindow,localStorage:previousLocal,sessionStorage:previousSession});
    if(previousEnv === undefined) delete process.env.NEXT_PUBLIC_PROVIDER_SERVICE;
    else process.env.NEXT_PUBLIC_PROVIDER_SERVICE=previousEnv;
  }
});
