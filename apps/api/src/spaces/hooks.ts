import { newId } from "../lib/ids.js";
import type { Values } from "@peebee/shared";
export function eventHook(booking: string, topic: string, data: unknown, due = Date.now()) {
  return {
    sql: "INSERT INTO space_outbox(id,booking,topic,payload,due) VALUES(?,?,?,?,?)",
    args: [newId("so"), booking, topic, JSON.stringify(data), due],
  };
}
type Rail = "Flutterwave" | "Pesapal 3.0" | "Yo! Payments";
type Intent = { reference: string; method: string; amount: number; currency: string };
type Attempt = "unavailable" | "declined" | "unknown" | "simulated";
export type Adapter = { rail: Rail; authorize: (intent: Intent) => Promise<Attempt> };
// Only a definite pre-submission failure permits another provider. A timeout
// needs reconciliation against the same reference, never a second debit.
export async function simulate(
  intent: Intent,
  adapters: Adapter[] = [
    { rail: "Flutterwave", authorize: async () => "simulated" },
    { rail: "Pesapal 3.0", authorize: async () => "simulated" },
    {
      rail: "Yo! Payments",
      authorize: async () =>
        intent.method.includes("MoMo") || intent.method === "Airtel Money" ? "simulated" : "unavailable",
    },
  ],
) {
  for (const adapter of adapters) {
    const result = await adapter.authorize(intent);
    if (result !== "unavailable") return { rail: adapter.rail, result };
  }
  return { rail: null, result: "unavailable" as const };
}
export function paymentHooks(
  id: string,
  invoice: Values,
  owner: string,
  bank: string,
  method: string,
  rail: Rail,
) {
  const sandbox = true;
  return [
    eventHook(id, "escrow.held", {
      sandbox,
      method,
      rail,
      invoice,
    }),
    eventHook(id, "efris.invoice", { sandbox, invoice }),
    eventHook(id, "eft.pending", {
      sandbox,
      owner,
      bank,
      amount: +invoice.total - +invoice.deposit - +invoice.included_platform_fee,
      currency: invoice.currency,
    }),
    ...(invoice.kit ? [eventHook(id, "marketplace.kit", { kit: invoice.kit })] : []),
  ];
}
