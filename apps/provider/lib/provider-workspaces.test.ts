import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveProviderAccount, type ProviderAccount} from '@peebee/shared/provider-workspaces';
const accounts: ProviderAccount[] = [
  {type:'car',id:'person',membership:'owner',name:'Owner',status:'approved'},
  {type:'car',id:'person',membership:'driver',name:'Driver',status:'pending'},
  {type:'merchant',id:'shop-a',membership:'owner',name:'A',status:'active'},
  {type:'merchant',id:'shop-b',membership:'manager',name:'B',status:'active'},
];
test('reload preserves a driver membership even when the same identity is also an owner',()=>{
  assert.equal(resolveProviderAccount(accounts,'car',{type:'car',id:'person',membership:'driver'},null,null)?.membership,'driver');
});
test('an explicit workspace selection overrides saved membership',()=>{
  assert.equal(resolveProviderAccount(accounts,'car',{type:'car',id:'person',membership:'driver'},'person','owner')?.membership,'owner');
});
test('multiple businesses retain the selected membership and revoked accounts never fall through to another business',()=>{
  const saved={type:'merchant' as const,id:'shop-b',membership:'manager'};
  assert.equal(resolveProviderAccount(accounts,'merchant',saved,null,null)?.id,'shop-b');
  assert.equal(resolveProviderAccount(accounts.filter(account=>account.id!=='shop-b'),'merchant',saved,null,null),undefined);
  assert.equal(resolveProviderAccount(accounts,'merchant',null,'foreign-shop',null),undefined);
});
test('another service does not inherit the previous service account',()=>{
  assert.equal(resolveProviderAccount(accounts,'merchant',{type:'car',id:'person',membership:'driver'},null,null)?.id,'shop-a');
});
