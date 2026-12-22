import type { OrderEvent, OrderRow } from "@peebee/shared";
import { Check, X } from "lucide-react";

type Step = {
  key: string;
  label: string;
  /** Order stages that satisfy this step — the first matching event's
   * timestamp is shown once the order has reached any of them. */
  matchStages: string[];
};

function stepsFor(order: OrderRow): Step[] {
  const isParcel = order.type === "parcel";
  return [
    { key: "placed", label: "Order placed", matchStages: ["Create"] },
    {
      key: "shop",
      label: isParcel ? "Picking up" : order.restaurant_id ? "Preparing" : "Shopping",
      matchStages: ["Shop", "Substitute", "Approve"],
    },
    { key: "deliver", label: "On the way", matchStages: ["Deliver"] },
    { key: "arrived", label: "Arrived", matchStages: ["Arrived"] },
    { key: "done", label: "Delivered", matchStages: ["Handover", "Settle"] },
  ];
}

function timestampFor(events: OrderEvent[], stages: string[]): string | null {
  const match = events.find((e) => stages.includes(e.stage));
  return match?.created_at ?? null;
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-UG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function OrderTimeline({
  order,
  events,
  statusLabel,
}: {
  order: OrderRow;
  events: OrderEvent[];
  statusLabel: string;
}) {
  const steps = stepsFor(order);
  const isCancelled = order.stage === "Cancelled" || order.stage === "Expired";
  const isComplete = order.stage === "Settle";
  const currentStepIndex = steps.reduce(
    (idx, step, i) => (step.matchStages.includes(order.stage) ? i : idx),
    isComplete ? steps.length - 1 : 0,
  );

  if (isCancelled) {
    const placedAt = timestampFor(events, ["Create"]) ?? order.created_at;
    const cancelledAt = timestampFor(events, ["Cancelled", "Expired"]) ?? order.updated_at;
    const completedSteps = steps.filter((s, i) => i === 0 || timestampFor(events, s.matchStages) != null);

    return (
      <section className="home-card space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Order timeline</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-danger/10 px-2.5 py-0.5 text-[11px] font-bold text-danger-ink">
            {statusLabel}
          </span>
        </div>

        <ol className="space-y-0">
          {completedSteps.map((step, i) => {
            const ts = i === 0 ? placedAt : timestampFor(events, step.matchStages);
            return (
              <li key={step.key} className="flex items-start gap-3">
                <div className="flex flex-col items-center">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-green text-white">
                    <Check className="h-3.5 w-3.5" strokeWidth={2.75} aria-hidden />
                  </span>
                  <span className="my-1 h-4 w-[2px] rounded-full bg-danger/40" aria-hidden />
                </div>
                <div className="flex flex-1 items-baseline justify-between gap-2 pt-0.5 text-xs">
                  <span className="font-bold text-ink">{step.label}</span>
                  {ts && <span className="font-mono text-[11px] text-ink-500">{formatTimestamp(ts)}</span>}
                </div>
              </li>
            );
          })}
          <li className="flex items-center gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-danger text-white">
              <X className="h-3.5 w-3.5" strokeWidth={2.75} aria-hidden />
            </span>
            <div className="flex flex-1 items-baseline justify-between gap-2 text-xs">
              <span className="font-bold text-danger-ink">
                {order.stage === "Expired" ? "Order expired" : "Order cancelled"}
              </span>
              {cancelledAt && <span className="font-mono text-[11px] text-ink-500">{formatTimestamp(cancelledAt)}</span>}
            </div>
          </li>
        </ol>
      </section>
    );
  }

  return (
    <section className="home-card space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Live progress</p>
          <p className="text-sm font-extrabold text-ink">{isComplete ? "Delivered" : statusLabel}</p>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold tabular-nums ${
            isComplete ? "bg-green/15 text-green" : "bg-[rgb(var(--surface-muted))] text-ink"
          }`}
        >
          {isComplete ? (
            <>
              <Check className="h-3 w-3" strokeWidth={3} aria-hidden /> Done
            </>
          ) : (
            `Step ${currentStepIndex + 1} / ${steps.length}`
          )}
        </span>
      </div>

      <ol className="space-y-0 pt-0.5">
        {steps.map((step, i) => {
          const timestamp = timestampFor(events, step.matchStages);
          const isDone = i < currentStepIndex || isComplete;
          const isCurrent = i === currentStepIndex && !isComplete;
          const isLast = i === steps.length - 1;

          return (
            <li key={step.key} className="flex items-start gap-3">
              <div className="flex flex-col items-center">
                {isDone ? (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-green text-white">
                    <Check className="h-3.5 w-3.5" strokeWidth={2.75} aria-hidden />
                  </span>
                ) : isCurrent ? (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gold ring-4 ring-gold/20">
                    <span className="h-2 w-2 rounded-full bg-ink-gold" />
                  </span>
                ) : (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--surface-muted))]">
                    <span className="h-1.5 w-1.5 rounded-full bg-ink-500/60" />
                  </span>
                )}
                {!isLast && (
                  <span
                    aria-hidden
                    className={`my-1 h-4 w-[2px] rounded-full ${
                      isDone ? "bg-green" : isCurrent ? "bg-gold/50" : "bg-[var(--border-faint)]"
                    }`}
                  />
                )}
              </div>
              <div className={`flex flex-1 items-baseline justify-between gap-2 pt-0.5 text-xs ${isLast ? "" : "pb-2"}`}>
                <span
                  className={
                    isCurrent
                      ? "font-extrabold text-ink"
                      : isDone
                        ? "font-bold text-ink"
                        : "font-semibold text-ink-500/70"
                  }
                >
                  {step.label}
                </span>
                {timestamp ? (
                  <span className="font-mono text-[11px] text-ink-500">{formatTimestamp(timestamp)}</span>
                ) : isCurrent ? (
                  <span className="text-[11px] font-bold text-gold">Active now</span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
