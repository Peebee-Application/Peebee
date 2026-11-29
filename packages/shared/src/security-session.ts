/** Rotate only the session that requested MFA. Never overwrite a newer login. */
export function persistSecuritySession(
  previous: string,
  next: string,
  user: unknown,
) {
  if (typeof window === "undefined") return;
  const event = new CustomEvent("peebee-security-session", {
    cancelable: true,
    detail: { previous, token: next, user },
  });
  if (!window.dispatchEvent(event)) return;
  for (const storage of [window.localStorage, window.sessionStorage])
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && storage.getItem(key) === previous) storage.setItem(key, next);
    }
}
