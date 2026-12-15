import { z } from "zod";
import type { Context } from "hono";
import { PROVIDER_TYPES } from "@peebee/shared/provider-workspaces";
import { db } from "../db/client.js";
import { getPlatformEnvironment, getRawSetting } from "../lib/settings.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
export const services = PROVIDER_TYPES.map((t) => t.key);
export const policySchema = z
  .object({
    enabled: z.boolean().default(false),
    mandatory: z.boolean().default(false),
    sandboxMandatory: z.boolean().default(false),
    sessionLimit: z.number().int().min(1).max(1000).default(10),
    sandbox: z.boolean().default(true),
    vendor: z.enum(["hybrid", "veriff"]).default("hybrid"),
    passkeys: z.boolean().default(false),
    categories: z.array(z.enum(services)).default(services),
    retryLimit: z.number().int().min(1).max(100).default(3),
    retryHours: z.number().int().min(1).max(720).default(24),
    sessionMinutes: z.number().int().min(1).max(1440).default(30),
    renewDays: z.number().int().min(1).max(3650).default(365),
    freshHours: z.number().int().min(1).max(87600).default(168),
    graceHours: z.number().int().min(0).max(8760).default(0),
    payoutMinutes: z.number().int().min(1).max(1440).default(15),
    payoutCheck: z.boolean().default(true),
    newLogin: z.boolean().default(false),
    randomPercent: z.number().min(0).max(100).default(0),
    highValue: z.number().int().nonnegative().default(0),
    liveness: z.number().min(1).max(100).default(95),
    similarity: z.number().min(1).max(100).default(95),
    duplicateCheck: z.boolean().default(true),
    retentionDays: z.number().int().min(1).max(3650).default(400),
    consentVersion: z.string().trim().min(1).max(50).default("1"),
    consentText: z
      .string()
      .trim()
      .min(10)
      .max(2000)
      .default(
        "I agree to Peebee using Veriff to check my ID and live selfie and, when enabled, AWS to compare future live selfies with my verified face. Contact support for an alternative or to withdraw consent.",
      ),
    documentCost: z.number().min(0).max(1000).default(0.8),
    liveCost: z.number().min(0).max(1000).default(0.015),
    keyLimit: z.number().int().min(1).max(20).default(5),
    challengeMinutes: z.number().int().min(1).max(10).default(3),
    keyAttempts: z.number().int().min(1).max(100).default(10),
  })
  .strict();
export type Policy = z.infer<typeof policySchema>;
export type World = "live" | "sandbox";
export const now = () => Math.floor(Date.now() / 1000);
export const identityKey = "provider_identity_v1";
export const ready = () => hasTable("provider_identity_events");
export async function policy() {
  const raw = await getRawSetting(identityKey);
  return policySchema.parse(raw ? JSON.parse(raw) : {});
}
export async function event(user: string, world: World, name: string) {
  await db.execute({
    sql: "INSERT INTO provider_identity_events(id,user_id,environment,event,created_at) VALUES(?,?,?,?,?)",
    args: [newId("ive"), user, world, name, now()],
  });
}
export async function status(user: string, world: World, p: Policy) {
  const rows = (
    await db.execute({
      sql: `SELECT id,kind,state,attempt_id,decided_at,created_at,consent_version,vendor,reason,expires_at,reference_id
 FROM provider_checks WHERE user_id=? AND environment=? ORDER BY rowid DESC`,
      args: [user, world],
    })
  ).rows;
  const doc = rows.find(
    (r) =>
      r.kind === "document" &&
      r.state === "approved" &&
      r.consent_version === p.consentVersion &&
      Number(r.decided_at) + p.renewDays * 86400 > now(),
  );
  const proof = doc && rows.find((r) => r.state === "approved" && (r.id === doc.id || r.reference_id === doc.id));
  const flag = (
    await db.execute({ sql: "SELECT reason FROM provider_identity_flags WHERE user_id=? AND environment=?", args: [user, world] })
  ).rows[0];
  const pending = rows.find(
    (r) => r.state === "review" || (["starting", "pending"].includes(String(r.state)) && Number(r.expires_at) > now()),
  );
  const starts = rows.filter((r) => Number(r.created_at) > now() - p.retryHours * 3600).length;
  const attempts = rows.filter((r) => Number(r.created_at) > now() - p.retryHours * 3600 && r.state !== "approved").length;
  return {
    doc,
    proof,
    flag,
    pending,
    attempts,
    starts,
    last: rows[0],
    verified: !!proof && !flag && Number(proof.decided_at) + p.freshHours * 3600 > now(),
  };
}
export async function gate(user: string, service: string, payout = false, value = 0, target?: World) {
  const p = await policy();
  if (
    (!(p.enabled && p.mandatory) && !(p.sandbox && p.sandboxMandatory)) ||
    !p.categories.some((s) => s === service) ||
    !(await ready())
  )
    return false;
  const world = target ?? (await getPlatformEnvironment());
  if (world === "sandbox" ? !p.sandbox || !p.sandboxMandatory : !p.enabled || !p.mandatory) return false;
  if (!user) return true;
  const s = await status(user, world, p);
  const strict = (payout && p.payoutCheck) || (p.highValue > 0 && value >= p.highValue);
  if (s.flag || !s.proof) return true;
  const age = now() - Number(s.proof.decided_at);
  if (strict && age >= p.payoutMinutes * 60) return true;
  if (age >= (p.freshHours + p.graceHours) * 3600) return true;
  if (p.newLogin) {
    const row = (await db.execute({ sql: "SELECT unixepoch(last_login_at) t FROM users WHERE id=?", args: [user] })).rows[0];
    if (Number(row?.t) > Number(s.proof.decided_at)) return true;
  }
  if (
    p.randomPercent &&
    age > p.payoutMinutes * 60 &&
    (crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296) * 100 < p.randomPercent
  ) {
    await db.execute({
      sql: "INSERT OR IGNORE INTO provider_identity_flags(user_id,environment,reason,created_at) VALUES(?,?,'random',?)",
      args: [user, world, now()],
    });
    return true;
  }
  return false;
}
export function protectedService(path: string) {
  const key = path.replace(/^\/v1\//, "").replace(/\/$/, "");
  if (
    /^(orders\/[^/]+\/(claim|apply)|riders\/(status|apply|me\/wallet\/withdraw)|relay\/legs\/[^/]+\/claim|relay\/operator\/apply)$/.test(
      key,
    )
  )
    return "rider";
  if (/^car\/(driver\/online|orders\/[^/]+\/(apply|claim)|wallet\/withdraw|partner\/apply)/.test(key)) return "car";
  if (
    /^(work\/provider\/(register|me|services|jobs\/[^/]+\/(accept|offer|quote|assign-worker))|talent\/(profile\/availability|jobs\/[^/]+\/apply))/.test(
      key,
    )
  )
    return "work";
  if (/^merchant-portal\/apply$|^merchants\/[^/]+\/(settlements|settlement-accounts|outlets|members)$/.test(key))
    return "merchant";
  if (/^merchants\/(apply|me\/(products|orders|payout|withdraw|stores))/.test(key)) return "merchant";
  if (/^(restaurants\/(apply|me)|restaurant\/|food\/provider)/.test(key)) return "food";
  if (/^education\/(creator|studio)\//.test(key)) return "learn";
  if (/^pharmacy\/pharmacist\//.test(key)) return "pharmacy";
  if (/^(creator\/|channels\/me$)/.test(key)) return "studio";
  if (/^providers\/fuel\/session/.test(key)) return "gas";
}
export function blocked(c: Context) {
  return c.json(
    {
      error: "provider_identity_required",
      message: "Verify your identity in Peebee Provider → Account before starting new work.",
      url: "https://provider.peebee.online/identity",
    },
    403,
  );
}
export async function protectAction(c: Context) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(c.req.method) || c.get("user").role === "admin") return;
  const service = protectedService(c.req.path);
  if (!service) return;
  if (/\/(status|online|availability)$/.test(c.req.path)) {
    const body = await c.req.json().catch(() => null);
    if (body?.online === false || body?.available === false) return;
  }
  let value = 0;
  if (/^\/v1\/(car\/)?orders\/[^/]+\/(claim|apply)$/.test(c.req.path) && (await policy()).highValue) {
    value = Number(
      (
        await db.execute({
          sql: "SELECT COALESCE(final_total,estimated_total) amount FROM orders WHERE id=?",
          args: [c.req.path.split("/").at(-2)!],
        })
      ).rows[0]?.amount ?? 0,
    );
  }
  if (await gate(c.get("user").sub, service, /withdraw|payout|settlements|cashout|move-to-wallet/.test(c.req.path), value))
    return blocked(c);
}
