import {checkoutRoutes} from "./checkout.js";
import { Hono } from "hono";
import { z } from "zod";
import { commonFields, formats, privateFields, companyFields, reviewFields, type Values } from "@peebee/shared";
import { db, executeBatch } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { migrationPending } from "../lib/guards.js";
import { getPlatformEnvironment as env } from "../lib/settings.js";
import { newId } from "../lib/ids.js";
import { active, getSpacesConfig } from "./config.js";
import { valid, values, safePublic, contact } from "./validation.js";
import { bookingRoutes, alertUser } from "./bookings.js";
import { mediaRoutes } from "./media.js";

export const spacesRoutes = new Hono();
const app = spacesRoutes;
app.use("*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  // Suspension stops new commercial activity, not access to existing bookings,
  // private evidence, verified refunds or incident recovery.
  const recovery = /\/spaces\/(?:bookings(?:\/[^/]+)?|checkout\/[^/]+(?:\/resolve)?|support(?:\/[^/]+)?|admin(?:\/[^/]+)?|media(?:\/[^/]+\/(?:private|admin))?)\/?$/.test(c.req.path);
  if (inPractice() || (!(await getSpacesConfig()).enabled && !recovery))
    return c.json({ error: "closed", message: "Spaces is currently unavailable." }, 503);
  return (
    (await migrationPending(
      c,
      "0202_spaces.sql",
      "spaces",
      "space_reviews",
      "space_bookings",
      "space_events",
      "space_outbox",
      "space_media",
    )) ?? next()
  );
});
app.route("/checkout",checkoutRoutes);
app.route("/bookings", bookingRoutes);
app.route("/media", mediaRoutes);
const admin = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;
async function list(mode: "mine" | "admin" | "public", arg = "") {
  const filter = mode === "mine" ? "owner_id=?" : mode === "public" ? "cluster=? AND " + active : "1";
  const rows = (
    await db.execute({
      sql:
        "SELECT id,cluster,status,revision,public_json" +
        (mode === "public" ? "" : ",private_json") +
        " FROM spaces WHERE environment=? AND " +
        filter +
        " ORDER BY rowid DESC",
      args: mode === "admin" ? [await env()] : [await env(), arg],
    })
  ).rows;
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      cluster: r.cluster,
      status: r.status,
      revision: r.revision,
      data: JSON.parse(String(r.public_json)),
      ...(r.private_json ? { privateData: JSON.parse(String(r.private_json)) } : {}),
      ...(mode === "admin"
        ? {
            history: (
              await db.execute({
                sql: "SELECT reviewer,decision,evidence,recorded_at FROM space_reviews WHERE space_id=? ORDER BY rowid DESC",
                args: [r.id],
              })
            ).rows,
          }
        : {}),
    })),
  );
}
app.get("/", async (c) => c.json(await list("public", c.req.query("cluster"))));
app.use("*", requireAuth);
app.get("/nodes", async (c) => {
  const zone = c.req.query("zone")?.trim();
  if (!zone) return c.json([]);
  const rows = (
    await db.execute({
      sql:
        "SELECT s.public_json,coalesce(sum(CAST(json_extract(b.detail,'$.quantity') AS INTEGER)),0) AS used FROM (SELECT * FROM spaces WHERE environment=? AND cluster='storage' AND " +
        active +
        " AND lower(json_extract(public_json,'$.zone'))=lower(?)) s LEFT JOIN space_bookings b ON b.space_id=s.id AND b.status='confirmed' AND b.starts<=? AND b.ends>? GROUP BY s.id",
      args: [await env(), zone, Date.now(), Date.now()],
    })
  ).rows;
  return c.json(
    rows
      .map((r) => {
        const d = JSON.parse(String(r.public_json));
        return {
          title: d.title,
          zone: d.zone,
          kind: d.environment,
          unit: d.capacity_unit,
          remaining: +d.capacity - Number(r.used),
        };
      })
      .filter((x) => x.remaining > 0),
  );
});
app.get("/mine", async (c) => c.json(await list("mine", c.get("user").sub)));
app.get("/support", ...admin, async (c) =>
  c.json(
    (
      await db.execute({
        sql: "SELECT e.id,e.kind,e.recorded_at,json_extract(e.payload,'$.message') AS message FROM space_events e JOIN space_bookings b ON b.id=e.booking JOIN spaces s ON s.id=b.space_id WHERE s.environment=? AND e.kind IN ('report','support') AND e.confirmed_at IS NULL ORDER BY e.rowid",
        args: [await env()],
      })
    ).rows,
  ),
);
app.post("/support/:id", ...admin, async (c) => {
  const input = z
    .object({ message: z.string().trim().min(1).max(1500) })
    .safeParse(await c.req.json().catch(() => null));
  if (!input.success || contact(input.data.message)) return c.json({ error: "invalid_message" }, 400);
  const row = (
    await db.execute({
      sql: "SELECT e.*,s.cluster,s.owner_id,b.customer,s.authorized_manager_id FROM space_events e JOIN space_bookings b ON b.id=e.booking JOIN spaces s ON s.id=b.space_id WHERE s.environment=? AND e.id=? AND e.kind IN ('report','support') AND e.confirmed_at IS NULL",
      args: [await env(), c.req.param("id")!],
    })
  ).rows[0];
  if (!row) return c.notFound();
  const actor = c.get("user").sub;
  if ([row.actor, row.owner_id, row.customer, row.authorized_manager_id].includes(actor))
    return c.json({ error: "independent_review_required" }, 403);
  await executeBatch([
    {
      sql: "UPDATE space_events SET confirmed_at=CURRENT_TIMESTAMP,confirmed_by=? WHERE id=? AND confirmed_at IS NULL",
      args: [actor, row.id],
    },
    {
      sql: "INSERT INTO space_events(id,booking,actor,kind,payload) SELECT ?,?,?,'support_reply',? WHERE changes()=1",
      args: [newId("se"), row.booking, actor, JSON.stringify({ ...input.data, recipient: row.actor })],
    },
  ]);
  await alertUser(String(row.actor), String(row.cluster), String(row.booking));
  return c.json({ ok: true });
});
app.get("/admin", ...admin, async (c) => c.json(await list("admin")));
const submission = z.object({
  draft: z.boolean().optional(),
  cluster: z.enum(["homes", "offices", "storage", "stay"]),
  data: values,
  privateData: values,
  id: z.string().optional(),
  revision: z.number().int().optional(),
});
app.post("/", async (c) => {
  const body = submission.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid" }, 400);
  const { cluster, data, privateData: p, id: previous, revision } = body.data;
  const owner = c.get("user").sub,
    environment = await env();
  if (
    !valid({ ...commonFields, ...formats[cluster] }, data) ||
    !safePublic(data) ||
    !valid({ ...privateFields, ...(p.owner_type === "company" ? companyFields : {}) }, p) ||
    Math.abs(+p.exact_lat) > 90 ||
    Math.abs(+p.exact_lng) > 180 ||
    p.manager_id === owner ||
    +data.move_out_cleaning > +data.deposit
  )
    return c.json(
      {
        error: "invalid",
        message: "Check the fields, photos, deposit and GPS pin. Remove contact details from public text.",
      },
      400,
    );
  const id = cluster === "stay" ? data.stay_id : (previous ?? newId("sp"));
  if (
    cluster === "stay" &&
    (!(
      await db.execute({
        sql: "SELECT 1 FROM stay_listings WHERE owner_id=? AND environment=? AND id=?",
        args: [owner, environment, id],
      })
    ).rows.length ||
      (previous && previous !== id))
  )
    return c.json({ error: "stay_missing" }, 400);
  for (const line of data.photos.split("\n")) {
    if (
      !(
        await db.execute({
          sql: "SELECT 1 FROM space_media WHERE id=? AND owner=? AND environment=? AND booking IS NULL AND document=0",
          args: [line.split(":")[1], owner, environment],
        })
      ).rows.length
    )
      return c.json({ error: "photo_missing" }, 400);
  }
  for (const key of [
    "ownership_proof",
    "identity_reference",
    ...(p.owner_type === "company" ? ["ursb_document", "representative_proof"] : []),
  ]) {
    if (
      !(
        await db.execute({
          sql: "SELECT 1 FROM space_media WHERE id=? AND owner=? AND environment=? AND booking IS NULL AND document=1",
          args: [p[key], owner, environment],
        })
      ).rows.length
    )
      return c.json({ error: "missing_document" }, 400);
  }
  const params = [
    JSON.stringify(data),
    JSON.stringify(p),
    body.data.draft ? "draft" : "pending_docs",
    id,
    environment,
    owner,
    cluster,
  ];
  const result = await db.execute(
    previous
      ? {
          sql: "UPDATE spaces SET public_json=?,private_json=?,authorized_manager_id=NULL,status=?,revision=revision+1 WHERE id=? AND environment=? AND owner_id=? AND cluster=? AND blacklisted=0 AND revision=?",
          args: [...params, revision ?? -1],
        }
      : {
          sql: "INSERT OR IGNORE INTO spaces(public_json,private_json,status,id,environment,owner_id,cluster) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM spaces WHERE owner_id=? AND environment=? AND blacklisted=1)",
          args: [...params, owner, environment],
        },
  );
  return result.rowsAffected ? c.json({ id }) : c.json({ error: "conflict" }, 409);
});
app.post("/admin/:id", ...admin, async (c) => {
  const input = z
    .object({
      decision: z.enum(["review", "approve", "flag", "reject", "blacklist"]),
      revision: z.number().int(),
      evidence: values,
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "invalid" }, 400);
  const id = c.req.param("id")!,
    reviewer = c.get("user").sub;
  const r = (
    await db.execute({
      sql: "SELECT * FROM spaces WHERE id=? AND environment=? AND revision=? AND blacklisted=0",
      args: [id, await env(), input.data.revision],
    })
  ).rows[0];
  if (!r || reviewer === r.owner_id || reviewer === JSON.parse(String(r.private_json)).manager_id)
    return c.json({ error: "conflict" }, 409);
  const p: Values = JSON.parse(String(r.private_json));
  const { evidence: e, revision } = input.data;
  let decision = input.data.decision;
  if (
    decision === "review" &&
    !["pending_docs", "suspended_flagged", "verified_active"].includes(String(r.status))
  )
    return c.json({ error: "state" }, 409);
  if (decision === "approve") {
    if (r.status !== "verification_in_progress" || !valid(reviewFields, e))
      return c.json({ error: "incomplete" }, 400);
    if (e.off_platform_collection === "yes") decision = "blacklist";
    else if (e.ownership !== "yes" || e.authorized !== "yes") decision = "reject";
    else if (
      e.available_and_price !== "yes" ||
      e.payout_match !== "yes" ||
      e.physical_site_verification_status !== "passed" ||
      e[p.owner_type === "company" ? "ursb_company_check_status" : "nira_id_check_status"] !== "passed" ||
      (p.title_reference && (e.mlhud_ugnlis_title_check !== "passed" || e.proprietor_match !== "passed")) ||
      (r.cluster === "stay" && e.utb_licence_status !== "passed") ||
      Object.values(e).includes("failed")
    )
      decision = "flag";
  }
  const status =
    decision === "approve"
      ? "verified_active"
      : decision === "review"
        ? "verification_in_progress"
        : "suspended_flagged";
  const months = (await getSpacesConfig()).reviewMonths;
  const changed = await executeBatch([
    {
      sql: "UPDATE spaces SET status=?,revision=revision+1,blacklisted=?,authorized_manager_id=?,expires=unixepoch('now',?) WHERE id=? AND revision=?",
      args: [
        status,
        Number(decision === "blacklist"),
        decision === "approve" && p.manager_id ? p.manager_id : null,
        "+" + months + " months",
        id,
        revision,
      ],
    },
    {
      sql: "INSERT INTO space_reviews(id,space_id,reviewer,decision,evidence) SELECT ?,?,?,?,? WHERE changes()=1",
      args: [newId("rev"), id, reviewer, decision, JSON.stringify(e)],
    },
  ]);
  return changed[0] ? c.json({ status }) : c.json({ error: "stale" }, 409);
});
