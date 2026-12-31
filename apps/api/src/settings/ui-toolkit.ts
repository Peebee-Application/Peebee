import { Hono } from "hono";
import {
  DEFAULT_UI_TOOLKIT,
  DEFAULT_UI_TOOLKIT_BUNDLE,
  isValidUiToolkitScope,
  resolveEffectiveUiToolkit,
  resolveUiToolkit,
  resolveUiToolkitBundle,
  type ProviderAppKey,
  type UiCustomFont,
  type UiCustomIcon,
  type UiToolkitBundle,
  type UiToolkitConfig,
  type UiToolkitScope,
} from "@peebee/shared";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { clientIp } from "../lib/ratelimit.js";
import { getSetting, invalidateSettingsCache, setSetting } from "../lib/settings.js";
import { getR2Bucket, r2IsReady } from "../storage/r2.js";

const CONFIG_KEY = "ui_toolkit_config";
const FONTS_KEY = "ui_custom_fonts";
const ICONS_KEY = "ui_custom_icons";
const FONT_MAX_BYTES = 3 * 1024 * 1024; // 3 MB per font file
const ICON_MAX_BYTES = 512 * 1024; // 512 KB per custom icon file

const ALLOWED_FONT_FORMATS: Record<string, { ext: UiCustomFont["format"]; contentType: string }> = {
  woff2: { ext: "woff2", contentType: "font/woff2" },
  woff: { ext: "woff", contentType: "font/woff" },
  ttf: { ext: "ttf", contentType: "font/ttf" },
  otf: { ext: "otf", contentType: "font/otf" },
};

const ALLOWED_ICON_FORMATS: Record<string, { ext: UiCustomIcon["format"]; contentType: string }> = {
  svg: { ext: "svg", contentType: "image/svg+xml" },
  png: { ext: "png", contentType: "image/png" },
  webp: { ext: "webp", contentType: "image/webp" },
};

/** Safe read of full multi-app UI toolkit bundle; auto-upgrades legacy single-config values. */
export async function getUiToolkitBundle(): Promise<UiToolkitBundle> {
  try {
    const raw = await getSetting(CONFIG_KEY);
    if (!raw) return structuredClone(DEFAULT_UI_TOOLKIT_BUNDLE);
    const parsed = JSON.parse(raw);
    return resolveUiToolkitBundle(parsed);
  } catch {
    return structuredClone(DEFAULT_UI_TOOLKIT_BUNDLE);
  }
}

/** Backwards-compatible helper returning the resolved Customer App config. */
export async function getUiToolkitConfig(scope: UiToolkitScope = "customer"): Promise<UiToolkitConfig> {
  const bundle = await getUiToolkitBundle();
  return resolveEffectiveUiToolkit(bundle, scope);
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

/** Safe read of uploaded custom icons metadata. */
export async function getUiCustomIcons(): Promise<UiCustomIcon[]> {
  try {
    const raw = await getSetting(ICONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (ic): ic is UiCustomIcon =>
        Boolean(ic) &&
        typeof ic.id === "string" &&
        typeof ic.label === "string" &&
        typeof ic.url === "string",
    );
  } catch {
    return [];
  }
}

function r2KeyForFont(font: Pick<UiCustomFont, "id" | "format">): string {
  return `ui-fonts/${font.id}.${font.format}`;
}

function r2KeyForIcon(icon: Pick<UiCustomIcon, "id" | "format">): string {
  return `ui-icons/${icon.id}.${icon.format}`;
}

export const uiToolkitRoutes = new Hono();

/** Public: apps load this on mount with ?scope=customer|provider|provider:<key>. */
uiToolkitRoutes.get("/ui-toolkit", async (c) => {
  const rawScope = c.req.query("scope");
  const scope: UiToolkitScope = isValidUiToolkitScope(rawScope) ? rawScope : "customer";
  const [bundle, customFonts, customIcons] = await Promise.all([
    getUiToolkitBundle(),
    getUiCustomFonts(),
    getUiCustomIcons(),
  ]);
  const config = resolveEffectiveUiToolkit(bundle, scope);
  c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
  return c.json({ scope, config, bundle, customFonts, customIcons });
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

/** Public: serves an admin-uploaded custom icon (.svg / .png / .webp) from R2 with immutable caching. */
uiToolkitRoutes.get("/ui-icons/:id", async (c) => {
  const id = (c.req.param("id") || "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!id) return c.json({ error: "not_found" }, 404);
  if (!r2IsReady()) return c.json({ error: "storage_unavailable" }, 503);

  const icons = await getUiCustomIcons();
  const icon = icons.find((ic) => ic.id === id);
  if (!icon) return c.json({ error: "not_found" }, 404);

  const obj = await getR2Bucket().get(r2KeyForIcon(icon));
  if (!obj) return c.json({ error: "not_found" }, 404);

  const meta = ALLOWED_ICON_FORMATS[icon.format];
  return new Response(obj.body, {
    status: 200,
    headers: {
      "Content-Type": obj.httpMetadata?.contentType ?? meta?.contentType ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "*",
      // Uploaded SVGs are rendered as <img>, never as executable top-level documents.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
});

/** Admin: save either the full multi-app bundle or a single config (legacy). */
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
    const before = await getUiToolkitBundle();
    const payload = body as { bundle?: unknown; config?: unknown };
    let next: UiToolkitBundle;
    if (payload.bundle && typeof payload.bundle === "object") {
      next = resolveUiToolkitBundle(payload.bundle);
    } else {
      const customerCfg = resolveUiToolkit(payload.config ?? body);
      next = {
        ...before,
        customer: customerCfg,
      };
    }
    next.customer.version = (before.customer.version || 1) + 1;
    next.provider.version = (before.provider.version || 1) + 1;

    await setSetting(CONFIG_KEY, JSON.stringify(next));
    invalidateSettingsCache();

    const customOverrides = Object.entries(next.providerApps)
      .filter(([, v]) => v?.customEnabled)
      .map(([k]) => k);

    await logActivity({
      actor: c.get("user"),
      action: "ui_toolkit.update",
      entityType: "settings",
      entityId: CONFIG_KEY,
      summary: `Updated UI toolkit (unified=${next.unifyProviderWithCustomer}, icons=${next.customer.icons.library}/${next.customer.icons.phosphorWeight}, custom providers=[${customOverrides.join(", ")}])`,
      before,
      after: next,
      ip: clientIp(c),
    });

    return c.json({ config: next.customer, bundle: next });
  },
);

/** Admin: reset a single scope (customer, provider, provider:<key>) or the entire bundle to Home defaults. */
uiToolkitRoutes.post(
  "/admin/ui-toolkit/reset",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { scope?: string };
    const before = await getUiToolkitBundle();
    const next: UiToolkitBundle = structuredClone(before);
    const homeDef = () => ({
      ...structuredClone(DEFAULT_UI_TOOLKIT),
      version: (before.customer.version || 1) + 1,
    });

    if (body.scope === "provider") {
      next.provider = homeDef();
    } else if (body.scope === "admin") {
      next.admin = homeDef();
    } else if (body.scope && isValidUiToolkitScope(body.scope) && body.scope.startsWith("provider:")) {
      const key = body.scope.slice("provider:".length) as ProviderAppKey;
      next.providerApps[key] = { customEnabled: false, config: homeDef() };
    } else if (body.scope === "customer") {
      next.customer = homeDef();
    } else {
      next.unifyProviderWithCustomer = true;
      next.unifyAdminWithCustomer = true;
      next.customer = homeDef();
      next.provider = homeDef();
      next.admin = homeDef();
      next.providerApps = {};
    }

    await setSetting(CONFIG_KEY, JSON.stringify(next));
    invalidateSettingsCache();

    await logActivity({
      actor: c.get("user"),
      action: "ui_toolkit.reset",
      entityType: "settings",
      entityId: CONFIG_KEY,
      summary: `Reset UI toolkit scope "${body.scope ?? "all"}" to Peebee Home defaults`,
      before,
      after: next,
      ip: clientIp(c),
    });

    return c.json({ config: next.customer, bundle: next });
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

/** Admin: upload a custom icon file (.svg, .png, .webp, max 512 KB) to R2. */
uiToolkitRoutes.post(
  "/admin/ui-icons",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    if (!r2IsReady()) {
      return c.json({ error: "storage_unavailable", message: "Icon file storage is not connected in this environment." }, 503);
    }
    const form = await c.req.formData().catch(() => null);
    if (!form) return c.json({ error: "invalid_form" }, 400);

    const file = form.get("file");
    if (!file || !(file instanceof File)) {
      return c.json({ error: "missing_file", message: "Please select an .svg, .png, or .webp icon file." }, 400);
    }
    if (file.size <= 0 || file.size > ICON_MAX_BYTES) {
      return c.json({ error: "invalid_size", message: "Icon file must be under 512 KB." }, 400);
    }

    const fileName = file.name || "icon.svg";
    const extMatch = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
    const ext = extMatch?.[1] ?? "";
    const meta = ALLOWED_ICON_FORMATS[ext];
    if (!meta) {
      return c.json({ error: "invalid_format", message: "Allowed formats: .svg, .png, .webp" }, 400);
    }

    const rawLabel = String(form.get("label") ?? "").trim();
    const fallbackLabel = fileName.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9 _-]/g, " ").trim() || "Custom Icon";
    const label = rawLabel.replace(/['"\\;{}<>]/g, "").trim().slice(0, 60) || fallbackLabel;

    const id = `icon_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
    const buf = await file.arrayBuffer();
    const origin = new URL(c.req.url).origin;

    const entry: UiCustomIcon = {
      id,
      label,
      fileName: fileName.slice(0, 120),
      format: meta.ext,
      url: `${origin}/v1/ui-icons/${id}`,
      sizeBytes: file.size,
      uploadedAt: new Date().toISOString(),
    };

    await getR2Bucket().put(r2KeyForIcon(entry), buf, {
      httpMetadata: { contentType: meta.contentType },
    });

    const icons = await getUiCustomIcons();
    const nextIcons = [entry, ...icons];
    await setSetting(ICONS_KEY, JSON.stringify(nextIcons));
    invalidateSettingsCache();

    await logActivity({
      actor: c.get("user"),
      action: "ui_icons.upload",
      entityType: "settings",
      entityId: entry.id,
      summary: `Uploaded custom icon "${entry.label}" (${entry.fileName}, ${Math.round(entry.sizeBytes / 1024)} KB)`,
      after: entry,
      ip: clientIp(c),
    });

    return c.json({ icon: entry, customIcons: nextIcons }, 201);
  },
);

/** Admin: delete an uploaded custom icon file. */
uiToolkitRoutes.delete(
  "/admin/ui-icons/:id",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    const id = (c.req.param("id") || "").replace(/[^a-zA-Z0-9_-]/g, "");
    const icons = await getUiCustomIcons();
    const target = icons.find((ic) => ic.id === id);
    if (!target) return c.json({ error: "not_found" }, 404);

    if (r2IsReady()) {
      await getR2Bucket().delete(r2KeyForIcon(target)).catch(() => undefined);
    }

    const nextIcons = icons.filter((ic) => ic.id !== id);
    await setSetting(ICONS_KEY, JSON.stringify(nextIcons));
    invalidateSettingsCache();

    await logActivity({
      actor: c.get("user"),
      action: "ui_icons.delete",
      entityType: "settings",
      entityId: target.id,
      summary: `Deleted custom icon "${target.label}" (${target.fileName})`,
      before: target,
      ip: clientIp(c),
    });

    return c.json({ ok: true, customIcons: nextIcons });
  },
);
