/**
 * True when a `/v1/work/jobs/:id` response actually carries a job.
 * A not-found body (`{ error: "not_found" }`) can reach the page with HTTP 200
 * (practice mode used to do this, and a saved copy is always replayed as 200),
 * so the job page must not assume `detail.job` exists.
 */
export function hasWorkJob(detail: unknown): boolean {
  if (!detail || typeof detail !== "object") return false;
  const job = (detail as { job?: unknown }).job;
  return !!job && typeof job === "object" && typeof (job as { id?: unknown }).id === "string";
}
