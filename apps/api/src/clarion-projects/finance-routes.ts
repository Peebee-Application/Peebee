import { Hono, type Context, type Handler } from "hono";
import { requireAuth,requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { z } from "zod";
import { db,executeBatch,requireChangedRow,type DbStatement } from "../db/client.js";
import { hasColumn,hasTable } from "../lib/schema.js";
import { normalizeUgandaMsisdn } from "@peebee/shared";
import { prepareWalletDispatch,checkPaymentStatus } from "../payments/service.js";
import { getWalletSettings } from "../lib/settings.js";
import { getChannelsConfig } from "../channels/settings.js";
import { newId } from "../lib/ids.js";
import { ledgerBalance,postLedgerTransaction,type LedgerAccountRef } from "../ledger/service.js";
import { getWalletCap,primaryWalletMovementStatements,isAtomicAbort } from "../wallet/service.js";
import { personalWalletIsActive } from "../wallet/personal-wallet.js";
import { walletIsFrozen } from "../wallet/freeze.js";
import { findActiveUserWithRoleById } from "../auth/roles.js";
import { protectedRoute,project,actor,customer,body,owner,unavailable,invalid,conflict,audit,get,batchChange,mandateRosterSql,type Access } from "./routes.js";
export const projectFinanceRoutes=new Hono();
const base="/clarion/projects/:projectId/finance";
const id=z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const restriction=z.string().regex(/^[a-zA-Z0-9_-]{0,100}$/);
const text=(max:number)=>z.string().trim().min(1).max(max);
const amount=z.number().int().positive().max(1000000000);
const financeTables=["clarion_project_finance_rules","clarion_project_finance_acceptance","clarion_project_budget_categories","clarion_project_funding_buckets","clarion_project_pledges","clarion_project_contributions","clarion_project_spending_requests","clarion_project_spending_votes","clarion_project_close_votes","clarion_project_refunds","clarion_project_finance_journal","clarion_project_provider_collections","clarion_project_provider_checks","clarion_project_revisions","clarion_project_supplier_contracts","clarion_project_supplier_installments","clarion_project_supplier_installment_requests","clarion_project_supplier_cancel_votes","clarion_project_group_finance_bindings","clarion_project_group_mandates","clarion_project_group_mandate_voters","clarion_project_restriction_changes","clarion_project_restriction_votes","clarion_project_contribution_allocations","clarion_project_allocation_history","clarion_project_appeals","clarion_project_appeal_invites"];
type Rule={id:string;project_id:string;terms:string;threshold_ugx:number;status:string;disposition:string;allow_mock_provider:number};
type Spend={id:string;project_id:string;requester:string;payee:string;purpose:string;category_id:string;restriction:string;amount:number;request_type:string;required_approvals:number;status:string;disputed:number;milestone_id:string|null;rule_id:string;requires_inspection:number;group_mandate_id:string|null};
const stmt=(sql:string,...args:(string|number|null)[]):DbStatement=>({sql,args});
const pool=(p:string):LedgerAccountRef=>({ownerType:"platform",ownerId:"platform",purpose:"clarion-project:"+p,environment:"sandbox"});
const wallet=(u:string):LedgerAccountRef=>({ownerType:"customer",ownerId:u,purpose:"wallet_payable",environment:"sandbox"});
function guardSql(condition:string,...args:(string|number|null)[]){return stmt("SELECT CASE WHEN "+condition+" THEN 1 ELSE json_extract('{}','abort_atomic_write') END",...args);}
export const boundGroupSql=`EXISTS(SELECT 1 FROM clarion_project_group_finance_bindings b JOIN clarion_project_group_mandates ON clarion_project_group_mandates.id=b.mandate_id WHERE b.project_id=p.id AND clarion_project_group_mandates.status='approved' AND clarion_project_group_mandates.group_id=p.group_id AND clarion_project_group_mandates.owner_id=p.owner_id AND ${mandateRosterSql}) AND EXISTS(SELECT 1 FROM users u WHERE u.id=p.owner_id AND u.status='active') AND (SELECT COUNT(*) FROM clarion_project_members m JOIN users u ON u.id=m.user_id AND u.status='active' JOIN clarion_group_members gm ON gm.group_id=p.group_id AND gm.user_id=m.user_id AND gm.status='active' WHERE m.project_id=p.id AND m.role='approver' AND m.status='active')>=2`;
function memberGuard(p:string,u:string,roles?:string[]){
 const placeholders=roles?.map(()=>"?").join(",");
 return guardSql(`EXISTS(SELECT 1 FROM clarion_projects p WHERE p.id=? AND p.environment='sandbox' AND (p.group_id IS NULL OR ${boundGroupSql}) AND p.finance_mode='pooled' AND p.audience!='public'
 AND ((p.owner_id=? ${roles&&!roles.includes("owner")?"AND 0":""}) OR EXISTS(SELECT 1 FROM clarion_project_members m WHERE m.project_id=p.id AND m.user_id=? AND m.status='active' ${roles?"AND m.role IN ("+placeholders+")":""})))`,p,u,u,...(roles??[]));
}
const editorRoles=["owner","manager"],approveRoles=["owner","approver"],settleRoles=["owner","treasurer"];
function need(a:Access,roles:string[]){if(!a.role||!roles.includes(a.role))throw unavailable();}
async function gate(c:Context){
 const cfg=await getChannelsConfig();if(!cfg.projects.sandboxWalletEnabled)throw unavailable();
 for(const t of financeTables)if(!await hasTable(t))throw unavailable();
 if(!await hasColumn("clarion_project_finance_rules","allow_mock_provider")||!await hasColumn("clarion_project_spending_requests","requires_inspection")||!await hasColumn("clarion_project_spending_requests","group_mandate_id")||!await hasColumn("clarion_project_contributions","appeal_id"))throw unavailable();
 const a=await project(c);
 // First pilot is an individually controlled invitation-only pooled project.
 // Group/campaign/investment allocation require additional governing authority and distinct integration.
 if(!a.role||a.p.finance_mode!=="pooled"||a.p.audience==="public")throw unavailable();
 if(a.p.group_id&&!await get("SELECT p.id FROM clarion_projects p WHERE p.id=? AND "+boundGroupSql,[a.p.id]))throw unavailable();
 return a;
}
function financial(fn:(c:Context,a:Access)=>Promise<Response>):Handler{return protectedRoute(async c=>fn(c,await gate(c)));}
async function rule(a:Access,expected?:string){const r=await get<Rule>("SELECT * FROM clarion_project_finance_rules WHERE project_id=?",[a.p.id]);if(!r||expected&&r.status!==expected)throw conflict("Financial rules have not been opened, or this project is not in the required financial state.");return r;}
async function accepted(r:Rule,u:string){if(!await get("SELECT 1 FROM clarion_project_finance_acceptance WHERE rule_id=? AND user_id=?",[r.id,u]))throw conflict("Review and accept the funding rules first.");}
const ruleGuard=(r:Rule,status:string)=>guardSql("EXISTS(SELECT 1 FROM clarion_project_finance_rules WHERE id=? AND project_id=? AND status=?)",r.id,r.project_id,status);
const acceptanceGuard=(r:Rule,u:string)=>guardSql("EXISTS(SELECT 1 FROM clarion_project_finance_acceptance WHERE rule_id=? AND user_id=?)",r.id,u);
const journal=(p:string,u:string,kind:string,ref:string,bucket:string,amount:number)=>stmt("INSERT INTO clarion_project_finance_journal(id,project_id,actor_id,kind,reference,restriction,amount) VALUES(?,?,?,?,?,?,?)",newId("pfj"),p,u,kind,ref,bucket,amount);
async function move(p:string,u:string,kind:string,ref:string,accountUser:string,delta:number,key:string,bucket:string,extra:DbStatement[]){
 try{return await postLedgerTransaction({kind:"clarion_project_"+kind,idempotencyKey:key,environment:"sandbox",referenceType:"clarion_project",referenceId:p,actorId:u,postings:[{...pool(p),amount:delta},{...wallet(accountUser),amount:-delta}],additionalStatements:[...extra,journal(p,u,kind,ref,bucket,delta)]});}
 catch(e){if(isAtomicAbort(e))throw conflict("The balance, approvals or wallet state changed. Refresh and retry.");throw e;}
}
async function creditGuards(u:string,n:number){
 if(!await personalWalletIsActive(u)||await walletIsFrozen(u)||!await findActiveUserWithRoleById(u,"customer"))throw conflict("Recipient sandbox wallet is unavailable.");
 const {cap}=await getWalletCap(u);
 return [guardSql(`EXISTS(SELECT 1 FROM users WHERE id=? AND primary_wallet_frozen_at IS NULL AND wallet_balance_sandbox+?+
 COALESCE((SELECT SUM(balance_sandbox) FROM wallets WHERE owner_id=?),0)+COALESCE((SELECT SUM(amount) FROM wallet_topups WHERE user_id=? AND environment='sandbox' AND status='pending'),0)<=?
 AND EXISTS(SELECT 1 FROM personal_wallets WHERE user_id=?))`,u,n,u,u,cap,u)];
}
const readSpend=async(p:string,s:string)=>{const r=await get<Spend>("SELECT * FROM clarion_project_spending_requests WHERE id=? AND project_id=?",[s,p]);if(!r)throw unavailable();return r;};
function voteCountSql(){return `(SELECT COUNT(*) FROM clarion_project_spending_votes v JOIN clarion_projects p ON p.id=s.project_id LEFT JOIN clarion_project_members m ON m.project_id=p.id AND m.user_id=v.approver AND m.status='active'
 JOIN users voter ON voter.id=v.approver AND voter.status='active' JOIN clarion_project_finance_acceptance a ON a.rule_id=s.rule_id AND a.user_id=v.approver
 WHERE v.request_id=s.id AND v.decision='approve' AND v.approver!=s.requester AND v.approver!=s.payee AND (v.approver=p.owner_id OR m.role='approver'))`;}
async function totals(p:string){
 const b=(await db.execute({sql:"SELECT restriction,confirmed,available,committed,spent,refunded FROM clarion_project_funding_buckets WHERE project_id=? ORDER BY restriction",args:[p]})).rows;
 const sum=(key:string)=>b.reduce((n,x)=>n+Number(x[key]),0);
 const ledger=await ledgerBalance(pool(p)),journalSum=Number((await get<{n:number}>("SELECT COALESCE(SUM(amount),0) n FROM clarion_project_finance_journal WHERE project_id=?",[p]))?.n??0);
 return {buckets:b,confirmed:sum("confirmed"),available:sum("available"),committed:sum("committed"),spent:sum("spent"),refunded:sum("refunded"),ledger,journal:journalSum,balanced:sum("available")+sum("committed")===ledger&&ledger===journalSum};
}
projectFinanceRoutes.get(base,...customer,financial(async(c,a)=>{
 const r=await get<Rule>("SELECT * FROM clarion_project_finance_rules WHERE project_id=?",[a.p.id]);const u=actor(c),p=a.p.id,scope=["owner","manager","treasurer","approver"].includes(a.role!);
 const providerAvailable=(await getChannelsConfig()).projects.sandboxProviderEnabled;
 if(!r)return c.json({rule:null,sandbox:true,role:a.role,userId:u,providerAvailable});
 const [summary,budgets,pledges,contributions,spends,refunds,journalRows,providerCollections]=await Promise.all([
  totals(p),db.execute({sql:"SELECT id,label,cap,committed,spent FROM clarion_project_budget_categories WHERE project_id=?",args:[p]}),
  db.execute({sql:"SELECT id,restriction,amount,status FROM clarion_project_pledges WHERE project_id=? AND user_id=?",args:[p,u]}),
  db.execute({sql:"SELECT c.id,c.restriction,COALESCE(a.restriction,c.restriction) AS effective_restriction,c.amount,c.method,c.created_at,c.appeal_id FROM clarion_project_contributions c LEFT JOIN clarion_project_contribution_allocations a ON a.contribution_id=c.id WHERE c.project_id=? AND c.user_id=?",args:[p,u]}),
  scope?db.execute({sql:"SELECT s.*,CASE WHEN s.group_mandate_id IS NOT NULL AND s.group_mandate_id!=(SELECT mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=s.project_id) THEN 1 ELSE 0 END AS stale_authority,payee.name AS payee_name,requester.name AS requester_name FROM clarion_project_spending_requests s JOIN users payee ON payee.id=s.payee JOIN users requester ON requester.id=s.requester WHERE s.project_id=? ORDER BY s.created_at DESC",args:[p]}):db.execute({sql:"SELECT id,purpose,category_id,restriction,amount,request_type,required_approvals,status,disputed FROM clarion_project_spending_requests WHERE project_id=? ORDER BY created_at DESC",args:[p]}),
  db.execute({sql:`SELECT r.id,r.amount,r.restriction,r.status,c.method AS source_method ${scope?",r.recipient":""} FROM clarion_project_refunds r JOIN clarion_project_contributions c ON c.id=r.contribution_id WHERE r.project_id=? AND (r.recipient=? OR ?=1)`,args:[p,u,scope?1:0]}),
  ["owner","treasurer"].includes(a.role!)?db.execute({sql:"SELECT kind,reference,restriction,amount,created_at FROM clarion_project_finance_journal WHERE project_id=? ORDER BY created_at,id",args:[p]}):Promise.resolve({rows:[]}),
  db.execute({sql:"SELECT id,restriction,amount,provider,status,created_at FROM clarion_project_provider_collections WHERE project_id=? AND (user_id=? OR ?=1) ORDER BY created_at DESC",args:[p,u,["owner","treasurer"].includes(a.role!)?1:0]})
 ]);
 const final=await project(c);if(final.role!==a.role)throw unavailable();
 return c.json({rule:r,role:a.role,userId:u,accepted:!!await get("SELECT 1 FROM clarion_project_finance_acceptance WHERE rule_id=? AND user_id=?",[r.id,u]),...summary,budgets:budgets.rows,pledges:pledges.rows,contributions:contributions.rows,spending:spends.rows,refunds:refunds.rows,journalRows:journalRows.rows,providerCollections:providerCollections.rows,providerAvailable:providerAvailable&&!!r.allow_mock_provider,sandbox:true});
}));
projectFinanceRoutes.post(base+"/rules",...customer,financial(async(c,a)=>{
 owner(a);if(a.p.group_id)throw conflict("Group funding terms must come from an approved group mandate.");if(a.p.status!=="draft")throw conflict("Rules are configured before launch.");
 const b=await body(c,z.object({terms:text(2000),thresholdUgx:amount,categories:z.array(z.object({label:text(80),cap:amount}).strict()).min(1).max(30),disposition:z.literal("proportional_return"),allowMockProvider:z.boolean().default(false)}).strict());
 if(b.allowMockProvider&&!(await getChannelsConfig()).projects.sandboxProviderEnabled)throw conflict("Mock provider checkout is not enabled.");
 if(new Set(b.categories.map(x=>x.label.toLowerCase())).size!==b.categories.length)throw invalid("Budget category labels must be distinct.");
 const p=a.p.id,u=actor(c),rid=newId("pfr"),categories=b.categories.map(x=>({...x,id:newId("pbc")}));
 await batchChange([memberGuard(p,u,["owner"]),guardSql("(SELECT COUNT(*) FROM clarion_project_members WHERE project_id=? AND role='approver' AND status='active')>=2",p),stmt("INSERT INTO clarion_project_finance_rules(project_id,id,configured_by,terms,threshold_ugx,disposition,status,allow_mock_provider) VALUES(?,?,?,?,?,?,'proposed',?)",p,rid,u,b.terms,b.thresholdUgx,b.disposition,b.allowMockProvider?1:0),
  stmt("INSERT INTO clarion_project_finance_acceptance(rule_id,user_id) VALUES(?,?)",rid,u),
  ...categories.flatMap(x=>[stmt("INSERT INTO clarion_project_budget_categories(id,project_id,label,cap) VALUES(?,?,?,?)",x.id,p,x.label,x.cap),stmt("INSERT INTO clarion_project_funding_buckets(project_id,restriction) VALUES(?,?)",p,x.id)]),
  stmt("INSERT INTO clarion_project_funding_buckets(project_id,restriction) VALUES(?,'')",p),audit(p,u,"finance_rules_proposed",rid)]);
 return c.json({id:rid},201);
}));
projectFinanceRoutes.post(base+"/accept",...customer,financial(async(c,a)=>{
 const r=await rule(a),u=actor(c),b=await body(c,z.object({ruleId:id,confirmed:z.literal(true)}).strict());
 if(b.ruleId!==r.id||!["proposed","open"].includes(r.status))throw conflict("The rule version has changed or closed.");
 await batchChange([memberGuard(a.p.id,u),ruleGuard(r,r.status),stmt("INSERT OR IGNORE INTO clarion_project_finance_acceptance(rule_id,user_id) VALUES(?,?)",r.id,u)]);
 return c.json({accepted:true});
}));
projectFinanceRoutes.post(base+"/open",...customer,financial(async(c,a)=>{
 owner(a);const r=await rule(a,"proposed"),p=a.p.id,u=actor(c);
 await batchChange([memberGuard(p,u,["owner"]),stmt(`UPDATE clarion_project_finance_rules SET status='open' WHERE id=? AND status='proposed' AND (SELECT COUNT(*) FROM clarion_project_finance_acceptance v JOIN clarion_project_members m ON m.project_id=? AND m.user_id=v.user_id WHERE v.rule_id=? AND m.role='approver' AND m.status='active' AND m.user_id!=?)>=2`,r.id,p,r.id,u),requireChangedRow,stmt("UPDATE clarion_projects SET status='active' WHERE id=? AND status='draft'",p),requireChangedRow,audit(p,u,"finance_opened",r.id)]);
 return c.json({ok:true});
}));
projectFinanceRoutes.post(base+"/pledges",...customer,financial(async(c,a)=>{
 const r=await rule(a,"open"),u=actor(c),p=a.p.id;await accepted(r,u);
 const b=await body(c,z.object({amount,restriction,requestKey:id}).strict()),pid=newId("pledge");
 const prior=await get<{id:string;amount:number;restriction:string}>("SELECT id,amount,restriction FROM clarion_project_pledges WHERE project_id=? AND user_id=? AND request_key=?",[p,u,b.requestKey]);
 if(prior){if(Number(prior.amount)!==b.amount||prior.restriction!==b.restriction)throw conflict("Pledge reference already used.");return c.json({id:prior.id});}
 if(!await get("SELECT 1 FROM clarion_project_funding_buckets WHERE project_id=? AND restriction=?",[p,b.restriction]))throw invalid("Unknown funding restriction.");
 await batchChange([memberGuard(p,u),ruleGuard(r,"open"),acceptanceGuard(r,u),stmt("INSERT INTO clarion_project_pledges(id,project_id,user_id,restriction,amount,request_key,status) VALUES(?,?,?,?,?,?,'pledged')",pid,p,u,b.restriction,b.amount,b.requestKey),audit(p,u,"pledged",pid)]);
 return c.json({id:pid},201);
}));
projectFinanceRoutes.post(base+"/pledges/:pledgeId/cancel",...customer,financial(async(c,a)=>{
 const r=await rule(a,"open"),u=actor(c),p=a.p.id;
 await batchChange([memberGuard(p,u),ruleGuard(r,"open"),stmt("UPDATE clarion_project_pledges SET status='cancelled' WHERE id=? AND project_id=? AND user_id=? AND status='pledged' AND NOT EXISTS(SELECT 1 FROM clarion_project_provider_collections WHERE pledge_id=clarion_project_pledges.id AND status IN ('pending','review'))",c.req.param("pledgeId")!,p,u),requireChangedRow,audit(p,u,"pledge_cancelled",c.req.param("pledgeId")!)]);
 return c.json({ok:true});
}));
projectFinanceRoutes.post(base+"/contribute",...customer,financial(async(c,a)=>{
 const p=a.p.id,u=actor(c),r=await rule(a),b=await body(c,z.object({amount,restriction,ruleId:id,requestKey:id,method:z.literal("wallet"),confirm:z.literal(true),pledgeId:id.nullable().default(null),appealId:id.nullable().default(null)}).strict());
 const prior=await get<{id:string;amount:number;restriction:string;rule_id:string;pledge_id:string|null;method:string;appeal_id:string|null}>("SELECT id,amount,restriction,rule_id,pledge_id,method,appeal_id FROM clarion_project_contributions WHERE project_id=? AND user_id=? AND request_key=?",[p,u,b.requestKey]);
 if(prior){if(prior.method!=="sandbox_wallet"||Number(prior.amount)!==b.amount||prior.restriction!==b.restriction||prior.rule_id!==b.ruleId||prior.pledge_id!==b.pledgeId||prior.appeal_id!==b.appealId)throw conflict("Request key is already used.");return c.json({id:prior.id,status:"settled"});}
 if(r.status!=="open"||r.id!==b.ruleId)throw conflict("Contribution rules are not open.");await accepted(r,u);
 if(b.appealId&&b.pledgeId)throw invalid("Use either a pledge or an invited appeal reference, not both.");
 if(b.appealId&&!await get("SELECT a.id FROM clarion_project_appeals a JOIN clarion_project_appeal_invites i ON i.appeal_id=a.id AND i.user_id=? AND i.revoked_at IS NULL WHERE a.id=? AND a.project_id=? AND a.status='active' AND a.rule_id=? AND a.restriction=? AND COALESCE(a.group_mandate_id,'')=COALESCE((SELECT mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=a.project_id),'')",[u,b.appealId,p,r.id,b.restriction]))throw unavailable();
 const contributionId=newId("pfc"),key="project:contribution:"+p+":"+u+":"+b.requestKey;
 const debit=await primaryWalletMovementStatements({userId:u,amount:b.amount,environment:"sandbox",type:"order_payment",note:"Sandbox project contribution "+p,idempotencyKey:key});if(!debit)throw conflict("Activate the sandbox wallet.");
 await move(p,u,"contribution",contributionId,u,b.amount,key,b.restriction,[
  memberGuard(p,u),ruleGuard(r,"open"),acceptanceGuard(r,u),guardSql("NOT EXISTS(SELECT 1 FROM clarion_project_group_finance_bindings b JOIN clarion_project_group_mandates m ON m.id=b.initial_mandate_id WHERE b.project_id=? AND COALESCE((SELECT SUM(amount) FROM clarion_project_contributions WHERE project_id=?),0)+?>m.funding_cap_ugx)",p,p,b.amount),guardSql("EXISTS(SELECT 1 FROM personal_wallets WHERE user_id=?)",u),guardSql("NOT EXISTS(SELECT 1 FROM clarion_project_provider_collections WHERE project_id=? AND user_id=? AND (request_key=? OR (? IS NOT NULL AND pledge_id=? AND status IN ('pending','review'))))",p,u,b.requestKey,b.pledgeId,b.pledgeId),
  ...(b.pledgeId?[stmt("UPDATE clarion_project_pledges SET status='fulfilled' WHERE id=? AND project_id=? AND user_id=? AND status='pledged' AND restriction=? AND amount=?",b.pledgeId,p,u,b.restriction,b.amount),requireChangedRow]:[]),
  ...(b.appealId?[guardSql(`EXISTS(SELECT 1 FROM clarion_project_appeals a JOIN clarion_project_appeal_invites i ON i.appeal_id=a.id AND i.user_id=? AND i.revoked_at IS NULL JOIN clarion_projects p ON p.id=a.project_id AND p.status='active' AND p.owner_id=a.owner_id JOIN users owner ON owner.id=a.owner_id AND owner.status='active' WHERE a.id=? AND a.project_id=? AND a.rule_id=? AND a.restriction=? AND COALESCE(a.group_mandate_id,'')=COALESCE((SELECT mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=a.project_id),'') AND a.status='active' AND (SELECT COALESCE(SUM(c.amount),0) FROM clarion_project_contributions c WHERE c.appeal_id=a.id)+?<=a.target_ugx)`,u,b.appealId,p,r.id,b.restriction,b.amount)]:[]),
  stmt("INSERT INTO clarion_project_contributions(id,project_id,user_id,restriction,amount,request_key,method,pledge_id,rule_id,appeal_id) VALUES(?,?,?,?,?,?,'sandbox_wallet',?,?,?)",contributionId,p,u,b.restriction,b.amount,b.requestKey,b.pledgeId,r.id,b.appealId),
  stmt("UPDATE clarion_project_funding_buckets SET confirmed=confirmed+?,available=available+? WHERE project_id=? AND restriction=?",b.amount,b.amount,p,b.restriction),requireChangedRow,...debit,audit(p,u,"contribution_settled",contributionId)
 ]);
 const saved=await get<{id:string;amount:number;restriction:string;rule_id:string;pledge_id:string|null;method:string;appeal_id:string|null}>("SELECT id,amount,restriction,rule_id,pledge_id,method,appeal_id FROM clarion_project_contributions WHERE project_id=? AND user_id=? AND request_key=?",[p,u,b.requestKey]);if(!saved)throw conflict("Contribution outcome is uncertain. Do not retry with a new key.");if(saved.method!=="sandbox_wallet"||Number(saved.amount)!==b.amount||saved.restriction!==b.restriction||saved.rule_id!==b.ruleId||saved.pledge_id!==b.pledgeId||saved.appeal_id!==b.appealId)throw conflict("Request key is already used by a different contribution.");
 return c.json({id:saved.id,status:"settled"},201);
}));
type ProviderCollection={id:string;project_id:string;user_id:string;request_key:string;rule_id:string;restriction:string;amount:number;pledge_id:string|null;provider:string;provider_ref:string|null;status:string;created_at:string};
function safeCollection(row:ProviderCollection){return {id:row.id,status:row.status,amount:Number(row.amount),restriction:row.restriction,provider:row.provider};}
async function providerRow(p:string,id:string){const row=await get<ProviderCollection>("SELECT * FROM clarion_project_provider_collections WHERE id=? AND project_id=?",[id,p]);if(!row)throw unavailable();return row;}
projectFinanceRoutes.post(base+"/provider-collections",...customer,financial(async(c,a)=>{
 const p=a.p.id,u=actor(c),r=await rule(a,"open");await accepted(r,u);
 if(!r.allow_mock_provider||!(await getChannelsConfig()).projects.sandboxProviderEnabled)throw unavailable();
 const b=await body(c,z.object({amount,restriction,ruleId:id,requestKey:id,method:z.literal("mobile_money"),msisdn:z.string().trim().min(9).max(18),confirm:z.literal(true),pledgeId:id.nullable().default(null)}).strict());
 if(r.id!==b.ruleId)throw conflict("Funding rules changed.");
 const prior=await get<ProviderCollection>("SELECT * FROM clarion_project_provider_collections WHERE project_id=? AND user_id=? AND request_key=?",[p,u,b.requestKey]);
 if(prior){if(Number(prior.amount)!==b.amount||prior.restriction!==b.restriction||prior.pledge_id!==b.pledgeId||prior.rule_id!==r.id)throw conflict("Provider reference already used.");return c.json(safeCollection(prior));}
 const msisdn=normalizeUgandaMsisdn(b.msisdn);if(!msisdn)throw invalid("Enter a valid synthetic Ugandan mobile number.");
 if(b.amount>(await getWalletSettings()).maxTopup)throw invalid("Amount exceeds the configured checkout payment limit.");
 if(!await get("SELECT 1 FROM clarion_project_funding_buckets WHERE project_id=? AND restriction=?",[p,b.restriction]))throw unavailable();
 const collectionId=newId("pprov");
 let dispatch;try{dispatch=await prepareWalletDispatch("collection",{referenceId:collectionId,amount:b.amount,currency:"UGX",msisdn,forceMock:true,method:"mobile_money",narrative:"Synthetic Peebee project contribution"});}catch{throw conflict("No suitable configured mock collection method is available.");}
 if(!dispatch.provider.endsWith("_mock"))throw unavailable();
 await batchChange([memberGuard(p,u),ruleGuard(r,"open"),acceptanceGuard(r,u),
  guardSql("NOT EXISTS(SELECT 1 FROM clarion_project_contributions WHERE project_id=? AND user_id=? AND request_key=?)",p,u,b.requestKey),
  ...(b.pledgeId?[guardSql("EXISTS(SELECT 1 FROM clarion_project_pledges WHERE id=? AND project_id=? AND user_id=? AND status='pledged' AND restriction=? AND amount=?)",b.pledgeId,p,u,b.restriction,b.amount)]:[]),
  stmt("INSERT INTO clarion_project_provider_collections(id,project_id,user_id,rule_id,request_key,restriction,amount,pledge_id,provider,status) VALUES(?,?,?,?,?,?,?,?,?,'pending')",collectionId,p,u,r.id,b.requestKey,b.restriction,b.amount,b.pledgeId,dispatch.provider),audit(p,u,"mock_provider_reserved",collectionId)]);
 // Persist the only returned reference after the actual mock dispatch. Never synthesize success from an unstarted row.
 try{const started=await dispatch.start();if(!started.providerRef||started.provider!==dispatch.provider)throw Error("No confirmed mock reference");await db.execute({sql:"UPDATE clarion_project_provider_collections SET provider_ref=? WHERE id=? AND status='pending'",args:[started.providerRef,collectionId]});}
 catch{await db.execute({sql:"UPDATE clarion_project_provider_collections SET status='review' WHERE id=? AND status='pending'",args:[collectionId]});}
 return c.json(safeCollection(await providerRow(p,collectionId)),201);
}));
projectFinanceRoutes.post(base+"/provider-collections/:collectionId/check",...customer,financial(async(c,a)=>{
 const p=a.p.id,u=actor(c),r=await rule(a,"open"),row=await providerRow(p,c.req.param("collectionId")!);
 if(row.user_id!==u&&!["owner","treasurer"].includes(a.role!))throw unavailable();
 if(row.status==="settled"||row.status==="failed")return c.json(safeCollection(row));
 if(!row.provider.endsWith("_mock")||!row.provider_ref)throw conflict("No confirmed mock dispatch reference; keep this request in review and do not resend.");
 let outcome:"pending"|"successful"|"failed"|"unknown"|"unavailable"="unavailable";
 try{outcome=await checkPaymentStatus({provider:row.provider,provider_ref:row.provider_ref,created_at:row.created_at,type:"collection",expectedAmount:Number(row.amount),expectedCurrency:"UGX",walletExternalReference:row.id});}catch{/* Preserve the unresolved collection. */}
 await db.execute({sql:"INSERT INTO clarion_project_provider_checks(id,project_id,collection_id,checked_by,provider,lookup_reference,expected_amount,currency,outcome,evidence_kind) VALUES(?,?,?,?,?,?,?,'UGX',?,'sandbox_mock')",args:[newId("pcp"),p,row.id,u,row.provider,row.provider_ref,Number(row.amount),outcome]});
 if(outcome==="successful"){
  const n=Number(row.amount),source:LedgerAccountRef={ownerType:"platform",ownerId:"platform",purpose:"collections:"+row.provider,environment:"sandbox"},key="project:provider:"+row.id;
  try{await postLedgerTransaction({kind:"clarion_project_mock_collection",idempotencyKey:key,environment:"sandbox",referenceType:"clarion_project",referenceId:p,actorId:u,postings:[{...pool(p),amount:n},{...source,amount:-n}],additionalStatements:[memberGuard(p,u),ruleGuard(r,"open"),
   stmt("UPDATE clarion_project_provider_collections SET status='settled' WHERE id=? AND project_id=? AND status IN ('pending','review') AND provider_ref=?",row.id,p,row.provider_ref),requireChangedRow,
   ...(row.pledge_id?[stmt("UPDATE clarion_project_pledges SET status='fulfilled' WHERE id=? AND project_id=? AND user_id=? AND status='pledged' AND amount=? AND restriction=?",row.pledge_id,p,row.user_id,n,row.restriction),requireChangedRow]:[]),
   stmt("INSERT INTO clarion_project_contributions(id,project_id,user_id,restriction,amount,request_key,method,pledge_id,rule_id) VALUES(?,?,?,?,?,?,'sandbox_mobile_money',?,?)",row.id,p,row.user_id,row.restriction,n,row.request_key,row.pledge_id,r.id),
   stmt("UPDATE clarion_project_funding_buckets SET confirmed=confirmed+?,available=available+? WHERE project_id=? AND restriction=?",n,n,p,row.restriction),requireChangedRow,
   journal(p,u,"mock_collection",row.id,row.restriction,n),audit(p,u,"mock_provider_settled",row.id)]});}catch{await db.execute({sql:"UPDATE clarion_project_provider_collections SET status='review' WHERE id=? AND status IN ('pending','review')",args:[row.id]});throw conflict("Mock settlement requires review. Do not retry as a new contribution.");}
 }else if(outcome==="failed"||outcome==="unknown"||outcome==="unavailable")await db.execute({sql:"UPDATE clarion_project_provider_collections SET status=? WHERE id=? AND status IN ('pending','review')",args:[outcome==="failed"?"failed":"review",row.id]});
 return c.json(safeCollection(await providerRow(p,row.id)));
}));
projectFinanceRoutes.post(base+"/spending",...customer,financial(async(c,a)=>{
 need(a,editorRoles);const p=a.p.id,u=actor(c),r=await rule(a,"open");await accepted(r,u);
 const b=await body(c,z.object({purpose:text(200),categoryId:id,restriction,amount,payee:id,requestType:z.enum(["supplier","reimbursement"]),disclosure:text(500),milestoneId:id.nullable().default(null),requiresInspection:z.boolean().default(false),requestKey:id,installmentId:id.nullable().default(null)}).strict());
 if(b.restriction&&b.restriction!==b.categoryId)throw invalid("Restricted money can only fund its own budget category.");
 if(b.requestType==="supplier"&&b.payee===u)throw invalid("A payment to yourself must be independently reviewed as reimbursement.");
 if(!await findActiveUserWithRoleById(b.payee,"customer")||!await get("SELECT id FROM clarion_project_budget_categories WHERE id=? AND project_id=?",[b.categoryId,p]))throw unavailable();
 if(b.requiresInspection&&!b.milestoneId)throw invalid("An inspection condition requires a linked milestone.");
 if(b.milestoneId&&!await get("SELECT id FROM clarion_project_milestones WHERE id=? AND project_id=?",[b.milestoneId,p]))throw unavailable();
 const installment=b.installmentId?await get<{amount_ugx:number;milestone_id:string|null;requires_inspection:number;payee_id:string;category_id:string;restriction:string;total_ugx:number}>("SELECT i.amount_ugx,i.milestone_id,i.requires_inspection,c.payee_id,c.category_id,c.restriction,c.total_ugx FROM clarion_project_supplier_installments i JOIN clarion_project_supplier_contracts c ON c.id=i.contract_id WHERE c.project_id=? AND i.id=? AND c.cancelled_at IS NULL",[p,b.installmentId]):null;
 if(b.installmentId&&(!installment||b.requestType!=="supplier"||Number(installment.amount_ugx)!==b.amount||installment.payee_id!==b.payee||installment.category_id!==b.categoryId||installment.restriction!==b.restriction||installment.milestone_id!==b.milestoneId||!!installment.requires_inspection!==b.requiresInspection))throw conflict("The staged request must match the selected contract, payee, budget and milestone conditions exactly.");
 const existing=await get<Spend&{disclosure:string}>("SELECT * FROM clarion_project_spending_requests WHERE project_id=? AND requester=? AND request_key=?",[p,u,b.requestKey]);if(existing){const linked=await get<{installment_id:string}>("SELECT installment_id FROM clarion_project_supplier_installment_requests WHERE request_id=?",[existing.id]);if((linked?.installment_id??null)!==b.installmentId||existing.purpose!==b.purpose||existing.category_id!==b.categoryId||existing.restriction!==b.restriction||Number(existing.amount)!==b.amount||existing.payee!==b.payee||existing.request_type!==b.requestType||existing.disclosure!==b.disclosure||existing.milestone_id!==b.milestoneId||!!existing.requires_inspection!==b.requiresInspection)throw conflict("Request key is already used.");return c.json({id:existing.id,requiredApprovals:existing.required_approvals});}
 const s=newId("pspend"),needed=b.requestType==="reimbursement"||(installment?Number(installment.total_ugx):b.amount)>=Number(r.threshold_ugx)?2:1;
 await batchChange([memberGuard(p,u,editorRoles),ruleGuard(r,"open"),acceptanceGuard(r,u),stmt("INSERT INTO clarion_project_spending_requests(id,project_id,requester,payee,purpose,request_key,category_id,restriction,amount,request_type,disclosure,required_approvals,rule_id,milestone_id,requires_inspection,status,group_mandate_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'requested',(SELECT mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=?))",s,p,u,b.payee,b.purpose,b.requestKey,b.categoryId,b.restriction,b.amount,b.requestType,b.disclosure,needed,r.id,b.milestoneId,b.requiresInspection?1:0,p),...(b.installmentId?[guardSql("EXISTS(SELECT 1 FROM clarion_project_supplier_installments i JOIN clarion_project_supplier_contracts c ON c.id=i.contract_id WHERE i.id=? AND c.project_id=? AND c.cancelled_at IS NULL)",b.installmentId,p),stmt("INSERT INTO clarion_project_supplier_installment_requests(installment_id,request_id) VALUES(?,?)",b.installmentId,s),stmt("DELETE FROM clarion_project_supplier_cancel_votes WHERE contract_id=(SELECT contract_id FROM clarion_project_supplier_installments WHERE id=?)",b.installmentId)]:[]),audit(p,u,"spending_requested",s)]);
 return c.json({id:s,requiredApprovals:needed},201);
}));
projectFinanceRoutes.post(base+"/spending/:requestId/vote",...customer,financial(async(c,a)=>{
 need(a,approveRoles);const p=a.p.id,u=actor(c),r=await rule(a,"open"),s=await readSpend(p,c.req.param("requestId")!);await accepted(r,u);
 if(s.requester===u||s.payee===u)throw unavailable();
 const b=await body(c,z.object({decision:z.enum(["approve","decline"]),reason:text(500),conflictFree:z.literal(true)}).strict());
 const prior=await get<{decision:string}>("SELECT decision FROM clarion_project_spending_votes WHERE request_id=? AND approver=?",[s.id,u]);if(prior){if(prior.decision!==b.decision)throw conflict("Vote already recorded.");return c.json({ok:true,status:s.status});}
 const statements:DbStatement[]=[memberGuard(p,u,approveRoles),ruleGuard(r,"open"),acceptanceGuard(r,u),
  stmt("INSERT INTO clarion_project_spending_votes(request_id,approver,decision,reason) SELECT id,?,?,? FROM clarion_project_spending_requests WHERE id=? AND project_id=? AND status='requested' AND disputed=0 AND requester!=? AND payee!=? AND (group_mandate_id IS NULL OR group_mandate_id=(SELECT mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=?))",u,b.decision,b.reason,s.id,p,u,u,p),requireChangedRow];
 if(b.decision==="decline"){statements.push(stmt("UPDATE clarion_project_spending_requests SET status='declined' WHERE id=? AND status='requested'",s.id),requireChangedRow);}
 else{
  statements.push(stmt(`UPDATE clarion_project_spending_requests AS s SET status='approved' WHERE id=? AND project_id=? AND status='requested' AND ${voteCountSql()}>=required_approvals`,s.id,p),
   stmt("UPDATE clarion_project_funding_buckets SET available=available-?,committed=committed+? WHERE project_id=? AND restriction=? AND available>=? AND EXISTS(SELECT 1 FROM clarion_project_spending_requests WHERE id=? AND status='approved')",s.amount,s.amount,p,s.restriction,s.amount,s.id),
   guardSql("changes()=1 OR EXISTS(SELECT 1 FROM clarion_project_spending_requests WHERE id=? AND status='requested')",s.id),
   stmt("UPDATE clarion_project_budget_categories SET committed=committed+? WHERE id=? AND project_id=? AND spent+committed+?<=cap AND EXISTS(SELECT 1 FROM clarion_project_spending_requests WHERE id=? AND status='approved')",s.amount,s.category_id,p,s.amount,s.id),
   guardSql("changes()=1 OR EXISTS(SELECT 1 FROM clarion_project_spending_requests WHERE id=? AND status='requested')",s.id));
 }
 statements.push(audit(p,u,"spending_"+b.decision,s.id,b.reason));await batchChange(statements);
 return c.json({ok:true,status:(await readSpend(p,s.id)).status});
}));
projectFinanceRoutes.post(base+"/spending/:requestId/pay",...customer,financial(async(c,a)=>{
 need(a,settleRoles);const p=a.p.id,u=actor(c),r=await rule(a,"open"),s=await readSpend(p,c.req.param("requestId")!);
 if(u===s.payee)throw unavailable();
 if(s.status==="paid")return c.json({status:"paid"});
 if(s.status!=="approved"||s.disputed)throw conflict("Approved, undisputed reservation required.");
 if(s.milestone_id&&!await get("SELECT id FROM clarion_project_milestones WHERE id=? AND project_id=? AND status='done'",[s.milestone_id,p]))throw conflict("The linked payment milestone is not complete.");
 const b=await body(c,z.object({confirm:z.literal(true)}).strict());void b;
 const n=Number(s.amount),key="project:payment:"+s.id,credit=await primaryWalletMovementStatements({userId:s.payee,amount:n,environment:"sandbox",type:"adjustment",note:"Sandbox project approved payment "+p,idempotencyKey:key});
 await move(p,u,"payment",s.id,s.payee,-n,key,s.restriction,[memberGuard(p,u,settleRoles),ruleGuard(r,"open"),...await creditGuards(s.payee,n),
  stmt(`UPDATE clarion_project_spending_requests AS s SET status='paid' WHERE id=? AND project_id=? AND status='approved' AND disputed=0 AND (group_mandate_id IS NULL OR group_mandate_id=(SELECT mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=s.project_id)) AND ${voteCountSql()}>=required_approvals AND NOT EXISTS(SELECT 1 FROM clarion_project_supplier_installment_requests ir JOIN clarion_project_supplier_installments i ON i.id=ir.installment_id JOIN clarion_project_supplier_contracts c ON c.id=i.contract_id WHERE ir.request_id=s.id AND (c.cancelled_at IS NOT NULL OR EXISTS(SELECT 1 FROM clarion_project_supplier_installments prior WHERE prior.contract_id=i.contract_id AND prior.sequence<i.sequence AND NOT EXISTS(SELECT 1 FROM clarion_project_supplier_installment_requests pir JOIN clarion_project_spending_requests ps ON ps.id=pir.request_id WHERE pir.installment_id=prior.id AND ps.status='paid' AND ps.disputed=0)))) AND (milestone_id IS NULL OR EXISTS(SELECT 1 FROM clarion_project_milestones m WHERE m.id=s.milestone_id AND m.project_id=s.project_id AND m.status='done')) AND (requires_inspection=0 OR EXISTS(SELECT 1 FROM clarion_project_inspections i JOIN clarion_project_members im ON im.project_id=i.project_id AND im.user_id=i.inspector_id AND im.role='inspector' AND im.status='active' WHERE i.id=(SELECT ii.id FROM clarion_project_inspections ii WHERE ii.project_id=s.project_id AND ii.milestone_id=s.milestone_id ORDER BY ii.created_at DESC,ii.rowid DESC LIMIT 1) AND i.result='accepted' AND i.inspector_id NOT IN (s.requester,s.payee)))`,s.id,p),requireChangedRow,
  stmt("UPDATE clarion_project_funding_buckets SET committed=committed-?,spent=spent+? WHERE project_id=? AND restriction=? AND committed>=?",n,n,p,s.restriction,n),requireChangedRow,
  stmt("UPDATE clarion_project_budget_categories SET committed=committed-?,spent=spent+? WHERE project_id=? AND id=? AND committed>=?",n,n,p,s.category_id,n),requireChangedRow,...(credit??[]),audit(p,u,"spending_paid",s.id)]);
 return c.json({status:(await readSpend(p,s.id)).status});
}));
projectFinanceRoutes.post(base+"/spending/:requestId/dispute",...customer,financial(async(c,a)=>{
 need(a,["owner","approver","treasurer"]);const u=actor(c),p=a.p.id,r=await rule(a,"open"),s=await readSpend(p,c.req.param("requestId")!);
 const b=await body(c,z.object({action:z.enum(["open","resolve"]),reason:text(600)}).strict());
 if(b.action==="resolve"&&(s.requester===u||s.payee===u))throw unavailable();
 await batchChange([memberGuard(p,u,["owner","approver","treasurer"]),ruleGuard(r,"open"),stmt("UPDATE clarion_project_spending_requests SET disputed=? WHERE id=? AND project_id=? AND disputed=?",b.action==="open"?1:0,s.id,p,b.action==="open"?0:1),requireChangedRow,audit(p,u,"spending_dispute_"+b.action,s.id,b.reason)]);
 return c.json({ok:true});
}));
projectFinanceRoutes.post(base+"/spending/:requestId/cancel",...customer,financial(async(c,a)=>{
 need(a,settleRoles);const p=a.p.id,u=actor(c),r=await rule(a,"open"),s=await readSpend(p,c.req.param("requestId")!);
 if(s.payee===u||s.disputed||!["requested","approved"].includes(s.status))throw conflict("Only unpaid and undisputed requests may be cancelled.");
 const b=await body(c,z.object({reason:text(500)}).strict());const n=Number(s.amount);
 await batchChange([memberGuard(p,u,settleRoles),ruleGuard(r,"open"),stmt("UPDATE clarion_project_spending_requests SET status='cancelled' WHERE id=? AND project_id=? AND status=? AND disputed=0",s.id,p,s.status),requireChangedRow,
 ...(s.status==="approved"?[stmt("UPDATE clarion_project_funding_buckets SET available=available+?,committed=committed-? WHERE project_id=? AND restriction=? AND committed>=?",n,n,p,s.restriction,n),requireChangedRow,stmt("UPDATE clarion_project_budget_categories SET committed=committed-? WHERE project_id=? AND id=? AND committed>=?",n,p,s.category_id,n),requireChangedRow]:[]),audit(p,u,"spending_cancelled",s.id,b.reason)]);
 return c.json({ok:true});
}));
const journalCount=async(p:string)=>Number((await get<{n:number}>("SELECT COUNT(*) n FROM clarion_project_finance_journal WHERE project_id=?",[p]))?.n??0);
async function closeReady(p:string,outcome:string){
 const summary=await totals(p);
 if(await get("SELECT id FROM clarion_project_restriction_changes WHERE project_id=? AND state='pending'",[p])||await get("SELECT 1 WHERE EXISTS(SELECT 1 FROM clarion_project_supplier_contracts c JOIN clarion_project_supplier_installments i ON i.contract_id=c.id WHERE c.project_id=? AND c.cancelled_at IS NULL AND NOT EXISTS(SELECT 1 FROM clarion_project_supplier_installment_requests ir JOIN clarion_project_spending_requests s ON s.id=ir.request_id WHERE ir.installment_id=i.id AND s.status='paid' AND s.disputed=0))",[p])||await get("SELECT id FROM clarion_project_revisions WHERE project_id=? AND status='pending'",[p])||!summary.balanced||summary.committed!==0||await get("SELECT id FROM clarion_project_provider_collections WHERE project_id=? AND status IN ('pending','review') LIMIT 1",[p])||await get("SELECT id FROM clarion_project_spending_requests WHERE project_id=? AND (status IN ('requested','approved') OR disputed=1) LIMIT 1",[p])||await get("SELECT id FROM clarion_project_resources WHERE project_id=? AND committed>0 LIMIT 1",[p]))throw conflict("Resolve reservations, requests, disputes and reconcile the balance before closeout.");
 if(outcome==="completed"&&await get("SELECT id FROM clarion_project_milestones WHERE project_id=? AND status!='done' LIMIT 1",[p]))throw conflict("Resolve outstanding milestones before completion.");
 return summary;
}
projectFinanceRoutes.post(base+"/close-vote",...customer,financial(async(c,a)=>{
 need(a,["approver"]);const p=a.p.id,u=actor(c),r=await rule(a,"open");await accepted(r,u);
 const b=await body(c,z.object({outcome:z.enum(["completed","cancelled"])}).strict());await closeReady(p,b.outcome);
 await batchChange([memberGuard(p,u,["approver"]),ruleGuard(r,"open"),acceptanceGuard(r,u),stmt("INSERT INTO clarion_project_close_votes(project_id,approver,journal_count,outcome) VALUES(?,?,(SELECT COUNT(*) FROM clarion_project_finance_journal WHERE project_id=?),?) ON CONFLICT(project_id,approver) DO UPDATE SET journal_count=excluded.journal_count,outcome=excluded.outcome",p,u,p,b.outcome),audit(p,u,"close_vote",r.id,b.outcome)]);
 return c.json({ok:true});
}));
projectFinanceRoutes.post(base+"/prepare-close",...customer,financial(async(c,a)=>{
 owner(a);const p=a.p.id,u=actor(c),r=await rule(a,"open");
 const b=await body(c,z.object({outcome:z.enum(["completed","cancelled"]),reason:text(600),assetOwner:z.string().trim().max(200).default(""),maintenance:z.string().trim().max(600).default("")}).strict());const summary=await closeReady(p,b.outcome),count=await journalCount(p);
 const refunds:DbStatement[]=[];
 for(const bucket of summary.buckets){
  const remaining=Number(bucket.available);if(!remaining)continue;
  const contributions=(await db.execute({sql:"SELECT c.id,c.user_id,c.amount FROM clarion_project_contributions c LEFT JOIN clarion_project_contribution_allocations a ON a.contribution_id=c.id WHERE c.project_id=? AND COALESCE(a.restriction,c.restriction)=? ORDER BY c.id",args:[p,String(bucket.restriction)]})).rows;
  const total=contributions.reduce((n,row)=>n+BigInt(Number(row.amount)),0n);if(total===0n)throw conflict("No eligible funding source.");
  const parts=contributions.map(row=>({row,amount:BigInt(remaining)*BigInt(Number(row.amount))/total,remainder:BigInt(remaining)*BigInt(Number(row.amount))%total}));
  let residual=BigInt(remaining)-parts.reduce((n,x)=>n+x.amount,0n);parts.sort((a,b)=>a.remainder===b.remainder?String(a.row.id).localeCompare(String(b.row.id)):a.remainder>b.remainder?-1:1);
  for(const part of parts){if(residual>0n){part.amount++;residual--;}if(part.amount>0n)refunds.push(stmt("INSERT INTO clarion_project_refunds(id,project_id,contribution_id,recipient,restriction,amount,status) VALUES(?,?,?,?,?,?,'pending')",newId("pref"),p,String(part.row.id),String(part.row.user_id),String(bucket.restriction),Number(part.amount)));}
 }
 await batchChange([memberGuard(p,u,["owner"]),ruleGuard(r,"open"),guardSql("(SELECT COUNT(*) FROM clarion_project_finance_journal WHERE project_id=?)=?",p,count),
  guardSql(`(SELECT COUNT(*) FROM clarion_project_close_votes v JOIN clarion_projects p ON p.id=v.project_id LEFT JOIN clarion_project_members m ON m.project_id=p.id AND m.user_id=v.approver AND m.status='active' JOIN users voter ON voter.id=v.approver AND voter.status='active' JOIN clarion_project_finance_acceptance f ON f.user_id=v.approver AND f.rule_id=? WHERE v.project_id=? AND v.journal_count=? AND v.outcome=? AND m.role='approver')>=2`,r.id,p,count,b.outcome),
  guardSql("NOT EXISTS(SELECT 1 FROM clarion_project_spending_requests WHERE project_id=? AND (status IN ('requested','approved') OR disputed=1)) AND NOT EXISTS(SELECT 1 FROM clarion_project_resources WHERE project_id=? AND committed>0) AND NOT EXISTS(SELECT 1 FROM clarion_project_provider_collections WHERE project_id=? AND status IN ('pending','review')) AND NOT EXISTS(SELECT 1 FROM clarion_project_revisions WHERE project_id=? AND status='pending') AND NOT EXISTS(SELECT 1 FROM clarion_project_restriction_changes WHERE project_id=? AND state='pending') AND NOT EXISTS(SELECT 1 FROM clarion_project_supplier_contracts c JOIN clarion_project_supplier_installments i ON i.contract_id=c.id WHERE c.project_id=? AND c.cancelled_at IS NULL AND NOT EXISTS(SELECT 1 FROM clarion_project_supplier_installment_requests ir JOIN clarion_project_spending_requests s ON s.id=ir.request_id WHERE ir.installment_id=i.id AND s.status='paid' AND s.disputed=0))",p,p,p,p,p,p),
  ...(b.outcome==="completed"?[guardSql("NOT EXISTS(SELECT 1 FROM clarion_project_milestones WHERE project_id=? AND status!='done')",p)]:[]),
  stmt("UPDATE clarion_project_finance_rules SET status='closing' WHERE id=? AND status='open'",r.id),requireChangedRow,
  stmt("UPDATE clarion_projects SET status='paused',closeout_note=?,asset_owner=?,maintenance_note=? WHERE id=? AND status='active'",b.reason,b.assetOwner||null,b.maintenance||null,p),requireChangedRow,
  ...refunds,stmt("UPDATE clarion_project_pledges SET status='cancelled' WHERE project_id=? AND status='pledged'",p),audit(p,u,"close_prepared",r.id,b.outcome)]);
 return c.json({status:"closing",refunds:refunds.length});
}));
projectFinanceRoutes.post(base+"/refunds/:refundId/settle",...customer,financial(async(c,a)=>{
 need(a,settleRoles);const p=a.p.id,u=actor(c),r=await rule(a,"closing");
 const refund=await get<{id:string;recipient:string;restriction:string;amount:number;status:string}>("SELECT id,recipient,restriction,amount,status FROM clarion_project_refunds WHERE id=? AND project_id=?",[c.req.param("refundId")!,p]);if(!refund)throw unavailable();
 if(refund.status==="settled")return c.json({status:"settled"});
 await body(c,z.object({confirm:z.literal(true)}).strict());const n=Number(refund.amount),key="project:refund:"+refund.id,credit=await primaryWalletMovementStatements({userId:refund.recipient,amount:n,environment:"sandbox",type:"adjustment",note:"Sandbox project contribution refund "+p,idempotencyKey:key});
 await move(p,u,"refund",refund.id,refund.recipient,-n,key,refund.restriction,[memberGuard(p,u,settleRoles),ruleGuard(r,"closing"),...await creditGuards(refund.recipient,n),stmt("UPDATE clarion_project_refunds SET status='settled' WHERE id=? AND project_id=? AND status='pending'",refund.id,p),requireChangedRow,stmt("UPDATE clarion_project_funding_buckets SET available=available-?,refunded=refunded+? WHERE project_id=? AND restriction=? AND available>=?",n,n,p,refund.restriction,n),requireChangedRow,...(credit??[]),audit(p,u,"refund_settled",refund.id)]);
 return c.json({status:"settled"});
}));
projectFinanceRoutes.post(base+"/finish-close",...customer,financial(async(c,a)=>{
 owner(a);const p=a.p.id,u=actor(c),r=await rule(a,"closing"),summary=await totals(p);
 if(!summary.balanced||summary.available!==0||summary.committed!==0||await get("SELECT id FROM clarion_project_refunds WHERE project_id=? AND status='pending' LIMIT 1",[p]))throw conflict("All eligible refunds must settle and balances reconcile before closure.");
 const row=await get<{details:string}>("SELECT details FROM clarion_project_audit WHERE project_id=? AND action='close_prepared' ORDER BY created_at DESC LIMIT 1",[p]);
 const status=row?.details==="cancelled"?"cancelled":"completed";
 await batchChange([memberGuard(p,u,["owner"]),ruleGuard(r,"closing"),guardSql("NOT EXISTS(SELECT 1 FROM clarion_project_refunds WHERE project_id=? AND status='pending') AND NOT EXISTS(SELECT 1 FROM clarion_project_funding_buckets WHERE project_id=? AND (available!=0 OR committed!=0))",p,p),stmt("UPDATE clarion_project_finance_rules SET status='closed' WHERE id=? AND status='closing'",r.id),requireChangedRow,stmt("UPDATE clarion_projects SET status=? WHERE id=? AND status='paused'",status,p),requireChangedRow,audit(p,u,"finance_closed",r.id,status)]);
 return c.json({status});
}));

// Restriction change is a transfer of allocation only within the same project pool.
// Both categories must be pristine (no spending, reservations, refunds or pending
// provider outcomes); explicitly approved by all members and affected contributors.
const redirectPath=base+"/restriction-changes";
type Redirect={id:string;source_category:string;target_category:string;amount:number;state:string;journal_count:number;group_mandate_id:string|null;source_label:string;target_label:string;reason:string};
const effective="COALESCE(a.restriction,c.restriction)";
async function redirectPreflight(p:string,source:string,target:string){
 if(source===target)throw invalid("Select two different designated budget categories.");
 const sourceRow=await get<{label:string;available:number;confirmed:number;committed:number;spent:number;refunded:number;cap:number}>("SELECT cat.label,cat.cap,b.available,b.confirmed,b.committed,b.spent,b.refunded FROM clarion_project_budget_categories cat JOIN clarion_project_funding_buckets b ON b.project_id=cat.project_id AND b.restriction=cat.id WHERE cat.project_id=? AND cat.id=?",[p,source]);
 const targetRow=await get<{label:string;available:number;confirmed:number;committed:number;spent:number;refunded:number;cap:number}>("SELECT cat.label,cat.cap,b.available,b.confirmed,b.committed,b.spent,b.refunded FROM clarion_project_budget_categories cat JOIN clarion_project_funding_buckets b ON b.project_id=cat.project_id AND b.restriction=cat.id WHERE cat.project_id=? AND cat.id=?",[p,target]);
 if(!sourceRow||!targetRow)throw unavailable();
 for(const row of [sourceRow,targetRow])if(Number(row.committed)||Number(row.spent)||Number(row.refunded)||Number(row.available)!==Number(row.confirmed))throw conflict("Both restriction buckets must be untouched by spending or refunds.");
 if(!sourceRow.available||Number(sourceRow.available)+Number(targetRow.available)>Number(targetRow.cap))throw conflict("Redirected money must fit in the destination category cap.");
 if(await get("SELECT id FROM clarion_project_spending_requests WHERE project_id=? AND (category_id IN (?,?) OR restriction IN (?,?)) AND (status IN ('requested','approved') OR disputed=1)",[p,source,target,source,target]))throw conflict("Resolve pending spending and disputes first.");
 if(await get("SELECT id FROM clarion_project_provider_collections WHERE project_id=? AND restriction IN (?,?) AND status IN ('pending','review')",[p,source,target]))throw conflict("Resolve provider outcome first.");
 if(await get("SELECT c.id FROM clarion_project_contributions c LEFT JOIN clarion_project_contribution_allocations a ON a.contribution_id=c.id WHERE c.project_id=? AND "+effective+" IN (?,?) AND c.method!='sandbox_wallet'",[p,source,target]))throw conflict("Only original sandbox wallet contributions are supported in this redirection.");
 return {sourceRow,targetRow};
}
projectFinanceRoutes.get(redirectPath,...customer,financial(async(c,a)=>{
 const p=a.p.id,u=actor(c),rows=(await db.execute({sql:`SELECT r.id,r.source_label,r.target_label,r.amount,r.reason,r.state,r.created_at,
 (SELECT COUNT(*) FROM clarion_project_restriction_votes v WHERE v.change_id=r.id) total,
 (SELECT COUNT(*) FROM clarion_project_restriction_votes v WHERE v.change_id=r.id AND v.decision='approve') approved,
 (SELECT decision FROM clarion_project_restriction_votes v WHERE v.change_id=r.id AND v.user_id=?) my_vote
 FROM clarion_project_restriction_changes r WHERE r.project_id=? ORDER BY r.created_at DESC`,args:[u,p]})).rows;
 return c.json({changes:rows});
}));
projectFinanceRoutes.post(redirectPath,...customer,financial(async(c,a)=>{
 owner(a);const p=a.p.id,u=actor(c),r=await rule(a,"open");
 const b=await body(c,z.object({sourceCategory:id,targetCategory:id,reason:text(600),confirmAffectedDisclosure:z.literal(true)}).strict());
 const {sourceRow,targetRow}=await redirectPreflight(p,b.sourceCategory,b.targetCategory),count=await journalCount(p),change=newId("predir"),n=Number(sourceRow.available);
 const binding=await get<{mandate_id:string}>("SELECT mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=?",[p]);
 await batchChange([memberGuard(p,u,["owner"]),ruleGuard(r,"open"),guardSql("(SELECT COUNT(*) FROM clarion_project_finance_journal WHERE project_id=?)=?",p,count),
 stmt("INSERT INTO clarion_project_restriction_changes(id,project_id,proposed_by,source_category,target_category,source_label,target_label,amount,reason,journal_count,group_mandate_id,state) VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending')",change,p,u,b.sourceCategory,b.targetCategory,sourceRow.label,targetRow.label,n,b.reason,count,binding?.mandate_id??null),
 stmt("INSERT INTO clarion_project_restriction_votes(change_id,user_id,role_snapshot) SELECT ?,user_id,role FROM clarion_project_members WHERE project_id=? AND status='active'",change,p),
 stmt("INSERT INTO clarion_project_restriction_votes(change_id,user_id,role_snapshot) VALUES(?,?,'owner')",change,u),
 stmt(`INSERT INTO clarion_project_restriction_votes(change_id,user_id,role_snapshot,affected_amount) SELECT ?,c.user_id,'contributor',SUM(c.amount) FROM clarion_project_contributions c LEFT JOIN clarion_project_contribution_allocations a ON a.contribution_id=c.id WHERE c.project_id=? AND ${effective} IN (?,?) GROUP BY c.user_id ON CONFLICT(change_id,user_id) DO UPDATE SET affected_amount=excluded.affected_amount`,change,p,b.sourceCategory,b.targetCategory),audit(p,u,"restriction_change_proposed",change)]);
 return c.json({id:change},201);
}));
// An affected former group member can consent or decline without opening the
// private project. This is deliberately a separate self-only decision inbox.
projectFinanceRoutes.get("/clarion/projects/my-restriction-decisions/list",...customer,protectedRoute(async c=>{
 if(!await hasTable("clarion_project_restriction_votes")||!await hasTable("clarion_project_restriction_changes"))throw unavailable();
 const rows=(await db.execute({sql:`SELECT r.id,r.source_label,r.target_label,r.reason,r.state,v.affected_amount,v.decision FROM clarion_project_restriction_votes v JOIN clarion_project_restriction_changes r ON r.id=v.change_id JOIN clarion_projects p ON p.id=r.project_id WHERE v.user_id=? AND p.environment='sandbox' ORDER BY r.created_at DESC LIMIT 100`,args:[actor(c)]})).rows;
 return c.json({decisions:rows,sandbox:true});
}));
projectFinanceRoutes.post("/clarion/projects/restriction-decision/:changeId/vote",...customer,protectedRoute(async c=>{
 if(!await hasTable("clarion_project_restriction_votes")||!await hasTable("clarion_project_restriction_changes"))throw unavailable();const u=actor(c),r=c.req.param("changeId")!,b=await body(c,z.object({decision:z.enum(["approve","decline"]),confirmExactPurpose:z.literal(true)}).strict());
 const row=await get<{project_id:string}>("SELECT r.project_id FROM clarion_project_restriction_changes r JOIN clarion_project_restriction_votes v ON v.change_id=r.id AND v.user_id=? JOIN clarion_projects p ON p.id=r.project_id AND p.environment='sandbox' WHERE r.id=? AND r.state='pending'",[u,r]);if(!row)throw unavailable();
 await batchChange([stmt("UPDATE clarion_project_restriction_votes SET decision=?,voted_at=datetime('now') WHERE change_id=? AND user_id=? AND decision IS NULL AND EXISTS(SELECT 1 FROM clarion_project_restriction_changes WHERE id=? AND state='pending')",b.decision,r,u,r),requireChangedRow,
 ...(b.decision==="decline"?[stmt("UPDATE clarion_project_restriction_changes SET state='declined',resolved_at=datetime('now') WHERE id=? AND state='pending'",r),requireChangedRow]:[]),audit(row.project_id,u,"restriction_change_"+b.decision,r)]);
 return c.json({ok:true});
}));
projectFinanceRoutes.post(redirectPath+"/:changeId/apply",...customer,financial(async(c,a)=>{
 owner(a);const p=a.p.id,u=actor(c),r=await rule(a,"open"),change=c.req.param("changeId")!;
 const v=await get<Redirect>("SELECT * FROM clarion_project_restriction_changes WHERE id=? AND project_id=? AND state='pending'",[change,p]);if(!v)throw unavailable();
 const {sourceRow,targetRow}=await redirectPreflight(p,v.source_category,v.target_category),n=Number(v.amount),source=v.source_category,target=v.target_category;
 if(Number(sourceRow.available)!==n)throw conflict("The original restricted balance changed; cancel and repropose.");
 const oldCount=Number(v.journal_count);
 await batchChange([memberGuard(p,u,["owner"]),ruleGuard(r,"open"),guardSql("(SELECT COUNT(*) FROM clarion_project_finance_journal WHERE project_id=?)=?",p,oldCount),
 guardSql("COALESCE((SELECT mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=?),'')=COALESCE(?, '')",p,v.group_mandate_id),
 guardSql(`NOT EXISTS(SELECT 1 FROM clarion_project_restriction_votes WHERE change_id=? AND (decision IS NULL OR decision!='approve'))
 AND EXISTS(SELECT 1 FROM clarion_project_restriction_votes WHERE change_id=? AND user_id=? AND role_snapshot='owner')
 AND NOT EXISTS(SELECT 1 FROM clarion_project_members m WHERE m.project_id=? AND m.status='active' AND NOT EXISTS(SELECT 1 FROM clarion_project_restriction_votes v WHERE v.change_id=? AND v.user_id=m.user_id AND v.role_snapshot=m.role))
 AND NOT EXISTS(SELECT 1 FROM clarion_project_restriction_votes v WHERE v.change_id=? AND v.role_snapshot NOT IN ('owner','contributor') AND NOT EXISTS(SELECT 1 FROM clarion_project_members m WHERE m.project_id=? AND m.user_id=v.user_id AND m.status='active' AND m.role=v.role_snapshot))`,change,change,u,p,change,change,p),
 guardSql("NOT EXISTS(SELECT 1 FROM clarion_project_spending_requests WHERE project_id=? AND (category_id IN (?,?) OR restriction IN (?,?)) AND (status IN ('requested','approved') OR disputed=1)) AND NOT EXISTS(SELECT 1 FROM clarion_project_provider_collections WHERE project_id=? AND restriction IN (?,?) AND status IN ('pending','review'))",p,source,target,source,target,p,source,target),
 guardSql(`(SELECT COALESCE(SUM(c.amount),0) FROM clarion_project_contributions c LEFT JOIN clarion_project_contribution_allocations a ON a.contribution_id=c.id WHERE c.project_id=? AND ${effective}=?)=? AND (SELECT COALESCE(SUM(c.amount),0) FROM clarion_project_contributions c LEFT JOIN clarion_project_contribution_allocations a ON a.contribution_id=c.id WHERE c.project_id=? AND ${effective}=?)=?`,p,source,n,p,target,Number(targetRow.available)),
 stmt("UPDATE clarion_project_restriction_changes SET state='applied',resolved_at=datetime('now') WHERE id=? AND project_id=? AND state='pending'",change,p),requireChangedRow,
 stmt("UPDATE clarion_project_funding_buckets SET confirmed=confirmed+?,available=available+? WHERE project_id=? AND restriction=? AND spent=0 AND committed=0 AND refunded=0 AND available=confirmed AND available=? AND available+? <= (SELECT cap FROM clarion_project_budget_categories WHERE id=? AND project_id=?)",n,n,p,target,Number(targetRow.available),n,target,p),requireChangedRow,
 stmt("UPDATE clarion_project_funding_buckets SET confirmed=0,available=0 WHERE project_id=? AND restriction=? AND available=? AND confirmed=? AND committed=0 AND spent=0 AND refunded=0",p,source,n,n),requireChangedRow,
 stmt(`INSERT INTO clarion_project_allocation_history(change_id,contribution_id,old_restriction,new_restriction,amount) SELECT ?,c.id,?,?,c.amount FROM clarion_project_contributions c LEFT JOIN clarion_project_contribution_allocations a ON a.contribution_id=c.id WHERE c.project_id=? AND ${effective}=?`,change,source,target,p,source),
 stmt("INSERT INTO clarion_project_contribution_allocations(contribution_id,restriction,change_id) SELECT contribution_id,new_restriction,change_id FROM clarion_project_allocation_history WHERE change_id=? ON CONFLICT(contribution_id) DO UPDATE SET restriction=excluded.restriction,change_id=excluded.change_id",change),
 journal(p,u,"restriction_redirect",change,source,0),audit(p,u,"restriction_change_applied",change)]);
 return c.json({ok:true});
}));
projectFinanceRoutes.post(redirectPath+"/:changeId/cancel",...customer,financial(async(c,a)=>{
 owner(a);const p=a.p.id,u=actor(c),r=c.req.param("changeId")!,b=await body(c,z.object({reason:text(600)}).strict());
 await batchChange([memberGuard(p,u,["owner"]),stmt("UPDATE clarion_project_restriction_changes SET state='cancelled',resolved_at=datetime('now') WHERE id=? AND project_id=? AND state='pending'",r,p),requireChangedRow,audit(p,u,"restriction_change_cancelled",r,b.reason)]);
 return c.json({ok:true});
}));

// A supervised case is a durable request for review, never a payment or
// authority override. Current membership is deliberately not required to
// preserve original contributors' private receipt and recovery rights.
const recoveryBase="/clarion/projects/recovery";
async function recoveryReady(){for(const t of ["clarion_project_recovery_cases","clarion_project_recovery_events",...financeTables])if(!await hasTable(t))throw unavailable();}
const recoveryQuery=`SELECT p.id AS project_id,c.user_id AS claimant_id,
 SUM(c.amount) AS contributed,
 COALESCE(SUM(CASE WHEN f.status='settled' THEN f.amount ELSE 0 END),0) AS refunded,
 COALESCE(SUM(CASE WHEN f.status='pending' THEN f.amount ELSE 0 END),0) AS pending,
 CASE WHEN (${boundGroupSql}) THEN 1 ELSE 0 END AS authority_valid,
 CASE WHEN EXISTS(SELECT 1 FROM clarion_project_finance_rules r WHERE r.project_id=p.id AND r.status='closed') AND NOT EXISTS(SELECT 1 FROM clarion_project_funding_buckets f WHERE f.project_id=p.id AND (f.available!=0 OR f.committed!=0)) AND NOT EXISTS(SELECT 1 FROM clarion_project_refunds f WHERE f.project_id=p.id AND f.status='pending') THEN 1 ELSE 0 END AS settled_closed,
 CASE WHEN
 (SELECT COALESCE(SUM(available+committed),0) FROM clarion_project_funding_buckets WHERE project_id=p.id)=
 (SELECT COALESCE(SUM(amount),0) FROM clarion_project_finance_journal WHERE project_id=p.id)
 AND (SELECT COALESCE(SUM(amount),0) FROM clarion_project_finance_journal WHERE project_id=p.id)=
 (SELECT COALESCE(SUM(e.amount),0) FROM ledger_accounts a LEFT JOIN ledger_entries e ON e.account_id=a.id WHERE a.owner_type='platform' AND a.purpose='clarion-project:'||p.id AND a.environment='sandbox' AND a.currency='UGX')
 THEN 1 ELSE 0 END AS balanced
 FROM clarion_projects p JOIN clarion_project_group_finance_bindings b ON b.project_id=p.id
 JOIN clarion_project_contributions c ON c.project_id=p.id
 LEFT JOIN clarion_project_refunds f ON f.contribution_id=c.id AND f.recipient=c.user_id
 WHERE p.environment='sandbox' AND p.group_id IS NOT NULL GROUP BY p.id,c.user_id`;
type RecoveryFacts={project_id:string;claimant_id:string;contributed:number;refunded:number;pending:number;authority_valid:number;balanced:number};
const facts=(p:string,u:string)=>get<RecoveryFacts>("SELECT * FROM ("+recoveryQuery+") WHERE project_id=? AND claimant_id=?",[p,u]);
const blockedRecovery="((authority_valid=0 AND NOT settled_closed) OR balanced=0 OR pending>0)";
projectFinanceRoutes.get(recoveryBase+"/my-cases",...customer,protectedRoute(async c=>{
 await recoveryReady();const u=actor(c);
 const cases=(await db.execute({sql:"SELECT id,project_id,reason,original_contributed,original_refunded,original_pending,state,created_at FROM clarion_project_recovery_cases WHERE claimant_id=? ORDER BY created_at DESC LIMIT 100",args:[u]})).rows;
 const eligible=(await db.execute({sql:"SELECT project_id,contributed,refunded,pending FROM ("+recoveryQuery+") WHERE claimant_id=? AND "+blockedRecovery+" LIMIT 100",args:[u]})).rows;
 const events=(await db.execute({sql:"SELECT e.case_id,e.state,e.reason,e.created_at FROM clarion_project_recovery_events e JOIN clarion_project_recovery_cases k ON k.id=e.case_id WHERE k.claimant_id=? ORDER BY e.created_at,e.id LIMIT 200",args:[u]})).rows;
 return c.json({cases,eligible,events,sandbox:true});
}));
projectFinanceRoutes.post(recoveryBase+"/:projectId/submit",...customer,protectedRoute(async c=>{
 await recoveryReady();const p=c.req.param("projectId")!,u=actor(c),b=await body(c,z.object({reason:text(800),confirmSyntheticOnly:z.literal(true)}).strict());
 const snapshot=await facts(p,u);if(!snapshot)throw unavailable();
 const existing=await get<{id:string}>("SELECT id FROM clarion_project_recovery_cases WHERE project_id=? AND claimant_id=? AND state!='verified_existing_resolution'",[p,u]);
 if(existing)return c.json({id:existing.id},200);
 const key=newId("prcase");
 await batchChange([stmt(`INSERT INTO clarion_project_recovery_cases(id,project_id,claimant_id,reason,original_contributed,original_refunded,original_pending,original_authority_valid,original_balanced)
 SELECT ?,project_id,claimant_id,?,contributed,refunded,pending,authority_valid,balanced FROM (${recoveryQuery}) WHERE project_id=? AND claimant_id=? AND ${blockedRecovery}`,key,b.reason,p,u),requireChangedRow,audit(p,u,"recovery_case_submitted",key)]);
 return c.json({id:key},201);
}));
const recoveryReview=[requireAuth,requireRole("admin"),requirePermission("payments.manage")] as const;
projectFinanceRoutes.get(recoveryBase+"/admin-queue",...recoveryReview,protectedRoute(async c=>{
 await recoveryReady();const rows=(await db.execute({sql:`SELECT k.id,k.project_id,k.claimant_id,k.reason,k.original_contributed,k.original_refunded,k.original_pending,k.original_authority_valid,k.original_balanced,k.state,k.created_at,f.authority_valid,f.balanced,f.refunded,f.pending FROM clarion_project_recovery_cases k LEFT JOIN (${recoveryQuery}) f ON f.project_id=k.project_id AND f.claimant_id=k.claimant_id ORDER BY k.created_at DESC LIMIT 100`,args:[]})).rows;
 return c.json({cases:rows,sandbox:true});
}));
projectFinanceRoutes.post(recoveryBase+"/:caseId/review",...recoveryReview,protectedRoute(async c=>{
 await recoveryReady();const key=c.req.param("caseId")!,u=actor(c),b=await body(c,z.object({state:z.enum(["under_review","awaiting_authority","referred","verified_existing_resolution"]),reason:text(800),confirmSyntheticOnly:z.literal(true)}).strict());
 const k=await get<{project_id:string;claimant_id:string;state:string;original_refunded:number;original_pending:number}>("SELECT * FROM clarion_project_recovery_cases WHERE id=?",[key]);if(!k)throw unavailable();
 if(k.state==="verified_existing_resolution")throw conflict("Resolved cases retain their review history.");
 const resolved=b.state==="verified_existing_resolution";
 await batchChange([stmt(`UPDATE clarion_project_recovery_cases SET state=? WHERE id=? AND state=? ${resolved?`AND EXISTS(SELECT 1 FROM (${recoveryQuery}) f WHERE f.project_id=clarion_project_recovery_cases.project_id AND f.claimant_id=clarion_project_recovery_cases.claimant_id AND (f.authority_valid=1 OR f.settled_closed=1) AND f.balanced=1 AND f.pending=0 AND f.refunded>=clarion_project_recovery_cases.original_refunded+clarion_project_recovery_cases.original_pending)`:""}`,b.state,key,k.state),requireChangedRow,
 stmt("INSERT INTO clarion_project_recovery_events(id,case_id,reviewer_id,state,reason) VALUES(?,?,?,?,?)",newId("prcevent"),key,u,b.state,b.reason),audit(k.project_id,u,"recovery_case_reviewed",key,b.state)]);
 return c.json({ok:true,sandbox:true});
}));

// Private Project appeals are not native public Causes. They expose a curated
// invitation to accepted project participants and attach attribution to the
// canonical wallet contribution in the same transaction; no second debit,
// donation/escrow record, or cause-raised counter is created.
const appealPath=base+"/appeals";
async function appealRead(p:string,u:string,ownerView:boolean){
 const rows=(await db.execute({sql:`SELECT a.id,a.title,a.summary,a.restriction,a.target_ugx,CASE WHEN COALESCE(a.group_mandate_id,'')=COALESCE((SELECT mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=a.project_id),'') THEN a.status ELSE 'authority_changed' END AS status,a.created_at,
 (SELECT COALESCE(SUM(c.amount),0) FROM clarion_project_contributions c WHERE c.appeal_id=a.id AND c.user_id=?) own_contributed,
 CASE WHEN ?=1 THEN (SELECT COALESCE(SUM(c.amount),0) FROM clarion_project_contributions c WHERE c.appeal_id=a.id) ELSE NULL END AS confirmed_total
 FROM clarion_project_appeals a WHERE a.project_id=? AND (?=1 OR EXISTS(SELECT 1 FROM clarion_project_appeal_invites i WHERE i.appeal_id=a.id AND i.user_id=? AND i.revoked_at IS NULL)) ORDER BY a.created_at DESC LIMIT 100`,args:[u,ownerView?1:0,p,ownerView?1:0,u]})).rows;
 const invites=ownerView?(await db.execute({sql:"SELECT i.appeal_id,i.user_id,i.revoked_at FROM clarion_project_appeal_invites i JOIN clarion_project_appeals a ON a.id=i.appeal_id WHERE a.project_id=?",args:[p]})).rows:[];
 return {appeals:rows,invites,sandbox:true,nativeCampaign:false};
}
projectFinanceRoutes.get(appealPath,...customer,financial(async(c,a)=>{
 const r=await rule(a),u=actor(c);await accepted(r,u);return c.json(await appealRead(a.p.id,u,a.role==="owner"));
}));
projectFinanceRoutes.post(appealPath,...customer,financial(async(c,a)=>{
 owner(a);const r=await rule(a,"open"),p=a.p.id,u=actor(c),b=await body(c,z.object({title:text(120),summary:text(500),restriction,targetUgx:amount,confirmInviteOnly:z.literal(true),confirmCanonicalProjectFunding:z.literal(true)}).strict()),appeal=newId("pap");
 if(a.p.status!=="active")throw conflict("The project is not active.");
 if(!await get("SELECT restriction FROM clarion_project_funding_buckets WHERE project_id=? AND restriction=?",[p,b.restriction]))throw invalid("Choose an existing approved funding restriction.");
 await batchChange([memberGuard(p,u,["owner"]),ruleGuard(r,"open"),guardSql("EXISTS(SELECT 1 FROM clarion_projects p WHERE p.id=? AND p.owner_id=? AND p.status='active')",p,u),
 stmt("INSERT INTO clarion_project_appeals(id,project_id,owner_id,rule_id,title,summary,restriction,target_ugx,group_mandate_id) VALUES(?,?,?,?,?,?,?,?,(SELECT mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=?))",appeal,p,u,r.id,b.title,b.summary,b.restriction,b.targetUgx,p),audit(p,u,"private_project_appeal_created",appeal)]);
 return c.json({id:appeal,nativeCampaign:false},201);
}));
projectFinanceRoutes.post(appealPath+"/:appealId/invite",...customer,financial(async(c,a)=>{
 owner(a);const r=await rule(a,"open"),p=a.p.id,u=actor(c),appeal=c.req.param("appealId")!,b=await body(c,z.object({userId:id,confirmPreviewAudience:z.literal(true)}).strict());
 await batchChange([memberGuard(p,u,["owner"]),ruleGuard(r,"open"),guardSql(`EXISTS(SELECT 1 FROM clarion_project_appeals a JOIN clarion_projects p ON p.id=a.project_id AND p.owner_id=a.owner_id AND p.status='active' WHERE a.id=? AND a.project_id=? AND a.owner_id=? AND a.status='active' AND a.rule_id=? AND COALESCE(a.group_mandate_id,'')=COALESCE((SELECT mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=a.project_id),''))`,appeal,p,u,r.id),
 guardSql(`EXISTS(SELECT 1 FROM clarion_project_members m JOIN users usr ON usr.id=m.user_id AND usr.status='active' JOIN clarion_project_finance_acceptance f ON f.rule_id=? AND f.user_id=m.user_id WHERE m.project_id=? AND m.user_id=? AND m.status='active')`,r.id,p,b.userId),
 stmt("INSERT INTO clarion_project_appeal_invites(appeal_id,user_id) VALUES(?,?) ON CONFLICT(appeal_id,user_id) DO UPDATE SET revoked_at=NULL,invited_at=datetime('now') WHERE clarion_project_appeal_invites.revoked_at IS NOT NULL",appeal,b.userId),audit(p,u,"private_appeal_invited",appeal,b.userId)]);
 return c.json({ok:true});
}));
projectFinanceRoutes.post(appealPath+"/:appealId/revoke",...customer,financial(async(c,a)=>{
 owner(a);const p=a.p.id,u=actor(c),appeal=c.req.param("appealId")!,b=await body(c,z.object({userId:id}).strict());
 await batchChange([memberGuard(p,u,["owner"]),stmt("UPDATE clarion_project_appeal_invites SET revoked_at=datetime('now') WHERE appeal_id=? AND user_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM clarion_project_appeals a WHERE a.id=? AND a.project_id=? AND a.owner_id=?)",appeal,b.userId,appeal,p,u),requireChangedRow,audit(p,u,"private_appeal_invite_revoked",appeal,b.userId)]);
 return c.json({ok:true});
}));
projectFinanceRoutes.post(appealPath+"/:appealId/close",...customer,financial(async(c,a)=>{
 owner(a);const p=a.p.id,u=actor(c),appeal=c.req.param("appealId")!;
 await body(c,z.object({confirm:z.literal(true)}).strict());await batchChange([memberGuard(p,u,["owner"]),stmt("UPDATE clarion_project_appeals SET status='closed',closed_at=datetime('now') WHERE id=? AND project_id=? AND owner_id=? AND status='active'",appeal,p,u),requireChangedRow,audit(p,u,"private_appeal_closed",appeal)]);
 return c.json({ok:true});
}));
