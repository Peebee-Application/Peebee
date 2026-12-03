import { capturePageDraft, isDraftablePath } from "./auth-draft";

/** Where to go after signing in, when a shared link or payment/subscription prompt brought someone to login. */
const KEY = "peebee_return_to";

export function rememberReturnTo(path: string) {
  try {
    if (isDraftablePath(path)) {
      sessionStorage.setItem(KEY, path);
      capturePageDraft(path);
    }
  } catch {}
}

/** The remembered page, once; only paths on this site. */
export function takeReturnTo(): string | null {
  try {
    const path = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return path && isDraftablePath(path) ? path : null;
  } catch {
    return null;
  }
}
