import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { db } from "../db/client.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { hasTable } from "../lib/schema.js";
import { GLOBAL_SCOPE, supportedModes, type SaccoProduct } from "./policy.js";

export const saccoCheckoutAdmin = new Hono();
saccoCheckoutAdmin.use("/admin/sacco-checkout/*",requireAuth,requireRole("admin"),requirePermission("settings.manage"));
const productSchema=z.enum(["circle","stage"]);
const tableFor=(product:SaccoProduct)=>product==="circle"?"clarion_circles":"stages";
saccoCheckoutAdmin.get("/admin/sacco-checkout/:product",async c=>{
  const parsed=productSchema.safeParse(c.req.param("product"));
  if(!parsed.success)return c.json({error:"invalid_product"},400);
  const product=parsed.data;
  const ready=await hasTable("sacco_checkout_policy");
  if(!ready)return c.json({ready, supported:supportedModes(product), policies:[],groups:[]});
  const policies=(await db.execute({sql:"SELECT scope_id,mode,updated_at FROM sacco_checkout_policy WHERE product=? ORDER BY scope_id",args:[product]})).rows;
  const groups=(await db.execute({sql:`SELECT id,name FROM ${tableFor(product)} ORDER BY name,id LIMIT 1000`,args:[]})).rows;
  return c.json({ready,environment:await getPlatformEnvironment(),supported:supportedModes(product),policies,groups});
});
saccoCheckoutAdmin.put("/admin/sacco-checkout/:product",async c=>{
  const product=productSchema.safeParse(c.req.param("product"));
  const input=z.object({scopeId:z.string().min(1).max(100),mode:z.enum(["cash","digital","both"]).nullable()}).strict().safeParse(await c.req.json().catch(()=>null));
  if(!product.success||!input.success)return c.json({error:"invalid_request"},400);
  if(!await hasTable("sacco_checkout_policy"))return c.json({error:"migration_required"},503);
  if(await getPlatformEnvironment()!=="sandbox")return c.json({error:"sandbox_required",message:"Checkout policy is available in Sandbox only."},409);
  const {scopeId,mode}=input.data;
  if(mode&&!supportedModes(product.data).includes(mode))return c.json({error:"rail_unavailable",message:"Digital Rider settlement is not implemented."},409);
  if(scopeId!==GLOBAL_SCOPE){
    const group=await db.execute({sql:`SELECT 1 FROM ${tableFor(product.data)} WHERE id=?`,args:[scopeId]});
    if(!group.rows.length)return c.json({error:"group_missing"},404);
  }
  const old=(await db.execute({sql:"SELECT mode FROM sacco_checkout_policy WHERE product=? AND scope_id=?",args:[product.data,scopeId]})).rows[0]?.mode??null;
  const actor=c.get("user");
  if(mode===null)await db.execute({sql:"DELETE FROM sacco_checkout_policy WHERE product=? AND scope_id=?",args:[product.data,scopeId]});
  else await db.execute({sql:`INSERT INTO sacco_checkout_policy(product,scope_id,mode,updated_by) VALUES(?,?,?,?)
    ON CONFLICT(product,scope_id) DO UPDATE SET mode=excluded.mode,updated_by=excluded.updated_by,updated_at=datetime('now')`,args:[product.data,scopeId,mode,actor.sub]});
  await logActivity({actor,action:"sacco_checkout_policy",summary:"Update SACCO checkout policy",before:{product:product.data,scopeId,mode:old},after:{product:product.data,scopeId,mode}});
  return c.json({ok:true});
});
