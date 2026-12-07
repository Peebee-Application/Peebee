"use client";

import { DEFAULT_WORK_BOOST_CONFIG, type WorkBoostConfig, type WorkBoostTier } from "@peebee/shared";
import { Flame, Rocket, ShieldCheck, Sparkles } from "lucide-react";
import { formatUgx } from "../work/work-utils";

export function WorkBoostCard({
  config,
  boostTier,
  onBoostTier,
  urgentBonusUgx,
  onUrgentBonus,
  calloutGuarantee,
  calloutAmountUgx,
  onCalloutGuarantee,
  compact,
}: {
  config?: WorkBoostConfig | null;
  boostTier: WorkBoostTier;
  onBoostTier: (tier: WorkBoostTier) => void;
  urgentBonusUgx: number;
  onUrgentBonus: (ugx: number) => void;
  calloutGuarantee?: boolean;
  calloutAmountUgx?: number;
  onCalloutGuarantee?: (on: boolean) => void;
  compact?: boolean;
}) {
  const cfg = config ?? DEFAULT_WORK_BOOST_CONFIG;
  if (!cfg.enabled && (!cfg.calloutGuaranteeEnabled || !onCalloutGuarantee)) return null;

  const tiers: { id: WorkBoostTier; title: string; fee: number; detail: string }[] = [
    { id: "none", title: "Standard", fee: 0, detail: "Normal nearby feed" },
    { id: "priority", title: "Priority Spotlight", fee: cfg.priorityFeeUgx, detail: "Pinned at top with Priority badge" },
    {
      id: "wide_invite",
      title: `Wide-Net + Invite Top ${cfg.autoInviteCount}`,
      fee: cfg.wideInviteFeeUgx,
      detail: `${cfg.wideRadiusMultiplier}× radius + direct push to top-rated pros`,
    },
  ];

  return (
    <section className="space-y-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4" aria-label="Boost and aided discovery">
      <div className="flex items-center gap-2">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gold/15 text-gold">
          <Rocket className="h-4 w-4" aria-hidden />
        </span>
        <div>
          <p className="text-sm font-bold">{compact ? "Get quotes faster" : "Aided discovery & faster quotes"}</p>
          <p className="text-xs text-ink-500">Optional — reach top pros further out or reward rapid arrival</p>
        </div>
      </div>

      {cfg.enabled ? (
        <>
          <div className="space-y-2" role="radiogroup" aria-label="Visibility boost">
            {tiers.map((t) => {
              const active = boostTier === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onBoostTier(t.id)}
                  className={`flex w-full items-center justify-between gap-3 rounded-2xl border p-3 text-left transition-colors ${
                    active ? "border-gold bg-gold/10" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-sm font-bold text-ink">
                      {t.id === "wide_invite" ? <Sparkles className="h-3.5 w-3.5 text-gold" aria-hidden /> : null}
                      {t.title}
                    </span>
                    <span className="block text-xs text-ink-500">{t.detail}</span>
                  </span>
                  <span className="shrink-0 text-xs font-bold text-gold">
                    {t.fee === 0 ? "Free" : `+${formatUgx(t.fee)}`}
                  </span>
                </button>
              );
            })}
          </div>

          {cfg.urgentBonusOptionsUgx.length > 0 ? (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1 text-xs font-bold text-ink">
                <Flame className="h-3.5 w-3.5 text-gold" aria-hidden />
                Urgent Express Bonus <span className="font-normal text-ink-500">(held in escrow for the pro)</span>
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={urgentBonusUgx === 0}
                  onClick={() => onUrgentBonus(0)}
                  className={`min-h-10 rounded-full px-3.5 text-xs font-semibold ${
                    urgentBonusUgx === 0 ? "bg-gold text-ink-gold" : "border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
                  }`}
                >
                  None
                </button>
                {cfg.urgentBonusOptionsUgx.map((amt) => {
                  const on = urgentBonusUgx === amt;
                  return (
                    <button
                      key={amt}
                      type="button"
                      aria-pressed={on}
                      onClick={() => onUrgentBonus(on ? 0 : amt)}
                      className={`min-h-10 rounded-full px-3.5 text-xs font-semibold ${
                        on ? "bg-gold text-ink-gold" : "border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
                      }`}
                    >
                      +{formatUgx(amt)}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-ink-500">
                {cfg.urgentBonusCommissionPercent === 0
                  ? "100% of this bonus goes to the pro upon completion. Fully refunded if nobody takes the job."
                  : `Held in escrow and paid on completion (refunded if unclaimed).`}
              </p>
            </div>
          ) : null}
        </>
      ) : null}

      {cfg.calloutGuaranteeEnabled && onCalloutGuarantee && (calloutAmountUgx ?? 0) > 0 ? (
        <button
          type="button"
          aria-pressed={Boolean(calloutGuarantee)}
          onClick={() => onCalloutGuarantee(!calloutGuarantee)}
          className={`flex w-full items-start gap-3 rounded-2xl border p-3 text-left ${
            calloutGuarantee ? "border-gold bg-gold/10" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
          }`}
        >
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2 text-sm font-bold text-ink">
              <span>Call-out Protected badge</span>
              <span className="text-xs text-gold">{formatUgx(calloutAmountUgx ?? 0)} held</span>
            </span>
            <span className="mt-0.5 block text-xs leading-snug text-ink-500">
              Shows pros your inspection fee is already secured in Peebee escrow — counts 100% toward your chosen repair quote, or refunds automatically if no quotes arrive.
            </span>
          </span>
        </button>
      ) : null}
    </section>
  );
}
