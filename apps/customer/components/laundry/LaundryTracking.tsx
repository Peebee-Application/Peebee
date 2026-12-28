"use client";

import type { WorkJob, WorkLaundryDetail } from "@peebee/shared";
import { Bike, Check, ChevronRight, CircleAlert, House, Info, MessageCircle, PackageCheck, ShoppingBag, Store, Truck, WashingMachine, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { parseWorkDate } from "../work/work-utils";
import { plain, ugx } from "./laundry-data";
import { laundryClosedStatus } from "./laundry-closed-status";

type Step = "booked" | "rider_pickup" | "picked_up" | "received" | "approval" | "washing" | "ready" | "rider_assigned" | "out_for_delivery" | "delivered";
/** What the customer follows. Like food, they never meet the laundry: riders carry their own bags both ways. */
const STEPS: { id: Step; label: string; icon: LucideIcon }[] = [
  { id: "booked", label: "Booked", icon: Check },
  { id: "rider_pickup", label: "Rider picking up", icon: Bike },
  { id: "picked_up", label: "Picked up", icon: ShoppingBag },
  { id: "received", label: "At the laundry", icon: Store },
  { id: "approval", label: "Needs your approval", icon: CircleAlert },
  { id: "washing", label: "Washing", icon: WashingMachine },
  { id: "ready", label: "Ready", icon: PackageCheck },
  { id: "rider_assigned", label: "Rider assigned", icon: Bike },
  { id: "out_for_delivery", label: "Out for delivery", icon: Truck },
  { id: "delivered", label: "Delivered", icon: House },
];
const AT_LAUNDRY = ["Handover", "Settle"];

const time = (v: string | null | undefined) => {
  const d = parseWorkDate(v ?? null);
  return d ? d.toLocaleTimeString("en-UG", { hour: "2-digit", minute: "2-digit", hour12: false }) : "";
};

/** Where the order is on the customer's steps, and whether that step is still going on. */
function position(steps: Step[], laundry: WorkLaundryDetail, awaiting: boolean): { index: number; ongoing: boolean } {
  const at = (id: Step) => steps.indexOf(id);
  const pickup = laundry.legs?.pickup ?? null;
  const delivery = laundry.legs?.delivery ?? null;
  switch (laundry.stage) {
    case "booked":
      return pickup && AT_LAUNDRY.includes(pickup.stage) ? { index: at("picked_up"), ongoing: true } : { index: at("rider_pickup"), ongoing: true };
    case "received": return awaiting ? { index: at("approval"), ongoing: true } : { index: at("received"), ongoing: false };
    case "washing": return { index: at("washing"), ongoing: true };
    case "ready": return { index: at("ready"), ongoing: false };
    case "delivery_requested": return { index: at("rider_assigned"), ongoing: !delivery?.riderName };
    case "out_for_delivery": return { index: at("out_for_delivery"), ongoing: true };
    case "delivered": return { index: at("delivered"), ongoing: false };
    default: return { index: 0, ongoing: false };
  }
}

/**
 * Laundry tracking on the job page: progress, the rider for the leg under way, a bag policy check when the laundry
 * raised one, and the steps. While a policy check waits, the nav becomes the Approve slider.
 */
export function LaundryTracking({ job, laundry, busy, onApprove, onReturn }: {
  job: WorkJob; laundry: WorkLaundryDetail; busy: string | null; onApprove: () => Promise<void>; onReturn: () => Promise<void>;
}) {
  const closed = laundryClosedStatus(job.status);
  const live = !closed;
  const policy = laundry.policy;
  const awaiting = live && policy?.status === "awaiting_approval" && job.status === "in_progress";
  // A counter price (order sent without approved bags) is a new total; a bag policy check is an extra charge.
  const counter = policy?.kind === "counter";
  const newTotal = laundry.goodsUgx + (policy?.extraUgx ?? 0);
  useRegisterNavPrimaryAction(awaiting ? {
    tone: "gold", confirmation: true, label: "Approve", detail: ugx(counter ? newTotal : policy.extraUgx), busy: busy === "policy-approve", onClick: onApprove,
  } : null);

  // "Needs your approval" shows only when the laundry raised a bag policy check.
  const steps = STEPS.filter((s) => s.id !== "approval" || (policy && policy.status !== "none")).map((s) => s.id);
  const { index: stageIndex, ongoing: currentOngoing } = position(steps, laundry, awaiting);
  const bags = laundry.lines.filter((l) => l.kind === "package");
  const pieces = laundry.lines.filter((l) => l.kind === "item").reduce((s, l) => s + l.count, 0);
  const summary = [...bags.map((b) => (b.count > 1 ? `${b.count} × ${b.name}` : b.name)), ...(pieces ? [`${pieces} item${pieces === 1 ? "" : "s"}`] : [])].join(" + ");
  const out = laundry.stage === "out_for_delivery";
  const HeadIcon = out ? Truck : WashingMachine;
  const pickupLeg = laundry.legs?.pickup ?? null;
  const deliveryLeg = laundry.legs?.delivery ?? null;
  // The rider for the leg under way, if any.
  const activeLeg = laundry.stage === "booked" ? { leg: pickupLeg, label: "Pickup rider", note: "To the laundry" }
    : ["delivery_requested", "out_for_delivery"].includes(laundry.stage) ? { leg: deliveryLeg, label: "Delivery rider", note: "To you" } : null;
  const decided = policy?.status === "approved" ? "Approved" : policy?.status === "return_as_is" ? (policy.kind === "counter" ? "Returned unwashed" : "Returned as they are") : null;

  if (closed) return (
    <>
      <section className="lp-card lp-sum" aria-label="Laundry order status" role="status">
        <h2 className="text-lg font-bold">{closed.title}</h2>
        <p className="text-sm text-ink-500">{closed.detail}</p>
        {job.cancelReason ? <p className="text-sm">Reason: {job.cancelReason}</p> : null}
        <Link href="/wallet" className="font-bold underline">Review Wallet</Link>
        <Link href="/help" className="font-bold underline">Contact Peebee support</Link>
      </section>
    </>
  );

  return (
    <>
      <section className="lp-card lp-hl flex flex-col gap-4 p-5" aria-label="Laundry progress">
        <div className="flex items-center gap-3">
          <span className="ph-icon-chip"><HeadIcon size={24} strokeWidth={2} aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[22px] font-bold leading-tight">{out ? "Out for delivery" : laundry.stage === "delivered" ? "Delivered" : "Your laundry"}</h2>
            {summary ? <p className="mt-0.5 text-[15px] text-white/80">{summary}</p> : null}
          </div>
        </div>
        <div className="lp-progress" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length - 1} aria-valuenow={stageIndex} aria-label="Progress">
          <span style={{ width: `${Math.max(6, (stageIndex / (steps.length - 1)) * 100)}%` }} />
        </div>
      </section>

      {policy && policy.status !== "none" ? (
        <section className="lp-card lp-sum" aria-labelledby="lp-policy">
          <div className="ph-section-heading !mb-0"><h2 id="lp-policy">{counter ? "New price" : "Bag policy check"}</h2><span className="lp-tag">{awaiting ? "Waiting for you" : decided}</span></div>
          {counter ? (
            <>
              <p className="text-[15px] text-ink-500">The laundry set a new price.</p>
              {awaiting ? <div className="lp-line"><span>Booked price</span><span>{plain(laundry.goodsUgx)}</span></div> : null}
              <div className="lp-line is-total"><span>{awaiting ? "New price" : "Price"}</span><span>{ugx(awaiting ? newTotal : laundry.goodsUgx)}</span></div>
            </>
          ) : (
            <>
              <p className="text-[15px] text-ink-500">Charged per item.</p>
              {policy.items.map((i) => (
                <div key={i.itemId} className="lp-line"><span>{i.name}{i.count > 1 ? ` × ${i.count}` : ""}</span><span>{plain(i.unitUgx * i.count)}</span></div>
              ))}
              <div className="lp-line is-total"><span>Extra</span><span>{ugx(policy.extraUgx)}</span></div>
            </>
          )}
          {policy.note ? <p className="text-[15px] text-ink-500">“{policy.note}”</p> : null}
          {policy.photoId ? <p className="lp-foot !text-[14px]"><Info size={16} aria-hidden />Photo is in Photos below.</p> : null}
          {awaiting ? (
            <>
              <p className="lp-foot !text-[15px]"><Info size={18} aria-hidden />
                {policy.extraUgx >= 0
                  ? `Slide to approve. ${ugx(policy.extraUgx)} more is held until your laundry is back.`
                  : `Slide to approve. ${ugx(-policy.extraUgx)} goes back to your wallet.`}
              </p>
              <button type="button" className="self-start text-[16px] font-bold underline underline-offset-4" disabled={!!busy} onClick={() => void onReturn()}>
                {busy === "policy-return" ? "Please wait…" : counter ? "Return my laundry unwashed" : "Return these items as they are"}
              </button>
            </>
          ) : null}
        </section>
      ) : null}

      {activeLeg && live ? (
        <section className="lp-rows" aria-label={activeLeg.label}>
          <Link href={activeLeg.leg ? `/orders/${encodeURIComponent(activeLeg.leg.orderId)}` : "#"} className="lp-row" aria-disabled={!activeLeg.leg}>
            <span className="ph-icon-chip"><Bike size={22} aria-hidden /></span>
            <span className="lp-row-text"><strong>{activeLeg.leg?.riderName ? `${activeLeg.leg.riderName} · ${activeLeg.label}` : `Finding a ${activeLeg.label.toLowerCase()}`}</strong><small>{activeLeg.note}</small></span>
            {activeLeg.leg ? <ChevronRight size={20} aria-hidden /> : null}
          </Link>
        </section>
      ) : null}

      <section className="lp-card lp-timeline" aria-label="Laundry stages">
        {steps.map((s, i) => {
          const step = STEPS.find((x) => x.id === s)!;
          const done = i < stageIndex || (i === stageIndex && !currentOngoing);
          const current = !done && i === stageIndex;
          const Icon = step.icon;
          let note = "";
          if (s === "booked") note = time(job.createdAt);
          if (s === "received" || s === "washing") note = time(laundry.stageTimes[s]);
          if (s === "ready") note = "Packed back in your bag";
          if (s === "delivered") note = time(laundry.stageTimes.delivered) || "Returned in your bag";
          if (s === "rider_pickup" && current) note = pickupLeg?.riderName ? `${pickupLeg.riderName} is on the way` : "Finding a rider";
          if (s === "picked_up" && current) note = "On the way to the laundry";
          if (s === "approval") note = awaiting ? (counter ? `New price ${ugx(newTotal)}` : `${ugx(policy.extraUgx)} for items outside the bag policy`) : decided ?? "";
          if (s === "rider_assigned") note = deliveryLeg?.riderName ? `${deliveryLeg.riderName} is collecting your bags` : "Finding a rider";
          if (s === "out_for_delivery" && current) note = "On the way to you";
          return (
            <div key={s} className={`lp-stage ${done ? "is-done" : ""} ${current ? "is-current" : ""}`}>
              <span className="lp-stage-dot">{done ? <Check size={20} strokeWidth={2.4} aria-hidden /> : <Icon size={20} strokeWidth={2.4} aria-hidden />}</span>
              <span className="lp-stage-text"><b>{step.label}</b>{i <= stageIndex && note ? <span>{note}</span> : null}</span>
            </div>
          );
        })}
      </section>

      <section className="lp-rows" aria-label="Help">
        <Link href="/help" className="lp-row">
          <span className="ph-icon-chip"><MessageCircle size={22} aria-hidden /></span>
          <span className="lp-row-text"><strong>Need help?</strong><small>Chat with Peebee support</small></span>
          <ChevronRight size={20} aria-hidden />
        </Link>
      </section>
    </>
  );
}
