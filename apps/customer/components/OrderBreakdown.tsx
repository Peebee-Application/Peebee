import type { CheckoutDelivery, CheckoutDeliveryLeg, CheckoutItem, ReceiptFeeLine } from "@peebee/shared";
import { deliverySectionTitle } from "../lib/delivery-modes";
import { formatUgx } from "../lib/order-display";

const km = (value: number | null | undefined) =>
  value != null && Number.isFinite(value) ? ` · ${Number(value.toFixed(1))} km` : "";

/** "A, B" (the stores or restaurants a rider collects from). */
export const pickupList = (names: string[]) => names.map((name) => name.replace(/\.+$/, "")).join(", ");

/**
 * The label of one relay leg, as charged: the first boda names every pickup, the matatu leg is just
 * from → to, and the last boda (when it brings the parcel to the door) reads "Boda to you".
 */
export function relayLegLabel(leg: CheckoutDeliveryLeg, index: number, count: number, pickups: string[], toDoor: boolean): string {
  if (leg.kind === "matatu") {
    return `${leg.fromName ?? "Stage"} → ${leg.toName ?? "Stage"}${km(leg.distanceKm)}`;
  }
  if (toDoor && index > 0 && index === count - 1) return `Boda to you${km(leg.distanceKm)}`;
  const from = index === 0 && pickups.length > 1 ? pickupList(pickups) : leg.fromName ?? "Pickup";
  return `Boda: ${from} → ${leg.toName ?? "Stage"}${km(leg.distanceKm)}`;
}

/** Admin-controlled fee & tax lines (Service fee, Processing fee when enabled, VAT). Inactive fees show "—". */
export function FeeBreakdownLines({ lines }: { lines: ReceiptFeeLine[] }) {
  if (!lines.length) return null;
  return (
    <div className="space-y-1.5">
      {lines.map((line) => {
        const hasAmount = line.active && line.amount != null && line.amount > 0;
        return (
          <div key={line.key} className="flex items-baseline justify-between gap-1 text-xs text-ink-500">
            <span>
              {line.label}
              {hasAmount && line.inclusive ? <span className="ml-1 text-[10px]">(incl.)</span> : null}
            </span>
            <span className="receipt-leader" aria-hidden />
            <span
              className={`shrink-0 font-mono tabular-nums ${
                hasAmount ? "font-semibold text-ink" : "text-ink-500"
              }`}
            >
              {hasAmount ? formatUgx(line.amount) : "—"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** The faint lines under "Delivery": each relay leg, or which pickups one rider collects. */
export function DeliveryLines({ delivery }: { delivery: Pick<CheckoutDelivery, "mode" | "pickups" | "legs" | "lastMile" | "station"> }) {
  const legs = delivery.mode === "relay" ? delivery.legs ?? [] : [];
  // Collected at a petrol station: the last boda isn't bought, the station is the last line.
  const collect = legs.length > 0 && delivery.lastMile === "collect";
  const lines: Array<{ key: string; label: string; fee?: number }> = legs.map((leg, i) => ({
    key: `leg-${leg.leg ?? i}`,
    label: relayLegLabel(leg, i, legs.length, delivery.pickups, !collect),
    fee: leg.fee,
  }));
  if (collect) lines.push({ key: "collect", label: `Collect at ${delivery.station ?? "the petrol station"}` });
  if (!legs.length && delivery.pickups.length > 1) {
    lines.push({ key: "rider", label: `One rider collects from ${pickupList(delivery.pickups)} and brings them to you` });
  }
  if (!lines.length) return null;
  return (
    <ul className="space-y-1 border-l-2 border-gold/25 pl-2.5 text-[11px] text-ink-500">
      {lines.map((line) => (
        <li key={line.key} className="flex items-baseline justify-between gap-2">
          <span className="min-w-0">{line.label}</span>
          {line.fee != null && <span className="shrink-0 font-mono tabular-nums">{formatUgx(line.fee)}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Items (by store when there are several), their subtotal, then the delivery. */
export function ItemsBreakdown({ items, itemsSubtotal }: { items: Array<Pick<CheckoutItem, "storeName" | "name" | "quantity" | "price"> & { key?: string; note?: string | null; detail?: string | null }>; itemsSubtotal: number }) {
  const stores = [...new Set(items.map((item) => item.storeName ?? ""))];
  const byStore = stores.length > 1;
  return (
    <div className="space-y-2">
      <p className="text-[10px] font-bold uppercase tracking-wider text-ink-500">Items</p>
      {stores.map((store) => (
        <div key={store || "items"} className="space-y-1.5">
          {byStore && store && <p className="text-xs font-semibold text-ink-500">{store}</p>}
          <ul className={`space-y-1.5 ${byStore ? "pl-3" : ""}`}>
            {items.filter((item) => (item.storeName ?? "") === store).map((item, i) => (
              <li key={item.key ?? `${store}-${i}`} className="flex items-baseline justify-between gap-1 text-xs text-ink">
                <span className="min-w-0 font-medium">
                  {item.name}
                  {item.quantity > 0 ? <span className="text-ink-500"> × {item.quantity}</span> : ""}
                  {item.detail && <span className="text-ink-500"> · {item.detail}</span>}
                  {item.note && <span className="block text-[11px] font-normal text-ink-500">{item.note}</span>}
                </span>
                {item.price != null && <span className="receipt-leader" aria-hidden />}
                {item.price != null && (
                  <span className="shrink-0 font-mono font-bold tabular-nums text-ink">{formatUgx(item.price)}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-3 pt-1 text-xs font-bold text-ink">
        <span>Items subtotal</span>
        <span className="font-mono font-extrabold tabular-nums">{formatUgx(itemsSubtotal)}</span>
      </div>
    </div>
  );
}

/**
 * What the customer pays: the items and their subtotal, a dashed receipt rule, the
 * delivery with its breakdown (and any payment fees), a dashed receipt rule, the total.
 */
export function OrderBreakdown({
  items,
  itemsSubtotal,
  delivery,
  fees = 0,
  feeLines,
  total,
  deliveryLabel,
  showDeliveryLines = true,
  paymentSubtitle,
}: {
  items: CheckoutItem[];
  itemsSubtotal: number;
  delivery: CheckoutDelivery;
  /** Payment and service fees, shown only when above zero (fallback when feeLines is not supplied). */
  fees?: number;
  /** Admin-controlled fee & tax lines (Service fee, Processing fee, VAT). Inactive lines show "—". */
  feeLines?: ReceiptFeeLine[];
  /** The amount to pay; null while it's loading. */
  total: number | null;
  /** Defaults to "Delivery", or "Delivery · Relay" / "Delivery · Direct" where the customer chose. */
  deliveryLabel?: string;
  /** The faint lines under Delivery (each leg, who collects). Off where the delivery was already chosen on its own step. */
  showDeliveryLines?: boolean;
  /** Optional subtitle under Total (e.g. "Peebee Wallet · UGX"). */
  paymentSubtitle?: string;
}) {
  const hasItems = items.length > 0 || itemsSubtotal > 0;
  return (
    <div className="space-y-3">
      {hasItems && (
        <>
          <ItemsBreakdown items={items} itemsSubtotal={itemsSubtotal} />
          <div className="receipt-rule" aria-hidden />
        </>
      )}
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-1 text-xs text-ink">
          <span className="font-bold">{deliveryLabel ?? deliverySectionTitle(delivery)}</span>
          <span className="receipt-leader" aria-hidden />
          <span className="shrink-0 font-mono font-bold tabular-nums">{formatUgx(delivery.total)}</span>
        </div>
        {showDeliveryLines && <DeliveryLines delivery={delivery} />}
      </div>
      {feeLines && feeLines.length > 0 ? (
        <FeeBreakdownLines lines={feeLines} />
      ) : (
        fees > 0 && (
          <div className="flex items-baseline justify-between gap-1 text-xs text-ink-500">
            <span>Payment and service fees</span>
            <span className="receipt-leader" aria-hidden />
            <span className="shrink-0 font-mono tabular-nums text-ink">{formatUgx(fees)}</span>
          </div>
        )
      )}
      <div className="receipt-rule" aria-hidden />
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <span className="block text-xs font-extrabold uppercase tracking-wider text-ink">Total</span>
          {paymentSubtitle && <span className="block text-[11px] text-ink-500">{paymentSubtitle}</span>}
        </div>
        <span className="font-mono text-xl font-black tabular-nums text-ink">
          {total == null ? "Loading…" : formatUgx(total)}
        </span>
      </div>
    </div>
  );
}
