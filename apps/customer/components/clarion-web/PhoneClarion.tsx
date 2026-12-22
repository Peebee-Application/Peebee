"use client";
import { Suspense, type ReactNode } from "react";
import { ClarionHome } from "../clarion/ClarionHome";
import { ClarionWebSurface, useClarionPhone } from "../../lib/clarion-web-surface";

export function PhoneClarion({ desktop, children, initialOpen }: { desktop: ReactNode; children?: ReactNode; initialOpen?: string }) {
  const phone = useClarionPhone();
  if (!phone) return <div className="cw-desktop-render">{desktop}</div>;
  return <ClarionWebSurface.Provider value><Suspense fallback={null}>{children ?? <ClarionHome initialOpen={initialOpen} />}</Suspense></ClarionWebSurface.Provider>;
}
