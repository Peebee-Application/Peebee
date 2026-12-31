/**
 * Interswitch / Quickteller adapter scaffold (enterprise collections, payouts & utility bills).
 */
import { isProviderConfigured } from "../credentials.js";
import { PaymentProviderError, type GatewayChargeInput, type GatewayResult, type PaymentGatewayAdapter } from "../gateway.js";

export function isInterswitchConfigured(): Promise<boolean> {
  return isProviderConfigured("interswitch");
}

function notWiredYet(action: string): never {
  throw new PaymentProviderError(
    "interswitch",
    "payment_provider_account_not_ready",
    `Interswitch live ${action} is scaffolded and ready for endpoint activation. Use Demo mode while completing onboarding.`,
  );
}

export const interswitchAdapter: PaymentGatewayAdapter = {
  key: "interswitch",
  displayName: "Interswitch (Quickteller)",
  supportsDisbursement: true,
  requiresNetwork: false,
  isConfigured: isInterswitchConfigured,
  async depositFunds(_input: GatewayChargeInput): Promise<GatewayResult> {
    notWiredYet("collections");
  },
  async withdrawFunds(_input: GatewayChargeInput): Promise<GatewayResult> {
    notWiredYet("payouts");
  },
  async checkStatus(_ref: string, _createdAt: string): Promise<GatewayResult> {
    notWiredYet("status checks");
  },
};
