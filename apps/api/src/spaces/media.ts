import { Hono } from "hono";
import { db } from "../db/client.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { getPlatformEnvironment as env } from "../lib/settings.js";
import { newId } from "../lib/ids.js";
import { active, getSpacesConfig } from "./config.js";
export const mediaRoutes = new Hono();
const app = mediaRoutes;
const participant =
  "SELECT b.id FROM space_bookings b JOIN spaces s ON s.id=b.space_id WHERE s.environment=? AND b.status IN ('confirmed','closed') AND (? IN (b.customer,s.owner_id,CASE WHEN s.status='verified_active' AND s.expires>unixepoch() AND s.blacklisted=0 AND b.status='confirmed' THEN s.authorized_manager_id END))";
app.get("/:id", async (c) => {
  const row = (
    await db.execute({
      sql:
        "SELECT image FROM space_media m WHERE id=? AND environment=? AND document=0 AND booking IS NULL AND EXISTS(SELECT 1 FROM spaces s WHERE s.environment=m.environment AND " +
        active +
        " AND s.owner_id=m.owner AND instr(char(10)||json_extract(s.public_json,'$.photos')||char(10), ':'||m.id||char(10))>0)",
      args: [c.req.param("id"), await env()],
    })
  ).rows[0];
  return row ? c.json(row.image) : c.notFound();
});
app.use("*", requireAuth);
// The client re-encodes photos through a canvas. Accept only bounded static
// WebP containers without metadata, animation or arbitrary extra RIFF chunks.
// This is structural validation, not a full image decoder.
function validImage(image: unknown): image is string {
  if (typeof image !== "string" || image.length > 200000 ||
      !/^data:image\/webp;base64,UklGR[A-Za-z0-9+/]+=*$/.test(image)) return false;
  try {
    const bytes = Uint8Array.from(atob(image.split(",")[1]),c=>c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    const label = (offset:number)=>String.fromCharCode(...bytes.subarray(offset,offset+4));
    if (bytes.length<20 || label(0)!=="RIFF" || label(8)!=="WEBP" || view.getUint32(4,true)+8!==bytes.length) return false;
    let frames=0;
    for(let at=12;at<bytes.length;) {
      if (at+8>bytes.length) return false;
      const type=label(at),size=view.getUint32(at+4,true),next=at+8+size+(size%2);
      if(next>bytes.length || !["VP8 ","VP8L","VP8X","ALPH"].includes(type))return false;
      if(type==="VP8X") {
        if(size!==10 || (bytes[at+8] & 0x2e)!==0)return false;
        const w=1+bytes[at+12]+256*bytes[at+13]+65536*bytes[at+14];
        const h=1+bytes[at+15]+256*bytes[at+16]+65536*bytes[at+17];
        if(w>4096 || h>4096)return false;
      }
      if(type==="VP8 " || type==="VP8L") {
        if(++frames!==1 || size<5)return false;
        let width=0,height=0;
        if(type==="VP8 ") {
          if(size<10 || bytes[at+11]!==0x9d || bytes[at+12]!==0x01 || bytes[at+13]!==0x2a)return false;
          width=view.getUint16(at+14,true)&0x3fff;height=view.getUint16(at+16,true)&0x3fff;
        } else {
          if(bytes[at+8]!==0x2f)return false;
          const packed=view.getUint32(at+9,true);
          width=(packed&0x3fff)+1;height=((packed>>>14)&0x3fff)+1;
        }
        if(width<1 || height<1 || width>4096 || height>4096)return false;
      }
      at=next;
    }
    return frames===1;
  } catch { return false; }
}
app.post("/", async (c) => {
  const body = await c.req.json().catch(()=>null);
  if (!body || typeof body!=="object") return c.json({error:"invalid_image"},400);
  const { image, booking, document } = body;
  if (booking != null && typeof booking !== "string") return c.json({error:"invalid_image"},400);
  if (!booking && !(await getSpacesConfig()).enabled) return c.json({ error: "closed" }, 503);
  if ((document && booking) || !validImage(image))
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
      await env(),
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
        args: [c.req.param("id")!, await env(), await env(), c.get("user").sub],
      })
    ).rows[0]?.image ?? null,
  ),
);
