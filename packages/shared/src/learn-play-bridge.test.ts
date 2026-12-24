import test from "node:test";
import assert from "node:assert/strict";
import {getLearnPlayBridge,openPlayPurchase,playQuote,playReceipts,validPlayConfig,type PlayConfig} from "./learn-play-bridge.js";
const config:PlayConfig={purchaseAvailable:true,recoveryAvailable:true,productId:"deep_learn_30d",accountBinding:"a".repeat(64),durationDays:30,packageName:"online.peebee.customer",autoRenews:false};
const price={formattedPrice:"UGX 5,000",priceMicros:"5000000000",currency:"UGX"};
test("native billing never invoked in Practice, web, iOS or old APK; server config is mandatory",async()=>{
 let invoked=0;
 const b={getPlatform:()=>"android",isNativePlatform:()=>true,isPluginAvailable:()=>true,nativePromise:async()=>{invoked++;return price;}};
 assert.equal(getLearnPlayBridge(b,true),null);
 assert.equal(getLearnPlayBridge({...b,getPlatform:()=>"ios"},false),null);
 assert.equal(getLearnPlayBridge({...b,isNativePlatform:()=>false},false),null);
 assert.equal(getLearnPlayBridge({...b,isPluginAvailable:()=>false},false),null);
 assert.equal(getLearnPlayBridge(b,false),b);
 assert.equal(validPlayConfig({...config,packageName:"different"}),false);
 await assert.rejects(()=>playQuote(b,{...config,purchaseAvailable:false}));
 await assert.rejects(()=>openPlayPurchase(b,config,{...config,accountBinding:"b".repeat(64)},price,true));
 await assert.rejects(()=>openPlayPurchase(b,config,config,price,false));
 assert.equal(invoked,0);
});
test("Play quote is localized; no duplicate purchase when pending or recoverable; explicit action only",async()=>{
 const calls:{method:string;input:object}[]=[];
 let receipts:unknown[]=[];
 const b={nativePromise:async(_plugin:string,method:string,input:object)=>{
  calls.push({method,input});return method==="quote"?price:method==="receipts"?{receipts}:{};
 }};
 assert.deepEqual(await playQuote(b,config),price);
 receipts=[{state:"pending",purchaseToken:"must-not-expose"}];
 assert.deepEqual(await playReceipts(b,config),[{state:"pending"}]);
 await assert.rejects(()=>openPlayPurchase(b,config,config,price,true));
 receipts=[{state:"purchased",purchaseToken:"synthetic-receipt"}];
 await assert.rejects(()=>openPlayPurchase(b,config,config,price,true));
 assert.equal(calls.filter(c=>c.method==="purchase").length,0);
 receipts=[];
 await openPlayPurchase(b,config,config,price,true);
 assert.deepEqual(calls.at(-1),{method:"purchase",input:{productId:"deep_learn_30d",accountBinding:config.accountBinding,...price,confirm:true}});
});
