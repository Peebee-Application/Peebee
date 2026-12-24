import assert from "node:assert/strict";
import test from "node:test";
import {addAdmin,addUser,app,freshDatabase} from "../test-support/db.js";
import {ensureLearnUser} from "./service.js";
import {activeDeepPass} from "./deep-pass.js";
import {invalidateSettingsCache,setRawSetting} from "../lib/settings.js";

test("Studio wallet refunds are preview-only by default; verified creator debit, receipt status, original wallet credit and audit commit once",async t=>{
 const db=await freshDatabase();invalidateSettingsCache();
 const admin=await addAdmin(db,"refund_admin"),buyer=await addUser(db,"refund_buyer"),creator=await addUser(db,"refund_creator"),other=await addUser(db,"refund_other");
 await Promise.all(["refund_buyer","refund_creator","refund_other"].map(ensureLearnUser));
 await db.execute("UPDATE users SET wallet_balance=100000 WHERE id IN ('refund_buyer','refund_other')");
 await db.execute(`INSERT INTO learn_courses(id,creator_id,title,slug,prompt_topic,status,visibility,monetization_type,price_amount,origin_mode,review_status)
 VALUES ('refund_course','refund_creator','Course','refund-course','Course','published','public','paid',20000,'provider','approved')`);
 const req=(token:string,path:string,method="GET",body?:object)=>app.request(path,{method,headers:{Authorization:`Bearer ${token}`,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
 const pay=(token:string,ref:string)=>req(token,"/v1/learn/checkout","POST",{courseId:"refund_course",purchaseKind:"course",paymentMethod:"wallet",paymentRef:ref});
 await db.execute("UPDATE users SET primary_wallet_frozen_at=datetime('now') WHERE id='refund_buyer'");
 assert.equal((await pay(buyer,"frozen")).status,409);
 await db.execute("UPDATE users SET primary_wallet_frozen_at=NULL WHERE id='refund_buyer'");
 await db.execute("DELETE FROM personal_wallets WHERE user_id='refund_buyer'");
 assert.equal((await pay(buyer,"inactive")).status,409);
 await db.execute("INSERT INTO personal_wallets(user_id) VALUES('refund_buyer')");
 const pago=await pay(buyer,"studio-wallet-paid");assert.equal(pago.status,200,await pago.clone().text());const receipt=await pago.json() as any;
 const id=receipt.transactionId,root=`/v1/admin/learn-studio/refunds/studio/${id}`,body={confirm:true,expectedAmountUgx:20000,reason:"Approved test support refund for course."};
 // Preserve an independent certificate flag and existing study history.
 await db.execute("UPDATE learn_enrollments SET has_paid_certificate=1,progress_pct=42 WHERE user_id='refund_buyer' AND course_id='refund_course'");
 const originalEnv=process.env.LEARN_STUDIO_REFUNDS_READY;process.env.LEARN_STUDIO_REFUNDS_READY="true";
 t.after(()=>{if(originalEnv===undefined)delete process.env.LEARN_STUDIO_REFUNDS_READY;else process.env.LEARN_STUDIO_REFUNDS_READY=originalEnv;});
 assert.equal((await req(other,root)).status,403);
 const prev=await req(admin.token,root);assert.equal(prev.status,200,await prev.clone().text());const preview=await prev.json() as any;
 assert.equal(preview.eligible,true);assert.equal(preview.executionEnabled,false);
 assert.equal((await req(admin.token,root,"POST",body)).status,403);
 await setRawSetting("learn_studio_wallet_refunds_enabled","1");
 assert.equal((await req(admin.token,root,"POST",{...body,expectedAmountUgx:19000})).status,409);
 // Verified earnings already reserved for payout must never be debited.
 await db.execute("UPDATE learn_creator_wallets SET available_balance=100 WHERE user_id='refund_creator'");
 assert.equal((await req(admin.token,root,"POST",body)).status,409);
 assert.equal((await db.execute("SELECT wallet_balance FROM users WHERE id='refund_buyer'")).rows[0].wallet_balance,80000);
 await db.execute("UPDATE learn_creator_wallets SET available_balance=17000 WHERE user_id='refund_creator'");
 await db.execute("INSERT INTO learn_payout_requests(id,user_id,amount,destination_type,destination_account,status) VALUES ('refund_reserved_payout','refund_creator',8000,'mobile_money','synthetic','pending')");
 assert.equal((await req(admin.token,root,"POST",body)).status,409,"an inflated available balance cannot bypass reserved verified earnings");
 await db.execute("UPDATE learn_payout_requests SET status='rejected' WHERE id='refund_reserved_payout'");
 // Refund credits remain safe even if the original wallet subsequently froze.
 await db.execute("UPDATE users SET primary_wallet_frozen_at=datetime('now') WHERE id='refund_buyer'");
 const results=await Promise.all([req(admin.token,root,"POST",body),req(admin.token,root,"POST",body)]);
 assert.deepEqual(results.map(r=>r.status),[200,200]);
 const after=(await db.execute("SELECT status FROM learn_transactions WHERE payment_ref='studio-wallet-paid'")).rows[0];
 assert.equal(after.status,"refunded");
 assert.equal((await db.execute("SELECT wallet_balance FROM users WHERE id='refund_buyer'")).rows[0].wallet_balance,100000);
 const creatorWallet=(await db.execute("SELECT available_balance,total_earned FROM learn_creator_wallets WHERE user_id='refund_creator'")).rows[0];
 assert.equal(creatorWallet.available_balance,0);assert.equal(creatorWallet.total_earned,0);
 assert.equal((await db.execute("SELECT COUNT(*) AS n FROM wallet_ledger WHERE type='refund' AND user_id='refund_buyer'")).rows[0].n,1);
 assert.equal((await db.execute("SELECT COUNT(*) AS n FROM admin_activity_log WHERE action='learning.wallet_refunded'")).rows[0].n,1);
 const enrol=(await db.execute("SELECT has_paid_course,has_paid_certificate,progress_pct FROM learn_enrollments WHERE user_id='refund_buyer' AND course_id='refund_course'")).rows[0];assert.equal(enrol.has_paid_course,0);assert.equal(enrol.has_paid_certificate,1);assert.equal(enrol.progress_pct,42);
 // A refunded reference cannot authorize another purchase.
 assert.equal((await pay(buyer,"studio-wallet-paid")).status,409);
 // Legacy client references with no debit proof cannot be replayed as paid.
 await db.execute("INSERT INTO learn_transactions(id,buyer_id,creator_id,course_id,purchase_kind,gross_amount,platform_fee,creator_net,payment_method,payment_rail,status,payment_ref) VALUES ('unproved_receipt','refund_other','refund_creator','refund_course','course',20000,3000,17000,'wallet','float','completed','unproved-reference')");
 assert.equal((await pay(other,"unproved-reference")).status,409);
 const unproved=(await(await req(admin.token,"/v1/admin/learn-studio/refunds/studio/unproved_receipt")).json() as any);
 assert.equal(unproved.eligible,false);
 // Issued certificate disputes require a deliberate credential policy;
 // don't silently delete the certificate or automatically reverse its fee.
 await db.execute("UPDATE learn_courses SET certificate_price_amount=5000 WHERE id='refund_course'");
 const cert=await req(other,"/v1/learn/checkout","POST",{courseId:"refund_course",purchaseKind:"certificate",paymentMethod:"wallet",paymentRef:"certificate-ref"});
 assert.equal(cert.status,200,await cert.clone().text());const certId=(await cert.json() as any).transactionId;
 const e=await db.execute("SELECT id FROM learn_enrollments WHERE user_id='refund_other' AND course_id='refund_course'");
 await db.execute({sql:"INSERT INTO learn_certificates(id,enrollment_id,course_id,user_id,verification_code,learner_name,course_title,score_pct,rating) VALUES ('issued_test_cert',?,'refund_course','refund_other','test-verify','Test learner','Course',80,'Pass')",args:[String(e.rows[0].id)]});
 const issuedPath=`/v1/admin/learn-studio/refunds/studio/${certId}`;
 const issued=(await(await req(admin.token,issuedPath)).json() as any);
 assert.match(issued.reason,/issued certificate/i);
 assert.equal((await req(admin.token,issuedPath,"POST",{...body,expectedAmountUgx:5000})).status,409);
 assert.equal((await db.execute("SELECT COUNT(*) AS n FROM learn_certificates WHERE id='issued_test_cert'")).rows[0].n,1);
});

test("Deep Learn pass refund requires matching primary-wallet debit; revokes only that pass",async t=>{
 const db=await freshDatabase();invalidateSettingsCache();
 const admin=await addAdmin(db,"deep_refund_admin");await addUser(db,"deep_refund_buyer");
 await db.execute("UPDATE users SET wallet_balance=30000 WHERE id='deep_refund_buyer'");
 await db.execute("INSERT INTO learn_deep_pass_receipts(id,user_id,request_key,ledger_key,amount_ugx,duration_days,expires_at) VALUES ('deep_refund_pass','deep_refund_buyer','request-key-deep-pass','learn-deep:deep_refund_pass',10000,30,datetime('now','+30 days'))");
 const old=process.env.LEARN_STUDIO_REFUNDS_READY;process.env.LEARN_STUDIO_REFUNDS_READY="true";t.after(()=>{if(old===undefined)delete process.env.LEARN_STUDIO_REFUNDS_READY;else process.env.LEARN_STUDIO_REFUNDS_READY=old;});
 await setRawSetting("learn_studio_wallet_refunds_enabled","1");
 const root="/v1/admin/learn-studio/refunds/deep-pass/deep_refund_pass";
 const req=(method:string,body?:object)=>app.request(root,{method,headers:{Authorization:`Bearer ${admin.token}`,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
 const body={confirm:true,expectedAmountUgx:10000,reason:"Approved synthetic pass support refund"};
 assert.equal((await req("POST",body)).status,409,"receipt alone is not a paid debit");
 await db.execute("INSERT INTO wallet_ledger(id,user_id,type,amount,balance_after,note,environment,idempotency_key) VALUES ('deep_original_debit','deep_refund_buyer','order_payment',-10000,30000,'Synthetic debit','live','learn-deep:deep_refund_pass')");
 assert.ok(await activeDeepPass("deep_refund_buyer"));
 const res=await req("POST",body);assert.equal(res.status,200,await res.clone().text());
 assert.equal((await req("POST",body)).status,200);
 assert.equal((await db.execute("SELECT status FROM learn_deep_pass_receipts WHERE id='deep_refund_pass'")).rows[0].status,"refunded");
 assert.equal(await activeDeepPass("deep_refund_buyer"),null);
 assert.equal((await db.execute("SELECT wallet_balance FROM users WHERE id='deep_refund_buyer'")).rows[0].wallet_balance,40000);
 assert.equal((await db.execute("SELECT COUNT(*) AS n FROM wallet_ledger WHERE user_id='deep_refund_buyer' AND type='refund'")).rows[0].n,1);
});
