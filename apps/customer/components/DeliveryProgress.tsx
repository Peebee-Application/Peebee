import { Check } from "lucide-react";

/**
 * Sleek modern vertical delivery progress card (Peebee home style — no top bars).
 * Shows completed steps with green checkmarks, active step with a gold dot & soft ring,
 * and upcoming steps muted.
 */
export function DeliveryProgress({
  stage,
  preparationLabel = "Preparing",
}: {
  stage: string;
  preparationLabel?: string;
}) {
  const isComplete = stage === "Settle";
  const current = isComplete
    ? 3
    : ["Deliver", "Arrived", "Handover"].includes(stage)
      ? 2
      : ["Shop", "Substitute", "Approve"].includes(stage)
        ? 1
        : 0;
  const labels = ["Order placed", preparationLabel, "On the way", "Delivered"];

  return (
    <section className="home-card space-y-3.5" aria-label="Delivery progress">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Live progress</p>
          <p className="text-sm font-extrabold text-ink">
            {isComplete ? "Delivered" : labels[current]}
          </p>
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
            `Step ${current + 1} / ${labels.length}`
          )}
        </span>
      </div>

      <ol className="space-y-0 pt-0.5">
        {labels.map((label, index) => {
          const isDone = index < current || isComplete;
          const isCurrent = index === current && !isComplete;
          const isLast = index === labels.length - 1;

          return (
            <li
              key={label}
              aria-current={isCurrent ? "step" : undefined}
              className="flex items-start gap-3"
            >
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
                  {label}
                </span>
                {isCurrent && <span className="text-[11px] font-bold text-gold">Active now</span>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
