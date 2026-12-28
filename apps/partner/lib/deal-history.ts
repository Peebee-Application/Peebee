import type { DriverDeals } from "@peebee/shared";

type Request = DriverDeals["requests"][number];

/** Only returned request records; do not infer assignment status from a historical decision. */
export function splitDealRequests(requests: readonly Request[]) {
  return {
    waiting: requests.filter((request) => request.status === "pending"),
    history: requests.filter((request) => request.status !== "pending"),
  };
}

export function dealRequestOutcome(status: Request["status"]): string {
  switch (status) {
    case "accepted": return "Accepted application — see current agreements separately";
    case "declined": return "Application declined";
    case "withdrawn": return "Application withdrawn";
    case "pending": return "Waiting for owner decision";
    default: return "Decision status unavailable";
  }
}
