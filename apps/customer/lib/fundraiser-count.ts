/** CauseView.donorCount counts recorded successful donation events, not distinct people. */
export function donationCountLabel(count: number): string {
  if (!Number.isSafeInteger(count) || count < 0) return "Donation count unavailable";
  return `${count.toLocaleString("en-UG")} donation${count === 1 ? "" : "s"}`;
}
