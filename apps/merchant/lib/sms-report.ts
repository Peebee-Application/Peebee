/** Historic "delivered" denotes provider acceptance, not a recipient receipt. */
export function smsReportStatus(status: string) {
  if (status === "delivered" || status === "sent") return { label: "Provider accepted — delivery unverified", tone: "neutral" };
  if (status === "simulated") return { label: "Simulated — not sent", tone: "neutral" };
  if (status === "failed") return { label: "Failed", tone: "error" };
  return { label: "Delivery unverified", tone: "neutral" };
}
export function smsRecordedCost(cost: number | null | undefined) {
  return typeof cost === "number" && Number.isFinite(cost) && cost >= 0 ? `UGX ${cost.toLocaleString("en-UG")}` : "Cost not reported";
}
