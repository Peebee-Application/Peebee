import { Hono } from "hono";
import { z } from "zod";
import { requireAuth,requireRole } from "../auth/middleware.js";
import { requireSuperAdmin } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { liveProducts,evidenceKeys,evidenceSchema as evidence } from "./authorization.js";

export const saccoLiveAdmin=new Hono();
saccoLiveAdmin.use("/admin/sacco-live/*",requireAuth,requireRole("admin"),requireSuperAdmin());
const product=z.enum(liveProducts);
saccoLiveAdmin.get("/admin/sacco-live/authorizations",async c=>{
 if(!await hasTable("sacco_live_authorizations"))return c.json({ready:false,records:[]});
 const records=(await db.execute("SELECT * FROM sacco_live_authorizations ORDER BY proposed_at DESC,id DESC LIMIT 100")).rows;
 return c.json({ready:true,records,products:liveProducts,evidenceKeys});
});
saccoLiveAdmin.post("/admin/sacco-live/authorizations",async c=>{
 if(!await hasTable("sacco_live_authorizations"))return c.json({error:"migration_required"},503);
 const input=z.object({product,evidence}).strict().safeParse(await c.req.json().catch(()=>null));
 if(!input.success)return c.json({error:"invalid_evidence"},400);
 const actor=c.get("user"),id=newId("slauth");
 const result=await db.execute({sql:`INSERT INTO sacco_live_authorizations(id,product,evidence,proposed_by,status)
 SELECT ?,?,?,?,'proposed' WHERE NOT EXISTS(SELECT 1 FROM sacco_live_authorizations WHERE product=? AND status IN ('proposed','approved'))`,
 args:[id,input.data.product,JSON.stringify(input.data.evidence),actor.sub,input.data.product]});
 if(!result.rowsAffected)return c.json({error:"current_authorization_exists"},409);
 await logActivity({actor,action:"sacco_live_proposed",summary:"Propose SACCO live authorization",after:{id,product:input.data.product}});
 return c.json({id,status:"proposed"},201);
});
saccoLiveAdmin.post("/admin/sacco-live/authorizations/:id/:decision",async c=>{
 if(!await hasTable("sacco_live_authorizations"))return c.json({error:"migration_required"},503);
 const decision=z.enum(["approve","revoke"]).safeParse(c.req.param("decision"));
 if(!decision.success)return c.json({error:"invalid_decision"},400);
 const actor=c.get("user"),id=c.req.param("id");
 const result=decision.data==="approve"
 ?await db.execute({sql:`UPDATE sacco_live_authorizations SET status='approved',approved_by=?,approved_at=datetime('now')
 WHERE id=? AND status='proposed' AND proposed_by<>?`,args:[actor.sub,id,actor.sub]})
 :await db.execute({sql:`UPDATE sacco_live_authorizations SET status='revoked',revoked_by=?,revoked_at=datetime('now')
 WHERE id=? AND status IN ('proposed','approved')`,args:[actor.sub,id]});
 if(!result.rowsAffected)return c.json({error:"independent_approval_or_current_record_required"},409);
 await logActivity({actor,action:"sacco_live_"+decision.data,summary:"Update SACCO live authorization",after:{id,decision:decision.data}});
 return c.json({ok:true});
});
