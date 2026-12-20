/** The browser keeps only identifiers/amounts across reloads; phone numbers and
 * private booking details never go into durable payment storage. */
export type LaundryFunding =
  | { phase: "unknown"; amount: number }
  | { phase: "pending" | "credited"; amount: number; id: string };

export type LaundryBookingMarker = { key: string; amount: number };

export function readLaundryMarker<T>(storage: Storage, key: string): T | null {
  const value = storage.getItem(key);
  return value ? JSON.parse(value) as T : null;
}

export function writeLaundryMarker<T>(storage: Storage, key: string, value: T | null): void {
  if (value == null) storage.removeItem(key);
  else storage.setItem(key, JSON.stringify(value));
}

export function updateLaundryFunding(funding: LaundryFunding, status: string): LaundryFunding | null {
  if (funding.phase !== "pending") return funding;
  if (status === "successful") return { ...funding, phase: "credited" };
  if (status === "failed") return null;
  return funding;
}

export async function startLaundryFunding(
  total: number,
  reviewedShortfall: number,
  ops: {
    read: () => LaundryFunding | null;
    save: (record: LaundryFunding | null) => void;
    balance: () => Promise<number>;
    start: (amount: number) => Promise<{ topupId: string; redirectUrl?: string }>;
    isRejected: (error: unknown) => boolean;
  },
): Promise<{ funding: LaundryFunding | null; redirectUrl?: string }> {
  const existing = ops.read();
  if (existing) return { funding: existing };
  const need = Math.max(0, total - await ops.balance());
  // Another tap/tab may have started while the balance was loading.
  const latest = ops.read();
  if (latest) return { funding: latest };
  if (need !== reviewedShortfall) throw new Error("Your Wallet balance changed. Review the new amount before confirming.");
  if (need === 0) return { funding: null };
  const unknown: LaundryFunding = { phase: "unknown", amount: need };
  // If this does not persist, do not dispatch. A transport exception isn't proof
  // that the provider never received the request.
  ops.save(unknown);
  try {
    const started = await ops.start(need);
    const pending: LaundryFunding = { phase: "pending", amount: need, id: started.topupId };
    ops.save(pending);
    return { funding: pending, redirectUrl: started.redirectUrl };
  } catch (error) {
    if (!ops.isRejected(error)) return { funding: unknown };
    ops.save(null);
    throw error;
  }
}

/** Checkout routing is intentionally separate from posting either payment. */
export function laundryPaymentRoute(booking: LaundryBookingMarker | null, funding: LaundryFunding | null, preferMobileMoney: boolean): "reconcile-booking" | "wait" | "wallet" | "fund" {
  if (booking) return "reconcile-booking";
  if (funding?.phase === "pending" || funding?.phase === "unknown") return "wait";
  return funding?.phase === "credited" || !preferMobileMoney ? "wallet" : "fund";
}
