import { providerPath, providerHosted, PROVIDER_TOKEN_KEY } from "@peebee/shared/provider-path";
import { providerFuelStorage } from "@peebee/shared/provider-path";
import { configurePracticeSession, createApiClient, createPracticeFetch, friendlyErrorMessage } from "@peebee/shared";

export const TOKEN_KEY = "peebee_gas_token";
export const ATTENDANT_KEY = "peebee_gas_attendant";
export const MANAGER_KEY = "peebee_gas_manager";
export const ROLE_KEY = "peebee_gas_role";
export const MODE_KEY = "peebee_gas_mode";
export const OUTLET_KEY = "peebee_gas_outlet";

export function getStoredToken() {
  return typeof window === "undefined" ? null : providerFuelStorage().getItem(TOKEN_KEY);
}

export function getStoredOutletId() {
  return typeof window === "undefined" ? null : providerFuelStorage().getItem(OUTLET_KEY);
}

const gasApi = createApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000",
  fetchImpl: createPracticeFetch("gas"),
  getToken: getStoredToken,
  onUnauthorized() {
    if (typeof window === "undefined") return;
    providerFuelStorage().removeItem(TOKEN_KEY);
    providerFuelStorage().removeItem(ATTENDANT_KEY);
    providerFuelStorage().removeItem(MANAGER_KEY);
    providerFuelStorage().removeItem(ROLE_KEY);
    providerFuelStorage().removeItem(MODE_KEY);
    if (window.location.pathname !== "/login") window.location.href = providerPath("/login");
  },
});
// Platform settings require a Peebee session; a pump credential has a different audience.
const identityApi = createApiClient({baseUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000",
  getToken: () => typeof window === "undefined" ? null : localStorage.getItem(PROVIDER_TOKEN_KEY)});
export const api = {...gasApi, getSettings: () => providerHosted ? identityApi.getSettings() : gasApi.getSettings()};

export const errorMessage = friendlyErrorMessage;

/** Practice signs in as a pump attendant at a practice station, with a shift already open. */
configurePracticeSession({
  api,
  apply: (r) => ({
    [TOKEN_KEY]: r.token,
    [ROLE_KEY]: "attendant",
    [MODE_KEY]: "attendant",
    [MANAGER_KEY]: null,
    [OUTLET_KEY]: r.attendant?.outletId ?? null,
    [ATTENDANT_KEY]: JSON.stringify({ id: r.attendant?.id, code: r.attendant?.code ?? "", name: r.attendant?.name ?? "", phone: r.attendant?.phone ?? "", pump_lane: r.attendant?.pump_lane ?? "", on_duty: r.attendant?.on_duty ?? true }),
  }),
});
