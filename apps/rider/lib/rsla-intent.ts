/** Persist the request identifier across an uncertain response/reload.
 * Do not replay an external mobile money prompt when the server reports the
 * intent already exists; the member can review that original receipt. */
export function rslaIntentKey(scope: string, payload: unknown): string {
  const key = `peebee:rsla-intent:${scope}`;
  const fingerprint = JSON.stringify(payload);
  try {
    const old = JSON.parse(sessionStorage.getItem(key) ?? "null") as { fingerprint: string; id: string } | null;
    if (old?.fingerprint === fingerprint && old.id) return old.id;
    const id = crypto.randomUUID();
    sessionStorage.setItem(key, JSON.stringify({fingerprint,id}));
    return id;
  } catch { return crypto.randomUUID(); }
}
export function clearRslaIntentKey(scope:string) {
  try {sessionStorage.removeItem(`peebee:rsla-intent:${scope}`);} catch {}
}
