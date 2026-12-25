import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { db } from "../db/client.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { inPractice } from "../db/practice-context.js";
import { GLOBAL_SCOPE, supportedModes, checkoutSchemaReady, type SaccoProduct } from "./policy.js";

export const saccoCheckoutAdmin = new Hono();
saccoCheckoutAdmin.use("/admin/sacco-checkout/*",requireAuth,requireRole("admin"),requirePermission("settings.manage"));
const productSchema=z.enum(["circle","stage"]);
async function scopes(product:SaccoProduct) {
  const groups=product==="circle"
    ? "SELECT DISTINCT c.id,c.name FROM clarion_circles c JOIN clarion_circle_cycles cy ON cy.circle_id=c.id WHERE c.status='active' AND cy.environment='sandbox'"
    : "SELECT id,name FROM stages WHERE status='active' AND id GLOB 'prac_*'";
  const cycles=product==="circle"
    ? "SELECT 'cycle:'||cy.id AS id,c.name||' · '||cy.name AS name FROM clarion_circle_cycles cy JOIN clarion_circles c ON c.id=cy.circle_id WHERE c.status='active' AND cy.environment='sandbox' AND cy.status IN ('proposed','open')"
    : "SELECT 'cycle:'||cy.id AS id,s.name||' · '||cy.start_date AS name FROM stage_cycles cy JOIN stages s ON s.id=cy.stage_id WHERE s.status='active' AND s.id GLOB 'prac_*' AND cy.status='active'";
  return (await db.execute(`SELECT * FROM (${groups} UNION ALL ${cycles}) ORDER BY name,id LIMIT 2000`)).rows;
}
saccoCheckoutAdmin.get("/admin/sacco-checkout/:product",async c=>{
  const parsed=productSchema.safeParse(c.req.param("product"));
  if(!parsed.success)return c.json({error:"invalid_product"},400);
  const product=parsed.data,environment=await getPlatformEnvironment(),ready=await checkoutSchemaReady();
  if(inPractice()||!ready||environment!=="sandbox")return c.json({ready,environment,supported:supportedModes(product),policies:[],groups:[]});
  const groups=await scopes(product);
  const policies=(await db.execute({sql:`SELECT p.scope_id,p.mode,p.updated_at,p.revision FROM sacco_checkout_policy p
    WHERE p.product=? AND p.revision=(SELECT MAX(q.revision) FROM sacco_checkout_policy q WHERE q.product=p.product AND q.scope_id=p.scope_id) ORDER BY p.scope_id`,args:[product]})).rows;
  return c.json({ready,environment,supported:supportedModes(product),policies:policies.filter(p=>p.scope_id===GLOBAL_SCOPE||groups.some(g=>g.id===p.scope_id)),groups});
});
saccoCheckoutAdmin.put("/admin/sacco-checkout/:product",async c=>{
  const product=productSchema.safeParse(c.req.param("product"));
  const input=z.object({scopeId:z.string().min(1).max(160),mode:z.enum(["off","cash","digital","both"]).nullable()}).strict().safeParse(await c.req.json().catch(()=>null));
  if(!product.success||!input.success)return c.json({error:"invalid_request"},400);
  if(!await checkoutSchemaReady())return c.json({error:"migration_required"},503);
  if(inPractice()||await getPlatformEnvironment()!=="sandbox")return c.json({error:"sandbox_required",message:"Checkout policy is available in Sandbox only."},409);
  const {scopeId,mode}=input.data;
  if(mode&&!supportedModes(product.data).includes(mode))return c.json({error:"rail_unavailable",message:"Verified digital Rider settlement is not implemented."},409);
  if(scopeId!==GLOBAL_SCOPE&&!(await scopes(product.data)).some(g=>g.id===scopeId))return c.json({error:"scope_missing"},404);
  const old=(await db.execute({sql:"SELECT mode,revision FROM sacco_checkout_policy WHERE product=? AND scope_id=? ORDER BY revision DESC LIMIT 1",args:[product.data,scopeId]})).rows[0];
  if((old?.mode??null)===mode)return c.json({ok:true});
  const actor=c.get("user");
  const result=await db.execute({sql:`INSERT INTO sacco_checkout_policy(product,scope_id,mode,updated_by)
    SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM settings WHERE key='platform_environment' AND value='sandbox')
    AND COALESCE((SELECT MAX(revision) FROM sacco_checkout_policy WHERE product=? AND scope_id=?),0)=?`,args:[product.data,scopeId,mode,actor.sub,product.data,scopeId,old?.revision??0]});
  if(!result.rowsAffected)return c.json({error:"policy_changed"},409);
  await logActivity({actor,action:"sacco_checkout_policy",summary:"Update sandbox SACCO checkout policy",before:{product:product.data,scopeId,mode:old?.mode??null},after:{product:product.data,scopeId,mode}});
  return c.json({ok:true});
});
