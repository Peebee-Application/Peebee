/** A fresh document unloads live polling, providers and device integrations. */
export function openCustomerPractice() {
  window.location.assign(new URL("/practice", window.location.origin).href);
}

export function openHirePractice() {
  window.location.assign(new URL("/services/hire/practice", window.location.origin).href);
}
