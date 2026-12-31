/**
 * RukaPay REST/JSON Gateway adapter scaffold (collections, payouts & bills).
 */
import { isProviderConfigured } from "../credentials.js";
import { PaymentProviderError, type GatewayChargeInput, type GatewayResult, type PaymentGatewayAdapter } from "../gateway.js";

export function isRukapayConfigured(): Promise<boolean> {
  return isProviderConfigured("rukapay");
}

function notWiredYet(action: string): never {
  throw new PaymentProviderError(
    "rukapay",
    "payment_provider_account_not_ready",
    `RukaPay live ${action} is scaffolded and ready for endpoint activation. Use Demo mode while completing onboarding.`,
  );
}

export const rukapayAdapter: PaymentGatewayAdapter = {
  key: "rukapay",
  displayName: "RukaPay",
  supportsDisbursement: true,
  requiresNetwork: true,
  isConfigured: isRukapayConfigured,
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
