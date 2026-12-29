"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CLEARANCE_MODE_LABELS,
  type ClearanceMode,
  type ClearanceRequest,
  type PurposeAccount,
} from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";

const ALL_MODES = Object.keys(CLEARANCE_MODE_LABELS) as ClearanceMode[];

function ugx(n: number) {
  return `UGX ${Math.round(n || 0).toLocaleString("en-UG")}`;
}

export function ClearanceRequestsPanel() {
  const [tab, setTab] = useState<"incoming" | "outgoing" | "new">("incoming");
  const [enabled, setEnabled] = useState(true);
  const [allowedModes, setAllowedModes] = useState<string[]>(ALL_MODES);
  const [incoming, setIncoming] = useState<ClearanceRequest[]>([]);
  const [outgoing, setOutgoing] = useState<ClearanceRequest[]>([]);
  const [purposeAccounts, setPurposeAccounts] = useState<PurposeAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Payment source per incoming request
  const [paySource, setPaySource] = useState<Record<string, "wallet" | "purpose_account" | "mtn_momo" | "airtel_money">>({});
  const [payPurposeId, setPayPurposeId] = useState<Record<string, string>>({});
  const [payPhone, setPayPhone] = useState<Record<string, string>>({});

  // New request draft
  const [payerIdentifier, setPayerIdentifier] = useState("");
  const [mode, setMode] = useState<ClearanceMode>("list");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [merchantOrFacility, setMerchantOrFacility] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [note, setNote] = useState("");
  const [itemsText, setItemsText] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [cRes, pRes] = await Promise.all([
        api.listClearanceRequests(),
        api.listPurposeAccounts().catch(() => ({ enabled: false, accounts: [] as PurposeAccount[] })),
      ]);
      setEnabled(cRes.enabled !== false);
      setAllowedModes(cRes.allowed_modes ?? ALL_MODES);
      setIncoming(cRes.incoming ?? []);
      setOutgoing(cRes.outgoing ?? []);
      setPurposeAccounts(pRes.accounts ?? []);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("create");
    setErr(null);
    setNotice(null);
    try {
      // Parse optional one-item-per-line list: "Exercise Books x 6 @ 2500" or simple "Exercise Books"
      const parsedItems = itemsText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const m = line.match(/^(.+?)(?:\s*[x×]\s*(\d+(?:\.\d+)?))?(?:\s*@\s*(\d+))?$/i);
          const name = (m?.[1] ?? line).trim();
          const quantity = m?.[2] ? Number(m[2]) : 1;
          const unit_price_ugx = m?.[3] ? Number(m[3]) : 0;
          return { name, quantity, unit_price_ugx, line_total_ugx: Math.round(quantity * unit_price_ugx) };
        });

      const res = await api.createClearanceRequest({
        payer_identifier: payerIdentifier.trim(),
        mode,
        title: title.trim(),
        amount_ugx: Number(amount),
        merchant_or_facility_name: merchantOrFacility.trim() || undefined,
        delivery_address: deliveryAddress.trim() || undefined,
        note: note.trim() || undefined,
        items: parsedItems,
      });
      setPayerIdentifier("");
      setTitle("");
      setAmount("");
      setMerchantOrFacility("");
      setDeliveryAddress("");
      setNote("");
      setItemsText("");
      setNotice(`Sent "${title.trim()}" to ${res.payer_name} for clearance.`);
      setTab("outgoing");
      await load();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function handlePay(req: ClearanceRequest) {
    const source = paySource[req.id] ?? "wallet";
    setBusyId(`pay:${req.id}`);
    setErr(null);
    setNotice(null);
    try {
      const res = await api.payClearanceRequest(req.id, {
        payment_source: source,
        purpose_account_id: source === "purpose_account" ? (payPurposeId[req.id] || purposeAccounts[0]?.id) : undefined,
        phone_number: source === "mtn_momo" || source === "airtel_money" ? payPhone[req.id]?.trim() : undefined,
      });
      setNotice(
        res.pending
          ? (res.message ?? "Authorize the Mobile Money prompt on your phone.")
          : `Cleared & paid ${ugx(req.amount_ugx)} (${res.receipt_ref})${res.order_dispatched ? " — rider dispatch is now active!" : "."}`,
      );
      await load();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDecline(req: ClearanceRequest) {
    setBusyId(`dec:${req.id}`);
    setErr(null);
    try {
      await api.declineClearanceRequest(req.id);
      setNotice("Clearance request declined.");
      await load();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancel(req: ClearanceRequest) {
    setBusyId(`can:${req.id}`);
    setErr(null);
    try {
      await api.cancelClearanceRequest(req.id);
      setNotice("Clearance request cancelled.");
      await load();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  if (!enabled) {
    return (
      <div className="rounded-2xl border border-ink/10 bg-surface-1 p-5 text-sm text-ink/70">
        Send for Clearance is currently turned off by Admin.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="filter-bar" role="tablist" aria-label="Clearance views">
        <button type="button" role="tab" aria-selected={tab === "incoming"} onClick={() => setTab("incoming")}>
          Incoming to Clear ({incoming.filter((r) => r.status === "pending").length})
        </button>
        <button type="button" role="tab" aria-selected={tab === "outgoing"} onClick={() => setTab("outgoing")}>
          Sent by Me ({outgoing.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === "new"} onClick={() => setTab("new")}>
          Send for Clearance
        </button>
      </div>

      {notice ? <div className="rounded-xl border border-gold/40 bg-surface-1 px-4 py-3 text-sm text-ink">{notice}</div> : null}
      {err ? <div className="rounded-xl border border-ink/20 bg-surface-2 px-4 py-3 text-sm font-medium text-ink">{err}</div> : null}

      {tab === "new" ? (
        <form onSubmit={handleCreate} className="space-y-4 rounded-2xl border border-ink/10 bg-surface-1 p-5">
          <div className="text-base font-bold text-ink">Send a list, order, ride, booking, or care fee for clearance</div>
          <p className="text-xs text-ink/70">
            Works across Peebee Lists, Buy, Eat, Ride, Spaces, Learn, and Care. Once cleared & paid, shopping lists and orders are taken on as paid orders for rider dispatch. Medical details stay private by default.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-semibold text-ink/80">
              <span>Mode</span>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as ClearanceMode)}
                className="w-full rounded-xl px-3 py-2.5 text-sm"
              >
                {ALL_MODES.filter((m) => allowedModes.includes(m)).map((m) => (
                  <option key={m} value={m}>
                    {CLEARANCE_MODE_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-ink/80">
              <span>Send to (Peebee phone or email)</span>
              <input
                required
                value={payerIdentifier}
                onChange={(e) => setPayerIdentifier(e.target.value)}
                placeholder="+2567... or parent@email.com"
                className="w-full rounded-xl px-3 py-2.5 text-sm"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-semibold text-ink/80">
              <span>Title</span>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Term 2 School List or Mulago Lab Test"
                className="w-full rounded-xl px-3 py-2.5 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-ink/80">
              <span>Total amount (UGX)</span>
              <input
                required
                type="number"
                min={500}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 120000"
                className="w-full rounded-xl px-3 py-2.5 text-sm"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-semibold text-ink/80">
              <span>Merchant / Clinic / School (optional)</span>
              <input
                value={merchantOrFacility}
                onChange={(e) => setMerchantOrFacility(e.target.value)}
                placeholder="e.g. Aristoc Booklex or Case Hospital"
                className="w-full rounded-xl px-3 py-2.5 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-ink/80">
              <span>Delivery address (optional)</span>
              <input
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="e.g. Makerere University, Lumumba Hall"
                className="w-full rounded-xl px-3 py-2.5 text-sm"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs font-semibold text-ink/80">
            <span>Shopping list items (optional — one per line, e.g. &quot;Exercise Books x 6 @ 2500&quot;)</span>
            <textarea
              rows={3}
              value={itemsText}
              onChange={(e) => setItemsText(e.target.value)}
              placeholder={"Exercise Books x 6 @ 2500\nMathematical Set x 1 @ 15000"}
              className="w-full rounded-xl px-3 py-2 text-sm"
            />
          </label>

          <label className="block space-y-1 text-xs font-semibold text-ink/80">
            <span>Note to payer (optional)</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Needed before Monday morning"
              className="w-full rounded-xl px-3 py-2.5 text-sm"
            />
          </label>

          <button
            type="submit"
            disabled={busyId === "create"}
            className="rounded-xl bg-ink px-5 py-2.5 text-sm font-semibold text-cream disabled:opacity-50"
          >
            {busyId === "create" ? "Sending..." : "Send for Clearance"}
          </button>
        </form>
      ) : loading ? (
        <div className="rounded-2xl border border-ink/10 bg-surface-1 p-6 text-sm text-ink/60">Loading clearance requests...</div>
      ) : tab === "incoming" ? (
        incoming.length === 0 ? (
          <div className="rounded-2xl border border-ink/10 bg-surface-1 p-6 text-sm text-ink/70">
            No incoming clearance requests right now.
          </div>
        ) : (
          <div className="space-y-4">
            {incoming.map((req) => {
              const source = paySource[req.id] ?? "wallet";
              return (
                <div key={req.id} className="space-y-3 rounded-2xl border border-ink/10 bg-surface-1 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-semibold text-ink/80">
                          {CLEARANCE_MODE_LABELS[req.mode] ?? req.mode}
                        </span>
                        <span className="text-[11px] font-semibold uppercase text-ink/60">{req.status}</span>
                      </div>
                      <h2 className="mt-1 text-base font-bold text-ink">{req.title}</h2>
                      <div className="text-xs text-ink/70">
                        From <strong>{req.requester_name ?? "Peebee user"}</strong>
                        {req.merchant_or_facility_name ? ` · ${req.merchant_or_facility_name}` : ""}
                        {req.delivery_address ? ` · Deliver to: ${req.delivery_address}` : ""}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-extrabold text-ink">{ugx(req.amount_ugx)}</div>
                      {req.receipt_ref ? <div className="text-[11px] text-ink/60">{req.receipt_ref}</div> : null}
                    </div>
                  </div>

                  {req.is_medical_private ? (
                    <div className="rounded-xl bg-surface-2 px-3 py-2 text-xs italic text-ink/70">
                      Medical/Care clearance — clinical details kept private.
                    </div>
                  ) : req.items.length > 0 ? (
                    <ul className="space-y-1 rounded-xl bg-surface-2 p-3 text-xs">
                      {req.items.map((it, idx) => (
                        <li key={idx} className="flex items-center justify-between text-ink/85">
                          <span>
                            {it.quantity} × {it.name}
                          </span>
                          {it.line_total_ugx > 0 ? <span className="font-semibold">{ugx(it.line_total_ugx)}</span> : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {req.status === "pending" ? (
                    <div className="grid gap-2 pt-1 sm:grid-cols-4">
                      <select
                        value={source}
                        onChange={(e) =>
                          setPaySource((p) => ({
                            ...p,
                            [req.id]: e.target.value as "wallet" | "purpose_account" | "mtn_momo" | "airtel_money",
                          }))
                        }
                        className="rounded-xl px-3 py-2 text-sm"
                      >
                        <option value="wallet">Peebee Wallet</option>
                        {purposeAccounts.length > 0 ? <option value="purpose_account">Purpose Account</option> : null}
                        <option value="mtn_momo">MTN MoMo</option>
                        <option value="airtel_money">Airtel Money</option>
                      </select>

                      {source === "purpose_account" ? (
                        <select
                          value={payPurposeId[req.id] ?? purposeAccounts[0]?.id ?? ""}
                          onChange={(e) => setPayPurposeId((p) => ({ ...p, [req.id]: e.target.value }))}
                          className="rounded-xl px-3 py-2 text-sm"
                        >
                          {purposeAccounts.map((pa) => (
                            <option key={pa.id} value={pa.id}>
                              {pa.name} ({ugx(pa.balance_ugx)})
                            </option>
                          ))}
                        </select>
                      ) : source === "mtn_momo" || source === "airtel_money" ? (
                        <input
                          placeholder="Phone (+2567...)"
                          value={payPhone[req.id] ?? ""}
                          onChange={(e) => setPayPhone((p) => ({ ...p, [req.id]: e.target.value }))}
                          className="rounded-xl px-3 py-2 text-sm"
                        />
                      ) : (
                        <div className="hidden sm:block" />
                      )}

                      <button
                        type="button"
                        disabled={busyId === `pay:${req.id}`}
                        onClick={() => handlePay(req)}
                        className="rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-cream disabled:opacity-50"
                      >
                        {busyId === `pay:${req.id}` ? "Paying..." : "Clear & Pay"}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `dec:${req.id}`}
                        onClick={() => handleDecline(req)}
                        className="rounded-xl border border-ink/20 px-4 py-2 text-sm font-semibold text-ink disabled:opacity-50"
                      >
                        Decline
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )
      ) : outgoing.length === 0 ? (
        <div className="rounded-2xl border border-ink/10 bg-surface-1 p-6 text-sm text-ink/70">
          You have not sent any clearance requests yet.
        </div>
      ) : (
        <div className="space-y-3">
          {outgoing.map((req) => (
            <div key={req.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink/10 bg-surface-1 p-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-semibold text-ink/80">
                    {CLEARANCE_MODE_LABELS[req.mode] ?? req.mode}
                  </span>
                  <span className="text-[11px] font-semibold uppercase text-ink/60">{req.status}</span>
                </div>
                <div className="mt-1 text-sm font-bold text-ink">{req.title}</div>
                <div className="text-xs text-ink/70">
                  Sent to <strong>{req.payer_name ?? "Peebee user"}</strong> · {ugx(req.amount_ugx)}
                  {req.receipt_ref ? ` · Ref: ${req.receipt_ref}` : ""}
                </div>
              </div>
              {req.status === "pending" ? (
                <button
                  type="button"
                  disabled={busyId === `can:${req.id}`}
                  onClick={() => handleCancel(req)}
                  className="rounded-xl border border-ink/20 px-3.5 py-1.5 text-xs font-semibold text-ink"
                >
                  Cancel
                </button>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
