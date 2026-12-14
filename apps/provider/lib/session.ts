import { discardPracticeSession } from "@peebee/shared";
import { clearProviderStudioSession } from "@peebee/shared/provider-path";
import { api, TOKEN_KEY } from "./api";

// The Provider sign-out flow, shared by Account (apps/provider/app/page.tsx) and Settings:
// end the server session, then clear the provider token and every zone's stored session on this device.
export function clearProviderSession() {
  discardPracticeSession();
  localStorage.removeItem(TOKEN_KEY);
  for (const name of ['merchant','restaurant','rider','partner','work','learn','pharmacy','gas']) {
    for (const key of Object.keys(localStorage)) if (key.startsWith(`peebee_${name}_`)) localStorage.removeItem(key);
  }
  clearProviderStudioSession();
  sessionStorage.removeItem('peebee_provider_workspace');
  sessionStorage.removeItem('peebee_partner_mode');
  sessionStorage.removeItem('peebee_merchant_selected');
  sessionStorage.removeItem('peebee_provider_zone');
  for (const key of Object.keys(sessionStorage)) if (key.startsWith('peebee_gas_')) sessionStorage.removeItem(key);
}

/** Calls the logout endpoint, then clears local sessions. Throws if the server call fails (as Account does). */
export async function signOutProvider() {
  await api.logout();
  clearProviderSession();
}
