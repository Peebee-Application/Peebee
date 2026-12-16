import { Hono } from "hono";
import { requireAuth } from "../auth/middleware.js";
import { getPlatformEnvironment, getSetting } from "../lib/settings.js";
import { providerDirectory } from "./directory.js";
import { providerProfile } from "./profile.js";
import { isModuleOn } from "@peebee/shared";
import { PROVIDER_TYPES, type ProviderType } from "@peebee/shared/provider-workspaces";
import { getModuleSettings } from "../lib/modules.js";
import { inPractice } from "../db/practice-context.js";
import { z } from "zod";
import { hasPeebeeRole } from "../auth/roles.js";
import { issueSessionToken } from "../security/tokens.js";
import { db } from "../db/client.js";
import { toAuthUser } from "../auth/serialize.js";
import { signGasToken, verifyGasSession, gasTokenIsPractice } from "../gas/auth.js";
import { hasColumn } from "../lib/schema.js";
import { getChannelsConfig } from "../channels/settings.js";
import { logActivity } from "../admin/activity.js";

async function fuelAccount(userId: string, kind: 'manager'|'attendant', id: string) {
  const table=kind==='manager'?'fuel_station_managers':'fuel_pump_attendants';
  if(!(await hasColumn(table,'user_id')))return null;
  const result=await db.execute({sql:`SELECT a.id,a.outlet_id FROM ${table} a
    JOIN fuel_station_outlets o ON o.id=a.outlet_id JOIN fuel_stations s ON s.id=o.station_id
    WHERE a.id=? AND a.user_id=? AND a.status ${kind==='manager'?"= 'active'":"IN ('on_duty','off_duty') AND COALESCE(a.commission_status,'approved')='approved'"}
    AND o.status='active' AND s.status='active'`,args:[id,userId]});
  return result.rows[0];
}

export const providerWorkspaceRoutes = new Hono();
providerWorkspaceRoutes.get("/providers/accounts", requireAuth, async (c) => {
  c.header("Cache-Control", "no-store");
  const [modules, channels, directory] = await Promise.all([
    getModuleSettings(), getChannelsConfig(),
    getPlatformEnvironment().then(environment => providerDirectory(c.get("user").sub, environment)),
  ]);
  const enabled = Object.fromEntries(PROVIDER_TYPES.map((type) => [type.key,
    type.key === "studio" ? channels.enabled && directory.discovery.studio === "available" : isModuleOn(type.module, inPractice() ? "practice" : "live", modules.available),
  ])) as Record<ProviderType, boolean>;
  const practiceEnabled = await getSetting("user_practice_mode_enabled") === "1";
  const practiceServices = Object.fromEntries(PROVIDER_TYPES.map(({ key, module }) =>
    [key, practiceEnabled && enabled[key] && isModuleOn(module, "practice", modules.available)]));
  return c.json({ ...directory, enabled, practiceServices,
    providerEnabled: await getSetting("provider_app_enabled") === "1" });
});

/** The one Provider profile: identity plus each service's onboarding details. Read-only; edits use the owning endpoints. */
providerWorkspaceRoutes.get("/providers/profile", requireAuth, async (c) => {
  c.header("Cache-Control", "private, no-store");
  const profile = await providerProfile(c.get("user").sub, await getPlatformEnvironment());
  if (!profile) return c.json({ error: "not_found" }, 404);
  return c.json(profile);
});

providerWorkspaceRoutes.post('/providers/fuel/session', requireAuth, async c=>{
  c.header('Cache-Control','no-store');
  if(inPractice())return c.json({error:'live_identity_required'},403);
  if(await getSetting('provider_app_enabled')!=='1')return c.json({error:'provider_app_disabled'},503);
  const parsed=z.object({accountId:z.string().min(1).max(160),kind:z.enum(['manager','attendant'])}).safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success)return c.json({error:'invalid_body'},400);
  const user=c.get('user'),{accountId,kind}=parsed.data;
  const account=await fuelAccount(user.sub,kind,accountId);
  if(!account)return c.json({error:'fuel_access_required',message:'Connect your approved station account before opening it.'},403);
  return c.json({token:await signGasToken({kind,id:accountId,outletId:String(account.outlet_id),providerSession:user}),kind,outletId:String(account.outlet_id)});
});

providerWorkspaceRoutes.post('/providers/fuel/connect', requireAuth, async c=>{
  c.header('Cache-Control','no-store');
  if(inPractice())return c.json({error:'live_identity_required'},403);
  if(await getSetting('provider_app_enabled')!=='1')return c.json({error:'provider_app_disabled'},503);
  const parsed=z.object({fuelToken:z.string().min(1).max(8192),consent:z.literal(true)}).safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success)return c.json({error:'consent_required'},400);
  if(await gasTokenIsPractice(parsed.data.fuelToken))return c.json({error:'live_station_session_required'},403);
  const proof=await verifyGasSession(parsed.data.fuelToken);
  if(!proof)return c.json({error:'invalid_station_session'},401);
  const table=proof.kind==='manager'?'fuel_station_managers':'fuel_pump_attendants';
  if(!(await hasColumn(table,'user_id')))return c.json({error:'station_linking_upgrade_pending'},503);
  const user=c.get('user');
  const updated=await db.execute({sql:`UPDATE ${table} SET user_id=? WHERE id=? AND outlet_id=? AND user_id IS NULL
    AND status ${proof.kind==='manager'?"='active'":"IN ('on_duty','off_duty') AND COALESCE(commission_status,'approved')='approved'"}
    AND EXISTS(SELECT 1 FROM fuel_station_outlets o JOIN fuel_stations s ON s.id=o.station_id WHERE o.id=${table}.outlet_id AND o.status='active' AND s.status='active')`,args:[user.sub,proof.id,proof.outletId]});
  const linked=await fuelAccount(user.sub,proof.kind,proof.id);
  if(!linked)return c.json({error:'station_link_unavailable',message:'This station account is unavailable or is already connected to another Peebee identity.'},409);
  if(updated.rowsAffected)await logActivity({actor:user,action:'provider.fuel.connect',entityType:proof.kind==='manager'?'fuel_manager':'fuel_attendant',entityId:proof.id,summary:'Connected station account after code/PIN sign-in and explicit consent'});
  return c.json({ok:true});
});

/** Switch an already-held base profile. This must never create or approve a provider. */
providerWorkspaceRoutes.post("/providers/session", requireAuth, async c => {
  c.header("Cache-Control", "no-store");
  if (inPractice()) return c.json({error:"live_identity_required"},403);
  if (await getSetting("provider_app_enabled") !== "1") return c.json({error:"provider_app_disabled",message:"The Provider app is currently unavailable. Contact Peebee support."}, 503);
  const parsed = z.object({ role: z.enum(["customer", "rider"]) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const user = c.get("user"), role = parsed.data.role;
  if (!(await hasPeebeeRole(user.sub, role))) return c.json({ error: "profile_required", message: `Add a ${role} profile before opening this workspace.` }, 409);
  const row = (await db.execute({sql: "SELECT * FROM users WHERE id = ?", args: [user.sub]})).rows[0];
  if (!row) return c.json({error: "not_found"}, 404);
  const token = await issueSessionToken({sub: user.sub, role, phone: user.phone,
    sessionId: user.jti, sessionExpiresAt: user.exp}, user, user.authEpoch ?? null);
  return c.json({token, user: toAuthUser(row, role)});
});
