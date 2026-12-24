import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {addAdmin,addUser,app,freshDatabase} from "../test-support/db.js";
import {configuredPlayProduct,parsePlayPurchase,playAccountBinding,type PlayProduct} from "./play-verifier.js";
import {setLearnPlayPublisherTestOverride,sweepPlayPassVerification} from "./play-pass.js";
import {invalidateSettingsCache} from "../lib/settings.js";
import {resetSchemaCache} from "../lib/schema.js";

const product:PlayProduct={productId:"deep_learn_30d",durationDays:30};
function rawProof(binding:string,state="PURCHASED",consumed=false,productId=product.productId){
 return {purchaseStateContext:{purchaseState:state},obfuscatedExternalAccountId:binding,orderId:"GPA.synthetic.order.1",purchaseCompletionTime:new Date().toISOString(),
 acknowledgementState:consumed?"ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED":"ACKNOWLEDGEMENT_STATE_PENDING",productLineItem:[{productId,productOfferDetails:{quantity:1,refundableQuantity:1,consumptionState:consumed?"CONSUMPTION_STATE_CONSUMED":"CONSUMPTION_STATE_YET_TO_BE_CONSUMED"}}]};
}
test("Play purchase validation uses the documented one-time receipt, matched account, exact SKU, quantity and actual payment state",async()=>{
 const binding=await playAccountBinding("learner-one","synthetic-secret-with-at-least-32-characters");
 assert.match(binding,/^[a-f0-9]{64}$/);assert.notEqual(binding,await playAccountBinding("learner-two","synthetic-secret-with-at-least-32-characters"));
 const valid=parsePlayPurchase(rawProof(binding),product,binding);
 assert.equal(valid.state,"purchased");if(valid.state==="purchased")assert.equal(Date.parse(valid.receipt.expiresAt)-Date.parse(valid.receipt.completedAt),30*86400000);
 assert.equal(parsePlayPurchase(rawProof(binding,"PENDING"),product,binding).state,"pending");
 assert.equal(parsePlayPurchase(rawProof(binding,"CANCELLED"),product,binding).state,"canceled");
 assert.equal(parsePlayPurchase(rawProof(binding,"PURCHASED",false,"different"),product,binding).state,"invalid");
 assert.equal(parsePlayPurchase(rawProof(binding),product,"forged").state,"invalid");
 assert.equal(parsePlayPurchase({...rawProof(binding),testPurchaseContext:{fopType:"TEST"}},product,binding).state,"invalid");
 const refunded=rawProof(binding);refunded.productLineItem[0].productOfferDetails.refundableQuantity=0;
 assert.equal(parsePlayPurchase(refunded,product,binding).state,"canceled");
 const multi=rawProof(binding);multi.productLineItem[0].productOfferDetails.quantity=2;
 assert.equal(parsePlayPurchase(multi,product,binding).state,"invalid");
});

test("synthetic Play verification is gated, reserves once, confirms consumption, preserves wallet, and revokes refunded Play access",async t=>{
 const db=await freshDatabase();invalidateSettingsCache();resetSchemaCache();
 const admin=await addAdmin(db,"play_admin"),buyer=await addUser(db,"play_buyer"),other=await addUser(db,"play_other");
 await db.execute("UPDATE users SET wallet_balance=40000 WHERE id='play_buyer'");
 const env:Record<string,string>={LEARN_DEEP_PLAY_READY:"true",LEARN_DEEP_PLAY_NATIVE_READY:"true",LEARN_PLAY_DEEP_PRODUCT_ID:product.productId,LEARN_PLAY_DEEP_DURATION_DAYS:"30",LEARN_PLAY_ACCOUNT_BINDING_SECRET:"synthetic-account-binding-secret-for-tests-only",CREDENTIALS_ENCRYPTION_KEY:"synthetic-encryption-key-only",LEARN_DEEP_WEB_CHECKOUT_READY:"true"};
 const old=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 t.after(()=>{setLearnPlayPublisherTestOverride(null);for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
 let verificationCalls=0,consumes=0,consumed=false,state="PURCHASED",loseConsumption=true;
 const binding=await playAccountBinding("play_buyer");
 const raw=rawProof(binding);
 const token="synthetic-play-token-123456789";
 setLearnPlayPublisherTestOverride({
  verify:async(value,cfg,expected)=>{verificationCalls++;if(value!==token)return {state:"invalid"};return parsePlayPurchase({...raw,purchaseStateContext:{purchaseState:state},acknowledgementState:consumed?"ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED":"ACKNOWLEDGEMENT_STATE_PENDING",productLineItem:[{productId:cfg.productId,productOfferDetails:{quantity:1,refundableQuantity:state==="CANCELLED"?0:1,consumptionState:consumed?"CONSUMPTION_STATE_CONSUMED":"CONSUMPTION_STATE_YET_TO_BE_CONSUMED"}}]},cfg,expected);},
  consume:async(value,cfg)=>{assert.equal(value,token);assert.equal(cfg.productId,product.productId);consumes++;if(loseConsumption){loseConsumption=false;return false;}consumed=true;return true;}
 });
 const req=(who:string,path:string,method="GET",body?:object)=>app.request("/v1/learn/"+path,{method,headers:{Authorization:`Bearer ${who}`,Origin:"https://learn.peebee.online","Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});
 const verify=(who=buyer)=>req(who,"deep-pass/play-verify","POST",{purchaseToken:token,confirm:true});
 assert.equal((await verify()).status,403);assert.equal(verificationCalls,0);
 // Explicitly apply the unnumbered DRAFT SQL only to this isolated test DB.
 await db.executeMultiple(readFileSync(new URL("../../../../docs/migration-drafts/learn-play-deep-pass-receipts.sql",import.meta.url),"utf8"));
 invalidateSettingsCache();resetSchemaCache();
 await admin.setOptions({learn_studio_deep_paid_enabled:true,learn_studio_deep_play_enabled:true,learn_studio_deep_web_checkout_enabled:true,learn_studio_deep_price_ugx:5000,learn_studio_deep_duration_days:30});
 const cfg=(await(await req(buyer,"deep-pass/play-config")).json() as any);
 assert.equal(cfg.purchaseAvailable,true);assert.equal(cfg.accountBinding,binding);assert.equal(cfg.productId,product.productId);
 state="PENDING";assert.equal((await verify()).status,202);assert.equal(consumes,0);
 state="PURCHASED";assert.equal((await verify(other)).status,409,"wrong account cannot reserve or consume receipt");
 const interrupted=await verify();assert.equal(interrupted.status,202,await interrupted.clone().text());
 assert.equal((await db.execute("SELECT status FROM learn_play_deep_pass_receipts")).rows[0].status,"pending_consumption");
 assert.equal((await(await req(buyer,"deep-pass")).json() as any).activePass,null);
 assert.equal((await req(buyer,"deep-pass/purchase","POST",{requestKey:"pending-web-overlap-request",expectedPriceUgx:5000,expectedDurationDays:30,confirm:true})).status,409);
 assert.equal(consumes,1);
 await db.execute("UPDATE learn_play_deep_pass_receipts SET consume_lock_until=datetime('now','-1 second')");
 const recovered=await Promise.all([verify(),verify()]);assert.ok(recovered.some(r=>r.status===200));
 const purchased=recovered.find(r=>r.status===200)!;
 const receipt=(await purchased.json() as any).receipt;assert.equal(receipt.source,"google_play");assert.equal(receipt.amountUgx,null);assert.equal(consumes,2,"one failed attempt and one confirmed consumption, not two concurrent successes");
 assert.equal((await verify()).status,200);assert.equal(consumes,2);
 assert.equal((await verify(other)).status,404);
 // Simulate server crash after Play consumed the receipt but before its acknowledgement
 // was persisted. An already-consumed product disappears from queryPurchasesAsync.
 await db.execute("UPDATE learn_play_deep_pass_receipts SET status='pending_consumption', consumed_at=NULL, verified_at=datetime('now','-2 minutes'), consume_lock_until=datetime('now','-1 second')");
 assert.equal((await(await req(buyer,"deep-pass")).json() as any).activePass,null);
 const crashRecovery=await sweepPlayPassVerification();
 assert.equal(crashRecovery.checked,1);
 assert.equal((await(await req(buyer,"deep-pass")).json() as any).activePass.source,"google_play");
 assert.equal(consumes,2,"reconciliation only verifies never consumes again");
 const rows=(await db.execute("SELECT * FROM learn_play_deep_pass_receipts")).rows;assert.equal(rows.length,1);assert.doesNotMatch(JSON.stringify(rows),/synthetic-play-token-123456789/);
 assert.equal((await db.execute("SELECT wallet_balance FROM users WHERE id='play_buyer'")).rows[0].wallet_balance,40000);
 const status=(await(await req(buyer,"deep-pass")).json() as any);assert.equal(status.generationEnabled,true);assert.equal(status.activePass.source,"google_play");
 assert.equal((await req(buyer,"deep-pass/purchase","POST",{requestKey:"web-overlap-request-1",expectedPriceUgx:5000,expectedDurationDays:30,confirm:true})).status,409);
 assert.equal((await db.execute("SELECT id FROM wallet_ledger WHERE user_id='play_buyer'")).rows.length,0);
 state="CANCELLED";await db.execute("UPDATE learn_play_deep_pass_receipts SET verified_at=datetime('now','-13 hours')");
 const swept=await sweepPlayPassVerification();assert.equal(swept.revoked,1);
 const revoked=(await(await req(buyer,"deep-pass")).json() as any);assert.equal(revoked.activePass,null);assert.equal(revoked.generationEnabled,false);
 assert.equal((await verify()).status,409);
 assert.equal((await db.execute("SELECT id FROM learn_transactions")).rows.length,0);
});
