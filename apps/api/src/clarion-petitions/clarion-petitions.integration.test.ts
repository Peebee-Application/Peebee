import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createClient,type InArgs} from "@libsql/client/node";
import {Hono} from "hono";
import {setD1Binding,type D1Database} from "../db/client.js";
import {splitSqlStatements} from "../db/split-sql.js";
import {resetSchemaCache} from "../lib/schema.js";
import {invalidateSettingsCache,setPlatformEnvironment} from "../lib/settings.js";
import {clarionPetitionsRoutes} from "./routes.js";
import {amendPetitionVersion,createPetitionPackage,getPetitionBySlugOrId,renderPackagePdfByToken,withdrawSignerReceipt,setPetitionLifecycleStatus,recordPetitionSubmission} from "./service.js";

test("Uganda synthetic pilot: isolated OTP, consent, idempotent receipt, restricted immutable export",async()=>{
 process.env.JWT_SECRET="synthetic-petition-test-secret";
 const client=createClient({url:"file::memory:"});
 const folder=new URL("../db/migrations/",import.meta.url);
 for(const file of readdirSync(folder).filter(f=>f.endsWith(".sql")).sort()) for(const sql of splitSqlStatements(readFileSync(new URL(file,folder),"utf8"))) await client.execute(sql);
 for(const sql of splitSqlStatements(readFileSync(new URL("0237_clarion_petitions.sql",folder),"utf8"))) await client.execute(sql);
 setD1Binding({prepare(sql:string){return {bind(...args:unknown[]){return {sql,args,async all(){const r=await client.execute({sql,args:args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:0}};}};}};},async batch(statements:{sql:string;args:InArgs}[]){return(await client.batch(statements,"write")).map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:0}}));}} as unknown as D1Database);
 resetSchemaCache();invalidateSettingsCache();
 const app=new Hono().route("/v1",clarionPetitionsRoutes),path="/v1/clarion/petitions/streetlights-for-nakiwogo";
 const call=(suffix="",body?:unknown)=>app.request(path+suffix,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
 try{
 await setPlatformEnvironment("live");assert.equal((await call()).status,403);
 assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM clarion_petitions")).rows[0].n),0);
 await setPlatformEnvironment("sandbox");const opened=await call();assert.equal(opened.status,200,await opened.clone().text());const petition=(await opened.json()).petition;
 const phone="+256700910098";assert.equal((await call("/phone-code",{phone:"+256700000123"})).status,400);
 const codeRes=await call("/phone-code",{phone});assert.equal(codeRes.status,200,await codeRes.clone().text());const challenge=await codeRes.json();
 const proofRes=await call("/phone-verify",{challenge:challenge.challenge,code:challenge.practiceCode});assert.equal(proofRes.status,200,await proofRes.clone().text());const proof=await proofRes.json();
 const signing={idempotencyKey:randomUUID(),versionId:petition.currentVersionId,versionHash:petition.currentVersionHash,legalName:"Synthetic Resident Ninety Eight",address:{districtCode:"UG-WKS",districtName:"Wakiso",municipalityCode:"UG-WKS-ENT",municipalityName:"Entebbe Municipality",ward:"Nakiwogo",village:"Synthetic Village"},phone,phoneProofToken:proof.proof,consentAssent:true,consentDisclosure:true};
 assert.equal((await call("/sign",{...signing,versionHash:"0".repeat(64)})).status,409);
 assert.equal((await call("/sign",{...signing,consentDisclosure:false})).status,400);
 const first=await call("/sign",signing);assert.equal(first.status,201,await first.clone().text());const {receipt}=await first.json();assert.equal(receipt.signatureState,"eligible");
 const retry=await call("/sign",signing);assert.equal(retry.status,200,await retry.clone().text());assert.equal((await retry.json()).receipt.receiptCode,receipt.receiptCode);
 assert.equal((await call("/sign",{...signing,legalName:"Synthetic Different"})).status,409);
 const share=await call("/sign",{...signing,idempotencyKey:randomUUID(),legalName:"Synthetic Household Member"});assert.equal(share.status,201,await share.clone().text());assert.equal((await share.json()).receipt.signatureState,"pending_review");
 assert.equal((await call("/sign",{...signing,idempotencyKey:randomUUID(),address:{...signing.address,municipalityCode:"UG-WKS-FAKE"}})).status,400);
 assert.equal((await call("/register")).status,401);
 const admin={userId:"synthetic-admin",role:"admin"};const pkg=await createPetitionPackage(petition.id,admin,{packageKind:"restricted_register"});
 await assert.rejects(renderPackagePdfByToken(pkg.pkg.id,pkg.pkg.downloadToken!),/Sign in/);
 const pdf=await renderPackagePdfByToken(pkg.pkg.id,pkg.pkg.downloadToken!,null,admin);assert.equal(Buffer.from(pdf.bytes).subarray(0,4).toString(),"%PDF");
 await withdrawSignerReceipt(receipt.signerRef,{receiptCode:receipt.receiptCode});
 assert.deepEqual((await renderPackagePdfByToken(pkg.pkg.id,pkg.pkg.downloadToken!,null,admin)).bytes,pdf.bytes);
 await setPetitionLifecycleStatus(petition.id,admin,{status:"closed"});
 await assert.rejects(recordPetitionSubmission(petition.id,admin,{packageId:pkg.pkg.id,recipientAuthorityName:petition.authorityName,recipientOffice:petition.authorityOffice,channel:"practice_simulation"}),/Signer details or eligibility changed/);
 const renewed=await amendPetitionVersion(petition.id,admin,{summary:"Synthetic revised summary",changeReason:"Synthetic change",requiresReconsent:false});assert.ok(renewed.invalidatedConsents>0);assert.notEqual(renewed.petition.currentVersionHash,petition.currentVersionHash);assert.equal((await getPetitionBySlugOrId(petition.id)).counts.eligible,0);
 }finally{setD1Binding(undefined);client.close();}
});
