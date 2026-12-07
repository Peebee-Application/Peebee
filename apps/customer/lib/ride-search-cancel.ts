/**
 * Rules for the "Cancel request" option on the ride searching screen
 * ("Finding your moving vehicle" and the other on-demand searches).
 */

export type SearchSheetSource = "cancel" | "leave";
export type SearchSheetChoice = "keep" | "cancel";

/** No driver yet and the search is still running: the customer can back out of the request. */
export function canCancelSearch(order: { stage: string; rider_id?: string | null }, serverCanCancel?: boolean): boolean {
  if (order.rider_id) return false;
  if (!["Create", "Match", "Fund"].includes(order.stage)) return false;
  return serverCanCancel ?? true;
}

/**
 * What happens after a choice in the confirmation sheet.
 * - "cancel": cancel the request on the server, confirm, then go back to rides.
 * - "leave": the back chevron was tapped and the customer keeps searching; leave the screen, the search keeps running.
 * - "stay": close the sheet and stay on the search.
 */
export function searchSheetOutcome(source: SearchSheetSource, choice: SearchSheetChoice): "cancel" | "leave" | "stay" {
  if (choice === "cancel") return "cancel";
  return source === "leave" ? "leave" : "stay";
}

/** Short line in the sheet about money, based on what the order shows. */
export function searchCancelMoneyNote(paid: boolean, paymentPending: boolean): string {
  if (paid) return "You've paid for this request. If you cancel, the money goes back to your Peebee wallet.";
  if (paymentPending) return "If a payment is still processing, anything that goes through is returned to your Peebee wallet.";
  return "You haven't paid for this request, so there's nothing to refund.";
}
