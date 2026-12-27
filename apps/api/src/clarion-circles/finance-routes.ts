import { Hono, type Context } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { getPlatformEnvironment,getSetting,setSetting } from "../lib/settings.js";
import { hasTable } from "../lib/schema.js";
import { CircleMeetingError } from "./service.js";
import * as finance from "./finance.js";
import * as governance from "./finance-governance.js";
import * as elections from "./elections.js";
import * as offline from "./offline.js";
import * as fines from "./fines.js";
import * as shortMenu from "./short-menu.js";
import { registerCircleOptionalFeatureRoutes, circleLiveFinanceAllowed } from "./optional-features.js";
import { circleElectionOffices } from "@peebee/shared";
export const circleFinanceRoutes = new Hono();
const base="/clarion/circles/:circleId/finance";
const cycle=base+"/:cycleId";
const electionBase="/clarion/circles/:circleId/elections";
const amount=z.number().int().positive().max(1_000_000_000);
const requestKey=z.string().trim().min(8).max(100);
const create=z.object({name:z.string().trim().min(2).max(100),sharePrice:amount,maxLoanMultiple:z.number().int().min(1).max(10),reserveAmount:z.number().int().min(0).max(1_000_000_000),interestBps:z.number().int().min(0).max(10000).optional(),loanTermDays:z.number().int().min(1).max(365).optional(),loanApprovalCount:z.number().int().min(2).max(6).optional(),requireLeadership:z.boolean().optional(),maxInstallments:z.number().int().min(1).max(12).optional(),fineRules:z.array(z.object({label:z.string().trim().min(3).max(80),amountUgx:z.number().int().min(1).max(1000000)}).strict()).max(8).optional()}).strict();
const collection=z.discriminatedUnion("kind",[
 z.object({kind:z.literal("shares"),shares:amount,requestKey,policyVersion:z.string().regex(/^\d+:\d+:\d+$/).optional(),method:z.enum(["wallet","mobile_money"]),msisdn:z.string().trim().min(9).max(18).optional()}).strict(),
 z.object({kind:z.literal("repayment"),amount,loanId:z.string().min(1),requestKey,method:z.enum(["wallet","mobile_money"]),msisdn:z.string().trim().min(9).max(18).optional()}).strict(),
]);
const loan=z.object({amount,requestKey,reason:z.string().trim().min(1).max(300),installmentCount:z.number().int().min(1).max(12).optional()}).strict();
const vote=z.object({decision:z.enum(["approve","decline"])}).strict();
const user=(c:Context)=>c.get("user").sub as string;
const cid=(c:Context)=>c.req.param("circleId")!;
const cy=(c:Context)=>c.req.param("cycleId")!;
const wrap=(fn:(c:Context)=>Promise<unknown>)=>async(c:Context)=>{
 try{return c.json(await fn(c) as never);}catch(e){if(e instanceof CircleMeetingError)return c.json({error:e.message,code:e.code},e.status);if(e instanceof z.ZodError)return c.json({error:"Invalid request"},400);throw e;}
};
async function body<S extends z.ZodType>(c:Context,schema:S):Promise<z.infer<S>>{return schema.parse(await c.req.json().catch(()=>({})));}
circleFinanceRoutes.get("/clarion/circle-finance/former",requireAuth,wrap(c=>finance.formerCircles(user(c))));
circleFinanceRoutes.get(base,requireAuth,wrap(c=>finance.listFinance(cid(c),user(c))));
circleFinanceRoutes.post(base,requireAuth,wrap(async c=>finance.createCycle(cid(c),user(c),await body(c,create))));
circleFinanceRoutes.get(cycle,requireAuth,wrap(c=>finance.cycleDetail(cid(c),cy(c),user(c))));
circleFinanceRoutes.post(cycle+"/cancel-proposal",requireAuth,wrap(c=>finance.cancelProposedCycle(cid(c),cy(c),user(c))));
circleFinanceRoutes.post(cycle+"/open/vote",requireAuth,wrap(c=>finance.voteOpen(cid(c),cy(c),user(c))));
circleFinanceRoutes.post(cycle+"/open",requireAuth,wrap(c=>finance.openCycle(cid(c),cy(c),user(c))));
circleFinanceRoutes.post(cycle+"/accept",requireAuth,wrap(c=>finance.acceptCycle(cid(c),cy(c),user(c))));
circleFinanceRoutes.post(cycle+"/collections",requireAuth,wrap(async c=>finance.startCollection(cid(c),cy(c),user(c),await body(c,collection))));
circleFinanceRoutes.post(cycle+"/collections/:collectionId/reconcile",requireAuth,wrap(c=>finance.reconcileCollection(cid(c),cy(c),user(c),c.req.param("collectionId")!)));
circleFinanceRoutes.post(cycle+"/collections/:collectionId/check",requireAuth,wrap(c=>finance.collectionStatus(cid(c),cy(c),user(c),c.req.param("collectionId")!)));
circleFinanceRoutes.post(cycle+"/loans",requireAuth,wrap(async c=>finance.requestLoan(cid(c),cy(c),user(c),await body(c,loan))));
circleFinanceRoutes.post(cycle+"/loans/:loanId/withdraw",requireAuth,wrap(c=>finance.withdrawLoan(cid(c),cy(c),user(c),c.req.param("loanId")!)));
circleFinanceRoutes.post(cycle+"/loans/:loanId/vote",requireAuth,wrap(async c=>finance.voteLoan(cid(c),cy(c),user(c),c.req.param("loanId")!,(await body(c,vote)).decision)));
circleFinanceRoutes.post(cycle+"/loans/:loanId/release",requireAuth,wrap(c=>finance.releaseLoan(cid(c),cy(c),user(c),c.req.param("loanId")!)));
circleFinanceRoutes.post(cycle+"/close/vote",requireAuth,wrap(c=>finance.voteClose(cid(c),cy(c),user(c))));
circleFinanceRoutes.post(cycle+"/close",requireAuth,wrap(c=>finance.closeCycle(cid(c),cy(c),user(c))));
circleFinanceRoutes.post(cycle+"/payouts/:memberId/release",requireAuth,wrap(c=>finance.releaseShareout(cid(c),cy(c),user(c),c.req.param("memberId")!)));
circleFinanceRoutes.post(cycle+"/reconciliation",requireAuth,wrap(async c=>{const input=await body(c,z.object({period:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),note:z.string().trim().max(500)}).strict());return finance.reconciliationReport(cid(c),cy(c),user(c),input.period,input.note);}));
circleFinanceRoutes.post(cycle+"/corrections",requireAuth,wrap(async c=>{const input=await body(c,z.object({referenceId:z.string().min(1).max(100),note:z.string().trim().min(3).max(500)}).strict());return finance.reportCorrection(cid(c),cy(c),user(c),input.referenceId,input.note);}));
circleFinanceRoutes.post(cycle+"/corrections/:id/resolve",requireAuth,wrap(async c=>{const input=await body(c,z.object({note:z.string().trim().min(3).max(500)}).strict());return finance.resolveCorrection(cid(c),cy(c),user(c),c.req.param("id")!,input.note);}));
circleFinanceRoutes.post(cycle+"/corrections/:id/adjustment",requireAuth,wrap(async c=>finance.proposeAdjustment(cid(c),cy(c),user(c),c.req.param("id")!,(await body(c,z.object({reason:z.string().trim().min(3).max(500)}).strict())).reason)));
circleFinanceRoutes.post(cycle+"/adjustments/:id/cancel",requireAuth,wrap(c=>finance.cancelAdjustment(cid(c),cy(c),user(c),c.req.param("id")!)));
circleFinanceRoutes.post(cycle+"/adjustments/:id/vote",requireAuth,wrap(c=>finance.voteAdjustment(cid(c),cy(c),user(c),c.req.param("id")!)));
circleFinanceRoutes.post(cycle+"/adjustments/:id/release",requireAuth,wrap(c=>finance.releaseAdjustment(cid(c),cy(c),user(c),c.req.param("id")!)));
circleFinanceRoutes.get("/clarion/circle-invitations",requireAuth,wrap(c=>governance.inbox(user(c))));
circleFinanceRoutes.post("/clarion/circle-invitations/:id/respond",requireAuth,wrap(async c=>{const input=await body(c,z.object({accept:z.boolean(),rulesAccepted:z.boolean().optional()}).strict());return governance.respondInvite(c.req.param("id")!,user(c),input.accept,input.rulesAccepted);}));
circleFinanceRoutes.get("/clarion/circles/:circleId/private-invitations",requireAuth,wrap(c=>governance.listInvites(cid(c),user(c))));
circleFinanceRoutes.post("/clarion/circles/:circleId/private-invitations",requireAuth,wrap(async c=>{const input=await body(c,z.object({accountCode:z.string().trim().min(3).max(80).optional(),recipientId:z.string().trim().min(1).max(100).optional(),role:z.enum(["member","admin"])}).strict().refine(v=>!!v.accountCode||!!v.recipientId,{message:"Provide a recipient or account code."}));return governance.invite(cid(c),user(c),input.accountCode??null,input.role,input.recipientId??null);}));
circleFinanceRoutes.post("/clarion/circles/:circleId/private-invitations/:id/approve",requireAuth,wrap(c=>governance.approveInvite(cid(c),c.req.param("id")!,user(c))));
circleFinanceRoutes.post("/clarion/circles/:circleId/private-invitations/:id/revoke",requireAuth,wrap(c=>governance.revokeInvite(cid(c),c.req.param("id")!,user(c))));
circleFinanceRoutes.get(electionBase,requireAuth,wrap(c=>elections.electionView(cid(c),user(c))));
circleFinanceRoutes.post(electionBase,requireAuth,wrap(async c=>elections.createElection(cid(c),user(c),(await body(c,z.object({office:z.enum(circleElectionOffices)}).strict())).office)));
circleFinanceRoutes.post(electionBase+"/:id/nominate",requireAuth,wrap(async c=>elections.nominate(cid(c),c.req.param("id")!,user(c),(await body(c,z.object({statement:z.string().trim().min(1).max(400)}).strict())).statement)));
circleFinanceRoutes.post(electionBase+"/:id/start",requireAuth,wrap(c=>elections.startVoting(cid(c),c.req.param("id")!,user(c))));
circleFinanceRoutes.post(electionBase+"/:id/vote",requireAuth,wrap(async c=>elections.vote(cid(c),c.req.param("id")!,user(c),(await body(c,z.object({candidateId:z.string().min(1).max(100).nullable()}).strict())).candidateId)));
circleFinanceRoutes.post(electionBase+"/:id/finish",requireAuth,wrap(c=>elections.finish(cid(c),c.req.param("id")!,user(c))));
circleFinanceRoutes.post(electionBase+"/:id/cancel",requireAuth,wrap(c=>elections.cancel(cid(c),c.req.param("id")!,user(c))));
const offlineBase="/clarion/circles/:circleId/offline";
const offlineScope={uuid:z.string().uuid(),ownerUserId:z.string().min(1).max(100),circleId:z.string().min(1).max(100),cycleId:z.string().min(1).max(100)};
const cashIntent={amountUgx:amount,handoverReference:z.string().trim().min(3).max(100).transform(v=>v.replace(/\s+/g," ").toUpperCase())};
const offlineIntent=z.discriminatedUnion("kind",[
 z.object({...offlineScope,...cashIntent,kind:z.literal("cash_contribution"),policyVersion:z.string().regex(/^\d+:\d+:\d+$/).optional()}).strict(),
 z.object({...offlineScope,...cashIntent,kind:z.literal("cash_repayment"),loanId:z.string().min(1).max(100)}).strict(),
 z.object({...offlineScope,kind:z.literal("enrollment"),accountCode:z.string().trim().min(3).max(80).transform(v=>v.toUpperCase())}).strict()
]);
circleFinanceRoutes.get(offlineBase,requireAuth,wrap(c=>offline.bootstrap(cid(c),user(c))));
circleFinanceRoutes.post(offlineBase+"/sync",requireAuth,wrap(async c=>offline.syncIntent(cid(c),user(c),await body(c,offlineIntent))));
circleFinanceRoutes.post(offlineBase+"/enrollments/:id/review",requireAuth,wrap(async c=>offline.reviewEnrollment(cid(c),c.req.param("id")!,user(c),await body(c,z.object({decision:z.enum(["invite","reject"]),identityReviewed:z.boolean(),note:z.string().trim().min(3).max(200)}).strict()))));
const fineBase=cycle+"/fines";
circleFinanceRoutes.get(fineBase,requireAuth,wrap(c=>fines.view(cid(c),cy(c),user(c))));
circleFinanceRoutes.post(fineBase,requireAuth,wrap(async c=>fines.propose(cid(c),cy(c),user(c),await body(c,z.object({memberId:z.string().min(1).max(100),ruleId:z.string().min(1).max(100),caseReference:z.string().trim().min(3).max(100).transform(v=>v.toUpperCase()),evidence:z.string().trim().min(3).max(300),requestKey}).strict()))));
circleFinanceRoutes.post(fineBase+"/:id/vote",requireAuth,wrap(async c=>fines.vote(cid(c),cy(c),user(c),c.req.param("id")!,(await body(c,z.object({decision:z.enum(["approve","reject","uphold","waive","refund","deny"])}).strict())).decision)));
circleFinanceRoutes.post(fineBase+"/:id/dispute",requireAuth,wrap(async c=>fines.dispute(cid(c),cy(c),user(c),c.req.param("id")!,(await body(c,z.object({note:z.string().trim().min(3).max(300)}).strict())).note)));
circleFinanceRoutes.post(fineBase+"/:id/pay",requireAuth,wrap(async c=>fines.pay(cid(c),cy(c),user(c),c.req.param("id")!,await body(c,z.object({method:z.enum(["wallet","mobile_money"]),msisdn:z.string().trim().min(9).max(18).optional(),requestKey}).strict()))));
circleFinanceRoutes.post(fineBase+"/payments/:id/check",requireAuth,wrap(c=>fines.checkPayment(cid(c),cy(c),user(c),c.req.param("id")!)));
circleFinanceRoutes.post(fineBase+"/payments/:id/reconcile",requireAuth,wrap(c=>fines.checkPayment(cid(c),cy(c),user(c),c.req.param("id")!,true)));
circleFinanceRoutes.post(fineBase+"/:id/refund",requireAuth,wrap(c=>fines.refund(cid(c),cy(c),user(c),c.req.param("id")!)));
const shortBase=cycle+"/short-menu";
circleFinanceRoutes.get(shortBase+"/status",requireAuth,wrap(c=>shortMenu.memberStatus(cid(c),cy(c),user(c))));
circleFinanceRoutes.post(shortBase,requireAuth,wrap(async c=>shortMenu.start(cid(c),cy(c),user(c),(await body(c,z.object({requestKey:z.string().uuid()}).strict())).requestKey)));
circleFinanceRoutes.post(shortBase+"/:sessionId/step",requireAuth,wrap(async c=>{const input=await body(c,z.object({sequence:z.number().int().min(1).max(10000),choice:z.string().regex(/^\d{1,10}$/)}).strict());return shortMenu.step(cid(c),cy(c),user(c),c.req.param("sessionId")!,input.sequence,input.choice);}));
circleFinanceRoutes.get(shortBase+"/intents/:id",requireAuth,wrap(c=>shortMenu.intent(cid(c),cy(c),user(c),c.req.param("id")!)));
circleFinanceRoutes.post(cycle+"/sms-preview",requireAuth,wrap(async c=>shortMenu.smsPreview(cid(c),cy(c),user(c),(await body(c,z.object({template:z.enum(["payment_update","loan_update","meeting_reminder","circle_action"])}).strict())).template)));
const adminGate=[requireAuth,requireRole("admin"),requirePermission("settings.manage")] as const;
circleFinanceRoutes.get("/admin/clarion/circle-finance/config",...adminGate,async c=>c.json({enabled:await getSetting("clarion_circle_finance_enabled")==="1",liveEnabled:await getSetting("clarion_circle_finance_live_enabled")==="1",invitesEnabled:await getSetting("clarion_circle_invites_enabled")==="1",environment:await getPlatformEnvironment(),schemaReady:await hasTable("clarion_circle_cycles"),governanceSchemaReady:await hasTable("clarion_circle_elections")&&await hasTable("clarion_circle_cycle_loan_policy"),electionsEnabled:await getSetting("clarion_circle_elections_enabled")==="1",loanPolicyEnabled:await getSetting("clarion_circle_loan_policy_enabled")==="1",installmentSchemaReady:await hasTable("clarion_circle_cycle_installment_policy")&&await hasTable("clarion_circle_loan_installment_terms"),installmentsEnabled:await getSetting("clarion_circle_installments_enabled")==="1",portfolioEnabled:await getSetting("clarion_circle_portfolio_enabled")==="1",fineSchemaReady:await fines.fineSchemaReady(),finesEnabled:await getSetting("clarion_circle_fines_enabled")==="1"}));
circleFinanceRoutes.put("/admin/clarion/circle-finance/config",...adminGate,wrap(async c=>{
 const {enabled}=await body(c,z.object({enabled:z.boolean()}).strict());
 // The initial reviewed slice permits sandbox only. Live activation needs a separate reviewed release.
 if(await getPlatformEnvironment()!=="sandbox" && enabled)throw new CircleMeetingError(409,"sandbox_required","Switch to sandbox for controlled testing. Live finance remains off.");
 if(enabled&&!(await hasTable("clarion_circle_cycles")))throw new CircleMeetingError(503,"schema_missing","Apply reviewed finance migration first.");
 const before=await getSetting("clarion_circle_finance_enabled")==="1";
 await setSetting("clarion_circle_finance_enabled",enabled?"1":"0");
 await logActivity({actor:c.get("user"),action:"clarion_circle_finance_config",summary:"Update Circle finance gate",before:{enabled:before},after:{enabled}});
 return {enabled};
}));

circleFinanceRoutes.put("/admin/clarion/circle-finance/invites",...adminGate,wrap(async c=>{
 const {enabled}=await body(c,z.object({enabled:z.boolean()}).strict());
 if(enabled&&!(await hasTable("clarion_circle_member_invitations")))throw new CircleMeetingError(503,"schema_missing","Apply reviewed finance migration first.");
 const before=await getSetting("clarion_circle_invites_enabled")==="1";
 await setSetting("clarion_circle_invites_enabled",enabled?"1":"0");
 await logActivity({actor:c.get("user"),action:"clarion_circle_invites_config",summary:"Update private Circle invitation gate",before:{enabled:before},after:{enabled}});
 return {enabled};
}));

// Separate optional-feature controls. Turning a switch off prevents NEW
// governance workflows, not completion of existing elections or obligations.
circleFinanceRoutes.put("/admin/clarion/circle-finance/governance",...adminGate,wrap(async c=>{
 const {feature,enabled}=await body(c,z.object({feature:z.enum(["elections","loan_policy","installments","portfolio","fines"]),enabled:z.boolean()}).strict());
 const key=({elections:"clarion_circle_elections_enabled",loan_policy:"clarion_circle_loan_policy_enabled",installments:"clarion_circle_installments_enabled",portfolio:"clarion_circle_portfolio_enabled",fines:"clarion_circle_fines_enabled"} as const)[feature];
 if(enabled&&(!(await circleLiveFinanceAllowed())||(feature==="fines"?!await fines.fineSchemaReady():!await hasTable(feature==="elections"?"clarion_circle_elections":feature==="loan_policy"?"clarion_circle_cycle_loan_policy":"clarion_circle_cycle_installment_policy"))||((feature==="installments"||feature==="portfolio")&&!await hasTable("clarion_circle_loan_installment_terms"))))throw new CircleMeetingError(409,"governance_unavailable","Enable Sandbox or Live Circle finance with required migrations before turning on governance features.");
 const before=await getSetting(key)==="1";
 await setSetting(key,enabled?"1":"0");
 await logActivity({actor:c.get("user"),action:"clarion_circle_governance_config",summary:"Update optional Circle governance feature",before:{feature,enabled:before},after:{feature,enabled}});
 return {feature,enabled};
}));

circleFinanceRoutes.get("/admin/clarion/circle-finance/offline",...adminGate,wrap(async()=>({schemaReady:await offline.offlineSchemaReady(),environment:await getPlatformEnvironment(),flags:{cash_contribution:await getSetting(offline.offlineSetting.cash_contribution)==="1",cash_repayment:await getSetting(offline.offlineSetting.cash_repayment)==="1",enrollment:await getSetting(offline.offlineSetting.enrollment)==="1"}})));
circleFinanceRoutes.put("/admin/clarion/circle-finance/offline",...adminGate,wrap(async c=>{
 const {feature,enabled}=await body(c,z.object({feature:z.enum(["cash_contribution","cash_repayment","enrollment"]),enabled:z.boolean()}).strict());
 if(enabled&&(await getPlatformEnvironment()!=="sandbox"||!await offline.offlineSchemaReady()))throw new CircleMeetingError(409,"offline_unavailable","Use a migrated Sandbox to enable offline intent collection.");
 const key=offline.offlineSetting[feature],before=await getSetting(key)==="1";
 await setSetting(key,enabled?"1":"0");
 await logActivity({actor:c.get("user"),action:"clarion_circle_offline_config",summary:"Update optional Circle offline feature",before:{feature,enabled:before},after:{feature,enabled}});
 return {feature,enabled};
}));

circleFinanceRoutes.get("/admin/clarion/circle-finance/channels",...adminGate,wrap(()=>shortMenu.readiness()));
circleFinanceRoutes.put("/admin/clarion/circle-finance/channels",...adminGate,wrap(async c=>{
 const {feature,enabled,ttlSeconds}=await body(c,z.object({feature:z.enum(["short_menu","sms_preview"]),enabled:z.boolean(),ttlSeconds:z.number().int().min(60).max(600).optional()}).strict());
 if(ttlSeconds!==undefined&&feature!=="short_menu")throw new CircleMeetingError(400,"invalid_channel_config","TTL applies only to short-menu sessions.");
 if(enabled&&(await getPlatformEnvironment()!=="sandbox"||(feature==="short_menu"&&!await shortMenu.schemaReady())))throw new CircleMeetingError(409,"channel_unavailable","Preview enablement requires Sandbox and required migration.");
 const key=feature==="short_menu"?"clarion_circle_short_menu_enabled":"clarion_circle_sms_preview_enabled",before=await getSetting(key)==="1";
 await setSetting(key,enabled?"1":"0");
 if(ttlSeconds!==undefined)await setSetting("clarion_circle_short_menu_ttl_seconds",String(ttlSeconds));
 await logActivity({actor:c.get("user"),action:"clarion_circle_channel_preview_config",summary:"Update authenticated Circle channel preview",before:{feature,enabled:before},after:{feature,enabled,ttlSeconds}});
 return shortMenu.readiness();
}));

registerCircleOptionalFeatureRoutes(circleFinanceRoutes);
