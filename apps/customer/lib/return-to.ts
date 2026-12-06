/** Where to go after signing in, when a shared link brought someone to the login screen. */
const KEY = "peebee_return_to";

function isSafeRelativePath(path: string | null): path is string {
  return !!path && path.startsWith("/") && !path.startsWith("//") && !path.includes("\\");
}

export function rememberReturnTo(path: string) {
  try {
    if (isSafeRelativePath(path)) sessionStorage.setItem(KEY, path);
  } catch {}
}

/** The remembered page, once; only paths on this site. */
export function takeReturnTo(): string | null {
  try {
    const path = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return isSafeRelativePath(path) ? path : null;
  } catch {
    return null;
  }
}
