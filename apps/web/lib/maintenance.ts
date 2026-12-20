/**
 * Website maintenance gate, run by the Worker entry (../worker.ts) before Next.js sees a request.
 *
 * The switch lives in Admin → Settings → Website maintenance (API setting `website_maintenance`). This file reads the
 * public status from the API, keeps it for a few seconds in memory and at the edge (Cache API) so a busy site makes
 * roughly one status request per colo every half minute, and fails open: if the status cannot be read, the normal
 * site is served.
 *
 * Only the marketing website goes into maintenance: peebee.online and www.peebee.online. Everything else this Worker
 * serves keeps working: the merchant sign-up site (stores.peebee.online and /portal), merchant storefronts (/site,
 * store subdomains, custom domains, ?storefront=), digital purchase links (/d), service booking pages (/services),
 * static files and Next.js assets, and preview versions on workers.dev. The API, customer, provider and admin apps run
 * on their own Workers and hosts and are never affected.
 *
 * Kept free of Next.js and Worker-only imports so it can be unit tested in Node.
 */

export type MaintenanceStatus = { enabled: boolean; message: string; eta: string | null; bypassHash: string };
export type MaintenanceEnv = { NEXT_PUBLIC_API_URL?: string; MAINTENANCE_API_URL?: string };
export type WaitUntilCtx = { waitUntil(promise: Promise<unknown>): void };

export const DEFAULT_API_URL = "https://api.peebee.online";
export const MAINTENANCE_HOSTS = ["peebee.online", "www.peebee.online"];
export const PREVIEW_PARAM = "maintenance_preview";
export const PREVIEW_COOKIE = "pb_maintenance_preview";
/** How long the owner's preview cookie lasts. */
const PREVIEW_COOKIE_SECONDS = 12 * 60 * 60;
const MEMO_MS = 15_000;
const EDGE_TTL_SECONDS = 30;
const STATUS_TIMEOUT_MS = 2_000;

/** Paths that are not the marketing website, or are files the maintenance page itself needs. */
const ALWAYS_PUBLIC_LEGAL_PATHS = new Set(["/delete-account", "/privacy", "/terms"]);
const EXEMPT_PREFIXES = ["/_next", "/portal", "/site", "/d", "/services", "/brand", "/icons", "/images", "/photos", "/fonts", "/app-shots", "/.well-known", "/cdn-cgi"];

export function isExempt(url: URL): boolean {
  if (!MAINTENANCE_HOSTS.includes(url.hostname.toLowerCase())) return true;
  const path = url.pathname;
  // App-store and in-app help links must keep serving these static public notices.
  if (ALWAYS_PUBLIC_LEGAL_PATHS.has(path.replace(/\/$/, ""))) return true;
  if (EXEMPT_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) return true;
  // Static files at the root: sw.js, manifest.webmanifest, favicon.svg, logo.svg, offline.html, robots.txt ...
  const last = path.slice(path.lastIndexOf("/") + 1);
  if (/\.[a-z0-9]{1,12}$/i.test(last)) return true;
  // A merchant storefront previewed on the main host.
  if (url.searchParams.has("storefront")) return true;
  return false;
}

export function apiBase(env: MaintenanceEnv | undefined): string {
  return (env?.MAINTENANCE_API_URL || env?.NEXT_PUBLIC_API_URL || DEFAULT_API_URL).replace(/\/+$/, "");
}

export function parseStatus(value: unknown): MaintenanceStatus | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.enabled !== "boolean") return null;
  return {
    enabled: v.enabled,
    message: typeof v.message === "string" ? v.message.slice(0, 300) : "",
    eta: typeof v.eta === "string" && !Number.isNaN(Date.parse(v.eta)) ? v.eta : null,
    bypassHash: typeof v.bypassHash === "string" ? v.bypassHash : "",
  };
}

type CacheLike = { match(key: Request | string): Promise<Response | undefined>; put(key: Request | string, res: Response): Promise<void> };
export type StatusDeps = { fetch: typeof fetch; cache: CacheLike | null; now: () => number };

function defaultDeps(): StatusDeps {
  const c = (globalThis as unknown as { caches?: { default?: CacheLike } }).caches;
  return { fetch: (input, init) => fetch(input, init), cache: c?.default ?? null, now: () => Date.now() };
}

let memo: { at: number; value: MaintenanceStatus | null } | null = null;
/** Test seam. */
export function resetMaintenanceMemo(): void {
  memo = null;
}

/** The current status, or null when it cannot be read (the caller then serves the normal site). */
export async function loadStatus(base: string, ctx?: WaitUntilCtx, deps: StatusDeps = defaultDeps()): Promise<MaintenanceStatus | null> {
  const now = deps.now();
  if (memo && now - memo.at < MEMO_MS) return memo.value;
  const url = `${base}/v1/public/website-maintenance`;
  let value: MaintenanceStatus | null = null;
  try {
    const cached = deps.cache ? await deps.cache.match(url) : undefined;
    if (cached) {
      value = parseStatus(await cached.json());
    } else {
      const res = await deps.fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) });
      if (res.ok) {
        const body = await res.json();
        value = parseStatus(body);
        if (value && deps.cache) {
          const put = deps.cache.put(url, new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${EDGE_TTL_SECONDS}` } })).catch(() => undefined);
          if (ctx) ctx.waitUntil(put);
        }
      }
    }
  } catch {
    value = null;
  }
  memo = { at: now, value };
  return value;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

async function keyMatches(key: string | null, hash: string): Promise<boolean> {
  if (!key || !hash || key.length > 200) return false;
  return (await sha256Hex(key)) === hash;
}

/** Seconds until the stated return time (within 1 minute and 1 day), or an hour when none is set. */
export function retryAfterSeconds(eta: string | null, now = Date.now()): number {
  const at = eta ? Date.parse(eta) : NaN;
  if (!Number.isFinite(at) || at <= now) return 3600;
  return Math.min(86_400, Math.max(60, Math.ceil((at - now) / 1000)));
}

export function formatEta(eta: string | null): string | null {
  if (!eta || Number.isNaN(Date.parse(eta))) return null;
  try {
    const text = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kampala", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(eta));
    return `${text} EAT`;
  } catch {
    return null;
  }
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const NOTICES: Record<string, { tone: "ok" | "error"; text: string }> = {
  ok: { tone: "ok", text: "Thanks. We'll email you once when the site is back." },
  invalid: { tone: "error", text: "Please enter a valid email address (and phone number, if you add one)." },
  limited: { tone: "error", text: "Too many sign-ups from this connection. Please try again in a few minutes." },
  closed: { tone: "ok", text: "The website is open again. Refresh the page." },
  unavailable: { tone: "error", text: "Sign-ups are not available right now. Please try again later." },
};

export function renderMaintenancePage(input: { status: MaintenanceStatus; api: string; nonce: string; notify?: string | null }): string {
  const { status, api, nonce } = input;
  const eta = formatEta(status.eta);
  const message = status.message.trim() || "We're making some improvements to the Peebee website. The Peebee app, deliveries and rides keep running as normal.";
  const notice = input.notify ? NOTICES[input.notify] : undefined;
  const action = `${api}/v1/public/website-maintenance/subscribe`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#F7F3EE">
<title>Peebee is down for maintenance</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style nonce="${nonce}">
  :root {
    /* Peebee brand tokens (BRAND.md, apps/web/app/globals.css). */
    --color-gold: 201 162 39;
    --color-gold-400: 224 185 61;
    --color-ink: 10 10 10;
    --color-ink-500: 102 102 102;
    --color-cream: 247 243 238;
    --color-green: 27 122 78;
    --surface-card: 255 255 255;
    --surface-input: 247 247 247;
    --radius-card: 24px;
    --border-faint: rgba(10, 10, 10, 0.08);
    --shadow-card: 0 4px 16px rgba(10, 10, 10, 0.06), 0 1px 2px rgba(10, 10, 10, 0.04);
    --pad-card: 30px;
    color-scheme: light dark;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --color-ink: 245 245 245;
      --color-ink-500: 153 153 153;
      --color-cream: 14 14 14;
      --surface-card: 20 20 20;
      --surface-input: 26 26 26;
      --border-faint: rgba(255, 255, 255, 0.1);
      --shadow-card: 0 4px 16px rgba(0, 0, 0, 0.4);
    }
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px 16px;
    background: rgb(var(--color-cream)); color: rgb(var(--color-ink));
    font-family: Inter, Roboto, system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; line-height: 1.55; }
  main { width: 100%; max-width: 980px; }
  .card { background: rgb(var(--surface-card)); border: 1px solid var(--border-faint); border-radius: var(--radius-card);
    box-shadow: var(--shadow-card); padding: var(--pad-card);
    display: grid; grid-template-columns: 1.05fr 1fr; column-gap: 40px; row-gap: 24px; align-items: center; }
  .top { text-align: center; margin: 0 0 22px; }
  .top picture { display: block; }
  .top .logo { margin: 0 auto 12px; }
  .top h1 { margin: 12px 0 0; }
  .logo { display: block; width: 60px; height: 60px; margin: 0; flex: none; }
  .pill { display: inline-block; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: .04em;
    text-transform: uppercase; background: rgb(var(--color-gold) / .14); color: rgb(var(--color-ink)); border: 1px solid rgb(var(--color-gold) / .4); }
  h1 { margin: 14px 0 8px; font-size: 34px; line-height: 1.2; font-weight: 750; letter-spacing: -.01em; }
  p { margin: 0 0 14px; font-size: 16px; }
  .muted { color: rgb(var(--color-ink-500)); }
  .eta { font-weight: 600; }
  form { padding-left: 40px; border-left: 1px solid var(--border-faint); }
  h2 { margin: 0 0 6px; font-size: 18px; font-weight: 700; }
  label { display: block; margin: 12px 0 6px; font-size: 14px; font-weight: 600; }
  label span { font-weight: 400; color: rgb(var(--color-ink-500)); }
  input { width: 100%; font: inherit; font-size: 16px; padding: 12px 14px; border-radius: 14px; border: 1px solid transparent;
    background: rgb(var(--surface-input)); color: rgb(var(--color-ink)); outline: none; }
  input:focus { border-color: rgb(var(--color-gold)); }
  button { margin-top: 16px; width: 100%; font: inherit; font-size: 16px; font-weight: 700; padding: 13px 18px; border: 0; border-radius: 999px;
    background: rgb(var(--color-gold)); color: #0A0A0A; cursor: pointer; }
  button:hover { background: rgb(var(--color-gold-400)); }
  button[disabled] { opacity: .6; cursor: progress; }
  .hp { position: absolute; left: -10000px; width: 1px; height: 1px; overflow: hidden; }
  .notice { margin: 14px 0 0; padding: 12px 14px; border-radius: 14px; font-size: 15px; background: rgb(var(--surface-input)); }
  .notice[data-tone="ok"] { color: rgb(var(--color-green)); }
  .notice[data-tone="error"] { color: #B42318; }
  .notice:empty { display: none; }
  .intro p:last-child { margin-bottom: 0; }
  @media (max-width: 760px) {
    .card { grid-template-columns: 1fr; row-gap: 18px; }
    .top { margin-bottom: 18px; }
    form { padding-left: 0; border-left: 0; margin-top: 20px; padding-top: 20px; border-top: 1px solid var(--border-faint); }
    h1 { font-size: 28px; }
  }
  @media (max-height: 640px) and (min-width: 761px) {
    body { padding: 12px 16px; }
    .card { --pad-card: 22px; }
    .logo { width: 44px; height: 44px; }
    .top { margin-bottom: 12px; }
    .top h1 { font-size: 28px; }
    label { margin-top: 8px; }
  }
  footer { margin-top: 18px; text-align: center; font-size: 13px; }
  footer strong { color: rgb(var(--color-gold)); }
</style>
</head>
<body>
<main>
    <header class="top">
    <picture>
      <source srcset="/brand/peebee-logo-dark.svg" media="(prefers-color-scheme: dark)">
      <img class="logo" src="/brand/peebee-logo-light.svg" alt="Peebee" width="60" height="60">
    </picture>
    <span class="pill">Down for maintenance</span>
    <h1>We'll be back shortly</h1>
    </header>
  <div class="card">
    <section class="intro">
    <p>${escapeHtml(message)}</p>
    ${eta ? `<p class="eta">Expected back by ${escapeHtml(eta)}.</p>` : ""}
    </section>
    <form id="notify" method="post" action="${escapeHtml(action)}" novalidate>
      <h2>Notify me when it's back</h2>
      <p class="muted">Leave your email and we'll send you one message when the site is open again.</p>
      <label for="email">Email</label>
      <input id="email" name="email" type="email" inputmode="email" autocomplete="email" maxlength="254" required placeholder="you@example.com">
      <label for="phone">Phone <span>(optional)</span></label>
      <input id="phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="32" placeholder="+256 7XX XXX XXX">
      <div class="hp" aria-hidden="true"><label for="website">Leave this empty</label><input id="website" name="website" type="text" tabindex="-1" autocomplete="off"></div>
      <button type="submit">Notify me</button>
      <p class="notice" id="notice" role="status" aria-live="polite"${notice ? ` data-tone="${notice.tone}"` : ""}>${notice ? escapeHtml(notice.text) : ""}</p>
    </form>
  </div>
  <footer class="muted"><strong>Peebee</strong> · Shopping, delivery and transport for Uganda</footer>
</main>
<script nonce="${nonce}">
(function () {
  var form = document.getElementById("notify");
  var notice = document.getElementById("notice");
  if (!form || !window.fetch) return;
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var button = form.querySelector("button");
    var data = { email: form.email.value, phone: form.phone.value, website: form.website.value };
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(data.email.trim())) {
      notice.dataset.tone = "error";
      notice.textContent = "Please enter a valid email address.";
      form.email.focus();
      return;
    }
    button.disabled = true;
    fetch(form.action, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (body) { return { ok: res.ok, body: body }; }); })
      .then(function (r) {
        notice.dataset.tone = r.ok ? "ok" : "error";
        notice.textContent = (r.body && r.body.message) || (r.ok ? "Thanks. We'll email you when we're back." : "Something went wrong. Please try again.");
        if (r.ok) form.reset();
      })
      .catch(function () { notice.dataset.tone = "error"; notice.textContent = "Couldn't reach Peebee. Check your connection and try again."; })
      .then(function () { button.disabled = false; });
  });
})();
</script>
</body>
</html>`;
}

function nonceValue(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

export function maintenanceHeaders(input: { status: MaintenanceStatus; api: string; nonce: string; now?: number }): Headers {
  const headers = new Headers();
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("Retry-After", String(retryAfterSeconds(input.status.eta, input.now)));
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "DENY");
  let apiOrigin = DEFAULT_API_URL;
  try { apiOrigin = new URL(input.api).origin; } catch { /* keep default */ }
  headers.set(
    "Content-Security-Policy",
    `default-src 'none'; img-src 'self' data:; style-src 'nonce-${input.nonce}'; script-src 'nonce-${input.nonce}'; connect-src ${apiOrigin}; form-action ${apiOrigin}; base-uri 'none'; frame-ancestors 'none'`,
  );
  return headers;
}

/**
 * The maintenance response for this request, or null to serve the site as normal. Never throws.
 * Also handles the owner's preview link: ?maintenance_preview=<key> sets a cookie and the real site is shown.
 */
export async function maintenanceResponse(request: Request, env?: MaintenanceEnv, ctx?: WaitUntilCtx, deps?: StatusDeps): Promise<Response | null> {
  try {
    const url = new URL(request.url);
    if (isExempt(url)) return null;
    const api = apiBase(env);
    const status = await loadStatus(api, ctx, deps);
    if (!status?.enabled) return null;

    const offered = url.searchParams.get(PREVIEW_PARAM);
    if (offered !== null) {
      url.searchParams.delete(PREVIEW_PARAM);
      const headers = new Headers({ Location: url.toString(), "Cache-Control": "no-store" });
      if (await keyMatches(offered, status.bypassHash)) {
        headers.append("Set-Cookie", `${PREVIEW_COOKIE}=${encodeURIComponent(offered)}; Max-Age=${PREVIEW_COOKIE_SECONDS}; Path=/; Secure; HttpOnly; SameSite=Lax`);
        return new Response(null, { status: 302, headers });
      }
    }
    if (await keyMatches(readCookie(request.headers.get("cookie"), PREVIEW_COOKIE), status.bypassHash)) return null;

    const nonce = nonceValue();
    const headers = maintenanceHeaders({ status, api, nonce });
    const body = request.method === "HEAD" ? null : renderMaintenancePage({ status, api, nonce, notify: url.searchParams.get("notify") });
    return new Response(body, { status: 503, headers });
  } catch {
    return null;
  }
}
