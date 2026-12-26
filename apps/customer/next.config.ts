import type { NextConfig } from "next";
// Plain .mjs shared by all three apps — see that file for what the policy
// does and doesn't cover.
import { buildSecurityHeaders, securityHeaderRules } from "../../packages/shared/security-headers.mjs";

const nextConfig: NextConfig = {
  // Allow the configured owner preview to load development assets without hardcoding a host.
  ...(process.env.CODEX_PREVIEW_HOST ? { allowedDevOrigins: [process.env.CODEX_PREVIEW_HOST] } : {}),
  ...(process.env.STANDALONE ? { output: "standalone" } : {}),
  transpilePackages: ["@peebee/shared"],
  images: {
    unoptimized: true,
  },
  // Peebee Jobs is now Peebee Hire; links already sent (notifications, bookmarks) keep working.
  async redirects() {
    return [
      // The standalone Clarion domain enters its own website, preserving query parameters.
      { source: "/", has: [{ type: "host", value: "clarion.peebee.online" }], destination: "/clarion-web", permanent: false },
      // The customer app moved from customer.peebee.online to app.peebee.online. Same path and query, so every old
      // link still works. Temporary (307) until the move has settled; switch to permanent after that.
      // /sw.js is left alone on purpose: browsers refuse to update a service worker whose script is behind a redirect,
      // so the old address must keep serving it. That worker redirects pages itself (see public/sw.js).
      {
        source: "/:path((?!sw\\.js$).*)",
        has: [{ type: "host", value: "customer.peebee.online" }],
        destination: "https://app.peebee.online/:path",
        permanent: false,
      },
      // Studio Causes is gone: campaigns and every other cause run through Clarion only.
      { source: "/studio/causes", destination: "/clarion", permanent: false },
      { source: "/studio/causes/:path*", destination: "/clarion", permanent: false },
      { source: "/services/jobs", destination: "/services/hire", permanent: true },
      { source: "/services/jobs/:path*", destination: "/services/hire/:path*", permanent: true },
    ];
  },
  async headers() {
    return [
      ...securityHeaderRules({
        apiUrl: process.env.NEXT_PUBLIC_API_URL,
        dev: process.env.NODE_ENV === "development",
        liveMeetings: true,
      }),
      { source: "/learn/school-schedule", headers: buildSecurityHeaders({
        apiUrl: process.env.NEXT_PUBLIC_API_URL,
        dev: process.env.NODE_ENV === "development",
        liveMeetings: true,
        schoolPrivateMedia: true,
      }) },
      { source: "/:path*", has: [{ type: "query", key: "practice", value: "ui" }], headers: [
        ...buildSecurityHeaders({ dev: process.env.NODE_ENV === "development" }).filter((header) => header.key === "Content-Security-Policy").map((header) => ({ ...header, value: header.value.replace(/connect-src [^;]+/, `connect-src 'self'${process.env.NODE_ENV === "development" ? " ws://localhost:* ws://127.0.0.1:*" : ""}`).replace(/script-src [^;]+/, `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`).replace(/img-src [^;]+/, "img-src 'self' data: blob:").replace(/media-src [^;]+/, "media-src 'self' data: blob:").replace(/frame-src [^;]+/, "frame-src 'none'") })),
        { key: "Permissions-Policy", value: "geolocation=(), microphone=(), camera=(), payment=(), usb=()" },
        { key: "Cache-Control", value: "no-store" },
      ] },
      { source: "/ticket/:path*", headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
      ] },
    ];
  },
  webpack(config) {
    // @peebee/shared uses explicit ".js" extensions on relative imports (required by
    // its NodeNext consumer, apps/api) even though the files are ".ts" — teach
    // webpack to resolve those the way Node's ESM loader does.
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias ?? {}),
      ".js": [".ts", ".tsx", ".js"],
    };
    return config;
  },
};

export default nextConfig;
