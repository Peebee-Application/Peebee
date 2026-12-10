import { LEARN_ART_THEMES, learnArtTheme } from "@peebee/shared/learn-artwork";
import { LEARN_ART_BASE64 } from "./art-assets.js";
import { Hono } from "hono";
import { db } from "../db/client.js";
import { clientIp, consume, tooManyRequests } from "../lib/ratelimit.js";
import { hasColumn } from "../lib/schema.js";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";
import { studioReady } from "./studio.js";

/**
 * Pictures for schools, courses and lessons. Public, because they sit in <img> tags that can't send a sign-in token.
 *
 * An educator can upload a cover for a school or a course. Everything else, and anything without a cover, gets a
 * generated illustration selected from its stream and subject, so every card has a thumbnail from the first day with nothing to
 * set up. Nothing unpublished is revealed: a draft course or a suspended school gets a plain stream picture.
 */
export const artRoutes = new Hono();

type Row = Record<string, unknown>;

artRoutes.use("*", async (c, next) => {
  const quota = await consume(`learn-art:${clientIp(c)}`, 600, 60);
  if (!quota.allowed) return tooManyRequests(c, quota, "Too many requests. Try again in a moment.");
  await next();
});

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** Breaks a title into at most `lines` lines of about `width` characters, ending with an ellipsis if it doesn't fit. */
export function wrapTitle(title: string, width = 20, lines = 3): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length <= width || !line) line = next.length > width + 6 ? `${next.slice(0, width + 5)}…` : next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  if (out.length > lines) {
    const kept = out.slice(0, lines);
    kept[lines - 1] = `${kept[lines - 1]!.replace(/…$/, "")}…`;
    return kept;
  }
  return out;
}

export function drawArt(input: { stream: string; title: string; label: string; glyph?: string; seed: string; subject?: string }): string {
  const theme = learnArtTheme(input.subject ?? input.title, input.stream);
  const picture = LEARN_ART_BASE64[theme];
  const lines = wrapTitle(input.title)
    .map((t, i) => `<tspan x="36" dy="${i === 0 ? 0 : 40}">${esc(t)}</tspan>`)
    .join("");
  const top = 360 - 36 - Math.max(0, wrapTitle(input.title).length - 1) * 40;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360" role="img" aria-label="${esc(input.title)}">
<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".8"/></linearGradient></defs>
<image href="data:image/webp;base64,${picture}" width="640" height="360" preserveAspectRatio="xMidYMid slice"/>
<rect y="140" width="640" height="220" fill="url(#f)"/>

<text x="36" y="46" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="15" font-weight="700" letter-spacing="3" fill="#fff">${esc(input.label.toUpperCase())}</text>
<text x="36" y="${top}" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="34" font-weight="700" fill="#fff">${lines}</text>
</svg>`;
}

const svg = (body: string) =>
  new Response(body, { status: 200, headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'" } });

async function cover(key: string): Promise<Response | null> {
  const object = await getR2Bucket().get(key);
  if (!object) return null;
  return new Response(object.body, { status: 200, headers: { ...uploadResponseHeaders(object.httpMetadata?.contentType, "image/jpeg"), "Cache-Control": "public, max-age=300" } });
}

const plain = (stream: string) => svg(drawArt({ stream, title: "Peebee Learn", label: "Learn", seed: stream }));

artRoutes.get("/:kind/:id", async (c) => {
  const kind = c.req.param("kind");
  const id = c.req.param("id");
  // Bundled decorative themes need no database, session token, upload or migration.
  if (kind === "theme") {
    if (!LEARN_ART_THEMES.includes(id as typeof LEARN_ART_THEMES[number])) return c.notFound();
    const data = LEARN_ART_BASE64[id as keyof typeof LEARN_ART_BASE64];
    return new Response(Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0)), {
      headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" },
    });
  }
  if (!(await studioReady())) return plain("academy");

  if (kind === "stream") return plain(id);

  if (kind === "course" || kind === "lesson") {
    const hasCover = kind === "course" && (await hasColumn("edu_courses", "cover_key"));
    const row = (
      await db.execute({
        sql:
          kind === "course"
            ? `SELECT c.id, c.title, c.stream, ${hasCover ? "c.cover_key" : "NULL"} AS cover_key, s.name AS school_name
               FROM edu_courses c JOIN edu_schools s ON s.id = c.school_id AND s.status = 'active'
               WHERE c.id = ? AND c.status = 'published'`
            : `SELECT l.id, l.title, l.content_type, c.stream, c.title AS course_title, NULL AS cover_key, s.name AS school_name
               FROM edu_lessons l JOIN edu_courses c ON c.id = l.course_id AND c.status = 'published'
               JOIN edu_schools s ON s.id = c.school_id AND s.status = 'active'
               WHERE l.id = ?`,
        args: [id],
      })
    ).rows[0] as Row | undefined;
    if (!row) return plain("academy");
    if (row.cover_key) {
      const custom = await cover(String(row.cover_key));
      if (custom) return custom;
    }
    const stream = String(row.stream);
    return svg(
      drawArt({
        stream,
        title: String(row.title),
        subject: String(row.course_title ?? row.title),
        label: kind === "course" ? String(row.school_name) : "Lesson",
        seed: String(row.id),
      }),
    );
  }

  if (kind === "school") {
    const hasCover = await hasColumn("edu_schools", "cover_key");
    const row = (await db.execute({ sql: `SELECT id, name, streams, tagline, ${hasCover ? "cover_key" : "NULL"} AS cover_key FROM edu_schools WHERE id = ? AND status = 'active'`, args: [id] })).rows[0] as Row | undefined;
    if (!row) return plain("academy");
    if (row.cover_key) {
      const custom = await cover(String(row.cover_key));
      if (custom) return custom;
    }
    const stream = String(row.streams ?? "").split(",")[0] || "academy";
    return svg(drawArt({ stream, title: String(row.name), label: String(row.tagline || "School"), seed: String(row.id) }));
  }

  return plain("academy");
});
