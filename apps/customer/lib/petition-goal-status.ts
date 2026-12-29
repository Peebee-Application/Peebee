/** Presentation only: an eligible-signature count is not a submission receipt. */
export function petitionGoalNotice(status: string, count: number, target: number | null, previouslyReached: boolean): string | null {
  if ((status !== "collecting" && status !== "target_reached") || !target || target <= 0) return null;
  if (count < target && (previouslyReached || status === "target_reached")) {
    return "The current eligible count is below the goal. Earlier target milestones are historical; they do not establish submission.";
  }
  if (count >= target) {
    return "The eligible count meets the goal. Reaching it does not submit the petition or confirm delivery.";
  }
  return null;
}
