import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveProviderAccount, type ProviderAccount} from '@peebee/shared/provider-workspaces';
import { chooseWorkspace, readWorkspaceChoice, writeWorkspaceChoice } from './workspace-picker';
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

test('a named row restores its exact workspace and membership from the picker URL', () => {
  const distinct = [...accounts, { ...accounts[3]!, membership: 'staff' }];
  const query = new URLSearchParams({ service: 'merchant' });
  writeWorkspaceChoice(query, { id: 'shop-b', membership: 'staff' });

  const restored = readWorkspaceChoice(new URLSearchParams(query.toString()));
  assert.deepEqual(restored, { id: 'shop-b', membership: 'staff' });
  assert.equal(chooseWorkspace(distinct, 'merchant', restored), distinct[4]);
  assert.equal(chooseWorkspace(distinct.slice(0, 4), 'merchant', restored), undefined);

  writeWorkspaceChoice(query);
  assert.equal(query.toString(), 'service=merchant');
  assert.equal(chooseWorkspace(distinct, 'merchant', readWorkspaceChoice(query)), distinct[2]);
});
