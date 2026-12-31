"use client";

import { Suspense } from "react";
import { BillsPanel } from "../../../components/wallet/BillsPanel";

export default function WalletBillsPage() {
  return (
    <Suspense fallback={<main className="mx-auto max-w-md px-5 pt-6"><h1 className="page-title">Bills</h1></main>}>
      <BillsPanel />
    </Suspense>
  );
}
