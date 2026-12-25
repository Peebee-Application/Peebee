"use client";

import { useCallback, useEffect, useState } from "react";
import {
  SCHOOL_LIVE_CAPABILITY_LABELS,
  isPracticeMode,
  type SchoolLiveAuthorizationsOwnerView,
  type SchoolSubscriptionEntitlement,
} from "@peebee/shared";
import { api } from "../../lib/api";

export function SchoolLiveStatus({ schoolId }: { schoolId: string }) {
  const [authView, setAuthView] = useState<SchoolLiveAuthorizationsOwnerView | null>(null);
  const [entitlement, setEntitlement] = useState<SchoolSubscriptionEntitlement | null>(null);

  const load = useCallback(async () => {
    if (isPracticeMode()) {
      setAuthView(null);
      setEntitlement(null);
      return;
    }
    try {
      const [a, e] = await Promise.all([
        api.schoolLiveAuthorizations(schoolId),
        api.schoolSubscriptionEntitlement(schoolId),
      ]);
      setAuthView(a);
      setEntitlement(e.entitlement);
    } catch {
      setAuthView(null);
      setEntitlement(null);
    }
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!authView?.ready) return null;

  return (
    <section className="rounded-2xl border p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold text-lg">Live school authorization &amp; entitlement ({authView.environment})</h2>
        {entitlement && (
          <span className="rounded-full border px-2.5 py-0.5 text-xs font-semibold">
            Subscription: {entitlement.status} · until {entitlement.currentPeriodEnd}
          </span>
        )}
      </div>
      {!authView.authorizations.length ? (
        <p className="text-sm opacity-80">
          No live capability authorizations are active yet. All real operations remain safely gated until Peebee completes
          independent two-person institutional verification.
        </p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {authView.authorizations.map((a) => (
            <div key={a.id} className="rounded-xl border p-2.5 text-sm">
              <p className="font-semibold">{SCHOOL_LIVE_CAPABILITY_LABELS[a.scope]}</p>
              <p className="text-xs opacity-75">
                {a.status} {a.effective ? "· active" : a.expired ? "· expired" : ""} · expires {a.expiresAt} UTC
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
