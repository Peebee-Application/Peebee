/** The application records transport stages only; these are never clinical credentials or handover evidence. */
export function ambulanceTransportStatus(stage: string, assigned: boolean): { title: string; detail: string } {
  if (stage === "Cancelled") return { title: "Transport request cancelled", detail: "This records the app request only, not an emergency service response." };
  if (stage === "Settle") return { title: "Transport order closed", detail: "Closing this order does not confirm clinical care or receiving-facility handover." };
  if (stage === "Handover") return { title: "Destination arrival recorded", detail: "A recorded transport arrival does not confirm a medical handover." };
  if (stage === "PickedUp") return { title: "Pickup recorded · transport in progress", detail: "The app records transport progress; clinical care and handover are not verified here." };
  if (stage === "Arrived") return { title: "Provider reported arrival", detail: "This records the provider’s arrival, not the crew’s clinical qualifications or equipment." };
  if (stage === "Deliver") return { title: "Provider reported departure to pickup", detail: "Transport status is not verified emergency dispatch or an arrival-time guarantee." };
  if (assigned && ["Shop", "Approve", "Substitute"].includes(stage)) return { title: "Transport booking recorded", detail: "An assigned booking does not establish clinical suitability or emergency dispatch." };
  if (assigned) return { title: "Transport provider assigned", detail: "Assignment does not establish clinical suitability, crew qualifications or equipment." };
  return { title: "Transport request received", detail: "No provider assignment is recorded. An app request is not an emergency call." };
}

export function ambulanceRequestedScope(categoryName: string | null | undefined): string {
  return categoryName?.trim() ? `Requested category: ${categoryName.trim()}` : "Requested ambulance category not available";
}
