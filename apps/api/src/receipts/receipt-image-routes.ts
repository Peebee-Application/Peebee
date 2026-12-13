import { Hono } from "hono";
import { db } from "../db/client.js";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";
import { verifyImageSignature } from "./visuals.js";

/**
 * Public, signed image links for receipt emails. Email clients load images without a session, so a receipt carries a
 * link signed for one image; nothing else is reachable here. Only images customers can already see in the app
 * (active restaurants, courses) are served.
 */
export const receiptImageRoutes = new Hono();

const LOOKUP: Record<string, string> = {
  menu_item: "SELECT i.photo_key AS k FROM menu_items i JOIN restaurants r ON r.id = i.restaurant_id WHERE i.id = ? AND r.status = 'active'",
  restaurant_cover: "SELECT COALESCE(cover_key, logo_key) AS k FROM restaurants WHERE id = ? AND status = 'active'",
  edu_course: "SELECT cover_key AS k FROM edu_courses WHERE id = ?",
};

receiptImageRoutes.get("/receipt-images/:kind/:id/:sig", async (c) => {
  const { kind, id, sig } = c.req.param();
  if (!(await verifyImageSignature(kind, id, sig))) return c.json({ error: "not_found" }, 404);
  try {
    const row = (await db.execute({ sql: LOOKUP[kind], args: [id] })).rows[0] as { k?: string | null } | undefined;
    if (!row?.k) return c.json({ error: "not_found" }, 404);
    const object = await getR2Bucket().get(String(row.k));
    if (!object) return c.json({ error: "not_found" }, 404);
    return new Response(object.body, { headers: { ...uploadResponseHeaders(/^image\/(png|jpe?g|webp|gif|avif)$/i.test(object.httpMetadata?.contentType ?? "") ? object.httpMetadata?.contentType : "image/jpeg", "image/jpeg"), "Cache-Control": "public, max-age=86400" } });
  } catch {
    return c.json({ error: "not_found" }, 404);
  }
});
