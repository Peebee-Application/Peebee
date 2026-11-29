import test from 'node:test';
import assert from 'node:assert/strict';
import {createApiClient} from '@peebee/shared';
test('public ticket capabilities do not attach account credentials or end an unrelated account session',async()=>{
 let invalidations=0;const requests:RequestInit[]=[];
 const api=createApiClient({baseUrl:'https://api.example.test',getToken:()=> 'private-account-token',onUnauthorized:()=>{invalidations++},fetchImpl:async(_url,init)=>{requests.push(init!);return Response.json({error:'unauthorized'},{status:401})}});
 await assert.rejects(api.getTaxipressTicketByCode('v1.test.capability'));
 assert.equal(new Headers(requests[0].headers).get('authorization'),null);assert.equal(requests[0].credentials,'omit');assert.equal(invalidations,0);
 await assert.rejects(api.me());assert.equal(new Headers(requests[1].headers).get('authorization'),'Bearer private-account-token');assert.equal(invalidations,1);
});
