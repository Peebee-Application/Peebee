"use client";

import { ClearanceRequestsPanel } from "../../../components/wallet/ClearanceRequestsPanel";

export default function ClearancePage() {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-24 pt-6">
      <h1 className="page-title mb-5">Send for Clearance</h1>
      <ClearanceRequestsPanel />
    </main>
  );
}
