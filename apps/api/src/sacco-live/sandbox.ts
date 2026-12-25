import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { liveProducts } from "./authorization.js";
import { sandboxDuty } from "./sandbox-scope.js";

export const saccoSandbox = new Hono();
saccoSandbox.use("/admin/sacco-sandbox/*",requireAuth,requireRole("admin"),async(c,next)=>{
  if(!sandboxDuty(c.get("user").sub))return c.json({error:"sandbox_account_required"},403);
  if(!await hasTable("sacco_sandbox_approvals"))return c.json({error:"migration_required"},503);
  await next();
});
saccoSandbox.get("/admin/sacco-sandbox/records",async c=>{
  const rows=(await db.execute("SELECT * FROM sacco_sandbox_approvals ORDER BY proposed_at DESC,id DESC LIMIT 100")).rows;
  return c.json({duty:sandboxDuty(c.get("user").sub),records:rows});
});
saccoSandbox.post("/admin/sacco-sandbox/records",async c=>{
  const actor=c.get("user").sub;
  if(sandboxDuty(actor)!=="finance")return c.json({error:"finance_required"},403);
  const input=z.object({product:z.enum(liveProducts)}).strict().safeParse(await c.req.json().catch(()=>null));
  if(!input.success)return c.json({error:"invalid_request"},400);
  const id=newId("sactest");
  await db.execute({sql:"INSERT INTO sacco_sandbox_approvals(id,product,proposed_by) VALUES(?,?,?)",args:[id,input.data.product,actor]});
  return c.json({id},201);
});
saccoSandbox.post("/admin/sacco-sandbox/records/:id/approve",async c=>{
  const actor=c.get("user").sub;
  if(sandboxDuty(actor)!=="accounting")return c.json({error:"accounting_required"},403);
  const r=await db.execute({sql:"UPDATE sacco_sandbox_approvals SET approved_by=?,approved_at=datetime('now') WHERE id=? AND approved_by IS NULL AND proposed_by<>?",args:[actor,c.req.param("id"),actor]});
  return r.rowsAffected?c.json({ok:true}):c.json({error:"already_approved_or_missing"},409);
});
