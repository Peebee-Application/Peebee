/**
 * D1 rejects work with "Too many resources consumed within a 10 second window"
 * once an isolate has read too many rows in that window. Sweeps and the admin
 * overview used to keep querying through that error, which held the database
 * over the limit. A recognised overload starts a short backoff: callers skip
 * further reads until it passes, then try once.
 */

const OVERLOAD = /overloaded|too many resources consumed/i;
const BACKOFF_MS = 60_000;

let backoffUntil = 0;

export function isD1Overloaded(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === "object" && !seen.has(current) && seen.size < 5) {
    seen.add(current);
    const message = current instanceof Error ? current.message : "";
    if (OVERLOAD.test(message)) return true;
    current = current instanceof Error ? current.cause : undefined;
  }
  if (typeof error === "string" && OVERLOAD.test(error)) return true;
  return false;
}

export function noteD1Overload(now = Date.now()): void {
  backoffUntil = Math.max(backoffUntil, now + BACKOFF_MS);
}

export function d1BackoffActive(now = Date.now()): boolean {
  return now < backoffUntil;
}

export function d1BackoffRemaining(now = Date.now()): number {
  return Math.max(0, backoffUntil - now);
}

/** Tests only. */
export function resetD1LoadForTests(): void {
  backoffUntil = 0;
}

export const SWEEP_COHORTS = 4;

export type SweepLane = "every" | "rotating";

/** Payment sweeps run on every heartbeat. The rest take turns, one quarter per
 * tick, so a two-minute cron still reaches each of them within eight minutes
 * without putting every scan in the same 10-second window. */
export function selectSweepLane<T extends { lane: SweepLane }>(jobs: readonly T[], tick: number): T[] {
  const cohort = ((tick % SWEEP_COHORTS) + SWEEP_COHORTS) % SWEEP_COHORTS;
  const rotating = jobs.filter((job) => job.lane === "rotating");
  const picked = rotating.filter((_, index) => index % SWEEP_COHORTS === cohort);
  return [...jobs.filter((job) => job.lane === "every"), ...picked];
}

export async function runOrBackoff(label: string, work: () => Promise<unknown>, describe?: (value: unknown) => void): Promise<void> {
  try {
    const value = await work();
    describe?.(value);
  } catch (error) {
    if (isD1Overloaded(error)) throw error;
    console.error(label, error);
  }
}

export async function runSweepChain(jobs: ReadonlyArray<{ name: string; run: () => Promise<void> }>): Promise<"ok" | "backed-off" | "overloaded"> {
  if (d1BackoffActive()) {
    console.warn(`Skipping ${jobs.length} sweeps; D1 is backing off for ${Math.ceil(d1BackoffRemaining() / 1000)}s`);
    return "backed-off";
  }
  for (const job of jobs) {
    if (d1BackoffActive()) return "backed-off";
    try {
      await job.run();
    } catch (error) {
      if (isD1Overloaded(error)) {
        noteD1Overload();
        console.error(`Stopping sweeps after ${job.name}: D1 is overloaded`);
        return "overloaded";
      }
      console.error(`${job.name} failed:`, error);
    }
  }
  return "ok";
}
