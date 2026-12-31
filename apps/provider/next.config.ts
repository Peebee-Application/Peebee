import type { NextConfig } from "next";
import { applyUiToolkitIconAlias } from "../../packages/shared/lucide-alias.mjs";
import { securityHeaderRules } from "../../packages/shared/security-headers.mjs";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@peebee/shared"],
  images: { unoptimized: true },
  async headers() {
    const rules = securityHeaderRules({ apiUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000", dev: process.env.NODE_ENV === "development" });
    // Scope the detector model, WASM and streaming access to the identity document.
    const regions = ["us-east-1","us-west-2","eu-west-1","ap-northeast-1","ap-south-1","sa-east-1","ap-southeast-5","ap-southeast-7"];
    const streams = regions.map(region => "wss://streaming-rekognition."+region+".amazonaws.com").join(" ");
    const headers = rules[0].headers.map(header => header.key === "Content-Security-Policy" ? {
      ...header, value: header.value.replace("script-src ", "script-src 'wasm-unsafe-eval' ")
        .replace("connect-src ", "connect-src https://cdn.liveness.rekognition.amazonaws.com "+streams+" ")
    } : header);
    return [...rules, {source:"/identity",headers}];
  },
  webpack(config, { webpack }) {
    config.resolve.extensionAlias = { ...(config.resolve.extensionAlias ?? {}), ".js": [".ts", ".tsx", ".js"] };
    return applyUiToolkitIconAlias(config, webpack);
  },
};

export default nextConfig;
