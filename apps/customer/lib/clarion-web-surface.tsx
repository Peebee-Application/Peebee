"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useMemo, useSyncExternalStore, type ComponentProps } from "react";
import { isCustomerUiPractice } from "./practice/mode";

const phoneQuery = "(max-width: 767px)";
const subscribe = (change: () => void) => {
  const media = window.matchMedia(phoneQuery);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
};
export function useClarionPhone() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(phoneQuery).matches, () => false);
}
export const ClarionWebSurface = createContext(false);

export function webClarionHref(href: string, practice: boolean) {
  if (!/^\/(clarion|give)(?=[/?#]|$)/.test(href)) return href;
  const url = new URL(href, "https://clarion.invalid");
  if (url.pathname === "/give") url.pathname = "/clarion-web/campaigns";
  else if (url.pathname.startsWith("/give/")) {
    const section = url.searchParams.get("kind") === "project" ? "projects" : "campaigns";
    url.pathname = "/clarion-web/" + section + url.pathname.slice(5);
    url.searchParams.delete("kind");
  } else url.pathname = url.pathname.replace(/^\/clarion(?=[/]|$)/, "/clarion-web");
  if (practice) url.searchParams.set("practice", "ui");
  return url.pathname + url.search + url.hash;
}

export function useClarionPathname() {
  const pathname = usePathname();
  return useContext(ClarionWebSurface) ? pathname.replace(/^\/clarion-web(?=[/]|$)/, "/clarion") : pathname;
}
export function useClarionRouter() {
  const router = useRouter();
  const web = useContext(ClarionWebSurface);
  return useMemo(() => {
    if (!web) return router;
    const href = (path: string) => webClarionHref(path, isCustomerUiPractice());
    return { ...router, push: (path: string) => router.push(href(path)), replace: (path: string) => router.replace(href(path)) };
  }, [router, web]);
}
export function ClarionLink({ href, ...props }: ComponentProps<typeof Link>) {
  const web = useContext(ClarionWebSurface);
  return <Link href={web && typeof href === "string" ? webClarionHref(href, isCustomerUiPractice()) : href} {...props} />;
}
