/**
 * Pure laundry pricing rules: no database, no settings reads, so every rule is
 * easy to test. Amounts are whole UGX. The numbers that shape behaviour (band
 * percentages, step, who pays rides, tip limits) arrive as arguments from the
 * admin-controlled settings in laundry-settings.ts.
 */

export const LAUNDRY_TREATMENTS = ["wash", "dry_clean", "iron"] as const;
export type LaundryTreatment = (typeof LAUNDRY_TREATMENTS)[number];

export const RIDE_PAYERS = ["customer", "provider", "split"] as const;
export type RidePayer = (typeof RIDE_PAYERS)[number];

export type ItemPrices = { washUgx: number | null; dryCleanUgx: number | null; ironUgx: number | null };
export type OrderLine = { itemId: string; treatment: LaundryTreatment; count: number };

/** Unit price of one treatment, or null when the item doesn't offer it (or admin hasn't priced it). */
export function unitPrice(item: ItemPrices, treatment: LaundryTreatment): number | null {
  const p = treatment === "wash" ? item.washUgx : treatment === "dry_clean" ? item.dryCleanUgx : item.ironUgx;
  return p != null && p > 0 ? p : null;
}

/** Sum of count x unit price over the lines. Returns an error for a line that can't be priced. */
export function priceLines(
  lines: OrderLine[],
  items: Map<string, ItemPrices>,
): { ok: true; totalUgx: number; priced: { itemId: string; treatment: LaundryTreatment; count: number; unitUgx: number; lineUgx: number }[] } | { ok: false; error: string; itemId: string } {
  const priced = [];
  let totalUgx = 0;
  for (const l of lines) {
    const item = items.get(l.itemId);
    if (!item) return { ok: false, error: "unknown_item", itemId: l.itemId };
    const unit = unitPrice(item, l.treatment);
    if (unit == null) return { ok: false, error: "treatment_unavailable", itemId: l.itemId };
    if (!Number.isInteger(l.count) || l.count < 1) return { ok: false, error: "invalid_count", itemId: l.itemId };
    const lineUgx = unit * l.count;
    totalUgx += lineUgx;
    priced.push({ itemId: l.itemId, treatment: l.treatment, count: l.count, unitUgx: unit, lineUgx });
  }
  return { ok: true, totalUgx, priced };
}

/** Rounds to the nearest multiple of `step`. */
export const snap = (value: number, step: number) => Math.round(value / step) * step;

export type OfferBand = { minUgx: number; averageUgx: number; maxUgx: number; stepUgx: number };

/**
 * The slider range for an estimate-priced order, like a ride offer: the average
 * is the catalogue total, with a floor and a ceiling around it. All three sit on
 * the step so the slider lands on whole increments (500 by default).
 */
export function offerBand(catalogueUgx: number, minPercent: number, maxPercent: number, stepUgx: number): OfferBand {
  const step = Math.max(1, Math.round(stepUgx));
  const averageUgx = snap(catalogueUgx, step);
  const minUgx = Math.min(averageUgx, Math.max(step, snap((catalogueUgx * minPercent) / 100, step)));
  const maxUgx = Math.max(averageUgx, snap((catalogueUgx * maxPercent) / 100, step));
  return { minUgx, averageUgx, maxUgx, stepUgx: step };
}

/** Puts a requested offer on the step and inside the band. */
export function clampOffer(offerUgx: number, band: OfferBand): number {
  const onStep = snap(offerUgx, band.stepUgx);
  return Math.max(band.minUgx, Math.min(band.maxUgx, onStep));
}

/** What the goods cost: the admin catalogue price when prices are fixed, the clamped offer when they are estimates. */
export function goodsPrice(mode: "fixed" | "estimate", catalogueUgx: number, band: OfferBand, offerUgx?: number | null): number {
  if (mode === "fixed" || offerUgx == null) return mode === "fixed" ? catalogueUgx : band.averageUgx;
  return clampOffer(offerUgx, band);
}

export type RideFees = { pickupUgx: number; deliveryUgx: number };
export type RidePayers = { pickup: RidePayer; delivery: RidePayer };

/**
 * Splits both ride legs between customer and provider. "split" gives the
 * customer `customerSplitPercent` of that leg. The two shares of each leg
 * always add up to the leg's fee exactly.
 */
export function splitRides(fees: RideFees, payers: RidePayers, customerSplitPercent: number) {
  const leg = (fee: number, payer: RidePayer) => {
    const customer = payer === "customer" ? fee : payer === "provider" ? 0 : Math.round((fee * customerSplitPercent) / 100);
    return { customer, provider: fee - customer };
  };
  const pickup = leg(fees.pickupUgx, payers.pickup);
  const delivery = leg(fees.deliveryUgx, payers.delivery);
  return { pickup, delivery, customerUgx: pickup.customer + delivery.customer, providerUgx: pickup.provider + delivery.provider };
}

export type TipKind = "none" | "free" | "conditional";
export type TipRules = { freeEnabled: boolean; conditionalEnabled: boolean; maxUgx: number; stepUgx: number };

/** A tip the customer asked for, made valid under admin's rules. A kind that is switched off becomes no tip. */
export function normaliseTip(kind: TipKind, amountUgx: number, rules: TipRules): { kind: TipKind; amountUgx: number } {
  const allowed = (kind === "free" && rules.freeEnabled) || (kind === "conditional" && rules.conditionalEnabled);
  if (!allowed) return { kind: "none", amountUgx: 0 };
  const amount = Math.min(rules.maxUgx, snap(Math.max(0, amountUgx), rules.stepUgx));
  return amount > 0 ? { kind, amountUgx: amount } : { kind: "none", amountUgx: 0 };
}

/** A conditional tip is released only for a delivery inside the on-time window with no dispute. */
export function conditionalTipReleased(input: { disputed: boolean; deliveredAt: Date; promisedBy: Date }): boolean {
  return !input.disputed && input.deliveredAt.getTime() <= input.promisedBy.getTime();
}

/** Extra weight over the package limit, charged per lb. Never negative. */
export function overageUgx(weighedLb: number, limitLb: number, perLbUgx: number): number {
  return Math.round(Math.max(0, weighedLb - limitLb) * perLbUgx);
}

export type CustomerFeeRule = { enabled: boolean; type: "flat" | "percent"; value: number; maxSharePercent: number };

/**
 * Peebee's fee added to the customer's total at checkout, automatically. Flat is UGX; percent is of
 * what the customer pays for goods and their ride share. It can never exceed `maxSharePercent` of that base.
 * It is all platform revenue: neither the provider nor the rider is paid less because of it.
 */
export function customerFee(baseUgx: number, rule: CustomerFeeRule): number {
  if (!rule.enabled || baseUgx <= 0) return 0;
  const raw = rule.type === "percent" ? (baseUgx * rule.value) / 100 : rule.value;
  return Math.max(0, Math.min(Math.round(raw), Math.floor((baseUgx * rule.maxSharePercent) / 100)));
}

/** What the customer is charged at checkout, all held together. */
export function checkoutTotal(p: { goodsUgx: number; customerRideUgx: number; tipUgx: number; feeUgx: number }): number {
  return p.goodsUgx + p.customerRideUgx + p.tipUgx + p.feeUgx;
}

export type Settlement = {
  /** To the provider: goods less Peebee's commission and the provider's ride share, plus a released tip. */
  providerUgx: number;
  /** To the rider(s): the whole ride fee, both shares. */
  riderUgx: number;
  /** Peebee's: commission on the goods plus the customer fee. */
  platformUgx: number;
  commissionUgx: number;
  /** Back to the customer: a conditional tip that wasn't earned. */
  tipRefundUgx: number;
};

/**
 * Splits everything the customer paid once the order is delivered. The parts always add up to
 * the amount held. Commission is taken from the goods only, as it lands in the provider's app,
 * never from the rider fee or a tip. If the provider's ride share exceeds what the goods can cover,
 * it is capped at the goods so the provider's payout is never negative.
 */
export function settleLaundry(p: {
  goodsUgx: number; commissionPercent: number; customerRideUgx: number; providerRideUgx: number;
  tipUgx: number; tipReleased: boolean; feeUgx: number;
  /** Commission already taken at checkout (timing "at_checkout"); it is not taken again at payout. */
  commissionTakenAtCheckout?: boolean;
}): Settlement {
  const goods = Math.max(0, p.goodsUgx);
  const commissionUgx = Math.round((goods * p.commissionPercent) / 100);
  const providerRide = Math.min(p.providerRideUgx, goods - commissionUgx);
  const tipPaid = p.tipReleased ? p.tipUgx : 0;
  return {
    providerUgx: goods - commissionUgx - providerRide + tipPaid,
    riderUgx: p.customerRideUgx + providerRide,
    // At checkout the platform already has its commission, so only the customer fee is left to book here.
    platformUgx: (p.commissionTakenAtCheckout ? 0 : commissionUgx) + p.feeUgx,
    commissionUgx,
    tipRefundUgx: p.tipUgx - tipPaid,
  };
}
export type CommissionTiming = "on_payout" | "at_checkout";

/** Peebee's commission on the goods, and how much of it is taken at the moment of checkout under the admin's timing rule. */
export function commissionPlan(goodsUgx: number, percent: number, timing: CommissionTiming) {
  const commissionUgx = Math.round((Math.max(0, goodsUgx) * percent) / 100);
  return { commissionUgx, takenAtCheckoutUgx: timing === "at_checkout" ? commissionUgx : 0, withheldAtPayoutUgx: timing === "at_checkout" ? 0 : commissionUgx };
}

export type CancelRule = "refund" | "keep";

/**
 * Money back when an order is cancelled before the provider has done any work. Under "refund" the customer gets everything back.
 * Under "keep" Peebee retains what it already took at checkout: the commission when timing is "at_checkout", and the customer fee.
 * Under "on_payout" timing no commission was taken yet, so there is nothing to keep. The parts always add up to what was held.
 */
export function cancelLaundry(p: { heldUgx: number; commissionTakenAtCheckoutUgx: number; feeUgx: number; rule: CancelRule }) {
  const platformUgx = p.rule === "keep" ? Math.min(p.heldUgx, p.commissionTakenAtCheckoutUgx + p.feeUgx) : 0;
  return { customerRefundUgx: p.heldUgx - platformUgx, platformUgx };
}

export type WeighPackage = { packageId: string; count: number; unitUgx: number; minKg: number | null; maxKg: number | null };

/**
 * The price change found when a laundry order is weighed at pickup.
 * - Each bag covers up to its top size; every started kg over the combined size costs `extraKgUgx`.
 * - A single bag that turns out to fit a cheaper bag is repriced down to that bag (the customer is refunded the difference).
 * Items priced per piece never change with weight. `diffUgx` is signed: positive is held from the customer, negative refunded.
 */
export function weighPrice(p: { weighedKg: number; packages: WeighPackage[]; options: WeighPackage[]; extraKgUgx: number }) {
  const sized = p.packages.filter((x) => x.maxKg != null && x.maxKg > 0);
  const includedKg = sized.reduce((sum, x) => sum + (x.maxKg as number) * x.count, 0);
  if (sized.length === 0) return { includedKg: 0, extraKg: 0, extraUgx: 0, diffUgx: 0, downgradeTo: null as WeighPackage | null };
  // Weights arrive with one decimal place; round away float noise before counting started kilograms.
  const over = Math.round((p.weighedKg - includedKg) * 10) / 10;
  const extraKg = over > 0 ? Math.ceil(over) : 0;
  const extraUgx = extraKg * Math.max(0, p.extraKgUgx);
  let downgradeTo: WeighPackage | null = null;
  if (extraKg === 0 && sized.length === 1 && sized[0].count === 1 && p.packages.length === 1) {
    const booked = sized[0];
    downgradeTo = p.options
      .filter((o) => o.packageId !== booked.packageId && o.maxKg != null && o.maxKg >= p.weighedKg && o.unitUgx > 0 && o.unitUgx < booked.unitUgx)
      .sort((a, b) => a.unitUgx - b.unitUgx)[0] ?? null;
  }
  const diffUgx = downgradeTo ? downgradeTo.unitUgx - sized[0].unitUgx : extraUgx;
  return { includedKg, extraKg, extraUgx, diffUgx, downgradeTo };
}
