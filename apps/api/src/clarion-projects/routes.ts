import { createHash,randomBytes } from "node:crypto";
import { Hono, type Context, type Handler } from "hono";
import { z } from "zod";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { requireAuth, requireRole, resolveOptionalAuth } from "../auth/middleware.js";
import { getChannelsConfig } from "../channels/settings.js";
import { ChannelsError, fail } from "../channels/common.js";
import { inPractice } from "../db/practice-context.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { clientIp,consume,hashKey,tooManyRequests } from "../lib/ratelimit.js";
import { getR2Bucket, r2IsReady } from "../storage/r2.js";
import { findActiveUserWithRoleById, peebeeRolePredicate } from "../auth/roles.js";
import { isDemoUserId } from "../practice/people.js";

export const clarionProjectsRoutes = new Hono();
const base = "/clarion/projects";
const templates = ["general","construction","events","community","education","agriculture","business"] as const;
const suggestedMilestones:Record<typeof templates[number],string[]>={general:[],construction:["Confirm site and scope","Prepare materials and labour","Inspect work","Hand over completed build"],events:["Confirm venue","Book catering and décor","Confirm arrangements","Deliver celebration"],community:["Confirm scope and partners","Coordinate resources","Verify completed work"],education:["Define learner needs","Arrange resources","Deliver activity","Review outcomes"],agriculture:["Prepare land and inputs","Plant or establish","Monitor production","Harvest and distribute"],business:["Define capital and scope","Acquire equipment","Begin operations","Review actual performance"]};
const roles = ["manager","member","approver","treasurer","inspector"] as const;
type Role = "owner" | typeof roles[number];
type Project = { live_pilot?:number; id:string; owner_id:string; group_id:string|null; title:string; objective:string; description:string; template:string; audience:"private"|"members"|"public"; finance_mode:"none"|"self"|"external"|"pooled"; status:string; target_date:string|null; public_summary:string; community_monitor:number; environment:string; closeout_note:string|null; asset_owner:string|null; maintenance_note:string|null; complexity:"simple"|"collaborative"|"advanced"; source_reference:string|null };
type Access = { p: Project; role: Role|null; invited:boolean };
const unavailable = () => new ChannelsError("project_unavailable","This project is unavailable.",404);
const invalid = (message: string) => new ChannelsError("invalid_project_action",message,400);
const conflict = (message: string) => new ChannelsError("project_conflict",message,409);
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const text = (max: number) => z.string().trim().min(1).max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{const value = new Date(s+"T00:00:00Z");return !Number.isNaN(value.valueOf())&&value.toISOString().slice(0,10)===s;});
const audience = z.enum(["private","members","public"]);
const money = z.number().int().positive().max(1_000_000_000);
const qty = z.number().int().positive().max(100_000);
const tables = ["clarion_projects","clarion_project_members","clarion_project_milestones","clarion_project_updates","clarion_project_resources","clarion_project_resource_offers","clarion_project_expenses","clarion_project_links","clarion_project_audit","clarion_project_supplier_invites","clarion_project_supplier_responses","clarion_project_inspections"];
type ProjectEnvironment = "live"|"sandbox";
const requestEnvironment=new WeakMap<Context,ProjectEnvironment>();
const requestPilotAccounts=new WeakMap<Context,Set<string>>();
const env=(c:Context):ProjectEnvironment=>requestEnvironment.get(c)??"sandbox";
const pilotAccounts=(c:Context)=>requestPilotAccounts.get(c);
const pilot=(c:Context)=>!!pilotAccounts(c);
const pilotFilter=(c:Context)=>pilot(c)?" AND live_pilot=1 AND audience='private' AND group_id IS NULL":"";
async function ready(c:Context,allowLive=false):Promise<ProjectEnvironment>{
  const cfg=await getChannelsConfig();
  const environment=await getPlatformEnvironment();
  if(inPractice()||(environment==="sandbox"?!cfg.projects.sandboxEnabled:!allowLive))throw unavailable();
  if(environment==="live"){
    if(cfg.projects.livePilotEnabled){
      // Pilot overrides every broad/guest setting and fails closed before its additive migration.
      const ids=new Set(cfg.projects.livePilotAccountIds.split(",").filter(Boolean));
      const u=await auth(c);
      if(ids.size<2||ids.size>20||!u||!ids.has(u)||!await activePilotAccount(u)||!await hasColumn("clarion_projects","live_pilot"))throw unavailable();
      requestPilotAccounts.set(c,ids);
    }else if(!cfg.projects.livePlanningEnabled)throw unavailable();
  }
  for(const table of tables) if(!await hasTable(table))throw unavailable();
  if(!await hasColumn("clarion_projects","complexity")||!await hasColumn("clarion_project_expenses","expense_date")||!await hasColumn("clarion_project_expenses","duplicate_reference_flag")||!await hasColumn("clarion_project_links","active"))throw unavailable();
  return environment;
}
function protectedRoute(fn:(c:Context)=>Promise<Response>,allowLive=false): Handler {
  return async c=>{c.header("Cache-Control","private, no-store");try{requestEnvironment.set(c,await ready(c,allowLive));return await fn(c);}catch(e){return fail(c,e);}};
}
const protectedPlanningRoute=(fn:(c:Context)=>Promise<Response>)=>protectedRoute(fn,true);
const get=async<T>(sql:string,args:(string|number|null)[]=[])=>((await db.execute({sql,args})).rows[0] as unknown as T|undefined)??null;
// The explicit demo-account mark is essential for a real pilot, not merely a practice token check.
async function activePilotAccount(userId:string){
  if(!id.safeParse(userId).success||isDemoUserId(userId)||!await hasColumn("users","is_demo"))return null;
  return get<{id:string;name:string}>(`SELECT u.id,u.name FROM users u WHERE u.id=? AND u.status='active' AND u.is_demo=0 AND ${await peebeeRolePredicate("u","customer")}`,[userId]);
}
// Exact identifier lookup by authorized operators, before enabling the pilot; never a public directory.
clarionProjectsRoutes.post("/admin/clarion/projects/pilot-account/resolve",requireAuth,requireRole("admin"),requirePermission("settings.manage"),requirePermission("customers.view"),async c=>{
  c.header("Cache-Control","private, no-store");
  try{
    if(inPractice()||await getPlatformEnvironment()!=="live")throw unavailable();
    const b=await body(c,z.object({identifier:z.string().trim().min(1).max(254)}).strict());
    let accountId:string;
    if(b.identifier.includes("@")){
      if(!z.string().email().safeParse(b.identifier).success)throw invalid("Enter an exact verified email address or account ID.");
      const found=(await db.execute({sql:"SELECT id FROM users WHERE lower(email)=lower(?) AND email_verified_at IS NOT NULL LIMIT 2",args:[b.identifier]})).rows;
      if(found.length!==1)throw unavailable();accountId=String(found[0].id);
    }else accountId=b.identifier;
    const account=await activePilotAccount(accountId);if(!account)throw unavailable();
    return c.json({account});
  }catch(e){return fail(c,e);}
});
async function body<T>(c:Context,schema:z.ZodType<T>):Promise<T>{const result=schema.safeParse(await c.req.json().catch(()=>null));if(!result.success)throw invalid("Check the submitted information.");return result.data;}
function audit(projectId:string, actor:string, action:string, target:string|null=null, details:string|null=null):DbStatement{
  return {sql:"INSERT INTO clarion_project_audit(id,project_id,actor_id,action,target_id,details) VALUES(?,?,?,?,?,?)",args:[newId("pja"),projectId,actor,action,target,details]};
}
async function groupRole(groupId:string,userId:string,environment:ProjectEnvironment="sandbox"):Promise<string|null>{
  if(!await hasTable("clarion_group_profiles"))return null;
  return (await get<{role:string}>(`SELECT m.role FROM clarion_group_members m JOIN clarion_groups g ON g.id=m.group_id
    JOIN clarion_group_profiles profile ON profile.group_id=g.id
    WHERE g.id=? AND m.user_id=? AND m.status='active' AND g.status='active' AND profile.environment=? AND (m.role!='owner' OR g.owner_id=m.user_id)`,[groupId,userId,environment]))?.role??null;
}
async function access(projectId:string,userId:string|null,environment:ProjectEnvironment="sandbox",approvedPilotAccounts?:Set<string>):Promise<Access>{
  if(!id.safeParse(projectId).success||(approvedPilotAccounts&&(!userId||!approvedPilotAccounts.has(userId))))throw unavailable();
  const p=await get<Project>("SELECT * FROM clarion_projects WHERE id=? AND environment=? AND (?='sandbox' OR finance_mode='none')"+(approvedPilotAccounts?" AND live_pilot=1 AND audience='private' AND group_id IS NULL":""),[projectId,environment,environment]);if(!p)throw unavailable();
  let role:Role|null=null,invited=false;
  if(userId){
    const gRole=p.group_id?await groupRole(p.group_id,userId,environment):null;
    if(p.group_id?gRole==="owner":p.owner_id===userId)role="owner";
    else {
      const m=await get<{role:Role;status:string}>("SELECT role,status FROM clarion_project_members WHERE project_id=? AND user_id=?",[p.id,userId]);
      if(!p.group_id||gRole){
        if(m?.status==="active")role=m.role;
        else if(m?.status==="invited")invited=true;
        else if(gRole&&p.audience==="members"&&m?.status!=="revoked")role="member";
      }
    }
  }
  return {p,role,invited};
}
function canRead(a:Access){return !!a.role||a.p.audience==="public"&&a.p.status!=="draft";}
function editor(a:Access){if(!a.role||!["owner","manager"].includes(a.role))throw unavailable();if(!["draft","active","paused","blocked"].includes(a.p.status))throw conflict("This project is closed.");}
function active(a:Access){if(a.p.status!=="active")throw conflict("This project is not active.");}
function owner(a:Access){if(a.role!=="owner")throw unavailable();}
async function auth(c:Context){const user=await resolveOptionalAuth(c);return user?.role==="customer"?user.sub:null;}
const actor=(c:Context)=>c.get("user").sub;
const customer=[requireAuth,requireRole("customer")] as const;
const accessFor=(c:Context,p:string,u:string|null)=>access(p,u,env(c),pilotAccounts(c));
const project=(c:Context)=>accessFor(c,c.req.param("projectId")!,actor(c));
function publicSummary(p:Project){return {id:p.id,title:p.title,objective:p.public_summary,template:p.template,audience:p.audience,status:p.status,target_date:p.target_date,community_monitor:!!p.community_monitor,source_reference:p.community_monitor?p.source_reference:null};}
function personalSummary(a:Access){const p=a.p;return {...publicSummary(p),objective:p.objective,finance_mode:p.finance_mode,role:a.role,invited:a.invited,group_owned:!!p.group_id,complexity:p.complexity,privatePilot:!!p.live_pilot};}
async function batchChange(statements:DbStatement[]){try{await executeBatch(statements);}catch{throw conflict("The record changed. Refresh and try again.");}}
async function computeForecast(p:Project,milestones:Record<string,unknown>[],tasks:Record<string,unknown>[],sandbox:boolean){
  const today=new Date().toISOString().slice(0,10);
  const soon=new Date(Date.now()+3*86400000).toISOString().slice(0,10);
  const totalMilestones=milestones.length;
  const completedMilestones=milestones.filter(m=>m.status==="done").length;
  const blockedMilestones=milestones.filter(m=>m.status==="blocked").length;
  const overdueMilestones=milestones.filter(m=>m.status!=="done"&&typeof m.due_date==="string"&&m.due_date<today).length;
  const dueSoonMilestones=milestones.filter(m=>m.status!=="done"&&typeof m.due_date==="string"&&m.due_date>=today&&m.due_date<=soon).length;
  const totalTasks=tasks.length;
  const completedTasks=tasks.filter(t=>t.status==="done").length;
  const overdueTasks=tasks.filter(t=>t.status!=="done"&&typeof t.due_date==="string"&&t.due_date<today).length;
  const daysToTarget=p.target_date?Math.ceil((Date.parse(p.target_date+"T00:00:00Z")-Date.parse(today+"T00:00:00Z"))/86400000):null;
  const scheduleHealth=overdueMilestones>0||overdueTasks>0||(daysToTarget!==null&&daysToTarget<0&&p.status!=="completed")?"delayed":blockedMilestones>0||dueSoonMilestones>0||(daysToTarget!==null&&daysToTarget<=7&&completedMilestones<totalMilestones)?"at_risk":totalMilestones>0||p.target_date?"on_track":"no_dates";
  let budgetCapUgx:number|null=null,committedUgx:number|null=null,spentUgx:number|null=null,remainingBudgetUgx:number|null=null;
  if(sandbox&&p.finance_mode==="pooled"&&await hasTable("clarion_project_budget_categories")){
    const row=await get<{cap:number;committed:number;spent:number}>("SELECT COALESCE(SUM(cap),0) cap,COALESCE(SUM(committed),0) committed,COALESCE(SUM(spent),0) spent FROM clarion_project_budget_categories WHERE project_id=?",[p.id]);
    if(row&&Number(row.cap)>0){budgetCapUgx=Number(row.cap);committedUgx=Number(row.committed);spentUgx=Number(row.spent);remainingBudgetUgx=Math.max(0,budgetCapUgx-committedUgx-spentUgx);}
  }else if(sandbox&&(p.finance_mode==="self"||p.finance_mode==="external")){
    const row=await get<{reported:number}>("SELECT COALESCE(SUM(amount_ugx),0) reported FROM clarion_project_expenses WHERE project_id=?",[p.id]);
    spentUgx=Number(row?.reported??0);
  }
  return {completedMilestones,totalMilestones,remainingMilestones:totalMilestones-completedMilestones,overdueMilestones,blockedMilestones,dueSoonMilestones,completedTasks,totalTasks,overdueTasks,targetDate:p.target_date,daysToTarget,scheduleHealth,budgetCapUgx,committedUgx,spentUgx,remainingBudgetUgx};
}
function csvCell(value:unknown){const raw=String(value??"").replace(/\r?\n/g," ");const safe=/^[=+\-@\t\r]/.test(raw)?"'"+raw:raw;return /[",]/.test(safe)?`"${safe.replaceAll('"','""')}"`:safe;}
clarionProjectsRoutes.get(base,protectedPlanningRoute(async c=>{
  const userId=await auth(c);
  const hasGroups=await hasTable("clarion_group_members");
  const groupClause=hasGroups?" OR group_id IN (SELECT group_id FROM clarion_group_members WHERE user_id=? AND status='active')":"";
  const rows=(await db.execute({sql:`SELECT id FROM clarion_projects WHERE environment=? AND (?='sandbox' OR finance_mode='none')${pilotFilter(c)} AND ((audience='public' AND status!='draft') OR owner_id=? OR id IN (SELECT project_id FROM clarion_project_members WHERE user_id=? AND status IN ('active','invited'))${groupClause}) ORDER BY created_at DESC LIMIT 100`,args:hasGroups?[env(c),env(c),userId,userId,userId]:[env(c),env(c),userId,userId]})).rows;
  const entries=[];
  for(const row of rows){const a=await accessFor(c,String(row.id),userId);if(a.role)entries.push(personalSummary(a));else if(a.invited)entries.push({id:a.p.id,title:a.p.title,invited:true,audience:a.p.audience});else if(canRead(a))entries.push(publicSummary(a.p));}
  return c.json({projects:entries,sandbox:env(c)==="sandbox",privatePilot:pilot(c),canCreate:!!userId});
}));
const projectInput=z.object({title:text(120),objective:text(500),description:z.string().trim().max(2000).default(""),template:z.enum(templates).default("general"),audience:audience.default("private"),financeMode:z.enum(["none","self","external","pooled"]).default("none"),targetDate:date.nullable().default(null),publicSummary:z.string().trim().max(500).default(""),communityMonitor:z.boolean().default(false),groupId:id.nullable().default(null),complexity:z.enum(["simple","collaborative","advanced"]).default("simple"),sourceReference:z.string().trim().max(500).nullable().default(null),seedMilestones:z.boolean().default(false)}).strict();
clarionProjectsRoutes.post(base,...customer,protectedPlanningRoute(async c=>{
  const b=await body(c,projectInput),u=actor(c),p=newId("proj");
  if(env(c)==="live"&&b.financeMode!=="none")throw unavailable();
  if(pilot(c)&&(b.audience!=="private"||b.groupId||b.communityMonitor||b.publicSummary))throw unavailable();
  if(b.groupId&&await groupRole(b.groupId,u,env(c))!=="owner")throw unavailable();
  if(b.audience==="public"&&!b.publicSummary)throw invalid("Preview and enter the public description first.");
  if(b.communityMonitor&&b.audience!=="public")throw invalid("Community monitoring uses the public observation view.");
  await executeBatch([
    {sql:`INSERT INTO clarion_projects(id,owner_id,group_id,title,objective,description,template,audience,finance_mode,target_date,public_summary,community_monitor,environment,complexity,source_reference${pilot(c)?",live_pilot":""}) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?${pilot(c)?",1":""})`,args:[p,u,b.groupId,b.title,b.objective,b.description,b.template,b.audience,b.financeMode,b.targetDate,b.publicSummary,b.communityMonitor?1:0,env(c),b.complexity,b.communityMonitor?b.sourceReference:null]},
    ...(b.seedMilestones?suggestedMilestones[b.template].map(title=>({sql:"INSERT INTO clarion_project_milestones(id,project_id,title) VALUES(?,?,?)",args:[newId("pmile"),p,title]})):[]),
    audit(p,u,pilot(c)?"live_pilot_created":"created"),
  ]);
  return c.json({id:p},201);
}));
// Draft editing is explicit and retains prior audit history. It never alters the responsible owner.
clarionProjectsRoutes.post(base+"/:projectId/draft",...customer,protectedPlanningRoute(async c=>{
  const a=await project(c);owner(a);if(a.p.finance_mode==="pooled"&&await hasTable("clarion_project_finance_rules")&&await get("SELECT project_id FROM clarion_project_finance_rules WHERE project_id=?",[a.p.id]))throw conflict("Configured financial terms require a separate governance decision.");if(a.p.status!=="draft")throw conflict("Published project rules cannot be silently edited.");
  if(await hasTable("clarion_project_group_mandates")&&await get("SELECT id FROM clarion_project_group_mandates WHERE project_id=? AND status IN ('pending','approved')",[a.p.id]))throw conflict("Cancel the group mandate and propose a fresh one before changing the project draft.");
  const b=await body(c,projectInput);
  if(env(c)==="live"&&b.financeMode!=="none")throw unavailable();
  if(a.p.live_pilot&&(b.audience!=="private"||b.groupId||b.communityMonitor||b.publicSummary))throw unavailable();
  if(b.groupId!==a.p.group_id)throw conflict("Ownership transfer is a separate action.");
  if(b.audience==="public"&&!b.publicSummary)throw invalid("Enter and review the public summary.");
  if(b.communityMonitor&&b.audience!=="public")throw invalid("Community monitoring needs public visibility.");
  await batchChange([{sql:"UPDATE clarion_projects SET title=?,objective=?,description=?,template=?,audience=?,finance_mode=?,target_date=?,public_summary=?,community_monitor=?,complexity=?,source_reference=? WHERE id=? AND status='draft'",args:[b.title,b.objective,b.description,b.template,b.audience,b.financeMode,b.targetDate,b.publicSummary,b.communityMonitor?1:0,b.complexity,b.communityMonitor?b.sourceReference:null,a.p.id]},requireChangedRow,
    ...(b.audience!=="public"?[{sql:"UPDATE clarion_project_resources SET audience='members' WHERE project_id=?",args:[a.p.id]}]:[]),
    audit(a.p.id,actor(c),"draft_revised",null,JSON.stringify({title:a.p.title,objective:a.p.objective,audience:a.p.audience,financeMode:a.p.finance_mode,template:a.p.template,complexity:a.p.complexity}))]);
  return c.json({ok:true});
}));
// Portfolio is scoped to the viewer's current project memberships. Public discovery records
// and pending invitations are not counted in private portfolio totals.
clarionProjectsRoutes.get(base+"/portfolio",...customer,protectedPlanningRoute(async c=>{
 const u=actor(c),hasGroups=await hasTable("clarion_group_members");
 const groupClause=hasGroups?" OR group_id IN (SELECT group_id FROM clarion_group_members WHERE user_id=? AND status='active')":"";
 const rows=(await db.execute({sql:`SELECT id FROM clarion_projects WHERE environment=? AND (?='sandbox' OR finance_mode='none')${pilotFilter(c)} AND (owner_id=? OR id IN (SELECT project_id FROM clarion_project_members WHERE user_id=? AND status='active')${groupClause}) ORDER BY created_at DESC LIMIT 100`,args:hasGroups?[env(c),env(c),u,u,u]:[env(c),env(c),u,u]})).rows;
 const items=[];for(const row of rows){const a=await accessFor(c,String(row.id),u);if(!a.role)continue;
 const p=a.p,progress=await get<{total:number;done:number;overdue:number}>("SELECT COUNT(*) total,COALESCE(SUM(status='done'),0) done,COALESCE(SUM(status!='done' AND due_date<date('now')),0) overdue FROM clarion_project_milestones WHERE project_id=?",[p.id]);
 const actions:string[]=[];if(["draft","active","paused","blocked"].includes(p.status)){
 if(p.status==="draft"&&a.role==="owner")actions.push("Review draft");
 if(progress&&progress.overdue&&["owner","manager"].includes(a.role))actions.push(progress.overdue+" overdue milestone(s)");
 if(["owner","manager"].includes(a.role)&&await get("SELECT id FROM clarion_project_updates WHERE project_id=? AND review='pending' LIMIT 1",[p.id]))actions.push("Review community observations");
 if(p.group_id&&await hasTable("clarion_project_group_mandates")&&await get("SELECT v.user_id FROM clarion_project_group_mandate_voters v JOIN clarion_project_group_mandates m ON m.id=v.mandate_id WHERE m.project_id=? AND m.status='pending' AND v.user_id=? AND v.decision IS NULL LIMIT 1",[p.id,u]))actions.push("Review group funding mandate");
 if(await hasTable("clarion_project_revisions")&&await get("SELECT v.user_id FROM clarion_project_revision_votes v JOIN clarion_project_revisions r ON r.id=v.revision_id WHERE r.project_id=? AND r.status='pending' AND v.user_id=? AND v.decision IS NULL LIMIT 1",[p.id,u]))actions.push("Review proposed change");
 if(a.role==="approver"&&await hasTable("clarion_project_spending_requests")&&await get("SELECT s.id FROM clarion_project_spending_requests s WHERE s.project_id=? AND s.status='requested' AND s.disputed=0 AND s.requester!=? AND s.payee!=? AND NOT EXISTS(SELECT 1 FROM clarion_project_spending_votes v WHERE v.request_id=s.id AND v.approver=?) LIMIT 1",[p.id,u,u,u]))actions.push("Review spending request");
 }
 const final=await accessFor(c,p.id,u);if(final.role!==a.role)continue;
 items.push({id:p.id,title:p.title,status:p.status,role:a.role,target_date:p.target_date,group_owned:!!p.group_id,progress,actions});
 }return c.json({items,sandbox:env(c)==="sandbox",truncated:rows.length===100});
}));
clarionProjectsRoutes.get(base+"/notifications",...customer,protectedPlanningRoute(async c=>{
 const u=actor(c),hasGroups=await hasTable("clarion_group_members"),hasTasks=await hasTable("clarion_project_tasks"),hasGuest=env(c)==="live"&&await hasTable("clarion_project_guest_pledges");
 const groupClause=hasGroups?" OR group_id IN (SELECT group_id FROM clarion_group_members WHERE user_id=? AND status='active')":"";
 const rows=(await db.execute({sql:`SELECT id FROM clarion_projects WHERE environment=? AND (?='sandbox' OR finance_mode='none')${pilotFilter(c)} AND (owner_id=? OR id IN (SELECT project_id FROM clarion_project_members WHERE user_id=? AND status IN ('active','invited'))${groupClause}) ORDER BY created_at DESC LIMIT 100`,args:hasGroups?[env(c),env(c),u,u,u]:[env(c),env(c),u,u]})).rows;
 const notifications:{id:string;projectId:string;projectTitle:string;kind:string;message:string;targetId:string|null}[]=[];
 const today=new Date().toISOString().slice(0,10),soon=new Date(Date.now()+3*86400000).toISOString().slice(0,10);
 for(const row of rows){
  const a=await accessFor(c,String(row.id),u),p=a.p;
  if(a.invited&&!["completed","cancelled"].includes(p.status)){notifications.push({id:"inv:"+p.id,projectId:p.id,projectTitle:p.title,kind:"invitation_pending",message:"You have a pending project invitation.",targetId:null});continue;}
  if(!a.role||!["draft","active","paused","blocked"].includes(p.status))continue;
  const isEditor=["owner","manager"].includes(a.role);
  if(isEditor){
   const ms=(await db.execute({sql:"SELECT id,title,due_date FROM clarion_project_milestones WHERE project_id=? AND status!='done' AND due_date IS NOT NULL AND due_date<=? ORDER BY due_date LIMIT 5",args:[p.id,soon]})).rows;
   for(const m of ms){const overdue=String(m.due_date)<today;notifications.push({id:"ms:"+m.id,projectId:p.id,projectTitle:p.title,kind:overdue?"milestone_overdue":"milestone_due_soon",message:(overdue?"Overdue milestone: ":"Milestone due soon: ")+String(m.title)+" ("+String(m.due_date)+")",targetId:String(m.id)});}
   const obs=await get<{n:number}>("SELECT COUNT(*) n FROM clarion_project_updates WHERE project_id=? AND review='pending'",[p.id]);
   if(Number(obs?.n??0)>0)notifications.push({id:"obs:"+p.id,projectId:p.id,projectTitle:p.title,kind:"observation_pending",message:Number(obs!.n)+" community observation(s) awaiting moderation.",targetId:null});
   if(hasGuest){
    const gp=await get<{pending:number;reviews:number}>("SELECT COALESCE(SUM(q.status='pending'),0) pending,COALESCE(SUM(q.review_state='pending'),0) reviews FROM clarion_project_guest_pledges q JOIN clarion_project_resources r ON r.id=q.resource_id WHERE r.project_id=?",[p.id]);
    if(Number(gp?.pending??0)>0)notifications.push({id:"gp:"+p.id,projectId:p.id,projectTitle:p.title,kind:"guest_pledge_pending",message:Number(gp!.pending)+" guest resource offer(s) awaiting drop-off confirmation.",targetId:null});
    if(Number(gp?.reviews??0)>0)notifications.push({id:"gr:"+p.id,projectId:p.id,projectTitle:p.title,kind:"guest_review_pending",message:Number(gp!.reviews)+" guest handover count review(s) pending.",targetId:null});
   }
  }
  if(hasTasks){
   const ts=(await db.execute({sql:"SELECT id,title,due_date FROM clarion_project_tasks WHERE project_id=? AND assignee_id=? AND status!='done' ORDER BY due_date IS NULL,due_date LIMIT 5",args:[p.id,u]})).rows;
   for(const t of ts)notifications.push({id:"task:"+t.id,projectId:p.id,projectTitle:p.title,kind:"task_assigned",message:"Assigned task: "+String(t.title)+(t.due_date?" (due "+String(t.due_date)+")":""),targetId:String(t.id)});
  }
  if(env(c)==="sandbox"){
   if(a.role==="approver"&&await hasTable("clarion_project_spending_requests")&&await get("SELECT s.id FROM clarion_project_spending_requests s WHERE s.project_id=? AND s.status='requested' AND s.disputed=0 AND s.requester!=? AND s.payee!=? AND NOT EXISTS(SELECT 1 FROM clarion_project_spending_votes v WHERE v.request_id=s.id AND v.approver=?) LIMIT 1",[p.id,u,u,u]))notifications.push({id:"spend:"+p.id,projectId:p.id,projectTitle:p.title,kind:"spending_review_pending",message:"A spending request awaits your independent approval.",targetId:null});
   if(p.group_id&&await hasTable("clarion_project_group_mandates")&&await get("SELECT v.user_id FROM clarion_project_group_mandate_voters v JOIN clarion_project_group_mandates m ON m.id=v.mandate_id WHERE m.project_id=? AND m.status='pending' AND v.user_id=? AND v.decision IS NULL LIMIT 1",[p.id,u]))notifications.push({id:"mandate:"+p.id,projectId:p.id,projectTitle:p.title,kind:"mandate_vote_pending",message:"A group funding mandate awaits your vote.",targetId:null});
   if(await hasTable("clarion_project_revisions")&&await get("SELECT v.user_id FROM clarion_project_revision_votes v JOIN clarion_project_revisions r ON r.id=v.revision_id WHERE r.project_id=? AND r.status='pending' AND v.user_id=? AND v.decision IS NULL LIMIT 1",[p.id,u]))notifications.push({id:"rev:"+p.id,projectId:p.id,projectTitle:p.title,kind:"revision_vote_pending",message:"A proposed budget or role change awaits your vote.",targetId:null});
  }
 }
 return c.json({notifications:notifications.slice(0,50),sandbox:env(c)==="sandbox"});
}));
clarionProjectsRoutes.get(base+"/my-group-funding",...customer,protectedRoute(async c=>{
 if(!await hasTable("clarion_project_group_finance_bindings"))throw unavailable();
 const rows=(await db.execute({sql:"SELECT c.project_id AS projectReference,c.id,c.amount,c.created_at,f.amount AS refund_amount,f.status AS refund_status FROM clarion_project_contributions c JOIN clarion_project_group_finance_bindings b ON b.project_id=c.project_id JOIN clarion_projects p ON p.id=b.project_id LEFT JOIN clarion_project_refunds f ON f.contribution_id=c.id AND f.recipient=c.user_id WHERE c.user_id=? AND p.environment='sandbox' ORDER BY c.created_at DESC LIMIT 100",args:[actor(c)]})).rows;
 return c.json({receipts:rows,sandbox:true});
}));
clarionProjectsRoutes.get(base+"/:projectId",protectedPlanningRoute(async c=>{
  const u=await auth(c),a=await accessFor(c,c.req.param("projectId")!,u);if(!canRead(a))throw unavailable();
  const p=a.p,inside=!!a.role,hasTasks=inside&&await hasTable("clarion_project_tasks");
  const [milestones,tasks,updates,resources,expenses,offers,members,links,supplierResponses,inspections]=await Promise.all([
    inside?db.execute({sql:"SELECT id,title,workstream,due_date,depends_on,status,evidence FROM clarion_project_milestones WHERE project_id=? ORDER BY created_at,id",args:[p.id]}):Promise.resolve({rows:[]}),
    hasTasks?db.execute({sql:"SELECT t.id,t.milestone_id,t.title,t.assignee_id,u.name AS assignee_name,t.due_date,t.status FROM clarion_project_tasks t LEFT JOIN users u ON u.id=t.assignee_id WHERE t.project_id=? ORDER BY t.created_at,t.id",args:[p.id]}):Promise.resolve({rows:[]}),
    db.execute({sql:"SELECT id,kind,body,observed_on,location_label,review,reply_to,created_at FROM clarion_project_updates WHERE project_id=? AND (review='published' OR (?=1 AND review='pending')) AND (audience='public' OR ?=1) ORDER BY created_at DESC,id DESC LIMIT 100",args:[p.id,a.role==="owner"||a.role==="manager"?1:0,inside?1:0]}),
    db.execute({sql:"SELECT id,title,unit,target,committed,delivered FROM clarion_project_resources WHERE project_id=? AND (audience='public' OR ?=1)",args:[p.id,inside?1:0]}),
    inside&&p.finance_mode!=="none"?db.execute({sql:"SELECT id,purpose,category,supplier,amount_ugx,receipt_reference,milestone_id,review,delivery,requester_id,quantity,unit_price_ugx,expense_date,duplicate_reference_flag FROM clarion_project_expenses WHERE project_id=? ORDER BY created_at DESC LIMIT 100",args:[p.id]}):Promise.resolve({rows:[]}),
    u?db.execute({sql:`SELECT o.id,o.resource_id,o.quantity,o.delivered,o.status FROM clarion_project_resource_offers o JOIN clarion_project_resources r ON r.id=o.resource_id WHERE r.project_id=? AND (r.audience='public' OR ?=1) AND (o.user_id=? OR ?=1)`,args:[p.id,inside?1:0,u,a.role==="owner"||a.role==="manager"?1:0]}):Promise.resolve({rows:[]}),
    a.role==="owner"?db.execute({sql:"SELECT user_id,role,status FROM clarion_project_members WHERE project_id=? AND status!='revoked'",args:[p.id]}):Promise.resolve({rows:[]}),
    env(c)==="sandbox"?db.execute({sql:`SELECT l.kind,l.target_id AS targetId,c.slug,c.title,l.audience,l.preview_title,l.preview_summary FROM clarion_project_links l JOIN causes c ON c.id=l.target_id
      WHERE l.project_id=? AND l.kind='campaign' AND l.active=1 AND c.environment='sandbox' AND c.status='live' AND (l.audience='public' OR ?=1)`,args:[p.id,inside?1:0]}):Promise.resolve({rows:[]}),
    inside?db.execute({sql:`SELECT r.id,r.expense_id,r.identity_kind,r.actual_amount,r.actual_quantity,r.actual_unit_price,r.actual_date,r.transaction_reference,r.mismatch,r.created_at FROM clarion_project_supplier_responses r JOIN clarion_project_expenses e ON e.id=r.expense_id WHERE e.project_id=?`,args:[p.id]}):Promise.resolve({rows:[]}),
    inside?db.execute({sql:`SELECT i.id,i.milestone_id,i.result,i.evidence,i.created_at,u.name AS inspector_name FROM clarion_project_inspections i JOIN users u ON u.id=i.inspector_id WHERE i.project_id=? ORDER BY i.created_at DESC,i.id DESC`,args:[p.id]}):Promise.resolve({rows:[]}),
  ]);
  const forecast=inside?await computeForecast(p,milestones.rows as Record<string,unknown>[],tasks.rows as Record<string,unknown>[],env(c)==="sandbox"):null;
  // Re-evaluate revocation/visibility after potentially sensitive reads.
  const ownership=inside?(p.group_id?await get<{name:string}>("SELECT name FROM clarion_groups WHERE id=?",[p.group_id]):await get<{name:string}>("SELECT name FROM users WHERE id=?",[p.owner_id])):null;
  const final=await accessFor(c,p.id,u);if(!canRead(final)||final.role!==a.role||final.p.audience!==p.audience||final.p.status!==p.status)throw unavailable();
  return c.json({project:inside?{...personalSummary(a),description:p.description,owner_label:ownership?.name??null,group_id:a.role==="owner"?p.group_id:null,public_summary:p.public_summary,closeout_note:p.closeout_note,asset_owner:p.asset_owner,maintenance_note:p.maintenance_note}:publicSummary(p),milestones:milestones.rows,tasks:tasks.rows,forecast,updates:updates.rows,resources:resources.rows,expenses:expenses.rows,offers:offers.rows,members:members.rows,links:links.rows,supplierResponses:supplierResponses.rows,inspections:inspections.rows,sandbox:env(c)==="sandbox"});
}));
clarionProjectsRoutes.post(base+"/:projectId/state",...customer,protectedPlanningRoute(async c=>{
  const a=await project(c),u=actor(c);owner(a);
  const b=await body(c,z.object({status:z.enum(["active","paused","blocked","completed","cancelled"]),reason:text(600),assetOwner:z.string().trim().max(200).optional(),maintenance:z.string().trim().max(600).optional()}).strict());
  if(["completed","cancelled"].includes(a.p.status))throw conflict("Already closed.");
  if(a.p.finance_mode==="pooled")throw conflict("Pooled projects must await the financial governance workflow before activation or closeout.");
  if(a.p.status==="draft"&&b.status!=="active"&&b.status!=="cancelled")throw conflict("Publish the project first.");
  if(b.status==="completed"){
    const unresolved=await get<{n:number}>(`SELECT (SELECT COUNT(*) FROM clarion_project_milestones WHERE project_id=? AND status!='done')+
      (SELECT COUNT(*) FROM clarion_project_resources WHERE project_id=? AND committed>0)+
      (SELECT COUNT(*) FROM clarion_project_expenses WHERE project_id=? AND review='disputed') AS n`,[a.p.id,a.p.id,a.p.id]);
    if(Number(unresolved?.n??0)>0)throw conflict("Finish milestones, resource commitments and disputes before closing.");
  }
  if(b.status==="cancelled"&&await get("SELECT id FROM clarion_project_resources WHERE project_id=? AND committed>0 LIMIT 1",[a.p.id]))throw conflict("Cancel outstanding resource promises before closing.");
  const guestReviewGate=env(c)==="live"&&["completed","cancelled"].includes(b.status)&&await hasTable("clarion_project_guest_pledges")?" AND NOT EXISTS(SELECT 1 FROM clarion_project_guest_pledges q JOIN clarion_project_resources r ON r.id=q.resource_id WHERE r.project_id=clarion_projects.id AND q.review_state='pending')":"";
  const gate=b.status==="completed"?` AND NOT EXISTS(SELECT 1 FROM clarion_project_milestones WHERE project_id=clarion_projects.id AND status!='done') AND NOT EXISTS(SELECT 1 FROM clarion_project_resources WHERE project_id=clarion_projects.id AND committed>0) AND NOT EXISTS(SELECT 1 FROM clarion_project_expenses WHERE project_id=clarion_projects.id AND review='disputed')`:b.status==="cancelled"?" AND NOT EXISTS(SELECT 1 FROM clarion_project_resources WHERE project_id=clarion_projects.id AND committed>0)":"";
  await batchChange([{sql:`UPDATE clarion_projects SET status=?,closeout_note=?,asset_owner=?,maintenance_note=? WHERE id=? AND status=?${gate}${guestReviewGate}`,args:[b.status,b.reason,b.assetOwner??null,b.maintenance??null,a.p.id,a.p.status]},requireChangedRow,audit(a.p.id,u,"state_"+b.status,null,b.reason)]);
  return c.json({ok:true});
}));
clarionProjectsRoutes.post(base+"/:projectId/invite",...customer,protectedPlanningRoute(async c=>{
  const a=await project(c);owner(a);editor(a);
  if(a.p.finance_mode==="pooled"&&await hasTable("clarion_project_finance_rules")&&await get("SELECT project_id FROM clarion_project_finance_rules WHERE project_id=?",[a.p.id]))throw conflict("Configure pooled members and approvers before proposing financial terms. Later changes require governance.");
  const b=await body(c,z.object({userId:id,role:z.enum(roles)}).strict());
  if((pilot(c)&&(!pilotAccounts(c)!.has(b.userId)||!await activePilotAccount(b.userId)||["approver","treasurer"].includes(b.role)))||b.userId===actor(c)||!await findActiveUserWithRoleById(b.userId,"customer")||a.p.group_id&&!await groupRole(a.p.group_id,b.userId,env(c)))throw unavailable();
  await batchChange([{sql:"INSERT INTO clarion_project_members(project_id,user_id,role,status) VALUES(?,?,?,'invited') ON CONFLICT(project_id,user_id) DO UPDATE SET role=excluded.role,status='invited' WHERE clarion_project_members.status='revoked'",args:[a.p.id,b.userId,b.role]},requireChangedRow,audit(a.p.id,actor(c),"invited",b.userId,b.role)]);
  return c.json({ok:true});
}));
clarionProjectsRoutes.post(base+"/:projectId/invite/accept",...customer,protectedPlanningRoute(async c=>{
  const a=await project(c);if(!a.invited||["completed","cancelled"].includes(a.p.status))throw unavailable();
  await batchChange([{sql:"UPDATE clarion_project_members SET status='active' WHERE project_id=? AND user_id=? AND status='invited'",args:[a.p.id,actor(c)]},requireChangedRow,audit(a.p.id,actor(c),"invite_accepted")]);
  return c.json({ok:true});
}));
clarionProjectsRoutes.post(base+"/:projectId/revoke",...customer,protectedPlanningRoute(async c=>{
  const a=await project(c);owner(a);editor(a);const b=await body(c,z.object({userId:id}).strict());
  if(a.p.finance_mode==="pooled"&&await hasTable("clarion_project_finance_rules")&&await get("SELECT project_id FROM clarion_project_finance_rules WHERE project_id=? AND status IN ('open','closing')",[a.p.id]))throw conflict("Active pooled rules require a governed membership change; no unilateral removal.");
  await batchChange([{sql:"UPDATE clarion_project_members SET status='revoked' WHERE project_id=? AND user_id=? AND status!='revoked'",args:[a.p.id,b.userId]},requireChangedRow,{sql:"UPDATE clarion_project_supplier_invites SET revoked_at=datetime('now') WHERE project_id=? AND issuer_id=? AND used_at IS NULL AND revoked_at IS NULL",args:[a.p.id,b.userId]},audit(a.p.id,actor(c),"revoked",b.userId)]);
  return c.json({ok:true});
}));
clarionProjectsRoutes.post(base+"/:projectId/milestones",...customer,protectedPlanningRoute(async c=>{
  const a=await project(c);editor(a);
  const b=await body(c,z.object({title:text(120),workstream:z.string().trim().max(80).default(""),dueDate:date.nullable().default(null),dependsOn:id.nullable().default(null)}).strict());
  if(b.dependsOn&&!await get("SELECT id FROM clarion_project_milestones WHERE project_id=? AND id=?",[a.p.id,b.dependsOn]))throw unavailable();
  const m=newId("pmile");await executeBatch([{sql:"INSERT INTO clarion_project_milestones(id,project_id,title,workstream,due_date,depends_on) VALUES(?,?,?,?,?,?)",args:[m,a.p.id,b.title,b.workstream,b.dueDate,b.dependsOn]},audit(a.p.id,actor(c),"milestone_created",m)]);
  return c.json({id:m},201);
}));
clarionProjectsRoutes.post(base+"/:projectId/milestones/:milestoneId",...customer,protectedPlanningRoute(async c=>{
  const a=await project(c);editor(a);active(a);
  const m=c.req.param("milestoneId")!,b=await body(c,z.object({status:z.enum(["doing","blocked","done"]),evidence:z.string().trim().max(600).default("")}).strict());
  if(b.status==="done"&&!b.evidence)throw invalid("Record completion evidence.");
  await batchChange([{sql:`UPDATE clarion_project_milestones SET status=?,evidence=? WHERE project_id=? AND id=? AND status!='done' AND (?='blocked' OR depends_on IS NULL OR EXISTS(SELECT 1 FROM clarion_project_milestones dep WHERE dep.id=clarion_project_milestones.depends_on AND dep.project_id=? AND dep.status='done'))`,args:[b.status,b.evidence,a.p.id,m,b.status,a.p.id]},requireChangedRow,audit(a.p.id,actor(c),"milestone_"+b.status,m,b.evidence)]);
  return c.json({ok:true});
}));
clarionProjectsRoutes.post(base+"/:projectId/milestones/:milestoneId/tasks",...customer,protectedPlanningRoute(async c=>{
  if(!await hasTable("clarion_project_tasks"))throw unavailable();
  const a=await project(c);editor(a);
  const m=c.req.param("milestoneId")!;
  if(!await get("SELECT id FROM clarion_project_milestones WHERE project_id=? AND id=?",[a.p.id,m]))throw unavailable();
  const b=await body(c,z.object({title:text(160),assigneeId:id.nullable().default(null),dueDate:date.nullable().default(null)}).strict());
  if(b.assigneeId){
    const targetAccess=await accessFor(c,a.p.id,b.assigneeId);
    if(!targetAccess.role)throw invalid("Tasks can only be assigned to active project participants.");
  }
  const t=newId("ptask");
  await executeBatch([{sql:"INSERT INTO clarion_project_tasks(id,project_id,milestone_id,title,assignee_id,due_date) VALUES(?,?,?,?,?,?)",args:[t,a.p.id,m,b.title,b.assigneeId,b.dueDate]},audit(a.p.id,actor(c),"task_created",t,m)]);
  return c.json({id:t},201);
}));
clarionProjectsRoutes.post(base+"/:projectId/tasks/:taskId",...customer,protectedPlanningRoute(async c=>{
  if(!await hasTable("clarion_project_tasks"))throw unavailable();
  const a=await project(c);if(!a.role)throw unavailable();if(!["draft","active","paused","blocked"].includes(a.p.status))throw conflict("This project is closed.");
  const t=c.req.param("taskId")!,u=actor(c),b=await body(c,z.object({status:z.enum(["todo","doing","done","blocked"])}).strict());
  const isEditor=["owner","manager"].includes(a.role);
  await batchChange([{sql:"UPDATE clarion_project_tasks SET status=?,updated_at=datetime('now') WHERE id=? AND project_id=? AND (?=1 OR assignee_id=?)",args:[b.status,t,a.p.id,isEditor?1:0,u]},requireChangedRow,audit(a.p.id,u,"task_"+b.status,t)]);
  return c.json({ok:true});
}));
clarionProjectsRoutes.post(base+"/:projectId/updates",...customer,protectedPlanningRoute(async c=>{
  const a=await project(c);active(a);
  const b=await body(c,z.object({kind:z.enum(["progress","observation","response"]),audience:z.enum(["members","public"]).default("members"),body:text(1500),observedOn:date.nullable().default(null),locationLabel:z.string().trim().max(120).nullable().default(null),replyTo:id.nullable().default(null)}).strict());
  if(b.audience==="public"&&a.p.audience!=="public")throw unavailable();
  if(b.kind==="observation"){if(!a.p.community_monitor||a.p.audience!=="public"||b.audience!=="public"||!b.observedOn||!b.locationLabel)throw invalid("Public community observations need a date and general area.");}
  else editor(a);
  if(b.kind==="response"&&(!b.replyTo||!await get("SELECT id FROM clarion_project_updates WHERE id=? AND project_id=? AND kind='observation' AND review='published'",[b.replyTo,a.p.id])))throw unavailable();
  if(b.kind!=="response"&&b.replyTo)throw invalid("Only responses link to an observation.");
  const u=newId("pupd");await executeBatch([{sql:"INSERT INTO clarion_project_updates(id,project_id,author_id,kind,audience,body,observed_on,location_label,review,reply_to) VALUES(?,?,?,?,?,?,?,?,?,?)",args:[u,a.p.id,actor(c),b.kind,b.audience,b.body,b.observedOn,b.locationLabel,b.kind==="observation"?"pending":"published",b.replyTo]},audit(a.p.id,actor(c),"update_"+b.kind,u)]);
  return c.json({id:u},201);
}));
clarionProjectsRoutes.post(base+"/:projectId/observations/:updateId/review",...customer,protectedPlanningRoute(async c=>{
  const a=await project(c);editor(a);const b=await body(c,z.object({publish:z.boolean(),reason:text(400)}).strict());
  const u=c.req.param("updateId")!;
  await batchChange([{sql:"UPDATE clarion_project_updates SET review=? WHERE id=? AND project_id=? AND kind='observation' AND review='pending'",args:[b.publish?"published":"hidden",u,a.p.id]},requireChangedRow,audit(a.p.id,actor(c),b.publish?"observation_published":"observation_hidden",u,b.reason)]);
  return c.json({ok:true});
}));
clarionProjectsRoutes.post(base+"/:projectId/resources",...customer,protectedPlanningRoute(async c=>{
  const a=await project(c);editor(a);
  const b=await body(c,z.object({title:text(120),unit:text(32),target:qty,audience:z.enum(["members","public"]).default("members")}).strict());
  if(b.audience==="public"&&a.p.audience!=="public")throw unavailable();
  const r=newId("pres");
  await executeBatch([{sql:"INSERT INTO clarion_project_resources(id,project_id,title,unit,target,audience) VALUES(?,?,?,?,?,?)",args:[r,a.p.id,b.title,b.unit,b.target,b.audience]},audit(a.p.id,actor(c),"resource_created",r)]);
  return c.json({id:r},201);
}));
clarionProjectsRoutes.post(base+"/:projectId/resources/:resourceId/offer",...customer,protectedPlanningRoute(async c=>{
  const a=await project(c);active(a);if(!canRead(a))throw unavailable();const b=await body(c,z.object({quantity:qty,requestId:id}).strict()),r=c.req.param("resourceId")!,u=actor(c);
  const prior=await get<{resource_id:string;user_id:string;quantity:number}>("SELECT o.resource_id,o.user_id,o.quantity FROM clarion_project_resource_offers o JOIN clarion_project_resources r ON r.id=o.resource_id WHERE o.id=? AND r.project_id=? AND (r.audience='public' OR ?=1)",[b.requestId,a.p.id,a.role?1:0]);
  if(prior){if(prior.resource_id===r&&prior.user_id===u&&Number(prior.quantity)===b.quantity)return c.json({id:b.requestId},200);throw conflict("Request ID already in use.");}
  await batchChange([
    {sql:"UPDATE clarion_project_resources SET committed=committed+? WHERE id=? AND project_id=? AND (audience='public' OR ?=1) AND committed+delivered+?<=target AND EXISTS(SELECT 1 FROM clarion_projects WHERE id=? AND status='active')",args:[b.quantity,r,a.p.id,a.role?1:0,b.quantity,a.p.id]},requireChangedRow,
    {sql:"INSERT INTO clarion_project_resource_offers(id,resource_id,user_id,quantity,status) VALUES(?,?,?,?,'pledged')",args:[b.requestId,r,u,b.quantity]},audit(a.p.id,u,"resource_pledged",r),
  ]);return c.json({id:b.requestId},201);
}));
clarionProjectsRoutes.post(base+"/:projectId/offers/:offerId",...customer,protectedPlanningRoute(async c=>{
  const a=await project(c);if(!canRead(a)||["completed","cancelled","draft"].includes(a.p.status))throw unavailable();const b=await body(c,z.object({action:z.enum(["cancel","deliver"]),received:z.number().int().min(1).max(100000).optional()}).strict());
  const o=await get<{resource_id:string;user_id:string;quantity:number}>("SELECT o.resource_id,o.user_id,o.quantity FROM clarion_project_resource_offers o JOIN clarion_project_resources r ON r.id=o.resource_id WHERE o.id=? AND o.status='pledged' AND r.project_id=?",[c.req.param("offerId")!,a.p.id]);if(!o)throw unavailable();
  if(b.action==="deliver"){editor(a);active(a);}else if(o.user_id!==actor(c))editor(a);
  const delivered=b.action==="deliver"?b.received??Number(o.quantity):0;if(delivered>Number(o.quantity))throw invalid("Received exceeds pledged quantity.");
  await batchChange([{sql:"UPDATE clarion_project_resource_offers SET status=?,delivered=? WHERE id=? AND status='pledged'",args:[b.action==="deliver"?"delivered":"cancelled",delivered,c.req.param("offerId")!]},requireChangedRow,{sql:"UPDATE clarion_project_resources SET committed=committed-?,delivered=delivered+? WHERE id=? AND project_id=? AND committed>=?",args:[Number(o.quantity),delivered,o.resource_id,a.p.id,Number(o.quantity)]},requireChangedRow,audit(a.p.id,actor(c),"resource_"+b.action,c.req.param("offerId")!,String(delivered))]);
  return c.json({ok:true});
}));
clarionProjectsRoutes.post(base+"/:projectId/expenses",...customer,protectedRoute(async c=>{
  const a=await project(c);editor(a);active(a);
  if(a.p.finance_mode!=="self"&&a.p.finance_mode!=="external")throw conflict("This workflow records external/self-funded expenses only; it cannot move Peebee funds.");
  const b=await body(c,z.object({purpose:text(200),category:text(100),supplier:text(120),amountUgx:money,receiptReference:z.string().trim().max(160).nullable().default(null),milestoneId:id.nullable().default(null),quantity:qty.nullable().default(null),unitPriceUgx:money.nullable().default(null),expenseDate:date.nullable().default(null)}).strict());
  if((b.quantity===null)!==(b.unitPriceUgx===null)||b.quantity!==null&&b.unitPriceUgx!==null&&b.quantity*b.unitPriceUgx!==b.amountUgx)throw invalid("Quantity times unit price must match the reported expense total.");
  if(b.milestoneId&&!await get("SELECT id FROM clarion_project_milestones WHERE id=? AND project_id=?",[b.milestoneId,a.p.id]))throw unavailable();
  const r=newId("pexp");await executeBatch([{sql:`INSERT INTO clarion_project_expenses(id,project_id,requester_id,purpose,category,supplier,amount_ugx,receipt_reference,milestone_id,review,quantity,unit_price_ugx,expense_date,duplicate_reference_flag)
  VALUES(?,?,?,?,?,?,?,?,?,CASE WHEN ? IS NOT NULL AND EXISTS(SELECT 1 FROM clarion_project_expenses e WHERE e.project_id=? AND lower(trim(e.supplier))=lower(trim(?)) AND lower(trim(e.receipt_reference))=lower(trim(?))) THEN 'disputed' ELSE ? END,?,?,?,CASE WHEN ? IS NOT NULL AND EXISTS(SELECT 1 FROM clarion_project_expenses e WHERE e.project_id=? AND lower(trim(e.supplier))=lower(trim(?)) AND lower(trim(e.receipt_reference))=lower(trim(?))) THEN 1 ELSE 0 END)`,
  args:[r,a.p.id,actor(c),b.purpose,b.category,b.supplier,b.amountUgx,b.receiptReference,b.milestoneId,b.receiptReference,a.p.id,b.supplier,b.receiptReference,b.receiptReference?"evidence_recorded":"reported",b.quantity,b.unitPriceUgx,b.expenseDate,b.receiptReference,a.p.id,b.supplier,b.receiptReference]},audit(a.p.id,actor(c),"expense_reported",r)]);
  return c.json({id:r},201);
}));
clarionProjectsRoutes.post(base+"/:projectId/expenses/:expenseId/review",...customer,protectedRoute(async c=>{
  const a=await project(c);active(a);
  const b=await body(c,z.object({action:z.enum(["confirm","dispute","resolve","delivery"]),reason:text(600)}).strict());
  const e=await get<{requester_id:string;review:string;delivery:string}>("SELECT requester_id,review,delivery FROM clarion_project_expenses WHERE id=? AND project_id=?",[c.req.param("expenseId")!,a.p.id]);if(!e||!a.role)throw unavailable();
  if(b.action==="delivery"){if(a.role!=="inspector"||e.requester_id===actor(c)||e.review==="disputed")throw unavailable();}
  else if(!["owner","approver","treasurer"].includes(a.role)||e.requester_id===actor(c))throw unavailable();
  if(b.action==="confirm"&&!(e.review==="reported"||e.review==="evidence_recorded"))throw conflict("Only new reports can be confirmed.");
  if(b.action==="resolve"&&e.review!=="disputed")throw conflict("No open dispute.");
  if(b.action==="dispute"&&e.review==="disputed")throw conflict("Already disputed.");
  const next=b.action==="confirm"?"independently_confirmed":b.action==="dispute"?"disputed":b.action==="resolve"?"resolved":e.review;
  await batchChange([{sql:"UPDATE clarion_project_expenses SET review=?,delivery=? WHERE id=? AND project_id=? AND review=? AND delivery=?",args:[next,b.action==="delivery"?"confirmed":e.delivery,c.req.param("expenseId")!,a.p.id,e.review,e.delivery]},requireChangedRow,audit(a.p.id,actor(c),"expense_"+b.action,c.req.param("expenseId")!,b.reason)]);
  return c.json({ok:true});
}));
const tokenSchema=z.string().regex(/^[a-f0-9]{64}$/);
const hash=(token:string)=>createHash("sha256").update(token).digest("hex");
type SupplierInvite={id:string;project_id:string;expense_id:string;bound_supplier_id:string|null;issuer_id:string;expires_at:string;used_at:string|null;revoked_at:string|null};
async function supplierInvite(token:string){
 const v=await get<SupplierInvite>(`SELECT i.id,i.project_id,i.expense_id,i.bound_supplier_id,i.issuer_id,i.expires_at,i.used_at,i.revoked_at FROM clarion_project_supplier_invites i JOIN clarion_projects p ON p.id=i.project_id JOIN clarion_project_expenses e ON e.id=i.expense_id AND e.project_id=p.id WHERE i.token_hash=? AND p.environment='sandbox' AND p.status='active' AND i.expires_at>datetime('now') AND i.revoked_at IS NULL AND i.used_at IS NULL`,[hash(token)]);
 if(!v)throw unavailable();const issuer=await access(v.project_id,v.issuer_id);if(!issuer.role||!["owner","manager"].includes(issuer.role))throw unavailable();return v;
}
clarionProjectsRoutes.post(base+"/:projectId/expenses/:expenseId/supplier-link",...customer,protectedRoute(async c=>{
 const a=await project(c);editor(a);active(a);
 if(a.p.finance_mode!=="external"&&a.p.finance_mode!=="self")throw unavailable();
 const b=await body(c,z.object({supplierUserId:id.nullable().default(null)}).strict()),e=c.req.param("expenseId")!,u=actor(c);
 if(!await get("SELECT id FROM clarion_project_expenses WHERE id=? AND project_id=?",[e,a.p.id]))throw unavailable();
 if(b.supplierUserId&&(!await findActiveUserWithRoleById(b.supplierUserId,"customer")||b.supplierUserId===u||b.supplierUserId===a.p.owner_id))throw unavailable();
 const cfg=await getChannelsConfig(),linkId=newId("pslink"),token=randomBytes(32).toString("hex"),expiry=cfg.projects.supplierConfirmMinutes;
 await executeBatch([{sql:"UPDATE clarion_project_supplier_invites SET revoked_at=datetime('now') WHERE expense_id=? AND project_id=? AND revoked_at IS NULL AND used_at IS NULL",args:[e,a.p.id]},
 {sql:"INSERT INTO clarion_project_supplier_invites(id,project_id,expense_id,issuer_id,bound_supplier_id,token_hash,expires_at) VALUES(?,?,?,?,?,?,datetime('now','+'||?||' minutes'))",args:[linkId,a.p.id,e,u,b.supplierUserId,hash(token),expiry]},audit(a.p.id,u,"supplier_link_created",e,linkId)]);
 return c.json({id:linkId,token,expiresInMinutes:expiry},201);
}));
clarionProjectsRoutes.post(base+"/:projectId/supplier-links/:linkId/revoke",...customer,protectedRoute(async c=>{
 const a=await project(c);editor(a);
 await batchChange([{sql:"UPDATE clarion_project_supplier_invites SET revoked_at=datetime('now') WHERE id=? AND project_id=? AND revoked_at IS NULL AND used_at IS NULL",args:[c.req.param("linkId")!,a.p.id]},requireChangedRow,audit(a.p.id,actor(c),"supplier_link_revoked",c.req.param("linkId")!)]);
 return c.json({ok:true});
}));
clarionProjectsRoutes.post(base+"/supplier-confirm/view",protectedRoute(async c=>{
 const b=await body(c,z.object({token:tokenSchema}).strict()),invite=await supplierInvite(b.token),u=await auth(c);
 if(invite.bound_supplier_id&&u!==invite.bound_supplier_id)throw unavailable();
 // Deliberately do not reveal the project's ID, claims, receipts, location, finances or participant identities.
 const expense=await get<{supplier:string}>("SELECT supplier FROM clarion_project_expenses WHERE id=? AND project_id=?",[invite.expense_id,invite.project_id]);if(!expense)throw unavailable();
 return c.json({supplier:expense.supplier,authenticated:!!invite.bound_supplier_id,sandbox:true});
}));
clarionProjectsRoutes.post(base+"/supplier-confirm/submit",protectedRoute(async c=>{
 const b=await body(c,z.object({token:tokenSchema,actualAmount:money,actualQuantity:qty.nullable().default(null),actualUnitPrice:money.nullable().default(null),actualDate:date,transactionReference:z.string().trim().max(160).nullable().default(null)}).strict()),invite=await supplierInvite(b.token),u=await auth(c);
 if(invite.bound_supplier_id&&u!==invite.bound_supplier_id)throw unavailable();
 if((b.actualQuantity===null)!==(b.actualUnitPrice===null)||b.actualQuantity!==null&&b.actualUnitPrice!==null&&b.actualQuantity*b.actualUnitPrice!==b.actualAmount)throw invalid("Quantity and unit price must match the actual total.");
 const e=await get<{amount_ugx:number;quantity:number|null;unit_price_ugx:number|null;expense_date:string|null;receipt_reference:string|null}>("SELECT amount_ugx,quantity,unit_price_ugx,expense_date,receipt_reference FROM clarion_project_expenses WHERE id=? AND project_id=?",[invite.expense_id,invite.project_id]);if(!e)throw unavailable();
 const mismatch=Number(e.amount_ugx)!==b.actualAmount||e.quantity!==null&&Number(e.quantity)!==b.actualQuantity||e.unit_price_ugx!==null&&Number(e.unit_price_ugx)!==b.actualUnitPrice||!!e.expense_date&&e.expense_date!==b.actualDate||!!e.receipt_reference&&e.receipt_reference!==b.transactionReference;
 const response=newId("psresp");await batchChange([
 {sql:"UPDATE clarion_project_supplier_invites SET used_at=datetime('now') WHERE id=? AND token_hash=? AND used_at IS NULL AND revoked_at IS NULL AND expires_at>datetime('now') AND EXISTS(SELECT 1 FROM clarion_projects p WHERE p.id=clarion_project_supplier_invites.project_id AND p.status='active' AND p.environment='sandbox')",args:[invite.id,hash(b.token)]},requireChangedRow,
 {sql:"INSERT INTO clarion_project_supplier_responses(id,invite_id,expense_id,responder_id,identity_kind,actual_amount,actual_quantity,actual_unit_price,actual_date,transaction_reference,mismatch) VALUES(?,?,?,?,?,?,?,?,?,?,?)",args:[response,invite.id,invite.expense_id,invite.bound_supplier_id?u:null,invite.bound_supplier_id?"authenticated_supplier":"capability_only",b.actualAmount,b.actualQuantity,b.actualUnitPrice,b.actualDate,b.transactionReference,mismatch?1:0]},
 {sql:"UPDATE clarion_project_expenses SET review=CASE WHEN ?=1 THEN 'disputed' WHEN review='reported' THEN 'evidence_recorded' ELSE review END WHERE id=? AND project_id=?",args:[mismatch?1:0,invite.expense_id,invite.project_id]},requireChangedRow,
 ...(invite.bound_supplier_id&&u?[audit(invite.project_id,u,"authenticated_supplier_response",invite.expense_id,response)]:[])
 ]);
 return c.json({recorded:true,mismatch,identityVerified:!!invite.bound_supplier_id},201);
}));
clarionProjectsRoutes.post(base+"/:projectId/milestones/:milestoneId/inspect",...customer,protectedPlanningRoute(async c=>{
 const a=await project(c);active(a);if(a.role!=="inspector")throw unavailable();
 const b=await body(c,z.object({result:z.enum(["accepted","rejected"]),evidence:text(1000)}).strict()),m=c.req.param("milestoneId")!,u=actor(c);
 if(!await get("SELECT id FROM clarion_project_milestones WHERE id=? AND project_id=? AND status='done'",[m,a.p.id]))throw conflict("Record milestone completion before independent inspection.");
 const i=newId("pinspect");await executeBatch([{sql:"INSERT INTO clarion_project_inspections(id,project_id,milestone_id,inspector_id,result,evidence) VALUES(?,?,?,?,?,?)",args:[i,a.p.id,m,u,b.result,b.evidence]},audit(a.p.id,u,"inspection_"+b.result,m,b.evidence)]);
 return c.json({id:i},201);
}));
// Bidirectional, audience-aware navigation. A private project can expose only an explicitly approved preview, never its ID.
clarionProjectsRoutes.get(base+"/linked/:kind/:targetId",protectedRoute(async c=>{
  const kind=c.req.param("kind"),target=c.req.param("targetId")!,u=await auth(c);
  if(!id.safeParse(target).success||!["campaign","group"].includes(kind!))throw unavailable();
  const found=[];
  if(kind==="group"){
    if(!u||!await groupRole(target,u))throw unavailable();
    const rows=(await db.execute({sql:"SELECT id FROM clarion_projects WHERE group_id=? AND environment='sandbox' ORDER BY created_at DESC LIMIT 100",args:[target]})).rows;
    for(const row of rows){const a=await accessFor(c,String(row.id),u);if(canRead(a))found.push({title:a.p.title,summary:a.role?a.p.objective:a.p.public_summary,id:a.p.id,status:a.p.status,previewOnly:false});}
    if(!await groupRole(target,u,env(c)))throw unavailable();
  }else{
    if(!await get("SELECT id FROM causes WHERE id=? AND environment='sandbox' AND status='live'",[target]))throw unavailable();
    const links=(await db.execute({sql:"SELECT project_id,audience,preview_title,preview_summary FROM clarion_project_links WHERE kind='campaign' AND target_id=? AND active=1",args:[target]})).rows;
    for(const link of links){
      const a=await accessFor(c,String(link.project_id),u);
      if(a.role){found.push({title:a.p.title,summary:a.p.objective,id:a.p.id,status:a.p.status,previewOnly:false});continue;}
      if(link.audience!=="public")continue;
      if(a.p.audience==="public"&&a.p.status!=="draft"){found.push({title:a.p.title,summary:a.p.public_summary,id:a.p.id,status:a.p.status,previewOnly:false});continue;}
      if(a.p.status!=="draft"&&link.preview_title&&link.preview_summary)found.push({title:link.preview_title,summary:link.preview_summary,previewOnly:true});
    }
  }
  return c.json({projects:found});
}));
clarionProjectsRoutes.post(base+"/:projectId/link-campaign",...customer,protectedRoute(async c=>{
  const a=await project(c);owner(a);editor(a);const b=await body(c,z.object({causeId:id,audience:z.enum(["members","public"]),previewTitle:z.string().trim().max(120).nullable().default(null),previewSummary:z.string().trim().max(500).nullable().default(null),confirmPublic:z.boolean().default(false)}).strict());
  // Existing legacy causes keep independent accounts; this informational link never moves funds.
  if(!await get("SELECT id FROM causes WHERE id=? AND owner_id=? AND environment='sandbox' AND status='live'",[b.causeId,actor(c)]))throw unavailable();
  if(b.audience==="public"){
    if(a.p.status==="draft"||!b.confirmPublic)throw invalid("Review and explicitly approve the public preview first.");
    if(a.p.audience!=="public"&&(!b.previewTitle||!b.previewSummary))throw invalid("A private project requires a separately approved public preview without internal details.");
  }
  const title=b.audience==="public"&&a.p.audience!=="public"?b.previewTitle:null,summary=b.audience==="public"&&a.p.audience!=="public"?b.previewSummary:null;
  await batchChange([{sql:"INSERT INTO clarion_project_links(project_id,kind,target_id,audience,preview_title,preview_summary,active) VALUES(?,'campaign',?,?,?,?,1) ON CONFLICT(project_id,kind,target_id) DO UPDATE SET audience=excluded.audience,preview_title=excluded.preview_title,preview_summary=excluded.preview_summary,active=1 WHERE clarion_project_links.active=0",args:[a.p.id,b.causeId,b.audience,title,summary]},requireChangedRow,audit(a.p.id,actor(c),"campaign_linked",b.causeId,JSON.stringify({audience:b.audience,title,summary}))]);
  return c.json({ok:true});
}));
clarionProjectsRoutes.post(base+"/:projectId/unlink-campaign",...customer,protectedRoute(async c=>{
  const a=await project(c);owner(a);const b=await body(c,z.object({causeId:id,reason:text(400)}).strict());
  await batchChange([{sql:"UPDATE clarion_project_links SET active=0 WHERE project_id=? AND kind='campaign' AND target_id=? AND active=1",args:[a.p.id,b.causeId]},requireChangedRow,audit(a.p.id,actor(c),"campaign_unlinked",b.causeId,b.reason)]);
  return c.json({ok:true});
}));

export { protectedRoute, project, actor, customer, body, owner, editor, unavailable, invalid, conflict, audit, get, batchChange };
export type { Access };

// Procurement records are decisions, not payment instructions. Selection never releases money.
async function procurementReady(){for(const t of ["clarion_project_procurements","clarion_project_quotes","clarion_project_documents"])if(!await hasTable(t))throw unavailable();}
const procurementPath=base+"/:projectId/procurement";
clarionProjectsRoutes.get(procurementPath,...customer,protectedRoute(async c=>{
 await procurementReady();const a=await project(c);if(!a.role)throw unavailable();
 const [items,quotes,documents]=await Promise.all([
 db.execute({sql:"SELECT * FROM clarion_project_procurements WHERE project_id=? ORDER BY created_at DESC,id",args:[a.p.id]}),
 db.execute({sql:"SELECT q.* FROM clarion_project_quotes q JOIN clarion_project_procurements p ON p.id=q.procurement_id WHERE p.project_id=? ORDER BY q.total_ugx,q.id",args:[a.p.id]}),
 db.execute({sql:"SELECT id,subject_kind,subject_id,name,mime,size_bytes,created_at FROM clarion_project_documents WHERE project_id=? ORDER BY created_at DESC,id",args:[a.p.id]})]);
 if((await project(c)).role!==a.role)throw unavailable();
 return c.json({items:items.rows,quotes:quotes.rows,documents:documents.rows});
}));
clarionProjectsRoutes.post(procurementPath,...customer,protectedRoute(async c=>{
 await procurementReady();const a=await project(c);editor(a);active(a);
 const b=await body(c,z.object({purpose:text(200),quantity:qty,unit:text(40),milestoneId:id.nullable().default(null)}).strict());
 if(b.milestoneId&&!await get("SELECT id FROM clarion_project_milestones WHERE project_id=? AND id=?",[a.p.id,b.milestoneId]))throw unavailable();
 const r=newId("porder");await executeBatch([{sql:"INSERT INTO clarion_project_procurements(id,project_id,requester_id,purpose,quantity,unit,milestone_id) VALUES(?,?,?,?,?,?,?)",args:[r,a.p.id,actor(c),b.purpose,b.quantity,b.unit,b.milestoneId]},audit(a.p.id,actor(c),"procurement_created",r)]);
 return c.json({id:r},201);
}));
clarionProjectsRoutes.post(procurementPath+"/:itemId/quotes",...customer,protectedRoute(async c=>{
 await procurementReady();const a=await project(c);editor(a);active(a);
 const b=await body(c,z.object({supplier:text(120),unitPriceUgx:money,validUntil:date,deliveryDate:date.nullable().default(null),terms:text(600)}).strict());
 const item=await get<{id:string;quantity:number;selected_quote_id:string|null}>("SELECT id,quantity,selected_quote_id FROM clarion_project_procurements WHERE id=? AND project_id=?",[c.req.param("itemId")!,a.p.id]);
 if(!item)throw unavailable();if(item.selected_quote_id)throw conflict("Selection is final; start a new procurement for revised terms.");
 const total=item.quantity*b.unitPriceUgx;if(total>1_000_000_000)throw invalid("Quote total is too large.");
 const q=newId("pquote");await batchChange([{sql:"INSERT INTO clarion_project_quotes(id,procurement_id,supplier,unit_price_ugx,total_ugx,valid_until,delivery_date,terms,submitted_by) SELECT ?,id,?,?,?,?,?,?,? FROM clarion_project_procurements WHERE id=? AND project_id=? AND selected_quote_id IS NULL",args:[q,b.supplier,b.unitPriceUgx,total,b.validUntil,b.deliveryDate,b.terms,actor(c),item.id,a.p.id]},requireChangedRow,audit(a.p.id,actor(c),"quote_recorded",q)]);
 return c.json({id:q,totalUgx:total},201);
}));
clarionProjectsRoutes.post(procurementPath+"/:itemId/select",...customer,protectedRoute(async c=>{
 await procurementReady();const a=await project(c);active(a);
 const u=actor(c),b=await body(c,z.object({quoteId:id,reason:text(600),noConflict:z.literal(true)}).strict());
 if(a.role!=="owner"&&a.role!=="approver")throw unavailable();
 const solo=a.p.finance_mode==="self"&&!a.p.group_id&&!await get("SELECT user_id FROM clarion_project_members WHERE project_id=? AND status='active'",[a.p.id]);
 await batchChange([{sql:`UPDATE clarion_project_procurements SET selected_quote_id=?,selection_reason=?,selected_by=?,selected_at=datetime('now') WHERE id=? AND project_id=? AND selected_quote_id IS NULL AND (?=1 OR requester_id!=?) AND EXISTS(SELECT 1 FROM clarion_project_quotes q WHERE q.id=? AND q.procurement_id=clarion_project_procurements.id AND q.valid_until>=date('now') AND (?=1 OR q.submitted_by!=?))`,args:[b.quoteId,b.reason,u,c.req.param("itemId")!,a.p.id,solo?1:0,u,b.quoteId,solo?1:0,u]},requireChangedRow,audit(a.p.id,u,"quote_selected",b.quoteId,b.reason)]);
 return c.json({ok:true});
}));
// R2 uses the existing protected bucket. No storage address is exposed or accepted.
// Safe size cap is structural, not an operational limit; raw document blobs are never served inline.
const documentPath=base+"/:projectId/documents";
const documentKinds=z.enum(["expense","milestone","quote"]);
async function documentSubject(projectId:string,kind:string,subject:string){
 const sql=kind==="expense"?"SELECT id FROM clarion_project_expenses WHERE project_id=? AND id=?":kind==="milestone"?"SELECT id FROM clarion_project_milestones WHERE project_id=? AND id=?":"SELECT q.id FROM clarion_project_quotes q JOIN clarion_project_procurements p ON p.id=q.procurement_id WHERE p.project_id=? AND q.id=?";
 if(!await get(sql,[projectId,subject]))throw unavailable();
}
function documentMime(bytes:Buffer){if(bytes.subarray(0,5).toString()==="%PDF-")return "application/pdf";if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return "image/png";if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return "image/jpeg";return null;}
clarionProjectsRoutes.post(documentPath,...customer,protectedRoute(async c=>{
 await procurementReady();const a=await project(c);editor(a);active(a);
 if(!r2IsReady())throw conflict("Private document storage is unavailable.");
 const b=await body(c,z.object({subjectKind:documentKinds,subjectId:id,name:text(120),base64:z.string().min(4).max(2_800_000).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).strict());
 await documentSubject(a.p.id,b.subjectKind,b.subjectId);
 const bytes=Buffer.from(b.base64,"base64"),mime=documentMime(bytes);
 if(!mime||bytes.length>2_000_000||bytes.toString("base64")!==b.base64)throw invalid("Use a valid PDF, PNG or JPEG (maximum 2 MB).");
 const sha=createHash("sha256").update(bytes).digest("hex"),fileId=newId("pdoc"),key="sandbox/clarion-project-documents/"+a.p.id+"/"+fileId;
 const old=await get<{id:string}>("SELECT id FROM clarion_project_documents WHERE project_id=? AND subject_kind=? AND subject_id=? AND sha256=?",[a.p.id,b.subjectKind,b.subjectId,sha]);if(old)return c.json({id:old.id,replay:true});
 const bucket=getR2Bucket();await bucket.put(key,bytes,{httpMetadata:{contentType:mime}});
 try{const renewed=await project(c);editor(renewed);active(renewed);await executeBatch([{sql:"INSERT INTO clarion_project_documents(id,project_id,subject_kind,subject_id,uploaded_by,name,mime,size_bytes,sha256,storage_key) VALUES(?,?,?,?,?,?,?,?,?,?)",args:[fileId,a.p.id,b.subjectKind,b.subjectId,actor(c),b.name.replace(/[\\/\r\n]/g,"_"),mime,bytes.length,sha,key]},audit(a.p.id,actor(c),"document_uploaded",fileId)]);}
 catch(e){await bucket.delete(key).catch(()=>undefined);throw e;}
 return c.json({id:fileId},201);
}));
clarionProjectsRoutes.get(documentPath+"/:documentId",...customer,protectedRoute(async c=>{
 await procurementReady();const a=await project(c);if(!a.role||!r2IsReady())throw unavailable();
 const d=await get<{name:string;mime:string;storage_key:string;sha256:string;size_bytes:number}>("SELECT name,mime,storage_key,sha256,size_bytes FROM clarion_project_documents WHERE id=? AND project_id=?",[c.req.param("documentId")!,a.p.id]);if(!d||!d.storage_key.startsWith("sandbox/clarion-project-documents/"+a.p.id+"/"))throw unavailable();
 const obj=await getR2Bucket().get(d.storage_key);if(!obj)throw unavailable();
 const bytes=Buffer.from(await new Response(obj.body).arrayBuffer());
 if(bytes.length!==d.size_bytes||createHash("sha256").update(bytes).digest("hex")!==d.sha256||documentMime(bytes)!==d.mime)throw unavailable();
 if((await project(c)).role!==a.role)throw unavailable();
 return c.json({name:d.name,mime:d.mime,base64:bytes.toString("base64")});
}));

// Pooled budget/role changes use an immutable proposal and unanimous current active members.
// No change to category purpose, contributor restriction, terms, thresholds or payout destination.
const revisionPath=base+"/:projectId/revisions";
type Revision={id:string;project_id:string;kind:string;target_id:string;old_value:string;new_value:string;status:string};
async function revisionReady(a:Access){await procurementReady();if(!await hasTable("clarion_project_revisions")||!await hasTable("clarion_project_revision_votes")||!await hasTable("clarion_project_finance_rules"))throw unavailable();if(!a.role||a.p.group_id||a.p.finance_mode!=="pooled"||!(await getChannelsConfig()).projects.sandboxWalletEnabled)throw unavailable();}
clarionProjectsRoutes.get(revisionPath,...customer,protectedRoute(async c=>{
 const a=await project(c);await revisionReady(a);
 const [revisions,votes,budgets,members]=await Promise.all([
 db.execute({sql:"SELECT * FROM clarion_project_revisions WHERE project_id=? ORDER BY created_at DESC,id",args:[a.p.id]}),
 db.execute({sql:"SELECT v.revision_id,v.user_id,v.role_snapshot,v.decision FROM clarion_project_revision_votes v JOIN clarion_project_revisions r ON r.id=v.revision_id WHERE r.project_id=?",args:[a.p.id]}),
 db.execute({sql:"SELECT id,label,cap,spent,committed FROM clarion_project_budget_categories WHERE project_id=?",args:[a.p.id]}),
 db.execute({sql:"SELECT user_id,role FROM clarion_project_members WHERE project_id=? AND status='active'",args:[a.p.id]})]);
 if((await project(c)).role!==a.role)throw unavailable();return c.json({revisions:revisions.rows,votes:votes.rows,budgets:budgets.rows,members:members.rows,userId:actor(c)});
}));
clarionProjectsRoutes.post(revisionPath,...customer,protectedRoute(async c=>{
 const a=await project(c);await revisionReady(a);owner(a);active(a);
 const b=await body(c,z.discriminatedUnion("kind",[z.object({kind:z.literal("budget_cap"),targetId:id,cap:money,reason:text(600)}).strict(),z.object({kind:z.literal("member_role"),targetId:id,role:z.enum(roles),reason:text(600)}).strict()]));
 const p=a.p.id,u=actor(c),r=newId("prev");
 if(!await get("SELECT id FROM clarion_project_finance_rules WHERE project_id=? AND status='open'",[p]))throw conflict("Funding terms are not open.");
 let oldValue:string,newValue:string;
 if(b.kind==="budget_cap"){const cat=await get<{cap:number;committed:number;spent:number}>("SELECT cap,committed,spent FROM clarion_project_budget_categories WHERE project_id=? AND id=?",[p,b.targetId]);if(!cat)throw unavailable();if(b.cap<cat.committed+cat.spent)throw conflict("Cap cannot be below existing commitment and spending.");oldValue=String(cat.cap);newValue=String(b.cap);}
 else {const m=await get<{role:string}>("SELECT role FROM clarion_project_members WHERE project_id=? AND user_id=? AND status='active'",[p,b.targetId]);if(!m)throw unavailable();oldValue=m.role;newValue=b.role;}
 if(oldValue===newValue)throw invalid("There is no change to approve.");
 await batchChange([{sql:"INSERT INTO clarion_project_revisions(id,project_id,proposed_by,kind,target_id,old_value,new_value,reason,status) VALUES(?,?,?,?,?,?,?,?,'pending')",args:[r,p,u,b.kind,b.targetId,oldValue,newValue,b.reason]},
 {sql:"INSERT INTO clarion_project_revision_votes(revision_id,user_id,role_snapshot) SELECT ?,user_id,role FROM clarion_project_members WHERE project_id=? AND status='active'",args:[r,p]},
 {sql:"INSERT INTO clarion_project_revision_votes(revision_id,user_id,role_snapshot) VALUES(?,?,'owner')",args:[r,u]},audit(p,u,"revision_proposed",r,b.reason)]);
 return c.json({id:r},201);
}));
clarionProjectsRoutes.post(revisionPath+"/:revisionId/vote",...customer,protectedRoute(async c=>{
 const a=await project(c);await revisionReady(a);active(a);const u=actor(c),r=c.req.param("revisionId")!;
 const b=await body(c,z.object({decision:z.enum(["approve","decline"])}).strict());
 await batchChange([{sql:"UPDATE clarion_project_revision_votes SET decision=?,decided_at=datetime('now') WHERE revision_id=? AND user_id=? AND role_snapshot=? AND decision IS NULL AND EXISTS(SELECT 1 FROM clarion_project_revisions WHERE id=? AND project_id=? AND status='pending')",args:[b.decision,r,u,a.role!,r,a.p.id]},requireChangedRow,
 ...(b.decision==="decline"?[{sql:"UPDATE clarion_project_revisions SET status='declined',resolved_at=datetime('now') WHERE id=? AND project_id=? AND status='pending'",args:[r,a.p.id]},requireChangedRow]:[]),audit(a.p.id,u,"revision_"+b.decision,r)]);
 return c.json({ok:true});
}));
clarionProjectsRoutes.post(revisionPath+"/:revisionId/apply",...customer,protectedRoute(async c=>{
 const a=await project(c);await revisionReady(a);owner(a);active(a);const p=a.p.id,u=actor(c),r=c.req.param("revisionId")!;
 const v=await get<Revision>("SELECT * FROM clarion_project_revisions WHERE id=? AND project_id=? AND status='pending'",[r,p]);if(!v)throw unavailable();
 // Mark applied only when all current active signatories approved the exact old/new values.
 // Block unsettled obligations before changing authorities.
 const guard={sql:`UPDATE clarion_project_revisions SET status='applied',resolved_at=datetime('now') WHERE id=? AND project_id=? AND status='pending'
 AND EXISTS(SELECT 1 FROM clarion_projects WHERE id=? AND owner_id=? AND status='active' AND environment='sandbox')
 AND EXISTS(SELECT 1 FROM clarion_project_finance_rules WHERE project_id=? AND status='open')
 AND NOT EXISTS(SELECT 1 FROM clarion_project_revision_votes WHERE revision_id=? AND (decision IS NULL OR decision!='approve'))
 AND NOT EXISTS(SELECT 1 FROM clarion_project_members m WHERE m.project_id=? AND m.status='active' AND NOT EXISTS(SELECT 1 FROM clarion_project_revision_votes v WHERE v.revision_id=? AND v.user_id=m.user_id AND v.role_snapshot=m.role))
 AND (SELECT COUNT(*) FROM clarion_project_revision_votes WHERE revision_id=?)=1+(SELECT COUNT(*) FROM clarion_project_members WHERE project_id=? AND status='active')
 AND EXISTS(SELECT 1 FROM clarion_project_revision_votes WHERE revision_id=? AND user_id=? AND role_snapshot='owner')`,args:[r,p,p,u,p,r,p,r,r,p,r,u]};
 const change=v.kind==="budget_cap"?{sql:"UPDATE clarion_project_budget_categories SET cap=? WHERE project_id=? AND id=? AND cap=? AND spent+committed<=?",args:[Number(v.new_value),p,v.target_id,Number(v.old_value),Number(v.new_value)]}:{sql:`UPDATE clarion_project_members SET role=? WHERE project_id=? AND user_id=? AND role=? AND status='active'
 AND NOT EXISTS(SELECT 1 FROM clarion_project_spending_requests WHERE project_id=? AND (status IN ('requested','approved') OR disputed=1))
 AND (SELECT COUNT(*) FROM clarion_project_members WHERE project_id=? AND status='active' AND user_id!=? AND role='approver')+CASE WHEN ?='approver' THEN 1 ELSE 0 END>=2`,args:[v.new_value,p,v.target_id,v.old_value,p,p,v.target_id,v.new_value]};
 await batchChange([guard,requireChangedRow,change,requireChangedRow,{sql:"DELETE FROM clarion_project_close_votes WHERE project_id=?",args:[p]},audit(p,u,"revision_applied",r)]);
 return c.json({ok:true});
}));
clarionProjectsRoutes.post(revisionPath+"/:revisionId/cancel",...customer,protectedRoute(async c=>{
 const a=await project(c);await revisionReady(a);owner(a);const r=c.req.param("revisionId")!;
 await batchChange([{sql:"UPDATE clarion_project_revisions SET status='cancelled',resolved_at=datetime('now') WHERE id=? AND project_id=? AND status='pending'",args:[r,a.p.id]},requireChangedRow,audit(a.p.id,actor(c),"revision_cancelled",r)]);
 return c.json({ok:true});
}));

// A selected quote can be broken into staged obligations. Only the normal financial
// request, approval, reservation and settlement pipeline can release each stage.
const contractPath=base+"/:projectId/contracts";
async function contractsReady(a:Access){await procurementReady();for(const t of ["clarion_project_supplier_contracts","clarion_project_supplier_installments","clarion_project_supplier_installment_requests","clarion_project_supplier_cancel_votes"])if(!await hasTable(t))throw unavailable();if(!a.role||a.p.group_id||a.p.finance_mode!=="pooled"||!(await getChannelsConfig()).projects.sandboxWalletEnabled)throw unavailable();}
clarionProjectsRoutes.get(contractPath,...customer,protectedRoute(async c=>{
 const a=await project(c);await contractsReady(a);
 const scope=["owner","manager","treasurer","approver"].includes(a.role!);
 const [contracts,stages,budgets,cancelVotes]=await Promise.all([
 db.execute({sql:"SELECT c.id,c.procurement_id,c.quote_id,c.total_ugx,c.terms,c.category_id,c.restriction,c.cancelled_at,"+(scope?"c.payee_id,u.name AS payee_name":"NULL AS payee_id,NULL AS payee_name")+" FROM clarion_project_supplier_contracts c JOIN users u ON u.id=c.payee_id WHERE c.project_id=?",args:[a.p.id]}),
 db.execute({sql:"SELECT i.*,s.id AS request_id,s.status AS request_status,s.disputed FROM clarion_project_supplier_installments i JOIN clarion_project_supplier_contracts c ON c.id=i.contract_id LEFT JOIN clarion_project_supplier_installment_requests ir ON ir.installment_id=i.id LEFT JOIN clarion_project_spending_requests s ON s.id=ir.request_id WHERE c.project_id=? ORDER BY i.sequence",args:[a.p.id]}),
 db.execute({sql:"SELECT id,label,cap FROM clarion_project_budget_categories WHERE project_id=?",args:[a.p.id]}),
 db.execute({sql:"SELECT v.contract_id,v.voter_id FROM clarion_project_supplier_cancel_votes v JOIN clarion_project_supplier_contracts c ON c.id=v.contract_id WHERE c.project_id=?",args:[a.p.id]})]);
 if((await project(c)).role!==a.role)throw unavailable();
 return c.json({contracts:contracts.rows,stages:stages.rows,budgets:budgets.rows,cancelVotes:cancelVotes.rows,userId:actor(c)});
}));
clarionProjectsRoutes.post(contractPath,...customer,protectedRoute(async c=>{
 const a=await project(c);await contractsReady(a);active(a);
 if(a.role!=="owner"&&a.role!=="approver")throw unavailable();
 const b=await body(c,z.object({procurementId:id,payeeId:id,categoryId:id,restriction:z.string().max(100),terms:text(600),conflictFree:z.literal(true),installments:z.array(z.object({label:text(100),amount:money,dueDate:date.nullable().default(null),milestoneId:id.nullable().default(null),requiresInspection:z.boolean().default(false)}).strict()).min(1).max(20)}).strict()),u=actor(c),p=a.p.id;
 const q=await get<{id:string;total_ugx:number;requester_id:string;submitted_by:string}>("SELECT q.id,q.total_ugx,q.submitted_by,p.requester_id FROM clarion_project_procurements p JOIN clarion_project_quotes q ON q.id=p.selected_quote_id AND q.procurement_id=p.id WHERE p.project_id=? AND p.id=? AND q.valid_until>=date('now')",[p,b.procurementId]);
 if(!q||[q.requester_id,q.submitted_by,b.payeeId].includes(u)||!await findActiveUserWithRoleById(b.payeeId,"customer"))throw unavailable();
 if(!await get("SELECT r.id FROM clarion_project_finance_rules r JOIN clarion_project_finance_acceptance a ON a.rule_id=r.id WHERE r.project_id=? AND r.status='open' AND a.user_id=?",[p,u]))throw conflict("Accept the open funding rules first.");
 if(b.restriction&&b.restriction!==b.categoryId)throw invalid("Restricted funds must stay in their designated category.");
 if(!await get("SELECT id FROM clarion_project_budget_categories WHERE project_id=? AND id=? AND cap>=?",[p,b.categoryId,q.total_ugx]))throw conflict("Selected quote exceeds the category cap.");
 if(b.installments.reduce((n,x)=>n+x.amount,0)!==Number(q.total_ugx))throw invalid("Installment amounts must equal the selected quote total.");
 for(const i of b.installments){if(i.requiresInspection&&!i.milestoneId)throw invalid("Inspection requires a milestone.");if(i.milestoneId&&!await get("SELECT id FROM clarion_project_milestones WHERE project_id=? AND id=?",[p,i.milestoneId]))throw unavailable();}
 const r=newId("pcontract");
 await batchChange([{sql:"INSERT INTO clarion_project_supplier_contracts(id,project_id,procurement_id,quote_id,payee_id,category_id,restriction,total_ugx,terms,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)",args:[r,p,b.procurementId,q.id,b.payeeId,b.categoryId,b.restriction,q.total_ugx,b.terms,u]},
 ...b.installments.map((i,n)=>({sql:"INSERT INTO clarion_project_supplier_installments(id,contract_id,sequence,label,amount_ugx,due_date,milestone_id,requires_inspection) VALUES(?,?,?,?,?,?,?,?)",args:[newId("pstage"),r,n+1,i.label,i.amount,i.dueDate,i.milestoneId,i.requiresInspection?1:0]})),audit(p,u,"supplier_contract_created",r)]);
 return c.json({id:r},201);
}));
clarionProjectsRoutes.post(contractPath+"/:contractId/cancel-vote",...customer,protectedRoute(async c=>{
 const a=await project(c);await contractsReady(a);active(a);if(a.role!=="approver")throw unavailable();
 const p=a.p.id,u=actor(c),r=c.req.param("contractId")!,b=await body(c,z.object({reason:text(600),noConflict:z.literal(true)}).strict());
 await batchChange([{sql:"INSERT INTO clarion_project_supplier_cancel_votes(contract_id,voter_id,reason) SELECT id,?,? FROM clarion_project_supplier_contracts WHERE id=? AND project_id=? AND cancelled_at IS NULL AND payee_id!=? AND created_by!=? AND EXISTS(SELECT 1 FROM clarion_project_finance_rules f JOIN clarion_project_finance_acceptance a ON a.rule_id=f.id WHERE f.project_id=clarion_project_supplier_contracts.project_id AND f.status='open' AND a.user_id=?) AND NOT EXISTS(SELECT 1 FROM clarion_project_supplier_installments i JOIN clarion_project_supplier_installment_requests ir ON ir.installment_id=i.id JOIN clarion_project_spending_requests s ON s.id=ir.request_id WHERE i.contract_id=clarion_project_supplier_contracts.id AND (s.status IN ('requested','approved') OR s.disputed=1))",args:[u,b.reason,r,p,u,u,u]},requireChangedRow,audit(p,u,"contract_cancel_vote",r,b.reason)]);
 return c.json({ok:true});
}));
clarionProjectsRoutes.post(contractPath+"/:contractId/cancel",...customer,protectedRoute(async c=>{
 const a=await project(c);await contractsReady(a);owner(a);active(a);const p=a.p.id,r=c.req.param("contractId")!,b=await body(c,z.object({reason:text(600)}).strict());
 await batchChange([{sql:`UPDATE clarion_project_supplier_contracts SET cancelled_at=datetime('now'),cancellation_reason=? WHERE id=? AND project_id=? AND cancelled_at IS NULL AND NOT EXISTS(SELECT 1 FROM clarion_project_supplier_installments i JOIN clarion_project_supplier_installment_requests ir ON ir.installment_id=i.id JOIN clarion_project_spending_requests s ON s.id=ir.request_id WHERE i.contract_id=clarion_project_supplier_contracts.id AND (s.status IN ('requested','approved') OR s.disputed=1)) AND EXISTS(SELECT 1 FROM clarion_project_supplier_installments i WHERE i.contract_id=clarion_project_supplier_contracts.id AND NOT EXISTS(SELECT 1 FROM clarion_project_supplier_installment_requests ir JOIN clarion_project_spending_requests s ON s.id=ir.request_id WHERE ir.installment_id=i.id AND s.status='paid' AND s.disputed=0)) AND (SELECT COUNT(*) FROM clarion_project_supplier_cancel_votes v JOIN clarion_project_members m ON m.project_id=clarion_project_supplier_contracts.project_id AND m.user_id=v.voter_id AND m.status='active' AND m.role='approver' WHERE v.contract_id=clarion_project_supplier_contracts.id AND v.voter_id NOT IN (clarion_project_supplier_contracts.payee_id,clarion_project_supplier_contracts.created_by))>=2`,args:[b.reason,r,p]},requireChangedRow,audit(p,actor(c),"remaining_contract_cancelled",r,b.reason)]);
 return c.json({ok:true});
}));

// Structure-only reuse from an authorized project owner. No previous participants,
// dates, evidence, documents, terms, funding, links, supplier or activity are copied.
clarionProjectsRoutes.post(base+"/:projectId/reuse",...customer,protectedPlanningRoute(async c=>{
 const a=await project(c);owner(a);const u=actor(c),source=a.p,currentEnv=env(c);
 const b=await body(c,z.object({title:text(120),objective:text(500),includeMilestones:z.boolean().default(false),confirm:z.literal(true)}).strict());
 const target=newId("proj"),milestones=b.includeMilestones?(await db.execute({sql:"SELECT id,title,workstream,depends_on FROM clarion_project_milestones WHERE project_id=? ORDER BY created_at,id LIMIT 101",args:[source.id]})).rows:[];
 if(milestones.length>100)throw conflict("Choose a smaller reusable plan.");
 const hasTasks=b.includeMilestones&&await hasTable("clarion_project_tasks");
 const tasks=hasTasks?(await db.execute({sql:"SELECT milestone_id,title FROM clarion_project_tasks WHERE project_id=? ORDER BY created_at,id LIMIT 201",args:[source.id]})).rows:[];
 if(tasks.length>200)throw conflict("Choose a smaller reusable plan.");
 const remap=new Map(milestones.map(m=>[String(m.id),newId("pmile")]));
 const final=await project(c);owner(final);
 await executeBatch([{sql:`INSERT INTO clarion_projects(id,owner_id,group_id,title,objective,description,template,audience,finance_mode,public_summary,community_monitor,environment,complexity${pilot(c)?",live_pilot":""}) VALUES(?,?,NULL,?,?,'',?,'private','none','',0,?,?${pilot(c)?",1":""})`,args:[target,u,b.title,b.objective,source.template,currentEnv,source.complexity]},
 ...milestones.map(m=>({sql:"INSERT INTO clarion_project_milestones(id,project_id,title,workstream) VALUES(?,?,?,?)",args:[remap.get(String(m.id))!,target,String(m.title),String(m.workstream)]})),
 ...milestones.filter(m=>m.depends_on&&remap.has(String(m.depends_on))).map(m=>({sql:"UPDATE clarion_project_milestones SET depends_on=? WHERE project_id=? AND id=?",args:[remap.get(String(m.depends_on))!,target,remap.get(String(m.id))!]})),
 ...tasks.filter(t=>remap.has(String(t.milestone_id))).map(t=>({sql:"INSERT INTO clarion_project_tasks(id,project_id,milestone_id,title) VALUES(?,?,?,?)",args:[newId("ptask"),target,remap.get(String(t.milestone_id))!,String(t.title)]})),
 audit(target,u,"structure_reused")]);
 return c.json({id:target},201);
}));
// Report has explicit audience; public projection is never a redacted private report.
async function buildProjectReport(c:Context){
 const u=await auth(c),currentEnv=env(c),a=await accessFor(c,c.req.param("projectId")!,u),p=a.p,mode=c.req.query("audience")??"public";
 if(!["public","members"].includes(mode))throw invalid("Choose the report audience.");
 const inside=mode==="members";if(inside?!a.role:!(p.audience==="public"&&p.status!=="draft"))throw unavailable();
 const summary=inside?{title:p.title,objective:p.objective,status:p.status,targetDate:p.target_date,closeout:p.closeout_note,custodian:p.asset_owner,maintenance:p.maintenance_note}: {title:p.title,objective:p.public_summary,status:p.status,targetDate:p.target_date,communityMonitoring:!!p.community_monitor};
 const hasTasks=inside&&await hasTable("clarion_project_tasks");
 const [updates,resources,milestones,tasks]=await Promise.all([
 db.execute({sql:"SELECT kind,body,observed_on,location_label,created_at FROM clarion_project_updates WHERE project_id=? AND review='published' AND (audience='public' OR ?=1) ORDER BY created_at DESC LIMIT 100",args:[p.id,inside?1:0]}),
 db.execute({sql:"SELECT title,unit,target,committed,delivered FROM clarion_project_resources WHERE project_id=? AND (audience='public' OR ?=1)",args:[p.id,inside?1:0]}),
 inside?db.execute({sql:"SELECT title,workstream,status,due_date,evidence FROM clarion_project_milestones WHERE project_id=?",args:[p.id]}):Promise.resolve({rows:[]}),
 hasTasks?db.execute({sql:"SELECT m.title AS milestone_title,t.title,t.status,t.due_date FROM clarion_project_tasks t JOIN clarion_project_milestones m ON m.id=t.milestone_id WHERE t.project_id=? ORDER BY t.created_at,t.id",args:[p.id]}):Promise.resolve({rows:[]})]);
 const sandbox=currentEnv==="sandbox";
 let financial:Record<string,unknown>|null=null;
 if(sandbox&&inside&&p.finance_mode==="pooled"&&await hasTable("clarion_project_funding_buckets")){
 const balance=await get("SELECT COALESCE(SUM(confirmed),0) confirmed,COALESCE(SUM(available),0) available,COALESCE(SUM(committed),0) committed,COALESCE(SUM(spent),0) spent,COALESCE(SUM(refunded),0) refunded FROM clarion_project_funding_buckets WHERE project_id=?",[p.id]);
 const budget=(await db.execute({sql:"SELECT label,cap,committed,spent FROM clarion_project_budget_categories WHERE project_id=?",args:[p.id]})).rows;
 financial={mode:"sandbox pooled",balance,budget};
 }else if(sandbox&&inside&&(p.finance_mode==="external"||p.finance_mode==="self"))financial={mode:"reported outside Peebee",totals:await get("SELECT COALESCE(SUM(amount_ugx),0) reported,COALESCE(SUM(CASE WHEN delivery='confirmed' THEN amount_ugx ELSE 0 END),0) delivery_confirmed,COALESCE(SUM(CASE WHEN review='disputed' THEN 1 ELSE 0 END),0) disputes FROM clarion_project_expenses WHERE project_id=?",[p.id])};
 const forecast=inside?await computeForecast(p,milestones.rows as Record<string,unknown>[],tasks.rows as Record<string,unknown>[],sandbox):null;
 const final=await accessFor(c,p.id,u);if(final.role!==a.role||final.p.audience!==p.audience||final.p.status!==p.status)throw unavailable();
 const institutionReports=sandbox&&await hasTable("clarion_project_institution_reports")&&p.audience==="public"&&p.status!=="draft"?await institutionProjection(p.id):[];
 return {institutionReports,audience:mode,generatedAt:new Date().toISOString(),period:"All recorded project activity through generation date; latest 100 published updates",summary,updates:updates.rows,resources:resources.rows,milestones:milestones.rows,tasks:tasks.rows,forecast,financial,sandbox};
}
clarionProjectsRoutes.get(base+"/:projectId/report",protectedPlanningRoute(async c=>c.json(await buildProjectReport(c))));
clarionProjectsRoutes.get(base+"/:projectId/report/csv",protectedPlanningRoute(async c=>{
 const r=await buildProjectReport(c);
 const rows:string[][]=[["Section","Item","Status_or_Unit","Date_or_Target","Detail_or_Amount"]];
 rows.push(["Summary",r.summary.title,r.summary.status,r.summary.targetDate??"",r.summary.objective]);
 if(r.forecast)rows.push(["Forecast","Schedule health",r.forecast.scheduleHealth,r.forecast.targetDate??"",`${r.forecast.completedMilestones}/${r.forecast.totalMilestones} milestones, ${r.forecast.completedTasks}/${r.forecast.totalTasks} tasks`]);
 for(const m of r.milestones as Record<string,unknown>[])rows.push(["Milestone",String(m.title??""),String(m.status??""),String(m.due_date??""),String(m.evidence??m.workstream??"")]);
 for(const t of r.tasks as Record<string,unknown>[])rows.push(["Task",String(t.title??""),String(t.status??""),String(t.due_date??""),String(t.milestone_title??"")]);
 for(const x of r.resources as Record<string,unknown>[])rows.push(["Resource",String(x.title??""),String(x.unit??""),String(x.target??0),`delivered=${x.delivered}; committed=${x.committed}`]);
 for(const u of r.updates as Record<string,unknown>[])rows.push(["Update",String(u.kind??""),String(u.location_label??""),String(u.observed_on??u.created_at??""),String(u.body??"")]);
 if(r.financial){
  const totals=(r.financial.balance??r.financial.totals??{}) as Record<string,unknown>;
  for(const [k,v] of Object.entries(totals))rows.push(["Finance",k,String(r.financial.mode??""),"",String(v??0)]);
  for(const b of ((r.financial.budget??[]) as Record<string,unknown>[]))rows.push(["Budget",String(b.label??""),"cap="+String(b.cap??0),"committed="+String(b.committed??0),"spent="+String(b.spent??0)]);
 }
 const csv=rows.map(line=>line.map(csvCell).join(",")).join("\n")+"\n";
 c.header("Content-Type","text/csv; charset=utf-8");
 c.header("Content-Disposition",`attachment; filename="clarion-project-${r.audience}-statement.csv"`);
 return c.body(csv);
}));

// An explicit group mandate documents the decision and proposed project roles. It
// authorizes only planning for new voluntary project-specific funds, never Group
// membership fees, SACCO savings, grants, assets or balances. Money remains disabled.
const mandatePath=base+"/:projectId/group-mandate";
type GroupMandate={id:string;project_id:string;group_id:string;owner_id:string;purpose:string;funding_cap_ugx:number;threshold_ugx:number;categories_json:string;terms:string;status:string};
async function mandateAccess(c:Context){
 const a=await project(c),u=actor(c);if(!a.p.group_id||a.p.audience!=="members"||a.p.finance_mode!=="pooled"||!await hasTable("clarion_project_group_mandates")||!await hasTable("clarion_project_group_mandate_voters")||!await groupRole(a.p.group_id,u))throw unavailable();
 return a;
}
export const mandateRosterSql=`NOT EXISTS(SELECT 1 FROM clarion_group_members m WHERE m.group_id=clarion_project_group_mandates.group_id AND m.status='active' AND NOT EXISTS(SELECT 1 FROM clarion_project_group_mandate_voters v WHERE v.mandate_id=clarion_project_group_mandates.id AND v.user_id=m.user_id AND v.group_role=m.role))
 AND NOT EXISTS(SELECT 1 FROM clarion_project_group_mandate_voters v WHERE v.mandate_id=clarion_project_group_mandates.id AND NOT EXISTS(SELECT 1 FROM clarion_group_members m WHERE m.group_id=clarion_project_group_mandates.group_id AND m.user_id=v.user_id AND m.role=v.group_role AND m.status='active'))
 AND EXISTS(SELECT 1 FROM clarion_groups g JOIN clarion_group_profiles gp ON gp.group_id=g.id JOIN clarion_group_members gm ON gm.group_id=g.id AND gm.user_id=g.owner_id AND gm.status='active' AND gm.role='owner' WHERE g.id=clarion_project_group_mandates.group_id AND gp.environment='sandbox' AND g.status='active' AND g.owner_id=clarion_project_group_mandates.owner_id)`;
async function currentMandate(p:string){return get<GroupMandate>("SELECT * FROM clarion_project_group_mandates WHERE project_id=? AND status IN ('pending','approved')",[p]);}
async function mandateValid(r:string){return !!await get("SELECT id FROM clarion_project_group_mandates WHERE id=? AND "+mandateRosterSql,[r]);}
clarionProjectsRoutes.get(mandatePath,...customer,protectedRoute(async c=>{
 const a=await mandateAccess(c),p=a.p.id,u=actor(c),m=await currentMandate(p);
 const binding=await hasTable("clarion_project_group_finance_bindings")?await get<{mandate_id:string;initial_mandate_id:string}>("SELECT mandate_id,initial_mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=?",[p]):null;
 const original=binding?await get<GroupMandate>("SELECT * FROM clarion_project_group_mandates WHERE id=?",[binding.initial_mandate_id]):null;
 const group=a.p.group_id!,roster=a.role==="owner"?(await db.execute({sql:"SELECT gm.user_id,gm.role,u.name FROM clarion_group_members gm JOIN users u ON u.id=gm.user_id WHERE gm.group_id=? AND gm.status='active' ORDER BY u.name LIMIT 101",args:[group]})).rows:[];
 const votes=m?(await db.execute({sql:"SELECT user_id,group_role,proposed_role,decision FROM clarion_project_group_mandate_voters WHERE mandate_id=?",args:[m.id]})).rows:[];
 const renewed=await mandateAccess(c);if(renewed.role!==a.role)throw unavailable();
 return c.json({mandate:m?{id:m.id,purpose:m.purpose,fundingCapUgx:m.funding_cap_ugx,thresholdUgx:m.threshold_ugx,categories:JSON.parse(m.categories_json),terms:m.terms,status:m.status,valid:await mandateValid(m.id),approved:votes.filter(v=>v.decision==="approve").length,total:votes.length,myVote:votes.find(v=>v.user_id===u)?.decision??null,proposedRole:votes.find(v=>v.user_id===u)?.proposed_role??null}:null,roster,owner:a.role==="owner",original:original?{purpose:original.purpose,fundingCapUgx:original.funding_cap_ugx,thresholdUgx:original.threshold_ugx,categories:JSON.parse(original.categories_json),terms:original.terms}:null,sandbox:true,bound:!!binding,moneyEnabled:!!binding&&m?.id===binding.mandate_id&&m.status==="approved"&&await mandateValid(m.id)&&(await getChannelsConfig()).projects.sandboxWalletEnabled});
}));
clarionProjectsRoutes.post(mandatePath,...customer,protectedRoute(async c=>{
 const a=await mandateAccess(c);owner(a);const binding=await hasTable("clarion_project_group_finance_bindings")?await get<{mandate_id:string;initial_mandate_id:string}>("SELECT mandate_id,initial_mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=?",[a.p.id]):null;
 if(a.p.status!=="draft"&&(!binding||!["active","paused"].includes(a.p.status)))throw conflict("Only a new draft or an ongoing bound group project can propose a mandate.");
 const u=actor(c),p=a.p.id,g=a.p.group_id!,b=await body(c,z.object({purpose:text(500),fundingCapUgx:money,thresholdUgx:money,terms:text(1800),categories:z.array(z.object({label:text(80),cap:money}).strict()).min(1).max(30),roleAssignments:z.array(z.object({userId:id,role:z.enum(roles)}).strict()).max(100),confirmGroupDisclosure:z.literal(true),confirmNoExistingFunds:z.literal(true)}).strict());
 const previous=await currentMandate(p);
 if(previous&&(!binding||previous.id!==binding.mandate_id))throw conflict("An existing pending or unbound mandate must be declined or cancelled first.");
 if(binding){const original=await get<GroupMandate>("SELECT * FROM clarion_project_group_mandates WHERE id=?",[binding.initial_mandate_id]);if(!original||original.purpose!==b.purpose||Number(original.funding_cap_ugx)!==b.fundingCapUgx||Number(original.threshold_ugx)!==b.thresholdUgx||original.categories_json!==JSON.stringify(b.categories)||original.terms!==b.terms)throw conflict("Recovery must keep the original purpose, cap, categories and financial terms exactly. It replaces authorities, not contributors’ rights.");}
 if(b.categories.reduce((n,x)=>n+x.cap,0)>b.fundingCapUgx||new Set(b.categories.map(x=>x.label.toLowerCase())).size!==b.categories.length)throw invalid("Unique budget categories must fit within the funding cap.");
 const group=await get<{owner_id:string}>("SELECT g.owner_id FROM clarion_groups g JOIN clarion_group_profiles gp ON gp.group_id=g.id WHERE g.id=? AND g.status='active' AND gp.environment='sandbox'",[g]);if(group?.owner_id!==u||(!binding&&a.p.owner_id!==u))throw unavailable();
 const roster=(await db.execute({sql:"SELECT user_id,role FROM clarion_group_members WHERE group_id=? AND status='active' LIMIT 101",args:[g]})).rows;
 if(roster.length>100||roster.length<3)throw conflict("Pilot mandates require 3–100 current group members, including two independent approvers.");
 const map=new Map(b.roleAssignments.map(x=>[x.userId,x.role]));
 if(map.size!==b.roleAssignments.length||map.has(u)||b.roleAssignments.some(x=>!roster.some(m=>m.user_id===x.userId))||b.roleAssignments.filter(x=>x.role==="approver").length<2)throw invalid("Choose at least two current group members as independent approvers.");
 const r=newId("pgmandate");
 await batchChange([...(previous?[{sql:"UPDATE clarion_project_group_mandates SET status='cancelled',resolved_at=datetime('now') WHERE id=? AND project_id=? AND status='approved'",args:[previous.id,p]},requireChangedRow]:[]),{sql:"INSERT INTO clarion_project_group_mandates(id,project_id,group_id,owner_id,purpose,funding_cap_ugx,threshold_ugx,categories_json,terms,status) VALUES(?,?,?,?,?,?,?,?,?,'pending')",args:[r,p,g,u,b.purpose,b.fundingCapUgx,b.thresholdUgx,JSON.stringify(b.categories),b.terms]},
 ...roster.map(m=>({sql:"INSERT INTO clarion_project_group_mandate_voters(mandate_id,user_id,group_role,proposed_role) VALUES(?,?,?,?)",args:[r,String(m.user_id),String(m.role),m.user_id===u?"owner":map.get(String(m.user_id))??"member"]})),{sql:"UPDATE clarion_project_group_mandates SET status='pending' WHERE id=? AND "+mandateRosterSql,args:[r]},requireChangedRow,audit(p,u,"group_mandate_proposed",r)]);
 return c.json({id:r},201);
}));
clarionProjectsRoutes.post(mandatePath+"/:mandateId/vote",...customer,protectedRoute(async c=>{
 const a=await mandateAccess(c),u=actor(c),p=a.p.id,r=c.req.param("mandateId")!,b=await body(c,z.object({decision:z.enum(["approve","decline"]),confirmVoluntaryOnly:z.literal(true)}).strict());
 const m=await currentMandate(p);if(m?.id!==r||m.status!=="pending"||!await mandateValid(r))throw conflict("Mandate or group roster changed; request a fresh mandate.");
 await batchChange([{sql:"UPDATE clarion_project_group_mandate_voters SET decision=?,voted_at=datetime('now') WHERE mandate_id=? AND user_id=? AND decision IS NULL AND EXISTS(SELECT 1 FROM clarion_project_group_mandates WHERE id=? AND project_id=? AND status='pending' AND "+mandateRosterSql+")",args:[b.decision,r,u,r,p]},requireChangedRow,
 ...(b.decision==="decline"?[{sql:"UPDATE clarion_project_group_mandates SET status='declined',resolved_at=datetime('now') WHERE id=? AND status='pending'",args:[r]},requireChangedRow]:[]),audit(p,u,"group_mandate_"+b.decision,r)]);
 return c.json({ok:true});
}));
clarionProjectsRoutes.post(mandatePath+"/:mandateId/finalize",...customer,protectedRoute(async c=>{
 const a=await mandateAccess(c);owner(a);const p=a.p.id,u=actor(c),r=c.req.param("mandateId")!;
 await batchChange([{sql:`UPDATE clarion_project_group_mandates SET status='approved',resolved_at=datetime('now') WHERE id=? AND project_id=? AND owner_id=? AND status='pending' AND ${mandateRosterSql} AND NOT EXISTS(SELECT 1 FROM clarion_project_group_mandate_voters WHERE mandate_id=? AND (decision IS NULL OR decision!='approve')) AND EXISTS(SELECT 1 FROM clarion_projects WHERE id=? AND status IN ('draft','active','paused') AND group_id=clarion_project_group_mandates.group_id AND environment='sandbox' AND finance_mode='pooled' AND audience='members')`,args:[r,p,u,r,p]},requireChangedRow,audit(p,u,"group_mandate_approved_planning_only",r)]);
 return c.json({ok:true,moneyEnabled:false});
}));
clarionProjectsRoutes.post(mandatePath+"/:mandateId/cancel",...customer,protectedRoute(async c=>{
 const a=await mandateAccess(c);owner(a);const p=a.p.id,u=actor(c),r=c.req.param("mandateId")!,b=await body(c,z.object({reason:text(600)}).strict());
 if(a.p.status!=="draft"&&!await get("SELECT project_id FROM clarion_project_group_finance_bindings WHERE project_id=? AND mandate_id!=?",[p,r]))throw conflict("Cancel only an unbound proposal or unfunded draft; existing funding remains frozen during recovery.");
 await batchChange([{sql:"UPDATE clarion_project_group_mandates SET status='cancelled',resolved_at=datetime('now') WHERE id=? AND project_id=? AND status IN ('pending','approved') AND EXISTS(SELECT 1 FROM clarion_projects WHERE id=? AND status='draft')",args:[r,p,p]},requireChangedRow,audit(p,u,"group_mandate_cancelled",r,b.reason)]);
 return c.json({ok:true});
}));

// Binding an approved group mandate never debits any existing account. It configures
// normal project-specific sandbox finance and exact initial authority. Renewals may
// change current signatories only; original contribution terms and claimants survive.
clarionProjectsRoutes.post(mandatePath+"/:mandateId/bind-sandbox",...customer,protectedRoute(async c=>{
 const a=await mandateAccess(c);owner(a);const p=a.p.id,u=actor(c),r=c.req.param("mandateId")!;
 if(!await hasTable("clarion_project_group_finance_bindings")||!await hasTable("clarion_project_finance_rules")||!(await getChannelsConfig()).projects.sandboxWalletEnabled)throw unavailable();
 await body(c,z.object({confirmVoluntaryOnly:z.literal(true),confirmSandbox:z.literal(true)}).strict());
 const m=await currentMandate(p);if(m?.id!==r||m.status!=="approved"||m.owner_id!==u||!await mandateValid(r))throw conflict("A current unanimously approved mandate is required.");
 const existing=await get<{mandate_id:string;initial_mandate_id:string}>("SELECT mandate_id,initial_mandate_id FROM clarion_project_group_finance_bindings WHERE project_id=?",[p]);if(existing?.mandate_id===r)return c.json({bound:true,replay:true});
 const original=existing?await get<GroupMandate>("SELECT * FROM clarion_project_group_mandates WHERE id=?",[existing.initial_mandate_id]):m;
 if(!original||original.purpose!==m.purpose||original.terms!==m.terms||Number(original.funding_cap_ugx)!==Number(m.funding_cap_ugx)||Number(original.threshold_ugx)!==Number(m.threshold_ugx)||original.categories_json!==m.categories_json)throw conflict("Contribution terms cannot change through authority recovery.");
 const categories=JSON.parse(m.categories_json) as {label:string;cap:number}[],rid=newId("pfr");
 const common:DbStatement[]=[
 {sql:"UPDATE clarion_project_group_mandates SET status='approved' WHERE id=? AND status='approved' AND "+mandateRosterSql,args:[r]},requireChangedRow,
 {sql:"UPDATE clarion_projects SET owner_id=? WHERE id=? AND group_id=? AND status IN ('draft','active','paused') AND environment='sandbox' AND finance_mode='pooled' AND audience='members'",args:[u,p,m.group_id]},requireChangedRow,
 {sql:"UPDATE clarion_project_members SET status='revoked' WHERE project_id=?",args:[p]},
 {sql:"INSERT INTO clarion_project_members(project_id,user_id,role,status) SELECT ?,user_id,proposed_role,'active' FROM clarion_project_group_mandate_voters WHERE mandate_id=? AND proposed_role!='owner' AND decision='approve' ON CONFLICT(project_id,user_id) DO UPDATE SET role=excluded.role,status='active'",args:[p,r]},
 {sql:"DELETE FROM clarion_project_close_votes WHERE project_id=?",args:[p]}
 ];
 if(existing){common.push({sql:"UPDATE clarion_project_group_finance_bindings SET mandate_id=?,bound_at=datetime('now') WHERE project_id=? AND mandate_id=?",args:[r,p,existing.mandate_id]},requireChangedRow);}
 else {common.push({sql:"INSERT INTO clarion_project_group_finance_bindings(project_id,mandate_id,initial_mandate_id) VALUES(?,?,?)",args:[p,r,r]},
 {sql:"INSERT INTO clarion_project_finance_rules(project_id,id,configured_by,terms,threshold_ugx,disposition,status,allow_mock_provider) VALUES(?,?,?,?,?,'proportional_return','proposed',0)",args:[p,rid,u,m.terms,m.threshold_ugx]},
 {sql:"INSERT INTO clarion_project_finance_acceptance(rule_id,user_id) VALUES(?,?)",args:[rid,u]},
 ...categories.flatMap(cat=>{const cid=newId("pbc");return [{sql:"INSERT INTO clarion_project_budget_categories(id,project_id,label,cap) VALUES(?,?,?,?)",args:[cid,p,cat.label,cat.cap]},{sql:"INSERT INTO clarion_project_funding_buckets(project_id,restriction) VALUES(?,?)",args:[p,cid]}];}),
 {sql:"INSERT INTO clarion_project_funding_buckets(project_id,restriction) VALUES(?,'')",args:[p]});}
 await batchChange([...common,{sql:"INSERT OR IGNORE INTO clarion_project_finance_acceptance(rule_id,user_id) SELECT id,? FROM clarion_project_finance_rules WHERE project_id=?",args:[u,p]},audit(p,u,existing?"group_authority_renewed":"group_finance_bound_sandbox",r)]);
 return c.json({bound:true,sandbox:true});
}));
// Former members retain access to their own historical contribution/refund receipts,
// not project details, other members, balances or supplier records.
clarionProjectsRoutes.get(base+"/:projectId/my-funding-receipt",...customer,protectedRoute(async c=>{
 const p=c.req.param("projectId")!,u=actor(c);if(!id.safeParse(p).success||!await hasTable("clarion_project_group_finance_bindings"))throw unavailable();
 const allocated=await hasTable("clarion_project_contribution_allocations");
 const rows=(await db.execute({sql:`SELECT c.id,c.amount,c.method,c.created_at,c.restriction,${allocated?"COALESCE(alloc.restriction,c.restriction)":"c.restriction"} AS effective_restriction,r.terms,b.label AS category,f.amount AS refund_amount,f.status AS refund_status
 FROM clarion_project_contributions c JOIN clarion_projects p ON p.id=c.project_id JOIN clarion_project_group_finance_bindings g ON g.project_id=p.id JOIN clarion_project_finance_rules r ON r.id=c.rule_id
 ${allocated?"LEFT JOIN clarion_project_contribution_allocations alloc ON alloc.contribution_id=c.id":""} LEFT JOIN clarion_project_budget_categories b ON b.id=c.restriction AND b.project_id=p.id LEFT JOIN clarion_project_refunds f ON f.contribution_id=c.id AND f.recipient=c.user_id
 WHERE p.id=? AND p.environment='sandbox' AND c.user_id=? ORDER BY c.created_at DESC`,args:[p,u]})).rows;
 if(!rows.length)throw unavailable();return c.json({projectReference:p,contributions:rows,sandbox:true});
}));

// Related modules are never financial aliases. Legacy source records without an
// explicit environment column cannot be queried or attached from sandbox Projects.
const associationPath=base+"/:projectId/associations";
type AssociationKind="celebration"|"circle";
async function sourceAuthority(kind:AssociationKind,sourceId:string,userId:string){
 if(kind==="celebration"){
  if(!await hasColumn("clarion_celebrations","environment"))return null;
  return get<{id:string;label:string}>("SELECT id,title AS label FROM clarion_celebrations WHERE id=? AND owner_id=? AND environment='sandbox' AND status!='cancelled'",[sourceId,userId]);
 }
 if(!await hasColumn("clarion_circles","environment"))return null;
 return get<{id:string;label:string}>("SELECT c.id,c.name AS label FROM clarion_circles c JOIN clarion_circle_members m ON m.circle_id=c.id AND m.user_id=c.created_by AND m.role='admin' AND m.status='active' WHERE c.id=? AND c.created_by=? AND c.environment='sandbox' AND c.status='active'",[sourceId,userId]);
}
async function associationsReady(){for(const t of ["clarion_project_association_plans","clarion_project_order_evidence"])if(!await hasTable(t))throw unavailable();}
async function workEvidenceReady(){return await hasTable("clarion_project_work_evidence")&&await hasTable("work_jobs")&&await hasTable("work_money");}
clarionProjectsRoutes.get(associationPath,...customer,protectedRoute(async c=>{
 await associationsReady();const a=await project(c);if(!a.role)throw unavailable();
 const plans=(await db.execute({sql:"SELECT id,kind,label,purpose,state,source_id,created_by FROM clarion_project_association_plans WHERE project_id=? AND state!='withdrawn'",args:[a.p.id]})).rows;
 const projected=[];for(const row of plans){const verified=row.state==="linked"&&row.source_id?!!await sourceAuthority(row.kind as AssociationKind,String(row.source_id),String(row.created_by)):false;
 projected.push({id:row.id,kind:row.kind,label:row.label,purpose:row.purpose,state:verified?"verified_source_link":row.state==="linked"?"source_unavailable":"planned",sourceId:verified&&a.role==="owner"&&row.created_by===actor(c)?row.source_id:null});}
 const orders=(await db.execute({sql:`SELECT e.id,e.purpose,e.linked_by,o.id AS order_id,o.type,o.stage,o.currency,o.final_total,o.updated_at,
 COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.order_id=o.id AND p.type='collection' AND p.status='successful' AND p.currency=o.currency),0) AS collected,
 COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.order_id=o.id AND p.type='refund' AND p.status='successful' AND p.currency=o.currency),0) AS returned,
 EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND (p.status IN ('pending','unknown') OR p.currency!=o.currency)) AS needs_review
 FROM clarion_project_order_evidence e JOIN orders o ON o.id=e.order_id AND o.environment='sandbox' AND o.customer_id=e.linked_by
 JOIN lists l ON l.id=o.list_id AND l.customer_id=o.customer_id AND l.environment='sandbox'
 WHERE e.project_id=? AND e.withdrawn_at IS NULL ORDER BY e.created_at DESC`,args:[a.p.id]})).rows;
 const hasWork=await workEvidenceReady();
 const workJobs=hasWork?(await db.execute({sql:`SELECT e.id,e.purpose,e.linked_by,w.id AS work_job_id,w.service_type,w.service_name,w.status,w.updated_at,
 COALESCE((SELECT SUM(wm.amount_ugx) FROM work_money wm WHERE wm.job_id=w.id AND wm.kind='hold' AND wm.status='done' AND wm.environment='sandbox'),0) AS held_ugx,
 COALESCE((SELECT SUM(wm.amount_ugx) FROM work_money wm WHERE wm.job_id=w.id AND wm.kind='refund' AND wm.status='done' AND wm.environment='sandbox'),0) AS refunded_ugx
 FROM clarion_project_work_evidence e JOIN work_jobs w ON w.id=e.work_job_id AND w.customer_id=e.linked_by
 WHERE e.project_id=? AND e.withdrawn_at IS NULL
 AND EXISTS(SELECT 1 FROM work_money wm WHERE wm.job_id=w.id AND wm.environment='sandbox')
 AND NOT EXISTS(SELECT 1 FROM work_money wm WHERE wm.job_id=w.id AND wm.environment!='sandbox')
 ORDER BY e.created_at DESC`,args:[a.p.id]})).rows:[];
 const current=await project(c);if(current.role!==a.role)throw unavailable();
 return c.json({plans:projected,orders:orders.map(o=>({id:o.id,purpose:o.purpose,orderId:o.linked_by===actor(c)?o.order_id:null,type:o.type,stage:o.stage,currency:o.currency,finalTotal:o.final_total,collected:o.collected,returned:o.returned,needsReview:!!o.needs_review,updatedAt:o.updated_at})),workJobs:workJobs.map(w=>({id:w.id,purpose:w.purpose,workJobId:w.linked_by===actor(c)?w.work_job_id:null,serviceType:w.service_type,serviceName:w.service_name,status:w.status,heldUgx:w.held_ugx,refundedUgx:w.refunded_ugx,updatedAt:w.updated_at})),sandbox:true,sourceAvailability:{celebration:await hasColumn("clarion_celebrations","environment"),circle:await hasColumn("clarion_circles","environment"),work:hasWork}});
}));
clarionProjectsRoutes.post(associationPath,...customer,protectedRoute(async c=>{
 await associationsReady();const a=await project(c);owner(a);editor(a);
 const b=await body(c,z.object({kind:z.enum(["celebration","circle"]),label:text(120),purpose:text(600),sourceId:id.nullable().default(null),confirmMembersOnly:z.literal(true)}).strict()),u=actor(c);
 let source:null|{id:string;label:string}=null;
 if(b.sourceId){source=await sourceAuthority(b.kind,b.sourceId,u);if(!source)throw conflict("A verified sandbox source and source owner authority are required; save a planning label without a source ID instead.");}
 const r=newId("passoc");await batchChange([{sql:"INSERT INTO clarion_project_association_plans(id,project_id,kind,label,purpose,source_id,state,created_by) VALUES(?,?,?,?,?,?,?,?)",args:[r,a.p.id,b.kind,b.label,b.purpose,source?.id??null,source?"linked":"planned",u]},audit(a.p.id,u,source?"source_association_linked":"source_association_planned",r)]);
 return c.json({id:r,verified:!!source},201);
}));
clarionProjectsRoutes.post(associationPath+"/:associationId/withdraw",...customer,protectedRoute(async c=>{
 await associationsReady();const a=await project(c);owner(a);const r=c.req.param("associationId")!,b=await body(c,z.object({reason:text(400)}).strict());
 await batchChange([{sql:"UPDATE clarion_project_association_plans SET state='withdrawn',withdrawn_at=datetime('now') WHERE id=? AND project_id=? AND state!='withdrawn'",args:[r,a.p.id]},requireChangedRow,audit(a.p.id,actor(c),"association_withdrawn",r,b.reason)]);return c.json({ok:true});
}));
// The source can render only projects the viewer can already access. No guest,
// staff, Circle-member or public access is inherited from this relation.
clarionProjectsRoutes.get(base+"/source-related/:kind/:sourceId",...customer,protectedRoute(async c=>{
 await associationsReady();const kind=c.req.param("kind"),source=c.req.param("sourceId")!,u=actor(c);if(kind!=="celebration"&&kind!=="circle")throw unavailable();if(!await sourceAuthority(kind,source,u))throw unavailable();
 const rows=(await db.execute({sql:"SELECT project_id FROM clarion_project_association_plans WHERE kind=? AND source_id=? AND state='linked' AND created_by=?",args:[kind,source,u]})).rows,projects=[];
 for(const row of rows){const a=await accessFor(c,String(row.project_id),u);if(a.role)projects.push({id:a.p.id,title:a.p.title,summary:a.p.objective,status:a.p.status,previewOnly:false});}
 if(!await sourceAuthority(kind,source,u))throw unavailable();return c.json({projects});
}));
clarionProjectsRoutes.post(associationPath+"/order",...customer,protectedRoute(async c=>{
 await associationsReady();const a=await project(c);editor(a);active(a);const b=await body(c,z.object({orderId:id,purpose:text(200),confirmMembersOnly:z.literal(true)}).strict()),u=actor(c),r=newId("porderproof");
 // Ownership and both order/list environment are checked in the same write.
 // No addresses, names, personal phone, item details, raw payload or payment token copied.
 await batchChange([{sql:`INSERT INTO clarion_project_order_evidence(id,project_id,order_id,linked_by,purpose)
 SELECT ?,?,o.id,o.customer_id,? FROM orders o JOIN lists l ON l.id=o.list_id AND l.customer_id=o.customer_id AND l.environment='sandbox'
 WHERE o.id=? AND o.customer_id=? AND o.environment='sandbox'`,args:[r,a.p.id,b.purpose,b.orderId,u]},requireChangedRow,audit(a.p.id,u,"order_evidence_linked",r)]);
 return c.json({id:r},201);
}));
clarionProjectsRoutes.post(associationPath+"/order/:evidenceId/withdraw",...customer,protectedRoute(async c=>{
 await associationsReady();const a=await project(c),r=c.req.param("evidenceId")!,u=actor(c),b=await body(c,z.object({reason:text(400)}).strict());
 if(!a.role)throw unavailable();
 await batchChange([{sql:"UPDATE clarion_project_order_evidence SET withdrawn_at=datetime('now') WHERE id=? AND project_id=? AND withdrawn_at IS NULL AND (linked_by=? OR ?=1)",args:[r,a.p.id,u,a.role==="owner"?1:0]},requireChangedRow,audit(a.p.id,u,"order_evidence_withdrawn",r,b.reason)]);return c.json({ok:true});
}));
clarionProjectsRoutes.post(associationPath+"/work",...customer,protectedRoute(async c=>{
 if(!await workEvidenceReady())throw unavailable();
 const a=await project(c);editor(a);active(a);const b=await body(c,z.object({workJobId:id,purpose:text(200),confirmMembersOnly:z.literal(true)}).strict()),u=actor(c),r=newId("pworkproof");
 // Verifies customer ownership and sandbox-only work_money isolation without copying addresses or personal data.
 await batchChange([{sql:`INSERT INTO clarion_project_work_evidence(id,project_id,work_job_id,linked_by,purpose)
 SELECT ?,?,w.id,w.customer_id,? FROM work_jobs w
 WHERE w.id=? AND w.customer_id=?
 AND EXISTS(SELECT 1 FROM work_money wm WHERE wm.job_id=w.id AND wm.environment='sandbox')
 AND NOT EXISTS(SELECT 1 FROM work_money wm WHERE wm.job_id=w.id AND wm.environment!='sandbox')`,args:[r,a.p.id,b.purpose,b.workJobId,u]},requireChangedRow,audit(a.p.id,u,"work_evidence_linked",r)]);
 return c.json({id:r},201);
}));
clarionProjectsRoutes.post(associationPath+"/work/:evidenceId/withdraw",...customer,protectedRoute(async c=>{
 if(!await workEvidenceReady())throw unavailable();
 const a=await project(c),r=c.req.param("evidenceId")!,u=actor(c),b=await body(c,z.object({reason:text(400)}).strict());
 if(!a.role)throw unavailable();
 await batchChange([{sql:"UPDATE clarion_project_work_evidence SET withdrawn_at=datetime('now') WHERE id=? AND project_id=? AND withdrawn_at IS NULL AND (linked_by=? OR ?=1)",args:[r,a.p.id,u,a.role==="owner"?1:0]},requireChangedRow,audit(a.p.id,u,"work_evidence_withdrawn",r,b.reason)]);return c.json({ok:true});
}));

// Public institution workflow is simulated review only, never a real government
// identity claim. Approved institution reports remain separate from citizen observations.
const institutionPath=base+"/:projectId/institution";
const publicRef=z.string().url().max(500).refine(v=>{try{return new URL(v).protocol==="https:";}catch{return false;}});
async function institutionReady(){if(!await hasTable("clarion_project_institution_claims")||!await hasTable("clarion_project_institution_reports"))throw unavailable();}
async function institutionProjection(p:string){return (await db.execute({sql:`SELECT r.id,r.report_date,r.body,r.public_reference,r.created_at,c.organization_label,c.state AS authority_state
 FROM clarion_project_institution_reports r JOIN clarion_project_institution_claims c ON c.id=r.claim_id AND c.project_id=r.project_id WHERE r.project_id=? AND c.state IN ('sandbox_approved','revoked') ORDER BY r.created_at DESC LIMIT 100`,args:[p]})).rows;}
clarionProjectsRoutes.get(institutionPath,protectedRoute(async c=>{
 await institutionReady();const u=await auth(c),a=await accessFor(c,c.req.param("projectId")!,u);if(a.p.audience!=="public"||!canRead(a))throw unavailable();
 const claim=a.role==="owner"?await get("SELECT id,organization_label,public_reference,authority_explanation,state,review_reason FROM clarion_project_institution_claims WHERE project_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1",[a.p.id]):null;
 const reports=a.p.status!=="draft"?await institutionProjection(a.p.id):[];
 const current=await accessFor(c,a.p.id,u);if(current.role!==a.role||current.p.audience!=="public"||!canRead(current))throw unavailable();
 return c.json({claim,reports,sandbox:true,realAuthorityVerified:false});
}));
clarionProjectsRoutes.post(institutionPath,...customer,protectedRoute(async c=>{
 await institutionReady();const a=await project(c);owner(a);editor(a);if(a.p.audience!=="public")throw conflict("Institution reports are intended for public projects.");
 const b=await body(c,z.object({organizationLabel:text(160),publicReference:publicRef,authorityExplanation:text(800),confirmSimulation:z.literal(true)}).strict()),r=newId("pinst");
 await batchChange([{sql:"INSERT INTO clarion_project_institution_claims(id,project_id,applicant_id,organization_label,public_reference,authority_explanation,state) VALUES(?,?,?,?,?,?,'pending')",args:[r,a.p.id,actor(c),b.organizationLabel,b.publicReference,b.authorityExplanation]},audit(a.p.id,actor(c),"institution_claim_submitted_sandbox",r)]);
 return c.json({id:r},201);
}));
clarionProjectsRoutes.post(institutionPath+"/reports",...customer,protectedRoute(async c=>{
 await institutionReady();const a=await project(c);owner(a);active(a);if(a.p.audience!=="public")throw unavailable();
 const b=await body(c,z.object({reportDate:date,body:text(1500),publicReference:publicRef,confirmPublic:z.literal(true)}).strict()),u=actor(c),r=newId("pireport");
 await batchChange([{sql:`INSERT INTO clarion_project_institution_reports(id,project_id,claim_id,author_id,report_date,body,public_reference) SELECT ?,c.project_id,c.id,?,?,?,? FROM clarion_project_institution_claims c JOIN clarion_projects p ON p.id=c.project_id WHERE c.project_id=? AND c.applicant_id=? AND c.state='sandbox_approved' AND p.owner_id=? AND p.environment='sandbox' AND p.audience='public' AND p.status='active'`,args:[r,u,b.reportDate,b.body,b.publicReference,a.p.id,u,u]},requireChangedRow,audit(a.p.id,u,"synthetic_institution_report_published",r)]);
 return c.json({id:r},201);
}));
const institutionAdmin=base+"/institution-admin";
const institutionReviewGate=[requireAuth,requireRole("admin"),requirePermission("channels.kyc")] as const;
clarionProjectsRoutes.get(institutionAdmin+"/queue",...institutionReviewGate,protectedRoute(async c=>{
 await institutionReady();
 const claims=(await db.execute({sql:`SELECT c.id,c.project_id,p.title,c.organization_label,c.public_reference,c.authority_explanation,c.state,c.review_reason,c.created_at FROM clarion_project_institution_claims c JOIN clarion_projects p ON p.id=c.project_id WHERE p.environment='sandbox' ORDER BY c.created_at DESC LIMIT 100`,args:[]})).rows;
 return c.json({claims,sandbox:true,realAuthorityVerified:false});
}));
clarionProjectsRoutes.post(institutionAdmin+"/:claimId/review",...institutionReviewGate,protectedRoute(async c=>{
 await institutionReady();const r=c.req.param("claimId")!,u=actor(c),b=await body(c,z.object({decision:z.enum(["sandbox_approved","declined","revoked"]),reason:text(800),confirmSyntheticOnly:z.literal(true)}).strict());
 const claim=await get<{project_id:string;state:string}>("SELECT c.project_id,c.state FROM clarion_project_institution_claims c JOIN clarion_projects p ON p.id=c.project_id WHERE c.id=? AND p.environment='sandbox'",[r]);if(!claim)throw unavailable();
 const expected=b.decision==="revoked"?"sandbox_approved":"pending";
 if(claim.state!==expected)throw conflict("The claim has changed.");
 await batchChange([{sql:"UPDATE clarion_project_institution_claims SET state=?,reviewer_id=?,review_reason=?,reviewed_at=datetime('now') WHERE id=? AND state=?",args:[b.decision,u,b.reason,r,expected]},requireChangedRow,audit(claim.project_id,u,"sandbox_institution_"+b.decision,r,b.reason)]);
 await logActivity({actor:c.get("user"),action:"clarion.institution.sandbox_review",entityType:"clarion_project",entityId:claim.project_id,summary:"Synthetic institution claim reviewed; not real-world verification",before:{state:expected},after:{state:b.decision},ip:clientIp(c)});
 return c.json({ok:true,sandbox:true,realAuthorityVerified:false});
}));

// Explicit, non-financial cooperation between an existing project owner and a
// separately governed Group. Only the curated preview and designated resources
// are shared; partnership never becomes broad project membership or spending authority.
const partnerTables=["clarion_project_partnerships","clarion_project_partner_resources","clarion_project_partner_offers"];
async function partnersReady(){for(const t of partnerTables)if(!await hasTable(t))throw unavailable();}
const partnerOwnerSql=(group:string,user:string)=>`EXISTS(SELECT 1 FROM clarion_groups g JOIN clarion_group_profiles gp ON gp.group_id=g.id JOIN clarion_group_members gm ON gm.group_id=g.id AND gm.user_id=g.owner_id AND gm.role='owner' AND gm.status='active' JOIN users gu ON gu.id=g.owner_id AND gu.status='active' AND gu.role='customer' WHERE g.id=${group} AND g.owner_id=${user} AND g.status='active' AND gp.environment='sandbox')`;
const projectOwnerSql=(project:string,user:string)=>`EXISTS(SELECT 1 FROM clarion_projects p WHERE p.id=${project} AND p.environment='sandbox' AND p.status NOT IN ('completed','cancelled') AND ((p.group_id IS NULL AND p.owner_id=${user} AND EXISTS(SELECT 1 FROM users pu WHERE pu.id=p.owner_id AND pu.status='active' AND pu.role='customer')) OR (p.group_id IS NOT NULL AND ${partnerOwnerSql('p.group_id',user)})))`;
const existingPartnerAuthority=`${projectOwnerSql('l.project_id','l.project_owner_id')} AND ${partnerOwnerSql('l.partner_group_id','l.partner_owner_id')}`;
const activePartnerMember=(user:string)=>`l.state='active' AND ${existingPartnerAuthority} AND EXISTS(SELECT 1 FROM clarion_group_members m WHERE m.group_id=l.partner_group_id AND m.user_id=${user} AND m.status='active')`;
const tokenInput=z.string().regex(/^[a-f0-9]{64}$/);
const hashPartnerToken=(value:string)=>createHash("sha256").update(value).digest("hex");
// Projects needs only the current actor's eligible owning groups, not the
// general Groups catalogue or any private membership/role list. This narrow
// read-only Projects transport works in server Sandbox, never UI Practice/live.
clarionProjectsRoutes.get(base+"/eligible-owning-groups/list",...customer,protectedPlanningRoute(async c=>{
 if(pilot(c))return c.json({groups:[]});
 if(!await hasTable("clarion_group_profiles"))throw unavailable();const u=actor(c);
 const rows=(await db.execute({sql:"SELECT g.id,g.name FROM clarion_groups g JOIN clarion_group_profiles gp ON gp.group_id=g.id AND gp.environment=? JOIN clarion_group_members gm ON gm.group_id=g.id AND gm.user_id=g.owner_id AND gm.status='active' AND gm.role='owner' WHERE g.owner_id=? AND g.status='active' ORDER BY g.name,g.id LIMIT 100",args:[env(c),u]})).rows;
 return c.json({groups:rows});
}));
const partnerProjectPath=base+"/:projectId/partners";
clarionProjectsRoutes.get(partnerProjectPath,...customer,protectedRoute(async c=>{
 await partnersReady();const a=await project(c);owner(a);const p=a.p.id;
 const rows=(await db.execute({sql:`SELECT l.id,l.scope,l.owner_label,l.preview_title,l.preview_summary,l.responsibilities,l.state,l.created_at,l.resolved_at,
 CASE WHEN l.partner_group_id IS NOT NULL THEN (SELECT g.name FROM clarion_groups g WHERE g.id=l.partner_group_id) END partner_name,
 CASE WHEN l.state='active' AND ${existingPartnerAuthority} THEN 1 ELSE 0 END authority_current FROM clarion_project_partnerships l WHERE l.project_id=? ORDER BY l.created_at DESC`,args:[p]})).rows;
 const resources=(await db.execute({sql:"SELECT id,title,unit,target FROM clarion_project_resources WHERE project_id=?",args:[p]})).rows;
 const shares=(await db.execute({sql:"SELECT r.partnership_id,r.resource_id FROM clarion_project_partner_resources r JOIN clarion_project_partnerships l ON l.id=r.partnership_id WHERE l.project_id=?",args:[p]})).rows;
 const totals=(await db.execute({sql:`SELECT po.partnership_id,po.resource_label,po.resource_unit,COALESCE(SUM(CASE WHEN o.status='pledged' THEN o.quantity ELSE 0 END),0) pledged,COALESCE(SUM(o.delivered),0) delivered FROM clarion_project_partner_offers po JOIN clarion_project_resource_offers o ON o.id=po.offer_id JOIN clarion_project_partnerships l ON l.id=po.partnership_id WHERE l.project_id=? GROUP BY po.partnership_id,po.resource_label,po.resource_unit`,args:[p]})).rows;
 return c.json({partnerships:rows,resources,shares,totals});
}));
clarionProjectsRoutes.post(partnerProjectPath,...customer,protectedRoute(async c=>{
 await partnersReady();const a=await project(c);owner(a);editor(a);const u=actor(c),p=a.p.id;
 const b=await body(c,z.object({scope:z.enum(["coordination","resources"]),previewTitle:text(120),previewSummary:text(500),responsibilities:text(600),confirmPartnerAudience:z.literal(true),confirmNoFinancialAuthority:z.literal(true)}).strict());
 const ownership=a.p.group_id?await get<{name:string}>("SELECT name FROM clarion_groups WHERE id=?",[a.p.group_id]):await get<{name:string}>("SELECT name FROM users WHERE id=?",[u]);if(!ownership?.name)throw unavailable();
 const code=randomBytes(32).toString("hex"),pid=newId("pteam");
 await batchChange([{sql:`INSERT INTO clarion_project_partnerships(id,project_id,project_owner_id,scope,owner_label,preview_title,preview_summary,responsibilities,invitation_hash,state) SELECT ?,?,?,?,?,?,?,?,?,'offered' WHERE ${projectOwnerSql('?', '?')}`,args:[pid,p,u,b.scope,ownership.name,b.previewTitle,b.previewSummary,b.responsibilities,hashPartnerToken(code),p,u,u]},requireChangedRow,audit(p,u,"partnership_invitation_created",pid)]);
 return c.json({id:pid,invitationCode:code},201);
}));
const claimSchema=z.object({token:tokenInput,groupId:id}).strict();
async function invitationForGroup(token:string,groupId:string,u:string){
 const row=await get<{id:string;project_id:string;owner_label:string;preview_title:string;preview_summary:string;responsibilities:string;scope:string}>(`SELECT l.id,l.project_id,l.owner_label,l.preview_title,l.preview_summary,l.responsibilities,l.scope FROM clarion_project_partnerships l JOIN clarion_projects p ON p.id=l.project_id WHERE l.invitation_hash=? AND l.state='offered' AND COALESCE(p.group_id,'')!=? AND l.project_owner_id!=? AND ${projectOwnerSql('l.project_id','l.project_owner_id')} AND ${partnerOwnerSql('?','?')}`, [hashPartnerToken(token),groupId,u,groupId,u]);
 if(!row)throw unavailable();return row;
}
clarionProjectsRoutes.post(base+"/partner-invitation/view",...customer,protectedRoute(async c=>{
 await partnersReady();const b=await body(c,claimSchema),v=await invitationForGroup(b.token,b.groupId,actor(c));
 return c.json({ownerLabel:v.owner_label,title:v.preview_title,summary:v.preview_summary,responsibilities:v.responsibilities,scope:v.scope,financialAuthority:false});
}));
clarionProjectsRoutes.post(base+"/partner-invitation/request",...customer,protectedRoute(async c=>{
 await partnersReady();const b=await body(c,claimSchema.extend({confirmExactScope:z.literal(true)}).strict()),u=actor(c),v=await invitationForGroup(b.token,b.groupId,u);
 await batchChange([{sql:`UPDATE clarion_project_partnerships AS l SET state='requested',partner_group_id=?,partner_owner_id=? WHERE l.id=? AND l.state='offered' AND ${projectOwnerSql('l.project_id','l.project_owner_id')} AND ${partnerOwnerSql('?','?')}`,args:[b.groupId,u,v.id,b.groupId,u]},requireChangedRow,audit(v.project_id,u,"partnership_requested",v.id)]);
 return c.json({id:v.id,state:"requested"});
}));
clarionProjectsRoutes.post(partnerProjectPath+"/:partnershipId/activate",...customer,protectedRoute(async c=>{
 await partnersReady();const a=await project(c);owner(a);const u=actor(c),partner=c.req.param("partnershipId")!;await body(c,z.object({confirmGroupAndScope:z.literal(true)}).strict());
 await batchChange([{sql:`UPDATE clarion_project_partnerships AS l SET state='active',resolved_at=datetime('now') WHERE l.id=? AND l.project_id=? AND l.project_owner_id=? AND l.state='requested' AND ${existingPartnerAuthority}`,args:[partner,a.p.id,u]},requireChangedRow,audit(a.p.id,u,"partnership_activated",partner)]);return c.json({ok:true});
}));
clarionProjectsRoutes.post(partnerProjectPath+"/:partnershipId/revoke",...customer,protectedRoute(async c=>{
 await partnersReady();const a=await project(c);owner(a);const partner=c.req.param("partnershipId")!,u=actor(c),b=await body(c,z.object({reason:text(400)}).strict());
 await batchChange([{sql:`UPDATE clarion_project_partnerships AS l SET state='revoked',resolved_at=datetime('now') WHERE l.id=? AND l.project_id=? AND l.state IN ('offered','requested','active') AND ${projectOwnerSql('l.project_id','?')}`,args:[partner,a.p.id,u,u]},requireChangedRow,audit(a.p.id,u,"partnership_revoked",partner,b.reason)]);return c.json({ok:true});
}));
clarionProjectsRoutes.post(base+"/partner-workspaces/:partnershipId/leave",...customer,protectedRoute(async c=>{
 await partnersReady();const partner=c.req.param("partnershipId")!,u=actor(c),b=await body(c,z.object({reason:text(400)}).strict());
 const v=await get<{project_id:string}>(`SELECT l.project_id FROM clarion_project_partnerships l WHERE l.id=? AND l.state IN ('requested','active') AND ${partnerOwnerSql('l.partner_group_id','?')}`,[partner,u]);if(!v)throw unavailable();
 await batchChange([{sql:`UPDATE clarion_project_partnerships AS l SET state='revoked',resolved_at=datetime('now') WHERE l.id=? AND l.state IN ('requested','active') AND ${partnerOwnerSql('l.partner_group_id','?')}`,args:[partner,u]},requireChangedRow,audit(v.project_id,u,"partnership_left",partner,b.reason)]);return c.json({ok:true});
}));
clarionProjectsRoutes.post(partnerProjectPath+"/:partnershipId/share-resource",...customer,protectedRoute(async c=>{
 await partnersReady();const a=await project(c);owner(a);active(a);const u=actor(c),partner=c.req.param("partnershipId")!,b=await body(c,z.object({resourceId:id,confirmAllPartnerMembers:z.literal(true)}).strict());
 await batchChange([{sql:`INSERT INTO clarion_project_partner_resources(partnership_id,resource_id,shared_by) SELECT l.id,r.id,? FROM clarion_project_partnerships l JOIN clarion_project_resources r ON r.project_id=l.project_id JOIN clarion_projects p ON p.id=l.project_id WHERE l.id=? AND l.project_id=? AND l.project_owner_id=? AND l.scope='resources' AND l.state='active' AND p.status='active' AND r.id=? AND ${existingPartnerAuthority} ON CONFLICT(partnership_id,resource_id) DO NOTHING`,args:[u,partner,a.p.id,u,b.resourceId]},requireChangedRow,audit(a.p.id,u,"partner_resource_shared",b.resourceId,partner)]);return c.json({ok:true});
}));
clarionProjectsRoutes.get(base+"/partner-workspaces/list",...customer,protectedRoute(async c=>{
 await partnersReady();const u=actor(c),rows=(await db.execute({sql:`SELECT l.id,l.owner_label,l.preview_title,l.preview_summary,l.responsibilities,l.scope,l.state,g.name AS partner_name,CASE WHEN g.owner_id=? THEN 1 ELSE 0 END can_leave FROM clarion_project_partnerships l JOIN clarion_groups g ON g.id=l.partner_group_id WHERE ${activePartnerMember('?')} ORDER BY l.created_at DESC LIMIT 100`,args:[u,u]})).rows,workspaces=[];
 for(const row of rows){const resources=(await db.execute({sql:`SELECT r.id,r.title,r.unit,r.target,r.committed,r.delivered,COALESCE((SELECT SUM(CASE WHEN o.status='pledged' THEN o.quantity ELSE 0 END) FROM clarion_project_partner_offers po JOIN clarion_project_resource_offers o ON o.id=po.offer_id WHERE po.partnership_id=l.id AND o.resource_id=r.id),0) partner_pledged,COALESCE((SELECT SUM(o.delivered) FROM clarion_project_partner_offers po JOIN clarion_project_resource_offers o ON o.id=po.offer_id WHERE po.partnership_id=l.id AND o.resource_id=r.id),0) partner_delivered FROM clarion_project_partnerships l JOIN clarion_project_partner_resources s ON s.partnership_id=l.id JOIN clarion_project_resources r ON r.id=s.resource_id WHERE l.id=? AND ${activePartnerMember('?')}`,args:[String(row.id),u]})).rows;if(await get(`SELECT l.id FROM clarion_project_partnerships l WHERE l.id=? AND ${activePartnerMember('?')}`,[String(row.id),u]))workspaces.push({...row,resources});}
 const offers=(await db.execute({sql:`SELECT o.id,po.resource_label,po.resource_unit,o.quantity,o.delivered,o.status FROM clarion_project_partner_offers po JOIN clarion_project_resource_offers o ON o.id=po.offer_id JOIN clarion_project_partnerships l ON l.id=po.partnership_id JOIN clarion_projects p ON p.id=l.project_id WHERE o.user_id=? AND p.environment='sandbox' ORDER BY po.created_at DESC LIMIT 100`,args:[u]})).rows;
 return c.json({workspaces,offers});
}));
clarionProjectsRoutes.post(base+"/partner-workspaces/:partnershipId/offer",...customer,protectedRoute(async c=>{
 await partnersReady();const u=actor(c),partner=c.req.param("partnershipId")!,b=await body(c,z.object({resourceId:id,quantity:qty,requestId:id}).strict());
 const scope=await get<{project_id:string;partner_group_id:string;title:string;unit:string}>(`SELECT l.project_id,l.partner_group_id,r.title,r.unit FROM clarion_project_partnerships l JOIN clarion_project_partner_resources s ON s.partnership_id=l.id JOIN clarion_project_resources r ON r.id=s.resource_id JOIN clarion_projects p ON p.id=l.project_id WHERE l.id=? AND r.id=? AND l.scope='resources' AND p.status='active' AND ${activePartnerMember('?')}`,[partner,b.resourceId,u]);if(!scope)throw unavailable();
 const prior=await get<{resource_id:string;user_id:string;quantity:number;partnership_id:string}>("SELECT o.resource_id,o.user_id,o.quantity,p.partnership_id FROM clarion_project_resource_offers o JOIN clarion_project_partner_offers p ON p.offer_id=o.id WHERE o.id=?",[b.requestId]);
 if(prior){if(prior.resource_id===b.resourceId&&prior.user_id===u&&Number(prior.quantity)===b.quantity&&prior.partnership_id===partner)return c.json({id:b.requestId},200);throw conflict("Request ID already in use.");}
 await batchChange([{sql:`UPDATE clarion_project_resources SET committed=committed+? WHERE id=? AND project_id=? AND committed+delivered+?<=target AND EXISTS(SELECT 1 FROM clarion_project_partnerships l JOIN clarion_project_partner_resources s ON s.partnership_id=l.id JOIN clarion_projects p ON p.id=l.project_id WHERE l.id=? AND s.resource_id=clarion_project_resources.id AND p.status='active' AND ${activePartnerMember('?')})`,args:[b.quantity,b.resourceId,scope.project_id,b.quantity,partner,u]},requireChangedRow,
 {sql:"INSERT INTO clarion_project_resource_offers(id,resource_id,user_id,quantity,status) VALUES(?,?,?,?,'pledged')",args:[b.requestId,b.resourceId,u,b.quantity]},
 {sql:"INSERT INTO clarion_project_partner_offers(offer_id,partnership_id,partner_group_id,resource_label,resource_unit) VALUES(?,?,?,?,?)",args:[b.requestId,partner,scope.partner_group_id,scope.title,scope.unit]},audit(scope.project_id,u,"partner_resource_pledged",b.requestId,partner)]);return c.json({id:b.requestId},201);
}));
clarionProjectsRoutes.post(base+"/my-partner-offers/:offerId/cancel",...customer,protectedRoute(async c=>{
 await partnersReady();const u=actor(c),o=c.req.param("offerId")!;
 const v=await get<{resource_id:string;project_id:string;quantity:number}>(`SELECT o.resource_id,l.project_id,o.quantity FROM clarion_project_resource_offers o JOIN clarion_project_partner_offers po ON po.offer_id=o.id JOIN clarion_project_partnerships l ON l.id=po.partnership_id JOIN clarion_projects p ON p.id=l.project_id AND p.environment='sandbox' WHERE o.id=? AND o.user_id=? AND o.status='pledged' AND p.status NOT IN ('completed','cancelled')`,[o,u]);if(!v)throw unavailable();
 await batchChange([{sql:"UPDATE clarion_project_resource_offers SET status='cancelled' WHERE id=? AND user_id=? AND status='pledged'",args:[o,u]},requireChangedRow,{sql:"UPDATE clarion_project_resources SET committed=committed-? WHERE id=? AND project_id=? AND committed>=?",args:[Number(v.quantity),v.resource_id,v.project_id,Number(v.quantity)]},requireChangedRow,audit(v.project_id,u,"partner_resource_cancelled",o)]);return c.json({ok:true});
}));

// Asset plans preserve the proposed source, mandate gaps and future ownership
// rules. They never reference a Circle balance, create a financial authorization,
// or amend the project ledger. Operations after close are separately reported
// external observations, with append-only corrections and independent reviews.
const assetPath=base+"/:projectId/assets";
async function assetReady(){for(const t of ["clarion_project_asset_plans","clarion_project_asset_reports","clarion_project_asset_report_reviews"])if(!await hasTable(t))throw unavailable();}
const assetSource=z.enum(["own_external","external_sponsor","group_proposed","circle_proposed"]);
const assetPlanInput=z.object({assetLabel:text(120),sourceKind:assetSource,sourceNote:text(500),proposedCapUgx:z.number().int().min(0).max(1_000_000_000),ownership:text(500),maintenance:text(500),riskNote:text(700),liquidityNote:text(500),returnsNote:text(500),lossExitNote:text(500),changeReason:text(400),confirmPlanningOnly:z.literal(true)}).strict();
const assetOwnerSql=`p.environment='sandbox' AND p.owner_id=? AND EXISTS(SELECT 1 FROM users u WHERE u.id=p.owner_id AND u.status='active') AND (p.group_id IS NULL OR ${partnerOwnerSql("p.group_id","p.owner_id")})`;
clarionProjectsRoutes.get(assetPath,...customer,protectedRoute(async c=>{
 await assetReady();const a=await project(c);if(!a.role)throw unavailable();const p=a.p.id;
 const plans=(await db.execute({sql:"SELECT id,version,asset_label,source_kind,source_note,proposed_cap_ugx,ownership,maintenance,risk_note,liquidity_note,returns_note,loss_exit_note,change_reason,created_at FROM clarion_project_asset_plans WHERE project_id=? ORDER BY version DESC LIMIT 30",args:[p]})).rows;
 const reports=(await db.execute({sql:`SELECT r.id,r.plan_id,r.period_start,r.period_end,r.reported_income,r.reported_cost,r.evidence_note,r.previous_report_id,r.created_at,EXISTS(SELECT 1 FROM clarion_project_asset_reports n WHERE n.previous_report_id=r.id) AS superseded FROM clarion_project_asset_reports r WHERE r.project_id=? ORDER BY r.period_end DESC,r.created_at DESC LIMIT 100`,args:[p]})).rows;
 const reviews=(await db.execute({sql:"SELECT v.report_id,v.disposition,v.reason,v.created_at FROM clarion_project_asset_report_reviews v JOIN clarion_project_asset_reports r ON r.id=v.report_id WHERE r.project_id=? ORDER BY v.created_at DESC LIMIT 100",args:[p]})).rows;
 if((await project(c)).role!==a.role)throw unavailable();
 return c.json({plans,reports,reviews,sandbox:true,investmentAuthorized:false,paymentsEnabled:false});
}));
clarionProjectsRoutes.post(assetPath+"/plan",...customer,protectedRoute(async c=>{
 await assetReady();const a=await project(c);owner(a);editor(a);
 const u=actor(c),b=await body(c,assetPlanInput),key=newId("paplan");
 if(b.sourceKind==="group_proposed"&&!a.p.group_id)throw invalid("A Group proposal needs a Group-owned project; even then no investment authority is granted.");
 await batchChange([{sql:`INSERT INTO clarion_project_asset_plans(id,project_id,version,author_id,asset_label,source_kind,source_note,proposed_cap_ugx,ownership,maintenance,risk_note,liquidity_note,returns_note,loss_exit_note,change_reason)
 SELECT ?,p.id,COALESCE((SELECT MAX(version) FROM clarion_project_asset_plans WHERE project_id=p.id),0)+1,?,?,?,?,?,?,?,?,?,?,?,? FROM clarion_projects p WHERE p.id=? AND ${assetOwnerSql} AND p.status IN ('draft','active','paused','blocked')`,args:[key,u,b.assetLabel,b.sourceKind,b.sourceNote,b.proposedCapUgx,b.ownership,b.maintenance,b.riskNote,b.liquidityNote,b.returnsNote,b.lossExitNote,b.changeReason,a.p.id,u]},requireChangedRow,audit(a.p.id,u,"asset_plan_recorded_no_authority",key)]);
 return c.json({id:key,investmentAuthorized:false,paymentsEnabled:false},201);
}));
clarionProjectsRoutes.post(assetPath+"/report",...customer,protectedRoute(async c=>{
 await assetReady();const a=await project(c);owner(a);if(a.p.status!=="completed")throw conflict("Record operating performance after completed project handover.");
 const u=actor(c),b=await body(c,z.object({periodStart:date,periodEnd:date,reportedIncome:z.number().int().min(0).max(1_000_000_000),reportedCost:z.number().int().min(0).max(1_000_000_000),evidenceNote:text(800),previousReportId:id.nullable().default(null),confirmExternalReport:z.literal(true)}).strict()),key=newId("pareport");
 if(b.periodEnd<b.periodStart||b.periodEnd>new Date().toISOString().slice(0,10))throw invalid("Enter an ended reporting period.");
 const plan=await get<{id:string}>("SELECT id FROM clarion_project_asset_plans WHERE project_id=? ORDER BY version DESC LIMIT 1",[a.p.id]);if(!plan)throw conflict("A recorded asset plan is required.");
 // Distinct non-overlapping periods; append a replacement to the precise
 // original period rather than rewriting the old observation or reviews.
 const guard=b.previousReportId?{sql:"AND EXISTS(SELECT 1 FROM clarion_project_asset_reports old WHERE old.id=? AND old.project_id=p.id AND old.period_start=? AND old.period_end=? AND NOT EXISTS(SELECT 1 FROM clarion_project_asset_reports n WHERE n.previous_report_id=old.id))",args:[b.previousReportId,b.periodStart,b.periodEnd]}:{sql:"AND NOT EXISTS(SELECT 1 FROM clarion_project_asset_reports old WHERE old.project_id=p.id AND old.period_start<=? AND old.period_end>=?)",args:[b.periodEnd,b.periodStart]};
 await batchChange([{sql:`INSERT INTO clarion_project_asset_reports(id,project_id,plan_id,author_id,period_start,period_end,reported_income,reported_cost,evidence_note,previous_report_id)
 SELECT ?,p.id,?,?,?,?,?,?,?,? FROM clarion_projects p WHERE p.id=? AND ${assetOwnerSql} AND p.status='completed' ${guard.sql}`,args:[key,plan.id,u,b.periodStart,b.periodEnd,b.reportedIncome,b.reportedCost,b.evidenceNote,b.previousReportId,a.p.id,u,...guard.args]},requireChangedRow,audit(a.p.id,u,"asset_external_report_recorded",key)]);
 return c.json({id:key,externalReport:true,paymentsEnabled:false},201);
}));
clarionProjectsRoutes.post(assetPath+"/report/:reportId/review",...customer,protectedRoute(async c=>{
 await assetReady();const a=await project(c);if(a.role!=="inspector"||a.p.status!=="completed")throw unavailable();const u=actor(c),r=c.req.param("reportId")!,b=await body(c,z.object({disposition:z.enum(["evidence_reviewed","disputed"]),reason:text(500),confirmNoSettlement:z.literal(true)}).strict());
 await batchChange([{sql:`INSERT INTO clarion_project_asset_report_reviews(id,report_id,reviewer_id,disposition,reason)
 SELECT ?,r.id,?,?,? FROM clarion_project_asset_reports r JOIN clarion_projects p ON p.id=r.project_id JOIN clarion_project_members m ON m.project_id=p.id AND m.user_id=? AND m.role='inspector' AND m.status='active' WHERE r.id=? AND p.id=? AND p.environment='sandbox' AND p.status='completed' AND r.author_id!=m.user_id AND NOT EXISTS(SELECT 1 FROM clarion_project_asset_reports n WHERE n.previous_report_id=r.id) AND (p.group_id IS NULL OR EXISTS(SELECT 1 FROM clarion_group_members gm JOIN clarion_group_profiles gp ON gp.group_id=gm.group_id AND gp.environment='sandbox' JOIN clarion_groups g ON g.id=gm.group_id AND g.status='active' WHERE gm.group_id=p.group_id AND gm.user_id=m.user_id AND gm.status='active'))`,args:[newId("pareview"),u,b.disposition,b.reason,u,r,a.p.id]},requireChangedRow,audit(a.p.id,u,"asset_external_evidence_reviewed",r,b.disposition)]);
 return c.json({ok:true,financiallyVerified:false});
}));

// Public, non-money guest coordination uses a separate capability record. The
// randomly generated receipt secret is never stored raw or sent in a URL query.
const guestSecret=z.string().regex(/^[a-f0-9]{64}$/);
const guestHash=(token:string)=>createHash("sha256").update(token).digest("hex");
async function guestReady(c:Context){
 if(pilot(c)||env(c)!=="live"||!await hasTable("clarion_project_guest_options")||!await hasTable("clarion_project_guest_pledges")||!await hasTable("clarion_project_guest_events"))throw unavailable();
 return (await getChannelsConfig()).projects;
}
type GuestPledge={id:string;resource_id:string;project_title:string;resource_title:string;unit:string;quantity:number;received:number;status:string;instructions:string|null;review_state:string;review_note:string|null;resolution:string|null;project_active:number;project_id:string};
async function guestLookup(secret:string){
 return get<GuestPledge>(`SELECT q.id,q.resource_id,q.project_title,q.resource_title,q.unit,q.quantity,q.received,q.status,q.instructions,q.review_state,q.review_note,q.resolution,r.project_id,
 (p.status='active' AND p.audience='public' AND p.environment='live' AND p.finance_mode='none' AND r.audience='public') AS project_active
 FROM clarion_project_guest_pledges q JOIN clarion_project_resources r ON r.id=q.resource_id JOIN clarion_projects p ON p.id=r.project_id
 WHERE q.token_hash=? AND p.environment='live'`,[guestHash(secret)]);
}
function guestReceipt(q:GuestPledge){
 return {projectTitle:q.project_title,resourceTitle:q.resource_title,unit:q.unit,quantity:q.quantity,received:q.received,status:q.status,
 instructions:q.status==="confirmed"&&q.project_active?q.instructions:null,canTravel:q.status==="confirmed"&&!!q.project_active,
 review:q.review_state,resolution:q.resolution};
}
function guestEvent(pledge:string,action:string,actorId:string|null,note:string|null=null,oldReceived:number|null=null,newReceived:number|null=null):DbStatement{
 return {sql:"INSERT INTO clarion_project_guest_events(id,pledge_id,action,actor_id,note,old_received,new_received) VALUES(?,?,?,?,?,?,?)",args:[newId("pge"),pledge,action,actorId,note,oldReceived,newReceived]};
}
async function guestThrottle(c:Context,kind:string,limit:number){
 const result=await consume("clarion-guest-"+kind+":"+await hashKey(clientIp(c)),limit,3600);
 return result.allowed?null:tooManyRequests(c,result,"Too many requests. Keep your private receipt and try again later.");
}
clarionProjectsRoutes.get(base+"/:projectId/guest-resources",protectedPlanningRoute(async c=>{
 const cfg=await guestReady(c),u=await auth(c),a=await accessFor(c,c.req.param("projectId")!,u);
 if(!canRead(a))throw unavailable();
 const coordinator=a.role==="owner"||a.role==="manager";
 const options=cfg.guestResourcesEnabled&&a.p.status==="active"&&a.p.audience==="public"?(await db.execute({sql:`SELECT r.id AS resource_id,g.accepted,g.general_area,g.window_label FROM clarion_project_guest_options g JOIN clarion_project_resources r ON r.id=g.resource_id
 WHERE r.project_id=? AND r.audience='public' AND g.enabled=1`,args:[a.p.id]})).rows:[];
 const pledges=coordinator?(await db.execute({sql:`SELECT q.id,q.resource_id,q.resource_title,q.unit,q.quantity,q.received,q.status,q.review_state,q.review_note,q.resolution FROM clarion_project_guest_pledges q
 JOIN clarion_project_resources r ON r.id=q.resource_id WHERE r.project_id=? ORDER BY q.created_at DESC LIMIT 200`,args:[a.p.id]})).rows:[];
 const final=await accessFor(c,a.p.id,u);if(final.role!==a.role||final.p.audience!==a.p.audience||final.p.status!==a.p.status)throw unavailable();
 return c.json({options,pledges,canConfigure:coordinator&&cfg.guestResourcesEnabled&&a.p.audience==="public",maxQuantity:cfg.guestMaxQuantity});
}));
clarionProjectsRoutes.post(base+"/:projectId/guest-resources/:resourceId/configure",...customer,protectedPlanningRoute(async c=>{
 const cfg=await guestReady(c),a=await project(c);editor(a);
 if(!cfg.guestResourcesEnabled||a.p.audience!=="public")throw unavailable();
 const b=await body(c,z.object({accepted:text(300),generalArea:text(120),windowLabel:text(160),enabled:z.boolean()}).strict());
 const r=c.req.param("resourceId")!;
 await batchChange([{sql:`INSERT INTO clarion_project_guest_options(resource_id,accepted,general_area,window_label,enabled)
 SELECT r.id,?,?,?,? FROM clarion_project_resources r JOIN clarion_projects p ON p.id=r.project_id
 WHERE r.id=? AND p.id=? AND r.audience='public' AND p.audience='public' AND p.finance_mode='none' AND p.environment='live' AND p.status IN ('draft','active')
 ON CONFLICT(resource_id) DO UPDATE SET accepted=excluded.accepted,general_area=excluded.general_area,window_label=excluded.window_label,enabled=excluded.enabled`,args:[b.accepted,b.generalArea,b.windowLabel,b.enabled?1:0,r,a.p.id]},requireChangedRow,audit(a.p.id,actor(c),"guest_resource_configured",r)]);
 return c.json({ok:true});
}));
clarionProjectsRoutes.post(base+"/guest-resource/offer",protectedPlanningRoute(async c=>{
 const cfg=await guestReady(c),b=await body(c,z.object({projectId:id,resourceId:id,quantity:qty,secret:guestSecret}).strict());
 const prior=await guestLookup(b.secret);
 if(prior){if(prior.resource_id!==b.resourceId||prior.project_id!==b.projectId||prior.quantity!==b.quantity)throw conflict("This private receipt belongs to a different offer.");return c.json(guestReceipt(prior));}
 if(!cfg.guestResourcesEnabled||b.quantity>cfg.guestMaxQuantity)throw unavailable();
 const throttled=await guestThrottle(c,"offer",cfg.guestOffersPerHour);if(throttled)return throttled;
 const scope=await get<{title:string;resource_title:string;unit:string}>(`SELECT p.title,r.title AS resource_title,r.unit FROM clarion_project_resources r JOIN clarion_projects p ON p.id=r.project_id
 JOIN clarion_project_guest_options g ON g.resource_id=r.id WHERE p.id=? AND r.id=? AND p.environment='live' AND p.audience='public' AND p.status='active' AND p.finance_mode='none' AND r.audience='public' AND g.enabled=1`,[b.projectId,b.resourceId]);
 if(!scope)throw unavailable();
 const pledge=newId("pgp");
 try{await batchChange([{sql:`INSERT INTO clarion_project_guest_pledges(id,token_hash,resource_id,project_title,resource_title,unit,quantity,status) VALUES(?,?,?,?,?,?,?,'pending')`,args:[pledge,guestHash(b.secret),b.resourceId,scope.title,scope.resource_title,scope.unit,b.quantity]},guestEvent(pledge,"pledged",null)]);}
 catch(e){const replay=await guestLookup(b.secret);if(replay&&replay.resource_id===b.resourceId&&replay.project_id===b.projectId&&replay.quantity===b.quantity)return c.json(guestReceipt(replay));throw e;}
 const saved=await guestLookup(b.secret);if(!saved)throw unavailable();return c.json(guestReceipt(saved),201);
}));
clarionProjectsRoutes.post(base+"/guest-resource/receipt",protectedPlanningRoute(async c=>{
 const cfg=await guestReady(c),b=await body(c,z.object({secret:guestSecret}).strict());
 const throttled=await guestThrottle(c,"receipt",Math.max(60,cfg.guestOffersPerHour*4));if(throttled)return throttled;
 const q=await guestLookup(b.secret);if(!q)throw unavailable();return c.json(guestReceipt(q));
}));
clarionProjectsRoutes.post(base+"/guest-resource/action",protectedPlanningRoute(async c=>{
 const cfg=await guestReady(c),b=await body(c,z.object({secret:guestSecret,action:z.enum(["cancel","review"]),note:z.string().trim().max(400).optional()}).strict());
 const throttled=await guestThrottle(c,"action",Math.max(10,cfg.guestOffersPerHour));if(throttled)return throttled;
 const q=await guestLookup(b.secret);if(!q)throw unavailable();
 if(b.action==="cancel"){
 if(q.status==="cancelled")return c.json(guestReceipt(q));
 await batchChange([{sql:"UPDATE clarion_project_guest_pledges SET status='cancelled',instructions=NULL,updated_at=datetime('now') WHERE id=? AND status IN ('pending','confirmed')",args:[q.id]},requireChangedRow,guestEvent(q.id,"guest_cancelled",null)]);
 }else{
 if(q.review_state==="pending")return c.json(guestReceipt(q));if(!b.note)throw invalid("Explain what quantity should be checked.");
 await batchChange([{sql:"UPDATE clarion_project_guest_pledges SET review_state='pending',review_note=?,updated_at=datetime('now') WHERE id=? AND status='delivered' AND review_state='none' AND EXISTS(SELECT 1 FROM clarion_project_resources r JOIN clarion_projects p ON p.id=r.project_id WHERE r.id=clarion_project_guest_pledges.resource_id AND p.status NOT IN ('completed','cancelled'))",args:[b.note,q.id]},requireChangedRow,guestEvent(q.id,"review_requested",null,b.note)]);
 }
 return c.json(guestReceipt((await guestLookup(b.secret))!));
}));
const guestCoordinatorSql=`EXISTS(SELECT 1 FROM clarion_project_resources r JOIN clarion_projects p ON p.id=r.project_id
 WHERE r.id=clarion_project_guest_pledges.resource_id AND p.environment='live' AND p.finance_mode='none'
 AND p.status NOT IN ('completed','cancelled') AND
 EXISTS(SELECT 1 FROM users u WHERE u.id=? AND u.role='customer' AND u.status='active') AND
 ((p.group_id IS NULL AND (p.owner_id=? OR EXISTS(SELECT 1 FROM clarion_project_members pm WHERE pm.project_id=p.id AND pm.user_id=? AND pm.role='manager' AND pm.status='active')))
 OR (p.group_id IS NOT NULL AND EXISTS(SELECT 1 FROM clarion_groups g JOIN clarion_group_profiles gp ON gp.group_id=g.id JOIN clarion_group_members gm ON gm.group_id=g.id AND gm.user_id=? AND gm.status='active'
 WHERE g.id=p.group_id AND g.status='active' AND gp.environment='live' AND ((gm.role='owner' AND g.owner_id=gm.user_id) OR EXISTS(SELECT 1 FROM clarion_project_members pm WHERE pm.project_id=p.id AND pm.user_id=gm.user_id AND pm.role='manager' AND pm.status='active'))))))`;
clarionProjectsRoutes.post(base+"/:projectId/guest-pledges/:pledgeId",...customer,protectedPlanningRoute(async c=>{
 await guestReady(c);const a=await project(c);if(a.role!=="owner"&&a.role!=="manager")throw unavailable();
 const b=await body(c,z.object({action:z.enum(["confirm","cancel","deliver","resolve"]),instructions:z.string().trim().max(400).optional(),received:z.number().int().min(0).max(100000).optional(),reason:z.string().trim().max(400).optional()}).strict());
 const q=await get<{id:string;quantity:number;received:number;status:string;review_state:string}>(`SELECT q.id,q.quantity,q.received,q.status,q.review_state FROM clarion_project_guest_pledges q JOIN clarion_project_resources r ON r.id=q.resource_id WHERE q.id=? AND r.project_id=?`,[c.req.param("pledgeId")!,a.p.id]);
 if(!q)throw unavailable();
 const u=actor(c);
 if(b.action==="confirm"){
 if(a.p.status!=="active"||a.p.audience!=="public"||!b.instructions)throw invalid("Enter approved drop-off instructions for this active public project.");
 await batchChange([{sql:"UPDATE clarion_project_guest_pledges SET status='confirmed',instructions=?,updated_at=datetime('now') WHERE id=? AND status='pending'" + " AND " + guestCoordinatorSql,args:[b.instructions,q.id,u,u,u,u]},requireChangedRow,guestEvent(q.id,"confirmed",u)]);
 }else if(b.action==="cancel"){
 await batchChange([{sql:"UPDATE clarion_project_guest_pledges SET status='cancelled',instructions=NULL,updated_at=datetime('now') WHERE id=? AND status IN ('pending','confirmed')" + " AND " + guestCoordinatorSql,args:[q.id,u,u,u,u]},requireChangedRow,guestEvent(q.id,"coordinator_cancelled",u,b.reason??null)]);
 }else if(b.action==="deliver"){
 if(b.received===undefined||b.received>q.quantity)throw invalid("Received quantity cannot exceed the offer.");
 await batchChange([{sql:"UPDATE clarion_project_guest_pledges SET status='delivered',received=?,instructions=NULL,updated_at=datetime('now') WHERE id=? AND status='confirmed'" + " AND " + guestCoordinatorSql,args:[b.received,q.id,u,u,u,u]},requireChangedRow,guestEvent(q.id,"delivery_recorded",u,b.reason??null,0,b.received)]);
 }else{
 if(b.received===undefined||b.received>q.quantity||!b.reason)throw invalid("Record the verified quantity and review reason.");
 await batchChange([{sql:"UPDATE clarion_project_guest_pledges SET status='delivered',received=?,review_state='resolved',resolution=?,updated_at=datetime('now') WHERE id=? AND status='delivered' AND review_state='pending' AND received=?" + " AND " + guestCoordinatorSql,args:[b.received,b.reason,q.id,q.received,u,u,u,u]},requireChangedRow,guestEvent(q.id,"review_resolved",u,b.reason,q.received,b.received)]);
 }
 return c.json({ok:true});
}));
