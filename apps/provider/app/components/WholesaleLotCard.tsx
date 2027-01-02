"use client";

import { WHOLESALE_UNIT_MAP, type WholesaleLot } from "@peebee/shared";

export function WholesaleLotCard({
  lot,
  onSelect,
  onJoinPool,
}: {
  lot: WholesaleLot;
  onSelect?: (lot: WholesaleLot) => void;
  onJoinPool?: (lot: WholesaleLot) => void;
}) {
  const unitSpec = WHOLESALE_UNIT_MAP[lot.unit];
  const isRescue = lot.freshnessTier === "harvest_rescue" || lot.freshnessTier === "clearance";

  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-neutral-900">{lot.title}</h3>
          <p className="text-xs text-neutral-500">
            {lot.district}
            {lot.supplierName ? ` · ${lot.supplierName}` : ""}
            {lot.supplierType ? ` (${lot.supplierType})` : ""}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-1">
          {lot.qualityVerified && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
              Quality Verified
            </span>
          )}
          {isRescue && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
              {lot.freshnessTier === "clearance" ? "Clearance" : "Harvest Rescue"} -{lot.rescueDiscountPct}%
            </span>
          )}
        </div>
      </div>

      <div className="flex items-baseline justify-between">
        <div>
          <span className="text-lg font-bold text-neutral-900">
            UGX {lot.effectiveUnitPriceUgx.toLocaleString()}
          </span>
          <span className="ml-1 text-xs text-neutral-500">/ {unitSpec.shortLabel}</span>
          {lot.rescueDiscountPct > 0 && (
            <span className="ml-2 text-xs text-neutral-400 line-through">
              UGX {lot.basePriceUgx.toLocaleString()}
            </span>
          )}
        </div>
        <span className="text-xs font-medium text-neutral-600">
          ~UGX {lot.impliedRateUgx.toLocaleString()}/{lot.impliedRateUnit}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-neutral-600">
        <span className="rounded-md bg-neutral-100 px-2 py-0.5 font-medium">MOQ {lot.moqQty}</span>
        <span className="rounded-md bg-neutral-100 px-2 py-0.5">{lot.availableQty} avail</span>
        {lot.tierBreaks.length > 0 && (
          <span className="rounded-md bg-blue-50 px-2 py-0.5 text-blue-700">
            Tier breaks ({lot.tierBreaks.length})
          </span>
        )}
        {lot.poolEligible && (
          <span className="rounded-md bg-purple-50 px-2 py-0.5 font-medium text-purple-700">
            Pool eligible
          </span>
        )}
        <span className="rounded-md bg-neutral-100 px-2 py-0.5">
          {lot.deliveryModes.includes("bus_relay")
            ? "Bus / Direct"
            : lot.deliveryModes.includes("matatu_relay")
              ? "Relay / Direct"
              : "Direct vehicle"}
        </span>
      </div>

      <div className="flex gap-2 pt-1">
        {onSelect && (
          <button
            type="button"
            onClick={() => onSelect(lot)}
            className="flex-1 rounded-xl bg-neutral-900 px-3 py-2 text-xs font-semibold text-white"
          >
            Order lot
          </button>
        )}
        {lot.poolEligible && onJoinPool && (
          <button
            type="button"
            onClick={() => onJoinPool(lot)}
            className="rounded-xl border border-neutral-300 px-3 py-2 text-xs font-semibold text-neutral-800"
          >
            Join pool
          </button>
        )}
      </div>
    </article>
  );
}
