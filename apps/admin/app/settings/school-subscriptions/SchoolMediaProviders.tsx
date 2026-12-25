"use client";

import { useCallback, useEffect, useState } from "react";
import type { SchoolMediaProviderConfig } from "@peebee/shared";
import { adminRequest, requestErrorMessage } from "../../../lib/admin-request";

type MediaProvidersView = {
  ready: boolean;
  environment: "live" | "sandbox" | null;
  signingKeyConfigured: boolean;
  providers: SchoolMediaProviderConfig[];
};

export function SchoolMediaProviders({ canManage, isSuperAdmin }: { canManage: boolean; isSuperAdmin: boolean }) {
  const [view, setView] = useState<MediaProvidersView | null>(null);
  const [provider, setProvider] = useState<"private_cloudflare" | "licensed_education_player" | "private_conference">("private_cloudflare");
  const [customerDomain, setCustomerDomain] = useState("");
  const [signingKeyId, setSigningKeyId] = useState("");
  const [maxBitrateKbps, setMaxBitrateKbps] = useState(1500);
  const [budgetMinutesCap, setBudgetMinutesCap] = useState(10000);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setView(await adminRequest<MediaProvidersView>("/admin/schools/media-providers"));
    } catch (e) {
      setError(requestErrorMessage(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function propose() {
    if (!canManage) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await adminRequest("/admin/schools/media-providers", {
        method: "POST",
        body: {
          provider,
          customerDomain: customerDomain.trim(),
          signingKeyId: signingKeyId.trim(),
          allowedOrigins: ["learn.peebee.online", "app.peebee.online", "provider.peebee.online"],
          maxBitrateKbps,
          lowBandwidthAudioOnly: true,
          budgetMinutesCap,
          tokenTtlSeconds: 180,
        },
      });
      setNotice("Media provider proposed. Independent Super Admin approval is required before provisioning.");
      await load();
    } catch (e) {
      setError(requestErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function decide(id: string, revision: number, decision: "approve" | "suspend" | "revoke") {
    if (!isSuperAdmin) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await adminRequest(`/admin/schools/media-providers/${encodeURIComponent(id)}/${decision}`, {
        method: "POST",
        body: { revision, confirmed: true },
      });
      setNotice(`Media provider updated (${decision}).`);
      await load();
    } catch (e) {
      setError(requestErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!view?.ready) return null;

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-surface p-4 space-y-3">
      <div>
        <h2 className="font-bold text-lg">Private classroom media providers</h2>
        <p className="text-sm text-ink-500">
          Approved private streaming providers only. Raw signing keys remain in Cloudflare Worker secrets (currently{" "}
          <strong>{view.signingKeyConfigured ? "configured" : "not configured"}</strong>) and are never stored in D1.
        </p>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {notice && <p role="status" className="text-sm">{notice}</p>}

      {canManage && (
        <div className="grid gap-3 md:grid-cols-2 border-t pt-3">
          <label className="text-sm font-semibold">
            Provider
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as typeof provider)}
              className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2"
            >
              <option value="private_cloudflare">Cloudflare Stream (Private Signed HLS)</option>
              <option value="licensed_education_player">Licensed Education Player</option>
              <option value="private_conference">Private Conference Room</option>
            </select>
          </label>
          <label className="text-sm font-semibold">
            Customer domain
            <input
              value={customerDomain}
              onChange={(e) => setCustomerDomain(e.target.value)}
              placeholder="customer-xxxx.cloudflarestream.com"
              className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2"
            />
          </label>
          <label className="text-sm font-semibold">
            Signing Key ID (32-hex)
            <input
              value={signingKeyId}
              onChange={(e) => setSigningKeyId(e.target.value)}
              placeholder="32-char hex key ID"
              className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2"
            />
          </label>
          <label className="text-sm font-semibold">
            Budget cap (minutes) & max bitrate (kbps)
            <div className="mt-1 flex gap-2">
              <input
                type="number"
                min={60}
                value={budgetMinutesCap}
                onChange={(e) => setBudgetMinutesCap(Number(e.target.value))}
                className="w-1/2 rounded-xl border border-[var(--border)] px-3 py-2"
              />
              <input
                type="number"
                min={128}
                max={8000}
                value={maxBitrateKbps}
                onChange={(e) => setMaxBitrateKbps(Number(e.target.value))}
                className="w-1/2 rounded-xl border border-[var(--border)] px-3 py-2"
              />
            </div>
          </label>
          <div className="md:col-span-2">
            <button
              type="button"
              disabled={busy || !customerDomain || !signingKeyId}
              onClick={() => void propose()}
              className="rounded-xl bg-gold px-4 py-2 text-sm font-semibold text-black disabled:opacity-50"
            >
              Propose media provider
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2 border-t pt-3">
        {!view.providers.length && <p className="text-sm text-ink-500">No media providers configured for this environment.</p>}
        {view.providers.map((p) => (
          <article key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <div>
              <p className="font-semibold">
                {p.provider} · {p.customerDomain} ({p.status})
              </p>
              <p className="text-xs text-ink-500">
                Origins: {p.allowedOrigins.join(", ")} · Max {p.maxBitrateKbps} kbps · Budget {p.budgetMinutesCap} min · TTL {p.tokenTtlSeconds}s
              </p>
            </div>
            {isSuperAdmin && p.status !== "revoked" && (
              <div className="flex gap-2">
                {p.status === "proposed" && (
                  <button type="button" disabled={busy} onClick={() => void decide(p.id, p.revision, "approve")} className="rounded-xl bg-gold px-3 py-1.5 text-xs font-semibold text-black">
                    Approve
                  </button>
                )}
                {p.status === "approved" && (
                  <button type="button" disabled={busy} onClick={() => void decide(p.id, p.revision, "suspend")} className="rounded-xl border px-3 py-1.5 text-xs font-semibold">
                    Suspend
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => void decide(p.id, p.revision, "revoke")} className="rounded-xl border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-600">
                  Revoke
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
