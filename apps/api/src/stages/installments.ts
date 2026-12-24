import {z} from "zod";
import {db} from "../db/client.js";
import {hasColumn,hasTable} from "../lib/schema.js";
import {getPlatformEnvironment,getSetting,invalidateSettingsCache} from "../lib/settings.js";
import {inPractice} from "../db/practice-context.js";
import {isDemoUserId} from "../practice/people.js";
import {requirePermission} from "../admin/permissions.js";
import {logActivity} from "../admin/activity.js";
import type {Hono,Context} from "hono";

export const installmentFlags={schedule:"vsla_installment_schedule_enabled",reminders:"vsla_installment_reminder_preview_enabled"} as const;
type Flags={schedule:boolean;reminders:boolean};
export const installmentModelsReady=()=>hasColumn("stage_loans","schedule_consent");
const flags=async():Promise<Flags>=>{
 const {rows}=await db.execute({sql:"SELECT key,value FROM settings WHERE key IN (?,?)",args:Object.values(installmentFlags)});
 return {schedule:rows.some(r=>r.key===installmentFlags.schedule&&r.value==="1"),reminders:rows.some(r=>r.key===installmentFlags.reminders&&r.value==="1")};
};
const sandbox=async()=>!inPractice()&&await getPlatformEnvironment()==="sandbox"&&await installmentModelsReady();
const liveAllowed=async()=>!inPractice()&&await getPlatformEnvironment()==="live"&&(await getSetting("vsla_installments_live_enabled"))==="1"&&await installmentModelsReady();
const environmentReady=async(stage:string,user:string)=>{
 if(await sandbox())return stage.startsWith("prac_")&&isDemoUserId(user);
 if(await liveAllowed())return !stage.startsWith("prac_")&&!isDemoUserId(user);
 return false;
};
export async function installmentAvailability(stage:string,user:string){if(!await environmentReady(stage,user))return {schedule:false,reminders:false};return flags();}
export type ScheduleTerms={version:1;cycleId:string;principal:number;total:number;interestRate:number;months:number;count:number;allocation:"oldest_due_first";anchor:"actual_receipt";items:{month:number;amount:number}[]};
const parseTerms=z.object({version:z.literal(1),cycleId:z.string(),principal:z.number().int().positive(),total:z.number().int().positive(),interestRate:z.number(),months:z.number().int().positive(),count:z.number().int().positive(),allocation:z.literal("oldest_due_first"),anchor:z.literal("actual_receipt"),items:z.array(z.object({month:z.number().int().positive(),amount:z.number().int().positive()}))});
export function makeTerms(cycle:{id:string;interest_rate:number;max_loan_duration_months:number},amount:number,count:number):ScheduleTerms|null{
 const months=cycle.max_loan_duration_months,total=Math.round(amount*(1+cycle.interest_rate/100));
 if(!Number.isSafeInteger(total)||!Number.isSafeInteger(count)||count<1||count>Math.min(months,24,total)||!Number.isSafeInteger(amount)||amount<1||!Number.isInteger(months)||months<1||months>120||!Number.isFinite(cycle.interest_rate)||cycle.interest_rate<0)return null;
 const each=Math.floor(total/count),rest=total%count;
 return {version:1,cycleId:cycle.id,principal:amount,total,interestRate:cycle.interest_rate,months,count,allocation:"oldest_due_first",anchor:"actual_receipt",items:Array.from({length:count},(_,i)=>({month:Math.ceil((i+1)*months/count),amount:each+(i<rest?1:0)}))};
}
export function parseSchedule(raw:unknown):ScheduleTerms|null{try{const t=parseTerms.parse(JSON.parse(String(raw)));const expected=makeTerms({id:t.cycleId,interest_rate:t.interestRate,max_loan_duration_months:t.months},t.principal,t.count);return expected&&JSON.stringify(t)===JSON.stringify(expected)?expected:null;}catch{return null;}}
export function dueMonth(start:string,months:number){const [y,m,d]=start.slice(0,10).split("-").map(Number);const end=new Date(Date.UTC(y,m-1+months+1,0));return new Date(Date.UTC(y,m-1+months,Math.min(d,end.getUTCDate()))).toISOString().slice(0,10);}
export function scheduleView(raw:unknown,receipt:unknown,paid:number,today=new Date().toISOString().slice(0,10)){
 const terms=parseSchedule(raw);if(!terms)return null;
 let remaining=Math.max(0,paid);
 const anchor=typeof receipt==="string"&&/^\d{4}-\d{2}-\d{2}/.test(receipt)?receipt.slice(0,10):null;
 const items=terms.items.map(i=>{const applied=Math.min(remaining,i.amount);remaining-=applied;const due=anchor?dueMonth(anchor,i.month):null;return {...i,due,paid:applied,remaining:i.amount-applied,state:applied===i.amount?"paid":due&&due<today?"overdue":due?"upcoming":"awaiting_receipt"};});
 return {terms,items};
}
async function member(stage:string,user:string){const {rows}=await db.execute({sql:"SELECT m.role FROM stage_members m JOIN stages s ON s.id=m.stage_id JOIN riders r ON r.user_id=m.rider_id JOIN users u ON u.id=r.user_id WHERE m.stage_id=? AND m.rider_id=? AND m.status='active' AND s.status='active' AND s.approval_status='approved' AND s.rsla_launched_at IS NOT NULL AND r.verified=1 AND u.status='active'",args:[stage,user]});return !!rows.length;}
export function registerInstallmentRoutes(router:Hono){
 router.get("/stages/:id/installments/options",async(c)=>{
  const stage=c.req.param("id"),user=c.get("user").sub;if(!await member(stage,user))return c.json({error:"forbidden"},403);
  return c.json({flags:await installmentAvailability(stage,user)});
 });
 router.post("/stages/:id/installments/preview",async(c)=>{
  const stage=c.req.param("id"),user=c.get("user").sub;
  if(!await member(stage,user)||!(await installmentAvailability(stage,user)).schedule)return c.json({error:"schedule_unavailable"},403);
  const p=z.object({amount:z.number().int().positive(),count:z.number().int().positive()}).safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_schedule"},400);
  const {rows}=await db.execute({sql:"SELECT id,interest_rate,max_loan_duration_months FROM stage_cycles WHERE stage_id=? AND status='active' ORDER BY created_at DESC LIMIT 1",args:[stage]});
  const row=rows[0];const terms=row&&makeTerms({id:String(row.id),interest_rate:Number(row.interest_rate),max_loan_duration_months:Number(row.max_loan_duration_months)},p.data.amount,p.data.count);
  return terms?c.json({terms,consent:JSON.stringify(terms)}):c.json({error:"invalid_schedule"},409);
 });
 router.get("/stages/:id/installments/reminder-preview",async(c)=>{
  const stage=c.req.param("id"),user=c.get("user").sub;if(!await member(stage,user)||!await environmentReady(stage,user)||!await hasTable("stage_repayment_reminder_preferences"))return c.json({error:"unavailable"},403);
  const f=await installmentAvailability(stage,user);
  const pref=(await db.execute({sql:"SELECT enabled,lead_days FROM stage_repayment_reminder_preferences WHERE stage_id=? AND rider_id=?",args:[stage,user]})).rows[0];
  const enabled=Number(pref?.enabled)===1,leadDays=Number(pref?.lead_days??3);
  const preview=[];if(f.reminders&&enabled){
   const loans=(await db.execute({sql:"SELECT l.*,COALESCE((SELECT SUM(amount) FROM stage_repayments r WHERE r.loan_id=l.id AND r.status='confirmed'),0) paid FROM stage_loans l WHERE stage_id=? AND member_id=? AND status IN ('disbursed','defaulted') AND schedule_consent IS NOT NULL",args:[stage,user]})).rows;
   const cutoff=new Date(Date.now()+leadDays*86400000).toISOString().slice(0,10);
   for(const l of loans){const next=scheduleView(l.schedule_consent,l.disbursement_confirmed_at,Number(l.paid))?.items.find(i=>i.remaining>0&&i.due&&i.due<=cutoff);if(next)preview.push({loanId:l.id,due:next.due,remaining:next.remaining,state:next.state});}
  }
  return c.json({enabled,available:f.reminders,leadDays,preview,delivery:"none"});
 });
 router.put("/stages/:id/installments/reminder-preview",async(c)=>{
  const stage=c.req.param("id"),user=c.get("user").sub;if(!await member(stage,user)||!await environmentReady(stage,user)||!await hasTable("stage_repayment_reminder_preferences"))return c.json({error:"unavailable"},403);
  const p=z.object({enabled:z.boolean(),leadDays:z.number().int().min(1).max(14)}).safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_preference"},400);
  if(p.data.enabled&&!(await installmentAvailability(stage,user)).reminders)return c.json({error:"reminder_disabled"},403);
  await db.execute({sql:"INSERT INTO stage_repayment_reminder_preferences(stage_id,rider_id,enabled,lead_days) VALUES(?,?,?,?) ON CONFLICT(stage_id,rider_id) DO UPDATE SET enabled=excluded.enabled,lead_days=excluded.lead_days,updated_at=datetime('now')",args:[stage,user,p.data.enabled?1:0,p.data.leadDays]});
  return c.json({ok:true});
 });
}
export function registerInstallmentAdmin(router:Hono){
 const view=async(c:Context)=>c.json({flags:await flags(),available:await installmentModelsReady(),sandbox:(await sandbox())||(await liveAllowed())});
 router.get("/admin/stages/installments/settings",view);
 router.put("/admin/stages/installments/settings",requirePermission("payments.manage"),async(c)=>{
  const p=z.object({schedule:z.boolean(),reminders:z.boolean()}).safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_settings"},400);
  if((p.data.schedule||p.data.reminders)&&!(await sandbox())&&!(await liveAllowed()))return c.json({error:"sandbox_required"},403);
  await db.execute({sql:"INSERT INTO settings(key,value) VALUES(?,?),(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",args:[installmentFlags.schedule,p.data.schedule?"1":"0",installmentFlags.reminders,p.data.reminders?"1":"0"]});invalidateSettingsCache();
  await logActivity({actor:c.get("user"),action:"rsla.installments.settings",entityType:"settings",summary:"Updated optional Rider installment and reminder preview settings",after:p.data});return view(c);
 });
}
