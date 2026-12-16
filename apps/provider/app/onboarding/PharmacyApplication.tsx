"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import type { ProviderDirectory } from "@peebee/shared/provider-workspaces";
import { workspaceHref } from "../components/services";

type Store = Awaited<ReturnType<typeof api.pharmacyStores>>["stores"][number];

export function PharmacyApplication({
  directory,
  refresh,
}: {
  directory: ProviderDirectory;
  refresh: () => void;
}) {
  const [stores, setStores] = useState<Store[]>([]);
  const [choice, setChoice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState("");
  const merchants = directory.accounts.filter(
    (a) => a.type === "merchant" && ["owner", "manager"].includes(a.membership),
  );
  const selected =
    stores.find((s) => s.id === choice) ?? stores.find((s) => s.approval !== "approved") ?? stores[0];
  useEffect(() => {
    let active = true;
    api
      .pharmacyStores()
      .then((result) => {
        if (active) setStores(result.stores);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [directory]);

  async function submit(form: HTMLFormElement) {
    if (!selected || busy) return;
    const body = new FormData(form);
    body.set("storeId", selected.id);
    setBusy(true);
    setError("");
    try {
      await api.submitPharmacyLicence(body);
      setSent(selected.id);
      setStores((list) =>
        list.map((s) => (s.id === selected.id ? { ...s, review: "pending", feedback: null } : s)),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try submitting again.");
    } finally {
      setBusy(false);
    }
  }

  const approved = selected?.approval === "approved";
  const pending = selected?.review === "pending";
  return (
    <>
      <h3 className="pv-label">Business registration</h3>
      {directory.enabled.merchant ? (
        <>
          {merchants.map((m) => (
            <a key={m.id} className="pv-link" href={workspaceHref("merchant", m, "/store/setup")}>
              {m.name} · {m.status.replaceAll("_", " ")} · Store setup
            </a>
          ))}
          <a className="pv-button pv-button--block" href="/merchant/apply">
            {merchants.length ? "Register another business" : "Register your business"}
          </a>
        </>
      ) : (
        <p className="pv-note">Merchant registration is currently closed.</p>
      )}
      {loading ? (
        <p role="status">Checking linked stores…</p>
      ) : !selected && !error ? (
        <p className="pv-note">Your store will appear here once you are linked as its owner or manager.</p>
      ) : null}
      {selected && (
        <>
          <label className="pv-field">
            <span>Pharmacy store</span>
            <select
              id="pharmacy-store"
              disabled={busy}
              value={selected.id}
              onChange={(e) => {
                setChoice(e.target.value);
                setError("");
              }}
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <p className="pv-note">
            Business · {selected.business.replaceAll("_", " ")}　Store · {selected.store.replaceAll("_", " ")}
          </p>
          {approved ? (
            <p role="status" className="pv-info pv-info--success">
              Licence approved.{" "}
              {selected.business !== "active" || selected.store !== "active"
                ? "Activate your business and store to access Pharmacy."
                : "Open your account below."}
            </p>
          ) : pending ? (
            <p role="status" className="pv-note">
              {sent === selected.id ? "Licence submitted. " : ""}Awaiting Peebee review. You can use practice while
              you wait.
            </p>
          ) : (
            <form
              key={selected.id}
              className="pv-stack"
              onSubmit={(e) => {
                e.preventDefault();
                void submit(e.currentTarget);
              }}
            >
              <h3 className="pv-label">Premises licence</h3>
              {selected.review === "returned" ? (
                <p className="pv-alert">Corrections requested · {selected.feedback}</p>
              ) : (
                selected.approval === "revoked" && (
                  <p className="pv-alert">Approval revoked. Submit an updated licence for review.</p>
                )
              )}
              <label className="pv-field">
                <span>Licence number</span>
                <input name="licenceNumber" required minLength={4} maxLength={60} />
              </label>
              <label className="pv-field">
                <span>Photo of the entire licence</span>
                <input
                  style={{ maxWidth: "100%", minWidth: 0 }}
                  type="file"
                  name="file"
                  accept="image/jpeg,image/png,image/webp"
                  required
                />
                <small>JPEG, PNG or WebP. Peebee reviewers will check the details against this store.</small>
              </label>
              <button type="submit" className="pv-button pv-button--primary pv-button--block" disabled={busy}>
                {busy ? "Submitting…" : "Submit licence for review"}
              </button>
            </form>
          )}
        </>
      )}
      {error && (
        <p className="pv-alert" role="alert">
          {error}
        </p>
      )}
      <button className="pv-text-button" disabled={busy} onClick={refresh}>
        Refresh approval status
      </button>
    </>
  );
}
