import type { OrderRow } from "@peebee/shared";
import { Check, Clock3, MapPin, Package, ShoppingBag } from "lucide-react";

/** The same delivery moments for a live order and its practice counterpart. */
export function DeliveryStatusCard({ order }: { order: OrderRow }) {
  if (["Create", "Match", "Fund", "Cancelled"].includes(order.stage)) return null;
  const arrived = order.stage === "Arrived";
  const delivered = ["Handover", "Settle"].includes(order.stage);
  const travelling = order.stage === "Deliver";
  const parcel = order.type === "parcel";
  const title = delivered ? "Delivery complete" : arrived ? "Your rider is here" : travelling ? "Your order is on the way" : parcel ? "Collecting your parcel" : order.restaurant_id ? "Your food is being prepared" : "Shopping for your order";
  const message = delivered ? "Your handover is confirmed. You can now rate your rider." : arrived ? "Meet your rider, check your delivery and share your handover PIN." : travelling ? "Follow your rider on the map. Keep your PIN until you receive your delivery." : parcel ? "Your rider is collecting the parcel at the pickup point." : order.restaurant_id ? "The kitchen is getting your order ready for your rider to collect." : "Your rider is collecting the items before heading to you.";
  const Icon = delivered ? Check : arrived ? MapPin : parcel || travelling ? Package : ShoppingBag;
  return <section className="home-card space-y-4" aria-label="Delivery status">
    <div className="flex items-start gap-3">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gold/15 text-ink"><Icon className="h-6 w-6" aria-hidden /></span>
      <div className="min-w-0 flex-1" role="status"><h2 className="text-xl font-extrabold text-ink">{title}</h2><p className="mt-1 text-sm leading-5 text-ink-500">{message}</p></div>
      {travelling && order.eta_minutes != null && order.eta_minutes > 0 && <span className="flex shrink-0 items-center gap-1 text-sm font-bold"><Clock3 className="h-4 w-4" aria-hidden />{order.eta_minutes} min</span>}
    </div>
    <ol aria-label="Delivery route" className="space-y-3 border-t border-[var(--border-faint)] pt-4 text-sm">
      <li className="flex items-start gap-3"><span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-gold" aria-hidden /><div><p className="text-xs font-semibold text-ink-500">{travelling || arrived || delivered ? "Collected from" : "Pickup"}</p><p className="font-bold">{order.restaurant_name || order.store_name || order.pickup_address || order.pickup_area || "Pickup point"}</p></div></li>
      <li className="flex items-start gap-3"><MapPin className="h-4 w-4 shrink-0 text-ink" aria-hidden /><div><p className="text-xs font-semibold text-ink-500">Deliver to</p><p className="font-bold">{order.destination_address || order.destination_area}</p></div></li>
    </ol>
  </section>;
}
