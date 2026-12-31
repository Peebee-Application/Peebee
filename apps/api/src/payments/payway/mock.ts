import type { GatewayChargeInput, GatewayResult, PaymentGatewayAdapter } from "../gateway.js";

function simulatedStatus(createdAt: string): GatewayResult["status"] {
  const created = Date.parse(createdAt.includes("T") ? createdAt : `${createdAt.replace(" ", "T")}Z`);
  if (!Number.isFinite(created)) return "SUCCEEDED";
  return Date.now() - created >= 1500 ? "SUCCEEDED" : "PENDING";
}

export const mockPaywayAdapter: PaymentGatewayAdapter = {
  key: "payway_mock",
  displayName: "PayWay (Simulated)",
  supportsDisbursement: true,
  requiresNetwork: false,
  async isConfigured() {
    return true;
  },
  async depositFunds(input: GatewayChargeInput): Promise<GatewayResult> {
    return {
      status: "PENDING",
      transactionReference: `pwy-sim-${input.referenceId}`,
      statusMessage: "Simulated PayWay collection initiated",
    };
  },
  async withdrawFunds(input: GatewayChargeInput): Promise<GatewayResult> {
    return {
      status: "PENDING",
      transactionReference: `pwy-out-${input.referenceId}`,
      statusMessage: "Simulated PayWay payout initiated",
    };
  },
  async checkStatus(transactionReference: string, createdAt: string): Promise<GatewayResult> {
    return { status: simulatedStatus(createdAt), transactionReference };
  },
};
