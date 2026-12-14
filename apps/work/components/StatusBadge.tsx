import type { WorkJobStatus } from "@peebee/shared";
import { STATUS_LABEL } from "../lib/format";

const TONE: Partial<Record<WorkJobStatus, "gold" | "green" | "red">> = {
  open: "gold",
  assigned: "gold",
  quoted: "gold",
  completed: "gold",
  booked: "green",
  in_progress: "green",
  settled: "green",
  disputed: "red",
};

/** Job status in the kit's badge (.pv-badge, packages/shared/provider-ui.css). */
export function StatusBadge({ status }: { status: WorkJobStatus }) {
  return <span className={`pv-badge pv-badge--${TONE[status] ?? "neutral"}`}>{STATUS_LABEL[status]}</span>;
}
