import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { clientIp } from "../lib/ratelimit.js";
import {
  deleteSavedBillAccount,
  executeBillPayment,
  getBillsCatalog,
  getBillsSettings,
  getUserBillPayment,
  listAdminBillTransactions,
  listSavedBillAccounts,
  listUserBillHistory,
  updateBillsSettings,
  validateBillCustomer,
} from "./service.js";

export const billRoutes = new Hono();

const validateSchema = z.object({
  billerCode: z.string().trim().min(1).max(60),
  customerRef: z.string().trim().min(3).max(80),
  mode: z.enum(["a", "b"]).optional(),
});

const paySchema = z.object({
  billerCode: z.string().trim().min(1).max(60),
  customerRef: z.string().trim().min(3).max(80),
  customerName: z.string().trim().max(120).optional(),
  mode: z.enum(["a", "b"]).optional(),
  amount: z.number().int().positive(),
  paymentMethod: z.enum(["wallet", "momo", "card"]).default("wallet"),
  idempotencyKey: z.string().trim().min(4).max(120),
  saveAccount: z.boolean().optional(),
  nickname: z.string().trim().max(60).optional(),
});

const adminSettingsSchema = z.object({
  enabled: z.boolean().optional(),
  demoMode: z.boolean().optional(),
  convenienceFeeFlat: z.number().int().min(0).max(100_000).optional(),
  minAmount: z.number().int().min(100).max(1_000_000).optional(),
  maxAmount: z.number().int().min(1_000).max(100_000_000).optional(),
  dailyUserLimit: z.number().int().min(1_000).max(500_000_000).optional(),
  enabledCategories: z
    .array(z.enum(["utilities", "airtime", "pay_tv", "internet", "solar", "school", "gov"]))
    .min(1)
    .max(7)
    .optional(),
});

billRoutes.get("/bills/catalog", requireAuth, async (c) => {
  return c.json(await getBillsCatalog());
});

billRoutes.post("/bills/validate", requireAuth, async (c) => {
  const parsed = validateSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const result = await validateBillCustomer(parsed.data);
  return c.json(result, result.valid ? 200 : 422);
});

billRoutes.post("/bills/pay", requireAuth, async (c) => {
  const user = c.get("user");
  const parsed = paySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const result = await executeBillPayment({ userId: user.sub, ...parsed.data });
  if ("error" in result) {
    return c.json({ error: result.error, message: result.message }, result.status);
  }
  return c.json({ payment: result.payment, idempotent: result.idempotent }, result.idempotent ? 200 : 201);
});

billRoutes.get("/bills/history", requireAuth, async (c) => {
  const user = c.get("user");
  const status = c.req.query("status");
  return c.json(await listUserBillHistory(user.sub, status));
});

billRoutes.get("/bills/saved", requireAuth, async (c) => {
  const user = c.get("user");
  return c.json(await listSavedBillAccounts(user.sub));
});

billRoutes.delete("/bills/saved/:id", requireAuth, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id") ?? "";
  const ok = await deleteSavedBillAccount(user.sub, id);
  if (!ok) return c.json({ error: "not_found" }, 404);
  return c.json({ ok: true });
});

billRoutes.get("/bills/:id", requireAuth, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id") ?? "";
  const payment = await getUserBillPayment(user.sub, id);
  if (!payment) return c.json({ error: "not_found" }, 404);
  return c.json({ payment });
});

billRoutes.get(
  "/admin/bills/settings",
  requireAuth,
  requireRole("admin"),
  requirePermission("payments.manage"),
  async (c) => {
    return c.json({ settings: await getBillsSettings() });
  },
);

billRoutes.put(
  "/admin/bills/settings",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  requirePermission("payments.manage"),
  async (c) => {
    const user = c.get("user");
    const parsed = adminSettingsSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    const settings = await updateBillsSettings(parsed.data);
    await logActivity({
      actor: user,
      action: "bills.settings.update",
      entityType: "settings",
      entityId: "bills",
      summary: `Updated bill payment settings: ${Object.keys(parsed.data).join(", ")}`,
      ip: clientIp(c),
    });
    return c.json({ settings });
  },
);

billRoutes.get(
  "/admin/bills/transactions",
  requireAuth,
  requireRole("admin"),
  requirePermission("payments.manage"),
  async (c) => {
    const status = c.req.query("status");
    return c.json(await listAdminBillTransactions(status));
  },
);
