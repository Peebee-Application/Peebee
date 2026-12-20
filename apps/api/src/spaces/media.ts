import { Hono } from "hono";
import { db } from "../db/client.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { getPlatformEnvironment as env } from "../lib/settings.js";
import { newId } from "../lib/ids.js";
import { active } from "./config.js";
export const mediaRoutes = new Hono();
const app = mediaRoutes;
const participant =
  "SELECT b.id FROM space_bookings b JOIN spaces s ON s.id=b.space_id WHERE b.status='confirmed' AND (? IN (b.customer,s.owner_id,CASE WHEN s.status='verified_active' AND s.expires>unixepoch() THEN s.authorized_manager_id END))";
app.get("/:id", async (c) => {
  const row = (
    await db.execute({
      sql:
        "SELECT image FROM space_media m WHERE id=? AND environment=? AND document=0 AND booking IS NULL AND EXISTS(SELECT 1 FROM spaces s WHERE s.environment=m.environment AND " +
        active +
        " AND instr(json_extract(s.public_json,'$.photos'),m.id)>0)",
      args: [c.req.param("id"), await env()],
    })
  ).rows[0];
  return row ? c.json(row.image) : c.notFound();
});
app.use("*", requireAuth);
app.post("/", async (c) => {
  const { image, booking, document } = await c.req.json();
  if (
    (document && booking) ||
    typeof image !== "string" ||
    image.length > 200000 ||
    !/^data:image\/webp;base64,UklGR[A-Za-z0-9+/]+=*$/.test(image) ||
    atob(image.split(",")[1].slice(0, 16)).slice(8) !== "WEBP"
  )
    return c.json({ error: "invalid_image" }, 400);
  const owner = c.get("user").sub,
    id = newId("identity");
  const result = await db.execute({
    sql: "INSERT INTO space_media SELECT ?,?,?,?,?,? WHERE ? IS NULL OR ? IN (" + participant + ")",
    args: [
      id,
      await env(),
      owner,
      booking ?? null,
      image,
      Number(document === true),
      booking ?? null,
      booking ?? null,
      owner,
    ],
  });
  return result.rowsAffected ? c.json({ id }) : c.notFound();
});
app.get("/:id/admin", requireRole("admin"), requirePermission("settings.manage"), async (c) =>
  c.json(
    (
      await db.execute({
        sql: "SELECT image FROM space_media WHERE id=? AND environment=? AND booking IS NULL",
        args: [c.req.param("id")!, await env()],
      })
    ).rows[0]?.image ?? null,
  ),
);
app.get("/:id/private", async (c) =>
  c.json(
    (
      await db.execute({
        sql: "SELECT image FROM space_media WHERE id=? AND environment=? AND booking IN (" + participant + ")",
        args: [c.req.param("id")!, await env(), c.get("user").sub],
      })
    ).rows[0]?.image ?? null,
  ),
);
