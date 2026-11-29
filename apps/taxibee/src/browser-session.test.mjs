import test from 'node:test';
import assert from 'node:assert/strict';
import {createBrowserSession} from './browser-session.mjs';
const memory=()=>{const values=new Map();return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}};
test('an old tab never silently adopts a new account and cannot clear its marker',()=>{
 const local=memory(),tab=memory();local.setItem('token','account-a');
 const a=createBrowserSession(local,tab,'token');
 const b=createBrowserSession(local,memory(),'token');b.set('account-b',true);
 assert.equal(a.getToken(),'account-a');assert.equal(a.current(),false);
 a.clear();assert.equal(local.getItem('token'),'account-b');assert.equal(b.current(),true);
});
test('migration and private session updates stay bound to this document',()=>{
 const local=memory(),tab=memory();tab.setItem('token','legacy-a');
 const a=createBrowserSession(local,tab,'token');a.set('marker-a');
 assert.equal(a.getToken(),'marker-a');assert.equal(tab.getItem('token'),'marker-a');assert.equal(local.getItem('token'),null);assert.equal(a.current(),true);
 a.clear();assert.equal(tab.getItem('token'),null);
});
