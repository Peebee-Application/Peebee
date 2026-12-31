import { withProviderZone } from "../../packages/shared/provider-zone.mjs";
import type { NextConfig } from "next";
import { applyUiToolkitIconAlias } from "../../packages/shared/lucide-alias.mjs";
// Plain .mjs shared by all three apps — see that file for what the policy
// does and doesn't cover.
import { securityHeaderRules } from "../../packages/shared/security-headers.mjs";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@peebee/shared"],
  images: {
    unoptimized: true,
  },
  async headers() {
    return securityHeaderRules({
      apiUrl: process.env.NEXT_PUBLIC_API_URL,
      dev: process.env.NODE_ENV === "development",
    });
  },
  webpack(config, { webpack }) {
    // @peebee/shared uses explicit ".js" extensions on relative imports (required by
    // its NodeNext consumer, apps/api) even though the files are ".ts" — teach
    // webpack to resolve those the way Node's ESM loader does.
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias ?? {}),
      ".js": [".ts", ".tsx", ".js"],
    };
    // Inside Peebee Provider the workspace keeps Provider's cream canvas; the storefront colour scenes
    // (blue page tint, glass blobs) only belong to the standalone food app.
    if (process.env.NEXT_PUBLIC_PROVIDER_SERVICE) {
      config.resolve.alias = {
        ...(config.resolve.alias ?? {}),
        "@peebee/shared/colour-scenes.css$": `${process.cwd()}/app/hosted-no-scenes.css`,
      };
    }
    return applyUiToolkitIconAlias(config, webpack);
  },
};

export default withProviderZone(nextConfig, "food");
