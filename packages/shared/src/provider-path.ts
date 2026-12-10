// Next replaces this public value at build time; shared clients also run in plain browsers.
export const providerService = (() => {
  try { return process.env.NEXT_PUBLIC_PROVIDER_SERVICE ?? ''; } catch { return ''; }
})();
export const providerHosted = providerService.length > 0;
export const PROVIDER_TOKEN_KEY = 'peebee_provider_token';
export const PROVIDER_STUDIO_TOKEN_KEY = 'peebee_studio_token';
export const PROVIDER_STUDIO_USER_KEY = 'peebee_studio_name';
export function clearProviderStudioSession() {
  sessionStorage.removeItem(PROVIDER_STUDIO_TOKEN_KEY);
  sessionStorage.removeItem(PROVIDER_STUDIO_USER_KEY);
}
export const PROVIDER_WORKSPACE_KEY = 'peebee_provider_workspace';

/** Drop other identities' service sessions before mounting a new account on a shared device. */
export function prepareProviderIdentity(userId: string) {
  if (localStorage.getItem('peebee_provider_user_id') !== userId) {
    for (const name of ['merchant','restaurant','rider','partner','work','learn','pharmacy','gas']) {
      for (const key of Object.keys(localStorage)) if (key.startsWith(`peebee_${name}_`)) localStorage.removeItem(key);
    }
    clearProviderStudioSession();
    sessionStorage.removeItem(PROVIDER_WORKSPACE_KEY);
    sessionStorage.removeItem('peebee_partner_mode');
    sessionStorage.removeItem('peebee_merchant_selected');
    sessionStorage.removeItem('peebee_provider_zone');
    for (const key of Object.keys(sessionStorage)) if (key.startsWith('peebee_gas_')) sessionStorage.removeItem(key);
  }
  localStorage.setItem('peebee_provider_user_id',userId);
}

/** Native navigation doesn't get Next's automatic basePath handling. */
export function providerPath(path: string): string {
  if (!providerHosted || !path.startsWith('/') || path.startsWith('//')) return path;
  const base = `/${providerService}`;
  if (path === base || path.startsWith(base + '/') || path.startsWith(base + '?')) return path;
  // Returning to sign-in leaves the zone; it must never show a second account login.
  if (path === '/login' && providerService !== 'gas') return '/login';
  return base + (path === '/' ? '' : path);
}

export function providerWorkspaceHeaders(): Record<string, string> {
  if (!providerHosted || typeof window === 'undefined') return {};
  try {
    const workspace = JSON.parse(sessionStorage.getItem(PROVIDER_WORKSPACE_KEY) ?? 'null');
    return workspace?.type === providerService && workspace?.id
      ? {'X-Provider-Service': providerService, 'X-Provider-Account': String(workspace.id)} : {'X-Provider-Service': providerService};
  } catch { return {'X-Provider-Service': providerService}; }
}

/** Fuel actors are scoped to a tab in the unified app. */
export function providerFuelStorage(): Storage {
  // The existing practice session applier backs up/restores local storage.
  // Real station credentials remain isolated per tab.
  if (providerHosted) {
    try { if (JSON.parse(localStorage.getItem('peebee_practice_server') ?? 'null')?.role === 'gas') return window.localStorage; } catch { /* no practice session */ }
    return window.sessionStorage;
  }
  return window.localStorage;
}

export function providerCarStorage(): Storage {return providerHosted ? window.sessionStorage : window.localStorage;}
