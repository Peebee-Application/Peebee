import { currentContentScrollTop, prepareExitToLive, saveLiveReturnTarget } from "./clarion-session";

export type PracticeBrowserSession = {
  role: "customer";
  requests: { path: string; method: string; status?: number }[];
  respond?: typeof fetch;
  waiting: Array<{ input: RequestInfo | URL; init?: RequestInit; resolve: (value: Response) => void; reject: (reason: unknown) => void }>;
};
declare global { interface Window { __peebeePracticeSession?: PracticeBrowserSession } }

export function isCustomerUiPractice() {
  return typeof window !== "undefined" && window.__peebeePracticeSession?.role === "customer";
}

export function openCustomerPractice(path = "/", options?: { returnTo?: string; returnScroll?: number }) {
  if (typeof window !== "undefined" && !isCustomerUiPractice()) {
    const returnPath = options?.returnTo ?? (window.location.pathname + window.location.search);
    const returnScroll = options?.returnScroll ?? currentContentScrollTop();
    if (returnPath.startsWith("/clarion")) {
      saveLiveReturnTarget(returnPath, returnScroll);
    }
  }
  const url = new URL(path, window.location.origin);
  url.searchParams.set("practice", "ui");
  window.location.assign(url.href);
}

export function customerDocumentUrl(path: string) {
  if (!isCustomerUiPractice()) return path;
  const url = new URL(path, window.location.origin);
  if (url.origin === window.location.origin) url.searchParams.set("practice", "ui");
  return url.href;
}

export function exitCustomerPractice(path?: string) {
  const saved = prepareExitToLive();
  const fallback = typeof window !== "undefined" && window.location.pathname.startsWith("/clarion")
    ? window.location.pathname
    : "/account";
  const target = path ?? saved?.path ?? fallback;
  const url = new URL(target, window.location.origin);
  url.searchParams.set("practice", "exit");
  window.location.replace(url.href);
}
