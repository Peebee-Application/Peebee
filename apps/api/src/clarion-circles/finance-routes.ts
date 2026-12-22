import { Hono, type Context } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { getPlatformEnvironment,getSetting,setSetting } from "../lib/settings.js";
import { hasTable } from "../lib/schema.js";
import { CircleMeetingError } from "./service.js";
import * as finance from "./finance.js";
export const circleFinanceRoutes = new Hono();
const base="/clarion/circles/:circleId/finance";
const cycle=base+"/:cycleId";
const amount=z.number().int().positive().max(1_000_000_000);
const requestKey=z.string().trim().min(8).max(100);
const create=z.object({name:z.string().trim().min(2).max(100),sharePrice:amount,maxLoanMultiple:z.number().int().min(1).max(10),reserveAmount:z.number().int().min(0).max(1_000_000_000)}).strict();
const collection=z.discriminatedUnion("kind",[
 z.object({kind:z.literal("shares"),shares:amount,requestKey,method:z.enum(["wallet","mobile_money"]),msisdn:z.string().trim().min(9).max(18).optional()}).strict(),
 z.object({kind:z.literal("repayment"),amount,loanId:z.string().min(1),requestKey,method:z.enum(["wallet","mobile_money"]),msisdn:z.string().trim().min(9).max(18).optional()}).strict(),
]);
const loan=z.object({amount,requestKey,reason:z.string().trim().min(1).max(300)}).strict();
const vote=z.object({decision:z.enum(["approve","decline"])}).strict();
const user=(c:Context)=>c.get("user").sub as string;
const cid=(c:Context)=>c.req.param("circleId")!;
const cy=(c:Context)=>c.req.param("cycleId")!;
const wrap=(fn:(c:Context)=>Promise<unknown>)=>async(c:Context)=>{
 try{return c.json(await fn(c) as never);}catch(e){if(e instanceof CircleMeetingError)return c.json({error:e.message,code:e.code},e.status);if(e instanceof z.ZodError)return c.json({error:"Invalid request"},400);throw e;}
};
async function body<S extends z.ZodType>(c:Context,schema:S):Promise<z.infer<S>>{return schema.parse(await c.req.json().catch(()=>({})));}
circleFinanceRoutes.get(base,requireAuth,wrap(c=>finance.listFinance(cid(c),user(c))));
circleFinanceRoutes.post(base,requireAuth,wrap(async c=>finance.createCycle(cid(c),user(c),await body(c,create))));
circleFinanceRoutes.get(cycle,requireAuth,wrap(c=>finance.cycleDetail(cid(c),cy(c),user(c))));
circleFinanceRoutes.post(cycle+"/accept",requireAuth,wrap(c=>finance.acceptCycle(cid(c),cy(c),user(c))));
circleFinanceRoutes.post(cycle+"/collections",requireAuth,wrap(async c=>finance.startCollection(cid(c),cy(c),user(c),await body(c,collection))));
circleFinanceRoutes.post(cycle+"/collections/:collectionId/check",requireAuth,wrap(c=>finance.collectionStatus(cid(c),cy(c),user(c),c.req.param("collectionId")!)));
circleFinanceRoutes.post(cycle+"/loans",requireAuth,wrap(async c=>finance.requestLoan(cid(c),cy(c),user(c),await body(c,loan))));
circleFinanceRoutes.post(cycle+"/loans/:loanId/vote",requireAuth,wrap(async c=>finance.voteLoan(cid(c),cy(c),user(c),c.req.param("loanId")!,(await body(c,vote)).decision)));
circleFinanceRoutes.post(cycle+"/loans/:loanId/release",requireAuth,wrap(c=>finance.releaseLoan(cid(c),cy(c),user(c),c.req.param("loanId")!)));
circleFinanceRoutes.post(cycle+"/close/vote",requireAuth,wrap(c=>finance.voteClose(cid(c),cy(c),user(c))));
circleFinanceRoutes.post(cycle+"/close",requireAuth,wrap(c=>finance.closeCycle(cid(c),cy(c),user(c))));
circleFinanceRoutes.post(cycle+"/payouts/:memberId/release",requireAuth,wrap(c=>finance.releaseShareout(cid(c),cy(c),user(c),c.req.param("memberId")!)));
circleFinanceRoutes.post(cycle+"/reconciliation",requireAuth,wrap(async c=>{const input=await body(c,z.object({period:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),note:z.string().trim().max(500)}).strict());return finance.reconciliationReport(cid(c),cy(c),user(c),input.period,input.note);}));
circleFinanceRoutes.post(cycle+"/corrections",requireAuth,wrap(async c=>{const input=await body(c,z.object({referenceId:z.string().min(1).max(100),note:z.string().trim().min(3).max(500)}).strict());return finance.reportCorrection(cid(c),cy(c),user(c),input.referenceId,input.note);}));
circleFinanceRoutes.post(cycle+"/corrections/:id/resolve",requireAuth,wrap(async c=>{const input=await body(c,z.object({note:z.string().trim().min(3).max(500)}).strict());return finance.resolveCorrection(cid(c),cy(c),user(c),c.req.param("id")!,input.note);}));
const adminGate=[requireAuth,requireRole("admin"),requirePermission("settings.manage")] as const;
circleFinanceRoutes.get("/admin/clarion/circle-finance/config",...adminGate,async c=>c.json({enabled:await getSetting("clarion_circle_finance_enabled")==="1",liveEnabled:await getSetting("clarion_circle_finance_live_enabled")==="1",environment:await getPlatformEnvironment(),schemaReady:await hasTable("clarion_circle_cycles")}));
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
