// Builds the static bundle that Capacitor copies into the Android/iOS apps.
//
//   pnpm --filter customer-mobile build
//
// apps/customer (the PWA) is never modified. This copies it into .stage/,
// adapts the copy for a static export, builds it, and writes apps/customer-mobile/www/.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.resolve(here, "../customer");
const stage = path.join(here, ".stage");
const www = path.join(here, "www");

const envFile = path.join(source, ".env.production");
const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? fs.readFileSync(envFile, "utf8").match(/^NEXT_PUBLIC_API_URL=(.+)$/m)?.[1];
if (!apiUrl || (/localhost|127\.0\.0\.1/.test(apiUrl) && process.env.ALLOW_LOCAL_API !== "1")) {
  console.error("NEXT_PUBLIC_API_URL must be the live API (it is baked into the bundle).\nFor a local test build set ALLOW_LOCAL_API=1.");
  process.exit(1);
}

fs.rmSync(stage, { recursive: true, force: true });
fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(stage);

// 1. A copy of the PWA's source.
for (const entry of ["app", "components", "lib", "public", "tsconfig.json", "tailwind.config.ts", "postcss.config.mjs", ".env.production"]) {
  if (fs.existsSync(path.join(source, entry))) fs.cpSync(path.join(source, entry), path.join(stage, entry), { recursive: true });
}

// The copy sits one folder deeper than apps/customer, so its two relative paths
// into packages/shared need one more "../". Fail loudly if the originals change.
function patch(file, from, to) {
  const target = path.join(stage, file);
  const text = fs.readFileSync(target, "utf8");
  if (!text.includes(from)) throw new Error(`${file}: expected "${from}" — update scripts/build.mjs`);
  fs.writeFileSync(target, text.replaceAll(from, to));
}
patch("app/globals.css", "../../../packages/shared/", "../../../../packages/shared/");
patch("tailwind.config.ts", "../../packages/shared/", "../../../packages/shared/");

// The route params live in the query string, which a static export can only
// read behind a Suspense boundary: wrap the root layout's <body> contents.
{
  const target = path.join(stage, "app/layout.tsx");
  let text = fs.readFileSync(target, "utf8");
  // That boundary makes everything inside it render only in the phone, so the
  // layout's <Script strategy="beforeInteractive"> (the practice-mode bootstrap
  // and the theme init) is never written into the exported HTML and never runs:
  // practice mode silently does nothing. Move it out of the boundary, into a
  // plain <script> in <head>, which an export keeps.
  const early = /[ \t]*<Script id="theme-init" strategy="beforeInteractive">\s*\{([\s\S]*?)\}\s*<\/Script>[ \t]*\n?/;
  const found = early.exec(text);
  if (!found) throw new Error('app/layout.tsx: no <Script id="theme-init" strategy="beforeInteractive"> found — update scripts/build.mjs');
  text = text.replace(early, "");
  const head = `<head><script id="theme-init" dangerouslySetInnerHTML={{ __html: ${found[1].trim()} }} /></head>`;
  if (!/<body[\s>]/.test(text)) throw new Error("app/layout.tsx: no <body> found — update scripts/build.mjs");
  text = text.replace(/<body[\s>]/, (m) => `${head}${m}`);
  const body = /(<body[^>]*>)([\s\S]*?)(<\/body>)/;
  if (!body.test(text)) throw new Error('app/layout.tsx: no <body> found — update scripts/build.mjs');
  fs.writeFileSync(
    target,
    `import { NativeBoundary } from "../native/NativeBoundary";\n` + text.replace(body, "$1<NativeBoundary>$2</NativeBoundary>$3"),
  );
}

// 1b. Keep the mobile app lean by serving large demo/practice media from our
//     existing Cloudflare-backed host (clarion.peebee.online serves the exact
//     same public/ assets without colliding with Capacitor's local
//     app.peebee.online origin). Set BUNDLE_LOCAL_MEDIA=1 to keep them offline.
const bundleLocalMedia = process.env.BUNDLE_LOCAL_MEDIA === "1";
const mediaCdnOrigin = (process.env.PEEBEE_MEDIA_CDN_URL ?? "https://clarion.peebee.online").replace(/\/+$/, "");

// Directories that never collide with Next.js app routes — safe to rewrite
// even when referenced as a prefix (e.g. "/practice-people/" + slug + ".webp").
const nonRouteMediaDirs = [
  "products",
  "practice-buy",
  "demo-video",
  "vehicles/practice",
  "demo-food",
  "images/ride-types",
  "home-screensaver",
  "practice-people",
  "eat-venues",
  "spaces-demo",
  "learn-art",
];
// Directories that share a name with app routes (/clarion, /stores) — only
// rewrite when the same literal ends with a media file extension.
const routeSharedMediaDirs = ["clarion", "stores"];
const mediaExtPattern = "(?:webp|jpg|jpeg|png|avif|gif|svg|mp4|webm)";

if (!bundleLocalMedia) {
  const nonRouteRe = new RegExp(`(['"\`(])/(${nonRouteMediaDirs.join("|")})/`, "g");
  const routeSharedRe = new RegExp(
    `(['"\`(])/(${routeSharedMediaDirs.join("|")})/([^'"\`()\\s]+\\.${mediaExtPattern})(?=[?#'"\`)])`,
    "gi",
  );
  const codeExts = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".css"]);
  let rewrittenFiles = 0;

  function rewriteMediaUrls(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        rewriteMediaUrls(full);
        continue;
      }
      if (!codeExts.has(path.extname(entry.name))) continue;
      const original = fs.readFileSync(full, "utf8");
      const updated = original
        .replace(nonRouteRe, `$1${mediaCdnOrigin}/$2/`)
        .replace(routeSharedRe, `$1${mediaCdnOrigin}/$2/$3`);
      if (updated !== original) {
        fs.writeFileSync(full, updated);
        rewrittenFiles += 1;
      }
    }
  }

  for (const sub of ["app", "components", "lib"]) {
    const dir = path.join(stage, sub);
    if (fs.existsSync(dir)) rewriteMediaUrls(dir);
  }

  for (const mediaDir of [...nonRouteMediaDirs, ...routeSharedMediaDirs, "demo-video-src"]) {
    fs.rmSync(path.join(stage, "public", mediaDir), { recursive: true, force: true });
  }
  console.log(`Remote media enabled (${mediaCdnOrigin}); rewrote ${rewrittenFiles} staged files.`);
}

// 2. Server-only routes and web-crawler metadata files cannot exist in a static
//    export. Clarion’s standalone website keeps its request-time previews on
//    the web; the installed app continues to use its own Clarion and Give routes.
//    The demo clips become plain files at the same URL (step 6) when bundled.
for (const serverOnly of ["app/clarion-web", "app/demo-video", "app/robots.ts", "app/sitemap.ts"]) {
  fs.rmSync(path.join(stage, serverOnly), { recursive: true, force: true });
}

// 3. Every dynamic route is exported once with the placeholder "_" (see
//    native/routes.ts); each [param] folder gets a layout that says so.
function addPlaceholderLayouts(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    const param = /^\[([^\].]+)\]$/.exec(entry.name)?.[1];
    if (param) {
      const layout = path.join(full, "layout.tsx");
      if (fs.existsSync(layout)) throw new Error(`${layout} already exists; merge generateStaticParams into it by hand`);
      fs.writeFileSync(
        layout,
        `export function generateStaticParams() {\n  return [{ ${param}: "_" }];\n}\n\nexport default function Layout({ children }: { children: React.ReactNode }) {\n  return children;\n}\n`,
      );
    }
    addPlaceholderLayouts(full);
  }
}
addPlaceholderLayouts(path.join(stage, "app"));

// The public Give page uses server searchParams and web share metadata. Static
// export cannot read that request data; on mobile the navigation shim restores
// the real slug and optional project kind from the installed app's URL.
fs.writeFileSync(
  path.join(stage, "app/give/[slug]/page.tsx"),
  `"use client";

import { useParams, useSearchParams } from "next/navigation";
import { CausePageClient } from "./CausePageClient";

export default function NativeCausePage() {
  const { slug } = useParams<{ slug: string }>();
  const kind = useSearchParams().get("kind");
  if (!slug || slug === "_") return null;
  return <CausePageClient slug={slug} initialKind={kind ?? undefined} />;
}
`,
);

// 4. The mobile build config and shims.
fs.copyFileSync(path.join(here, "next.config.ts"), path.join(stage, "next.config.ts"));
fs.cpSync(path.join(here, "native"), path.join(stage, "native"), { recursive: true });

// 5. Build.
const status = spawnSync(process.execPath, [require.resolve("next/dist/bin/next"), "build", "--webpack"], {
  cwd: stage,
  stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_API_URL: apiUrl, NEXT_PUBLIC_PEEBEE_NATIVE_BUNDLE: "1" },
}).status;
if (status !== 0) process.exit(status ?? 1);
fs.renameSync(path.join(stage, "www"), www);

// The practice-mode bootstrap must be a real script in the exported HTML. If a
// change to the layout stops it being written there, practice silently stops
// working in the app, so fail the build instead.
{
  const html = fs.readFileSync(path.join(www, "index.html"), "utf8");
  const head = html.slice(0, html.indexOf("</head>"));
  if (!/<script id="theme-init">[\s\S]*__peebeePracticeSession/.test(head)) {
    throw new Error("www/index.html: the practice-mode bootstrap is missing from <head> — practice mode would not work in the app");
  }
}

// 6. When bundling media locally, copy demo clips into www/demo-video at the
//    same URL the web route serves. The service worker and PWA install files
//    are web-only.
if (bundleLocalMedia) {
  fs.cpSync(path.join(source, "public/demo-video-src"), path.join(www, "demo-video"), { recursive: true });
}
fs.rmSync(path.join(www, "demo-video-src"), { recursive: true, force: true });
for (const f of ["sw.js", "manifest.json", "offline.html"]) fs.rmSync(path.join(www, f), { force: true });
console.log("\nMobile bundle ready in apps/customer-mobile/www");
