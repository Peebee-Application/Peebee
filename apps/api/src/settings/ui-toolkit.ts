import { Hono } from "hono";
import {
  DEFAULT_UI_TOOLKIT,
  resolveUiToolkit,
  type UiCustomFont,
  type UiToolkitConfig,
} from "@peebee/shared";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { clientIp } from "../lib/ratelimit.js";
import { getSetting, invalidateSettingsCache, setSetting } from "../lib/settings.js";
import { getR2Bucket, r2IsReady } from "../storage/r2.js";

const CONFIG_KEY = "ui_toolkit_config";
const FONTS_KEY = "ui_custom_fonts";
const FONT_MAX_BYTES = 3 * 1024 * 1024; // 3 MB per font file

const ALLOWED_FONT_FORMATS: Record<string, { ext: UiCustomFont["format"]; contentType: string }> = {
  woff2: { ext: "woff2", contentType: "font/woff2" },
  woff: { ext: "woff", contentType: "font/woff" },
  ttf: { ext: "ttf", contentType: "font/ttf" },
  otf: { ext: "otf", contentType: "font/otf" },
};

/** Safe read of UI toolkit config; never throws, always falls back to Home defaults. */
export async function getUiToolkitConfig(): Promise<UiToolkitConfig> {
  try {
    const raw = await getSetting(CONFIG_KEY);
    if (!raw) return structuredClone(DEFAULT_UI_TOOLKIT);
    const parsed = JSON.parse(raw);
    return resolveUiToolkit(parsed);
  } catch {
    return structuredClone(DEFAULT_UI_TOOLKIT);
  }
}

/** Safe read of uploaded custom fonts metadata. */
export async function getUiCustomFonts(): Promise<UiCustomFont[]> {
  try {
    const raw = await getSetting(FONTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (f): f is UiCustomFont =>
        Boolean(f) &&
        typeof f.id === "string" &&
        typeof f.family === "string" &&
        typeof f.url === "string",
    );
  } catch {
    return [];
  }
}

function r2KeyForFont(font: Pick<UiCustomFont, "id" | "format">): string {
  return `ui-fonts/${font.id}.${font.format}`;
}

export const uiToolkitRoutes = new Hono();

/** Public: apps load this before/on mount to apply Admin-controlled typography, icons & surfaces. */
uiToolkitRoutes.get("/ui-toolkit", async (c) => {
  const [config, customFonts] = await Promise.all([
    getUiToolkitConfig(),
    getUiCustomFonts(),
  ]);
  c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
  return c.json({ config, customFonts });
});

/** Public: serves an admin-uploaded native font file directly from R2 with immutable caching. */
uiToolkitRoutes.get("/ui-fonts/:id", async (c) => {
  const id = (c.req.param("id") || "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!id) return c.json({ error: "not_found" }, 404);
  if (!r2IsReady()) return c.json({ error: "storage_unavailable" }, 503);

  const fonts = await getUiCustomFonts();
  const font = fonts.find((f) => f.id === id);
  if (!font) return c.json({ error: "not_found" }, 404);

  const obj = await getR2Bucket().get(r2KeyForFont(font));
  if (!obj) return c.json({ error: "not_found" }, 404);

  const meta = ALLOWED_FONT_FORMATS[font.format];
  return new Response(obj.body, {
    status: 200,
    headers: {
      "Content-Type": obj.httpMetadata?.contentType ?? meta?.contentType ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "*",
    },
  });
});

/** Admin: save the full UI Toolkit config (validated & clamped via resolveUiToolkit). */
uiToolkitRoutes.put(
  "/admin/ui-toolkit",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ error: "invalid_body" }, 400);
    }
    const before = await getUiToolkitConfig();
    const rawConfig = (body as { config?: unknown }).config ?? body;
    const next = resolveUiToolkit({
      ...(rawConfig as Record<string, unknown>),
      version: (before.version || 1) + 1,
    });

    await setSetting(CONFIG_KEY, JSON.stringify(next));
    invalidateSettingsCache();

    await logActivity({
      actor: c.get("user"),
      action: "ui_toolkit.update",
      entityType: "settings",
      entityId: CONFIG_KEY,
      summary: `Updated UI toolkit (font: ${next.fonts.primaryFamily}, icons: ${next.icons.library}, enabled: ${next.enabled})`,
      before,
      after: next,
      ip: clientIp(c),
    });

    return c.json({ config: next });
  },
);

/** Admin: reset UI Toolkit back to Peebee Home defaults. */
uiToolkitRoutes.post(
  "/admin/ui-toolkit/reset",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    const before = await getUiToolkitConfig();
    const next: UiToolkitConfig = {
      ...structuredClone(DEFAULT_UI_TOOLKIT),
      version: (before.version || 1) + 1,
    };
    await setSetting(CONFIG_KEY, JSON.stringify(next));
    invalidateSettingsCache();

    await logActivity({
      actor: c.get("user"),
      action: "ui_toolkit.reset",
      entityType: "settings",
      entityId: CONFIG_KEY,
      summary: "Reset UI toolkit to Peebee Home defaults",
      before,
      after: next,
      ip: clientIp(c),
    });

    return c.json({ config: next });
  },
);

/** Admin: upload a custom native font file (woff2, woff, ttf, otf) to R2. */
uiToolkitRoutes.post(
  "/admin/ui-fonts",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    if (!r2IsReady()) {
      return c.json({ error: "storage_unavailable", message: "Font file storage is not connected in this environment." }, 503);
    }
    const form = await c.req.formData().catch(() => null);
    if (!form) return c.json({ error: "invalid_form" }, 400);

    const file = form.get("file");
    if (!file || !(file instanceof File)) {
      return c.json({ error: "missing_file", message: "Please select a .woff2, .woff, .ttf, or .otf font file." }, 400);
    }
    if (file.size <= 0 || file.size > FONT_MAX_BYTES) {
      return c.json({ error: "invalid_size", message: "Font file must be under 3 MB." }, 400);
    }

    const fileName = file.name || "font.woff2";
    const extMatch = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
    const ext = extMatch?.[1] ?? "";
    const meta = ALLOWED_FONT_FORMATS[ext];
    if (!meta) {
      return c.json({ error: "invalid_format", message: "Allowed formats: .woff2, .woff, .ttf, .otf" }, 400);
    }

    const rawFamily = String(form.get("family") ?? "").trim();
    const fallbackFamily = fileName.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9 _-]/g, " ").trim() || "CustomFont";
    const family = rawFamily.replace(/['"\\;{}<>]/g, "").trim().slice(0, 60) || fallbackFamily;
    const rawWeight = String(form.get("weight") ?? "100 900").trim();
    const weight = /^[0-9 ]{3,9}$/.test(rawWeight) ? rawWeight : "100 900";
    const style: "normal" | "italic" = String(form.get("style") ?? "normal") === "italic" ? "italic" : "normal";

    const id = `font_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
    const buf = await file.arrayBuffer();
    const origin = new URL(c.req.url).origin;

    const entry: UiCustomFont = {
      id,
      family,
      fileName: fileName.slice(0, 120),
      format: meta.ext,
      weight,
      style,
      url: `${origin}/v1/ui-fonts/${id}`,
      sizeBytes: file.size,
      uploadedAt: new Date().toISOString(),
    };

    await getR2Bucket().put(r2KeyForFont(entry), buf, {
      httpMetadata: { contentType: meta.contentType },
    });

    const fonts = await getUiCustomFonts();
    const nextFonts = [entry, ...fonts];
    await setSetting(FONTS_KEY, JSON.stringify(nextFonts));
    invalidateSettingsCache();

    await logActivity({
      actor: c.get("user"),
      action: "ui_fonts.upload",
      entityType: "settings",
      entityId: entry.id,
      summary: `Uploaded custom font "${entry.family}" (${entry.fileName}, ${Math.round(entry.sizeBytes / 1024)} KB)`,
      after: entry,
      ip: clientIp(c),
    });

    return c.json({ font: entry, customFonts: nextFonts }, 201);
  },
);

/** Admin: delete an uploaded custom font file. */
uiToolkitRoutes.delete(
  "/admin/ui-fonts/:id",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    const id = (c.req.param("id") || "").replace(/[^a-zA-Z0-9_-]/g, "");
    const fonts = await getUiCustomFonts();
    const target = fonts.find((f) => f.id === id);
    if (!target) return c.json({ error: "not_found" }, 404);

    if (r2IsReady()) {
      await getR2Bucket().delete(r2KeyForFont(target)).catch(() => undefined);
    }

    const nextFonts = fonts.filter((f) => f.id !== id);
    await setSetting(FONTS_KEY, JSON.stringify(nextFonts));
    invalidateSettingsCache();

    await logActivity({
      actor: c.get("user"),
      action: "ui_fonts.delete",
      entityType: "settings",
      entityId: target.id,
      summary: `Deleted custom font "${target.family}" (${target.fileName})`,
      before: target,
      ip: clientIp(c),
    });

    return c.json({ ok: true, customFonts: nextFonts });
  },
);
