"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { isCustomerPracticePath } from "../lib/practice-path";

// Keep live providers and their module initializers outside practice.
const LiveCustomerRuntime = dynamic(() => import("./LiveCustomerRuntime"));

export function CustomerRuntime({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (isCustomerPracticePath(pathname)) return <>{children}</>;
  return <LiveCustomerRuntime>{children}</LiveCustomerRuntime>;
}
