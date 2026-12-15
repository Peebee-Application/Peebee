import { Hono } from "hono";
import { z } from "zod";
import { db, executeBatch } from "../db/client.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { newId } from "../lib/ids.js";
import { requireAuth } from "../auth/middleware.js";
import { policy, ready, status, event, now, type World } from "./policy.js";
import { authentic, configured, documentSession, fingerprint, liveDecision, liveSession } from "./vendors.js";
import { passkeyRoutes } from "./passkeys.js";
export const identityRoutes = new Hono();
identityRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});
identityRoutes.route("/keys", passkeyRoutes);
export async function cleanIdentity() {
  if (!(await ready())) return;
  const p = await policy(),
    cut = now() - p.retentionDays * 86400;
  await executeBatch([
    {
      sql: "UPDATE provider_checks SET state='expired',decided_at=? WHERE state IN ('starting','pending') AND expires_at<=?",
      args: [now(), now()],
    },
    { sql: "DELETE FROM provider_key_challenges WHERE expires_at<=?", args: [now()] },
    { sql: "DELETE FROM provider_checks WHERE created_at<?", args: [cut] },
    { sql: "DELETE FROM provider_identity_events WHERE created_at<?", args: [cut] },
    { sql: "DELETE FROM provider_identity_flags WHERE created_at<? AND reason!='staff'", args: [cut] },
  ]);
}
async function finish(
  id: string,
  decision: "approved" | "review" | "declined",
  reason: string,
  hash: string | null = null,
  attempt: string | null = null,
) {
  const p = await policy();
  const results = await executeBatch([
    {
      sql: `UPDATE provider_checks SET state=CASE WHEN ?='approved' AND ? IS NOT NULL AND EXISTS
 (SELECT 1 FROM provider_checks prior WHERE prior.environment=provider_checks.environment AND prior.user_id=provider_checks.user_id AND prior.state='approved' AND prior.document_hash<>?) THEN 'review' WHEN ?='approved' AND ?=1 AND ? IS NOT NULL AND EXISTS
 (SELECT 1 FROM provider_checks other WHERE other.environment=provider_checks.environment AND other.user_id<>provider_checks.user_id AND other.document_hash=? AND other.state='approved') THEN 'review' ELSE ? END,
 reason=?,document_hash=?,attempt_id=?,decided_at=? WHERE id=? AND state='pending' AND expires_at>? AND consent_version=?
 AND (reference_id IS NULL OR EXISTS(SELECT 1 FROM provider_checks d WHERE d.id=provider_checks.reference_id AND d.state='approved'))`,
      args: [
        decision,
        hash,
        hash,
        decision,
        p.duplicateCheck ? 1 : 0,
        hash,
        hash,
        decision,
        reason,
        hash,
        attempt,
        now(),
        id,
        now(),
        p.consentVersion,
      ],
    },
    {
      sql: `INSERT INTO provider_identity_events(id,user_id,environment,event,created_at) SELECT ?,user_id,environment,kind||'.'||state,? FROM provider_checks WHERE id=? AND changes()=1`,
      args: [newId("ive"), now(), id],
    },
    {
      sql: `DELETE FROM provider_identity_flags WHERE changes()=1 AND EXISTS (SELECT 1 FROM provider_checks s WHERE s.id=? AND s.user_id=provider_identity_flags.user_id AND s.environment=provider_identity_flags.environment AND s.state='approved' AND s.created_at>=provider_identity_flags.created_at)`,
      args: [id],
    },
    {
      sql: `INSERT OR IGNORE INTO provider_identity_flags(user_id,environment,reason,created_at) SELECT user_id,environment,'retry',? FROM provider_checks WHERE id=? AND state IN ('declined','review') AND decided_at=?`,
      args: [now(), id, now()],
    },
  ]);
  return !!results[0];
}
identityRoutes.post("/veriff", async (c) => {
  const raw = await c.req.text();
  if (!authentic(c.req.header("x-auth-client"), c.req.header("x-hmac-signature"), raw))
    return c.json({ error: "unauthorized" }, 401);
  if (!(await policy()).enabled) return c.json({ received: true });
  const data = z
    .object({
      verification: z.object({
        id: z.string().uuid(),
        attemptId: z.string().uuid().nullish(),
        vendorData: z.string(),
        status: z.string(),
        document: z.object({ country: z.string().nullish(), type: z.string().nullish(), number: z.string().nullish() }).nullish(),
      }),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!data.success || !(await ready())) return c.json({ error: "bad_decision" }, 400);
  const v = data.data.verification;
  const row = (
    await db.execute({
      sql: "SELECT id FROM provider_checks WHERE id=? AND vendor='veriff' AND external_id=? AND environment='live' AND state='pending'",
      args: [v.vendorData, v.id],
    })
  ).rows[0];
  if (!row) return c.json({ received: true });
  const d = v.document;
  const hash = d?.country && d.type && d.number ? fingerprint(d.country, d.type, d.number) : null;
  const approved = v.status === "approved" && v.attemptId;
  if (!["approved", "declined", "review", "expired", "abandoned", "resubmission_requested"].includes(v.status))
    return c.json({ received: true });
  if (v.status !== "resubmission_requested")
    await finish(
      v.vendorData,
      approved
        ? !hash && (await policy()).duplicateCheck
          ? "review"
          : "approved"
        : v.status === "review"
          ? "review"
          : "declined",
      "veriff_" + v.status,
      hash,
      v.attemptId ?? null,
    );
  return c.json({ received: true });
});
identityRoutes.use("*", requireAuth);
identityRoutes.get("/me", async (c) => {
  const world = await getPlatformEnvironment(),
    p = await policy(),
    user = c.get("user").sub;
  if (!(await ready())) return c.json({ enabled: false, available: false });
  const s = await status(user, world, p);
  const keys =
    world === "live"
      ? (await db.execute({ sql: "SELECT id,created_at,last_used FROM provider_passkeys WHERE user_id=?", args: [user] })).rows
      : [];
  return c.json({
    available: true,
    world,
    enabled: world === "sandbox" ? p.sandbox : p.enabled,
    mandatory: world === "sandbox" ? p.sandbox && p.sandboxMandatory : p.enabled && p.mandatory,
    passkeys: p.passkeys && world === "live",
    keys,
    verified: s.verified,
    review: s.pending?.state === "review",
    pending: s.pending?.id,
    reason: s.flag?.reason,
    attemptsLeft: Math.max(0, Math.min(p.sessionLimit - s.starts, p.retryLimit - s.attempts)),
    latest: s.last?.state,
    kind: s.doc && p.vendor === "hybrid" ? "liveness" : "document",
    consent: p.consentText,
    version: p.consentVersion,
    retention: p.retentionDays,
  });
});
identityRoutes.post("/start", async (c) => {
  const world = await getPlatformEnvironment(),
    p = await policy(),
    user = c.get("user").sub;
  if (!(await ready()) || !(world === "sandbox" ? p.sandbox : p.enabled)) return c.json({ error: "disabled" }, 409);
  const data = z
    .object({ consent: z.literal(true), version: z.literal(p.consentVersion) })
    .safeParse(await c.req.json().catch(() => null));
  if (!data.success) return c.json({ error: "consent_required", message: "Review and accept the current consent notice." }, 400);
  await db.execute({
    sql: "UPDATE provider_checks SET state='expired',decided_at=? WHERE user_id=? AND environment=? AND state IN ('starting','pending') AND expires_at<=?",
    args: [now(), user, world, now()],
  });
  const s = await status(user, world, p);
  if (s.pending) return c.json({ error: "already_pending", message: "A check is already in progress." }, 409);
  if (s.starts >= p.sessionLimit || s.attempts >= p.retryLimit)
    return c.json({ error: "retry_limit", message: "Check limit reached. Contact support or wait for the retry window." }, 429);
  const id = newId("idv"),
    live = !!s.doc && p.vendor === "hybrid",
    vendor = world === "sandbox" ? "simulation" : live ? "aws" : "veriff";
  if (world === "live" && (!configured().veriff || (live && !configured().aws)))
    return c.json({ error: "vendor_unavailable" }, 503);
  try {
    await executeBatch([
      {
        sql: `INSERT INTO provider_checks(id,user_id,environment,vendor,kind,state,created_at,expires_at,consent_version,reference_id)
 VALUES(?,?,?,?,?,'starting',?,?,?,?)`,
        args: [
          id,
          user,
          world,
          vendor,
          live ? "liveness" : "document",
          now(),
          now() + (vendor === "aws" ? Math.min(180, p.sessionMinutes * 60) : p.sessionMinutes * 60),
          p.consentVersion,
          live ? String(s.doc!.id) : null,
        ],
      },
      {
        sql: "INSERT INTO provider_identity_events(id,user_id,environment,event,created_at) VALUES(?,?,?,'consent.start',?)",
        args: [newId("ive"), user, world, now()],
      },
    ]);
  } catch {
    return c.json({ error: "session_conflict" }, 409);
  }
  try {
    const session = vendor === "veriff" ? await documentSession(id) : vendor === "aws" ? await liveSession(id) : { id };
    const changed = await db.execute({
      sql: "UPDATE provider_checks SET state='pending',external_id=?,cost_micros=? WHERE id=? AND state='starting' AND expires_at>?",
      args: [session.id, world === "sandbox" ? 0 : Math.round((live ? p.liveCost : p.documentCost) * 1e6), id, now()],
    });
    if (!changed.rowsAffected) return c.json({ error: "expired" }, 409);
    return c.json({ id, vendor, session });
  } catch {
    await db.execute({
      sql: "UPDATE provider_checks SET state='expired',reason='vendor_unavailable',decided_at=? WHERE id=? AND state='starting'",
      args: [now(), id],
    });
    return c.json({ error: "vendor_unavailable", message: "Verification service unavailable. Please try again later." }, 503);
  }
});
identityRoutes.post("/:id/complete", async (c) => {
  const world = await getPlatformEnvironment(),
    p = await policy(),
    id = c.req.param("id")!,
    user = c.get("user").sub;
  if (!(await ready())) return c.json({ error: "disabled" }, 409);
  const check = (
    await db.execute({
      sql: "SELECT s.*,d.attempt_id source FROM provider_checks s LEFT JOIN provider_checks d ON d.id=s.reference_id AND d.user_id=s.user_id AND d.environment=s.environment AND d.state='approved' WHERE s.id=? AND s.user_id=? AND s.environment=? AND s.state='pending' AND s.expires_at>?",
      args: [id, user, world, now()],
    })
  ).rows[0];
  if (!check) return c.json({ error: "session_changed" }, 409);
  let ok = false;
  if (world === "sandbox" && p.sandbox && check.vendor === "simulation") {
    const data = z
      .object({ outcome: z.enum(["approved", "declined", "review", "mismatch", "duplicate"]) })
      .safeParse(await c.req.json().catch(() => null));
    if (!data.success) return c.json({ error: "invalid_simulation" }, 400);
    const result = data.data.outcome;
    ok = await finish(
      id,
      result === "mismatch" || result === "duplicate" ? "review" : result,
      "simulated_" + result,
      null,
      "simulated",
    );
  } else if (world === "live" && p.enabled && check.vendor === "aws" && check.source) {
    try {
      const result = await liveDecision(String(check.external_id), String(check.source), p);
      if (result === "pending") return c.json({ error: "processing", message: "Still processing. Check again shortly." }, 409);
      ok = await finish(id, result, "aws_" + result);
    } catch {
      return c.json({ error: "vendor_unavailable", message: "Check could not be completed. Retry or contact support." }, 503);
    }
  } else return c.json({ error: "forbidden" }, 403);
  if (!ok) return c.json({ error: "session_changed" }, 409);
  return c.json({ ok });
});
identityRoutes.post("/withdraw", async (c) => {
  if (!(await ready())) return c.json({ error: "unavailable" }, 503);
  const world = await getPlatformEnvironment(),
    user = c.get("user").sub;
  await executeBatch([
    {
      sql: "UPDATE provider_checks SET state='revoked',attempt_id=NULL,external_id=NULL,document_hash=NULL,reason='consent_withdrawn' WHERE user_id=? AND environment=?",
      args: [user, world],
    },
    { sql: "DELETE FROM provider_identity_flags WHERE user_id=? AND environment=?", args: [user, world] },
  ]);
  await event(user, world, "consent.withdrawn");
  return c.json({ ok: true });
});
