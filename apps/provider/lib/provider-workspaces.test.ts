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

test("Account shows each enabled service once and keeps separate station roles", async () => {
  const { businessSections } = await import("./business-sections");
  const profile = {identity:{id:"me",name:"Owner",email:null,emailVerified:true,phoneVerified:false,hasPhoto:false},sections:[
    { type:"merchant" as const, accounts:[{...accounts[2], fields:[]}] }
  ]};
  const directory = {
    enabled:{merchant:true,gas:true,rider:true,studio:true,pharmacy:false,car:false,work:false,food:false,learn:false},
    accounts:[
      ...accounts,
      {type:"gas",id:"o",membership:"manager",name:"Central",status:"active"},
      {type:"gas",id:"a",membership:"attendant",name:"Central",status:"off_duty"},
      {type:"studio",id:"s",membership:"owner",name:"Stories",status:"active"},
      {type:"pharmacy",id:"p",membership:"owner",name:"Dispensary",status:"approved"},
      {type:"rider",id:"me",membership:"rider",name:"Rider",status:"verified"},
    ],
    providerEnabled:true, discovery:{}
  } as import("@peebee/shared/provider-workspaces").ProviderDirectory;
  const result = businessSections(profile,directory);
  assert.deepEqual(result.map(section=>section.type),["merchant","rider","gas","studio"]);
  assert.deepEqual(result[2].accounts.map(a=>a.membership),["manager","attendant"]);
  assert.equal(result[2].accounts[1].fields[0].value,"Off duty");
  assert.equal(businessSections({...profile,sections:result},directory).length,4);
  assert.equal(profile.sections.length,1);
});
