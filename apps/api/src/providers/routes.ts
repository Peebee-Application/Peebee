import { Hono } from "hono";
import { requireAuth } from "../auth/middleware.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { providerDirectory } from "./directory.js";
import { isModuleOn } from "@peebee/shared";
import { PROVIDER_TYPES, type ProviderType } from "@peebee/shared/provider-workspaces";
import { getModuleSettings } from "../lib/modules.js";
import { inPractice } from "../db/practice-context.js";

export const providerWorkspaceRoutes = new Hono();
providerWorkspaceRoutes.get("/providers/accounts", requireAuth, async (c) => {
  c.header("Cache-Control", "no-store");
  const modules = await getModuleSettings();
  const enabled = Object.fromEntries(PROVIDER_TYPES.map((type) => [type.key,
    isModuleOn(type.module, inPractice() ? "practice" : "live", modules.available),
  ])) as Record<ProviderType, boolean>;
  return c.json({ ...await providerDirectory(c.get("user").sub, await getPlatformEnvironment()), enabled });
});
