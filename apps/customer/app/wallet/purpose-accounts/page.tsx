"use client";

import { PurposeAccountsPanel } from "../../../components/wallet/PurposeAccountsPanel";

export default function PurposeAccountsPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-24 pt-6">
      <h1 className="page-title mb-5">Purpose Accounts</h1>
      <PurposeAccountsPanel />
    </main>
  );
}
