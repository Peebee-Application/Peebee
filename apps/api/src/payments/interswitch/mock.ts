import type { GatewayChargeInput, GatewayResult, PaymentGatewayAdapter } from "../gateway.js";

function simulatedStatus(createdAt: string): GatewayResult["status"] {
  const created = Date.parse(createdAt.includes("T") ? createdAt : `${createdAt.replace(" ", "T")}Z`);
  if (!Number.isFinite(created)) return "SUCCEEDED";
  return Date.now() - created >= 1500 ? "SUCCEEDED" : "PENDING";
}

export const mockInterswitchAdapter: PaymentGatewayAdapter = {
  key: "interswitch_mock",
  displayName: "Interswitch / Quickteller (Simulated)",
  supportsDisbursement: true,
  requiresNetwork: false,
  async isConfigured() {
    return true;
  },
  async depositFunds(input: GatewayChargeInput): Promise<GatewayResult> {
    return {
      status: "PENDING",
      transactionReference: `isw-sim-${input.referenceId}`,
      statusMessage: "Simulated Interswitch collection initiated",
    };
  },
  async withdrawFunds(input: GatewayChargeInput): Promise<GatewayResult> {
    return {
      status: "PENDING",
      transactionReference: `isw-out-${input.referenceId}`,
      statusMessage: "Simulated Interswitch payout initiated",
    };
  },
  async checkStatus(transactionReference: string, createdAt: string): Promise<GatewayResult> {
    return { status: simulatedStatus(createdAt), transactionReference };
  },
};
