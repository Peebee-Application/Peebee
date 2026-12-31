import { withProviderZone } from "../../packages/shared/provider-zone.mjs";
import type { NextConfig } from "next";
import { applyUiToolkitIconAlias } from "../../packages/shared/lucide-alias.mjs";
import { securityHeaderRules } from "../../packages/shared/security-headers.mjs";

const nextConfig: NextConfig = {
  ...(process.env.STANDALONE ? { output: "standalone" } : {}),
  transpilePackages: ["@peebee/shared"],
  images: { unoptimized: true },
  async headers() {
    return securityHeaderRules({ apiUrl: process.env.NEXT_PUBLIC_API_URL, dev: process.env.NODE_ENV === "development" });
  },
  webpack(config, { webpack }) {
    config.resolve.extensionAlias = { ...(config.resolve.extensionAlias ?? {}), ".js": [".ts", ".tsx", ".js"] };
    return applyUiToolkitIconAlias(config, webpack);
  },
};

export default withProviderZone(nextConfig, "pharmacy");
