"use client";

import { LAUNDRY_STAGES, type LaundryStage, type WorkJob, type WorkLaundryDetail } from "@peebee/shared";
import { Bike, Check, House, Info, PackageCheck, Scale, Truck, WashingMachine, type LucideIcon } from "lucide-react";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { parseWorkDate } from "../work/work-utils";
import { plain, ugx } from "./laundry-data";

const STAGE_META: Record<LaundryStage, { label: string; icon: LucideIcon }> = {
  booked: { label: "Booked", icon: Check },
  picked_up: { label: "Picked up by boda", icon: Bike },
  weighed: { label: "Weighed", icon: Scale },
  washing: { label: "Washing", icon: WashingMachine },
  ready: { label: "Ready", icon: PackageCheck },
  out_for_delivery: { label: "Out for delivery", icon: Truck },
  delivered: { label: "Delivered", icon: House },
};

const time = (v: string | null | undefined) => {
  const d = parseWorkDate(v ?? null);
  return d ? d.toLocaleTimeString("en-UG", { hour: "2-digit", minute: "2-digit", hour12: false }) : "";
};

/** What the customer pays once the weighed price is settled: what is held now, plus a change still waiting for approval. */
export function laundryFinalUgx(job: WorkJob, l: WorkLaundryDetail) {
  return job.heldUgx + (l.weightStatus === "awaiting_approval" ? l.weightDiffUgx : 0);
}

/**
 * Laundry tracking on the job page: progress, the final price once weighed, and the stage timeline.
 * When a weighed price waits for approval, the nav becomes the Approve slider.
 */
export function LaundryTracking({ job, laundry, approving, onApprove }: { job: WorkJob; laundry: WorkLaundryDetail; approving: boolean; onApprove: () => Promise<void> }) {
  const stageIndex = Math.max(0, LAUNDRY_STAGES.indexOf(laundry.stage));
  const live = !["cancelled", "refunded", "expired"].includes(job.status);
  const awaiting = live && laundry.weightStatus === "awaiting_approval" && job.status === "in_progress";
  const finalUgx = laundryFinalUgx(job, laundry);
  useRegisterNavPrimaryAction(awaiting ? {
    tone: "gold", confirmation: true, label: `Approve ${ugx(finalUgx)}`, busy: approving, onClick: onApprove,
  } : null);

  const bags = laundry.lines.filter((l) => l.kind === "package");
  const pieces = laundry.lines.filter((l) => l.kind === "item").reduce((s, l) => s + l.count, 0);
  const summary = [...bags.map((b) => (b.count > 1 ? `${b.count} × ${b.name}` : b.name)), ...(pieces ? [`${pieces} item${pieces === 1 ? "" : "s"}`] : [])].join(" + ");
  const out = laundry.stage === "out_for_delivery";
  const HeadIcon = out ? Truck : WashingMachine;
  const itemsUgx = laundry.lines.filter((l) => l.kind === "item").reduce((s, l) => s + l.lineTotalUgx, 0);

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
        <div className="lp-progress" role="progressbar" aria-valuemin={0} aria-valuemax={LAUNDRY_STAGES.length - 1} aria-valuenow={stageIndex} aria-label="Progress">
          <span style={{ width: `${Math.max(6, (stageIndex / (LAUNDRY_STAGES.length - 1)) * 100)}%` }} />
        </div>
      </section>

      {laundry.weighedKg != null ? (
        <section className="lp-card lp-sum" aria-labelledby="lp-final">
          <div className="ph-section-heading !mb-0"><h2 id="lp-final">Final price</h2><span className="lp-tag">{awaiting ? "Waiting for you" : "Weighed"}</span></div>
          <div className="lp-line"><span>Weight</span><span>{plain(laundry.weighedKg)} kg</span></div>
          {bags.map((b) => (
            <div key={b.id} className="lp-line"><span>{b.name}{b.minKg != null && b.maxKg != null ? ` (${plain(b.minKg)} – ${plain(b.maxKg)} kg)` : ""}{b.count > 1 ? ` × ${b.count}` : ""}</span><span>{plain(b.lineTotalUgx)}</span></div>
          ))}
          {itemsUgx > 0 ? <div className="lp-line"><span>Items</span><span>{plain(itemsUgx)}</span></div> : null}
          {laundry.extraKgUgx > 0 ? (
            <div className="lp-line"><span>Extra kg{laundry.weighedKg != null && laundry.includedKg != null ? ` (${plain(Math.ceil(laundry.weighedKg - laundry.includedKg))} kg)` : ""}</span><span>{plain(laundry.extraKgUgx)}</span></div>
          ) : null}
          {laundry.weightDiffUgx < 0 ? <div className="lp-line"><span>Smaller bag, back to you</span><span>−{plain(-laundry.weightDiffUgx)}</span></div> : null}
          {laundry.customerRideUgx > 0 ? <div className="lp-line"><span>Boda pickup &amp; return</span><span>{plain(laundry.customerRideUgx)}</span></div> : null}
          <div className="lp-line is-total"><span>Final</span><span>{ugx(finalUgx)}</span></div>
          <p className="lp-foot !text-[15px]"><Info size={18} aria-hidden />{awaiting
            ? laundry.weightDiffUgx > 0 ? `Slide to approve. ${ugx(laundry.weightDiffUgx)} more is held from your wallet.` : `Slide to approve. ${ugx(-laundry.weightDiffUgx)} comes back to your wallet.`
            : "Ask in chat if this doesn’t look right."}</p>
        </section>
      ) : null}

      <section className="lp-card lp-timeline" aria-label="Laundry stages">
        {LAUNDRY_STAGES.map((s, i) => {
          // Washing and delivery take a while, and a weighed price can wait on the customer: those show as current. The rest are moments, done once reached.
          const ongoing = s === "washing" || s === "out_for_delivery" || (s === "weighed" && awaiting);
          const done = i < stageIndex || (i === stageIndex && !ongoing);
          const current = !done && i === stageIndex;
          const Icon = STAGE_META[s].icon;
          let note = s === "booked" ? time(job.createdAt) : time(laundry.stageTimes[s]);
          if (s === "weighed" && laundry.weighedKg != null) note = `${plain(laundry.weighedKg)} kg · ${current ? "final price" : ugx(finalUgx)}`;
          if (s === "out_for_delivery" && current) note = "On the way to you";
          return (
            <div key={s} className={`lp-stage ${done ? "is-done" : ""} ${current ? "is-current" : ""}`}>
              <span className="lp-stage-dot">{done ? <Check size={20} strokeWidth={2.4} aria-hidden /> : <Icon size={20} strokeWidth={2.4} aria-hidden />}</span>
              <span className="lp-stage-text"><b>{STAGE_META[s].label}</b>{i <= stageIndex && note ? <span>{note}</span> : null}</span>
            </div>
          );
        })}
      </section>
    </>
  );
}
