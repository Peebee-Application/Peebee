import type { ReactNode } from "react";

export function PaymentScreen({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-lg space-y-5 px-5 pt-6">
    <h1 className="page-title">Payment</h1>
    {children}
  </div>;
}
