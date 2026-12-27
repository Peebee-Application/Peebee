import { withProviderZone } from "../../packages/shared/provider-zone.mjs";
import type { NextConfig } from "next";
import { buildSecurityHeaders, securityHeaderRules } from "../../packages/shared/security-headers.mjs";

const nextConfig: NextConfig = {
  ...(process.env.STANDALONE ? { output: "standalone" } : {}),
  transpilePackages: ["@peebee/shared"],
  images: { unoptimized: true },
  async headers() {
    const options = { apiUrl: process.env.NEXT_PUBLIC_API_URL, dev: process.env.NODE_ENV === "development" };
    return [
      ...securityHeaderRules(options),
      { source: "/schools/:id/academic-timetable", headers: buildSecurityHeaders({ ...options, schoolPrivateMedia: true }) },
    ];
  },
  webpack(config) {
    config.resolve.extensionAlias = { ...(config.resolve.extensionAlias ?? {}), ".js": [".ts", ".tsx", ".js"] };
    return config;
  },
};

export default withProviderZone(nextConfig, "learn");
