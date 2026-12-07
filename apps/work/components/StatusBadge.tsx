import type { WorkJobStatus } from "@peebee/shared";
import { STATUS_LABEL } from "../lib/format";

const TONE: Partial<Record<WorkJobStatus, string>> = {
  open: "",
  assigned: "",
  quoted: "",
  completed: "",
  booked: "good",
  in_progress: "good",
  settled: "good",
  disputed: "bad",
};

/** Status pill in the homepage style (see .wk-status in app/work-ui.css). */
export function StatusBadge({ status }: { status: WorkJobStatus }) {
  return <span className={`wk-status shrink-0 ${TONE[status] ?? "neutral"}`}>{STATUS_LABEL[status]}</span>;
}
