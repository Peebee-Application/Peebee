import type { NextConfig } from "next";
import { securityHeaderRules } from "../../packages/shared/security-headers.mjs";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@peebee/shared"],
  images: { unoptimized: true },
  async headers() {
    return securityHeaderRules({ apiUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000", dev: process.env.NODE_ENV === "development" });
  },
  webpack(config) {
    config.resolve.extensionAlias = { ...(config.resolve.extensionAlias ?? {}), ".js": [".ts", ".tsx", ".js"] };
    return config;
  },
};

export default nextConfig;
