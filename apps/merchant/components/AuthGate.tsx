"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "../lib/auth-context";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, ready, merchant, merchantsReady, merchantLoadError, refreshMerchants } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const isLogin = pathname === "/login" || pathname === "/forgot-password";
  const isApply = pathname === "/apply";

  useEffect(() => {
    if (pathname === "/activate" || !ready) return;
    if (user && (!merchantsReady || merchantLoadError)) return;
    if (!user && !isLogin) router.replace("/login");
    if (user && isLogin) router.replace(merchant ? "/" : "/apply");
    if (user && merchantsReady && !merchant && !isApply) router.replace("/apply");
    if (user && merchant && isApply) router.replace("/");
  }, [pathname, isApply, isLogin, merchant, merchantsReady, merchantLoadError, ready, router, user]);

  if (pathname === "/activate") return <>{children}</>;
  if (!ready) return null;
  if (user && merchantLoadError) return <div className="pv-main pv-narrow pv-stack"><h1 className="pv-title">Business account unavailable</h1><p role="alert" className="pv-alert">{merchantLoadError}</p><button type="button" className="pv-button pv-button--primary" onClick={() => void refreshMerchants().catch(() => undefined)}>Retry loading account</button></div>;
  if (user && !merchantsReady) return <div className="pv-main pv-stack"><span className="pv-skel pv-skel--title" aria-hidden /><div className="pv-card pv-skeleton-card" role="status" aria-label="Loading your business account">{[0, 1, 2].map(row => <div className="pv-skeleton-row" key={row}><span className="pv-skel pv-skel--icon" /><span className="pv-skel-lines"><span className="pv-skel pv-skel--line" /><span className="pv-skel pv-skel--short" /></span></div>)}</div></div>;
  if (!user && !isLogin) return null;
  if (user && isLogin) return null;
  return <>{children}</>;
}
