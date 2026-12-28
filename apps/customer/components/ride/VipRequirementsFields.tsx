"use client";

import { VIP_EXTRA_LABELS, type VipBookingQuote, type VipRequirements } from "@peebee/shared";
import { formatUgx } from "../../lib/order-display";

export const DEFAULT_VIP_REQUIREMENTS: VipRequirements = { passengers: 1, luggage: 0, wheelchairAccessible: false, extras: [] };
const field = "w-full rounded-xl border border-[var(--border-faint)] px-3 py-2";

export function VipRequirementsFields({ value, onChange }: { value: VipRequirements; onChange: (value: VipRequirements) => void }) {
  return <fieldset className="space-y-3">
    <legend className="font-bold text-ink">Passenger and equipment requirements</legend>
    <div className="grid grid-cols-2 gap-3">
      <label>Passengers<input className={field} type="number" min={1} max={60} value={value.passengers} onChange={(e) => onChange({ ...value, passengers: e.target.valueAsNumber })} /></label>
      <label>Luggage pieces<input className={field} type="number" min={0} max={60} value={value.luggage} onChange={(e) => onChange({ ...value, luggage: e.target.valueAsNumber })} /></label>
    </div>
    <label className="flex items-center gap-2"><input type="checkbox" checked={value.wheelchairAccessible} onChange={(e) => onChange({ ...value, wheelchairAccessible: e.target.checked })} /> Wheelchair-accessible vehicle required</label>
    <div className="grid grid-cols-2 gap-3">
      {(Object.keys(VIP_EXTRA_LABELS) as Array<keyof typeof VIP_EXTRA_LABELS>).map((kind) => <label key={kind}>
        {VIP_EXTRA_LABELS[kind]}
        <input className={field} type="number" min={0} max={60} value={value.extras.find((extra) => extra.kind === kind)?.quantity ?? 0}
          onChange={(e) => {
            const quantity = e.target.valueAsNumber || 0;
            onChange({ ...value, extras: [...value.extras.filter((extra) => extra.kind !== kind), ...(quantity ? [{ kind, quantity }] : [])] });
          }} />
      </label>)}
    </div>
    <label className="block">Equipment instructions
      <input className={field} placeholder="For example, the child seat size needed" maxLength={300} value={value.instructions ?? ""} onChange={(e) => onChange({ ...value, instructions: e.target.value })} />
    </label>
    <p className="text-sm text-ink-500">Your quote shows priced equipment an eligible vehicle can supply. The chauffeur confirms the reservation after you request it.</p>
  </fieldset>;
}

export function VipQuoteBreakdown({ quote }: { quote: VipBookingQuote }) {
  return <dl className="space-y-1 text-sm" aria-label="Reviewed VIP fare">
    <div className="flex justify-between gap-3"><dt>Transfer · {quote.distanceKm} km straight-line</dt><dd>{formatUgx(quote.tripAmount)}</dd></div>
    {quote.hireHours > 0 && <div className="flex justify-between gap-3"><dt>Retained chauffeur · {quote.hireHours} h</dt><dd>{formatUgx(quote.hireAmount)}</dd></div>}
    {quote.extras.map((extra) => <div key={extra.kind} className="flex justify-between gap-3"><dt>{VIP_EXTRA_LABELS[extra.kind]} × {extra.quantity}</dt><dd>{formatUgx(extra.unitPrice * extra.quantity)}</dd></div>)}
    <div className="flex justify-between gap-3"><dt>Verified vehicle capacity</dt><dd>{quote.passengerCapacity} passengers</dd></div>
    <div className="flex justify-between gap-3 font-bold"><dt>Service fare</dt><dd>{formatUgx(quote.fare)}</dd></div>
  </dl>;
}
