"use client";

import { useState } from "react";

type TabKey = "cashbook" | "passbook" | "ussd";
type FlowKind = "business_spend" | "business_sale" | "household_draw";

interface LocalEntry {
  id: string;
  flowKind: FlowKind;
  amountUgx: number;
  note: string;
  entryDate: string;
}

const FLOW_LABELS: Record<FlowKind, string> = {
  business_spend: "Business Spend",
  business_sale: "Sale / Income",
  household_draw: "Household Use",
};

const fmtUgx = (n: number) => `UGX ${n.toLocaleString("en-US")}`;

export default function ClarionEnterpriseToolsPage() {
  const [tab, setTab] = useState<TabKey>("cashbook");

  // 3-Button Daily Cashbook state (local rehearsal until backend switch is enabled)
  const [flowKind, setFlowKind] = useState<FlowKind>("business_sale");
  const [amountInput, setAmountInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [entries, setEntries] = useState<LocalEntry[]>([]);

  // USSD PIN state
  const [pin, setPin] = useState("");
  const [locale, setLocale] = useState("en");
  const [pinMessage, setPinMessage] = useState<string | null>(null);

  const totals = entries.reduce(
    (acc, e) => {
      if (e.flowKind === "business_spend") acc.spend += e.amountUgx;
      else if (e.flowKind === "business_sale") acc.sales += e.amountUgx;
      else acc.home += e.amountUgx;
      return acc;
    },
    { spend: 0, sales: 0, home: 0 },
  );
  const margin = totals.sales - totals.spend;
  const netRetained = margin - totals.home;

  function addCashbookEntry() {
    const amountUgx = Math.round(Number(amountInput));
    if (!Number.isSafeInteger(amountUgx) || amountUgx <= 0) return;
    setEntries((prev) => [
      {
        id: `local-${Date.now()}`,
        flowKind,
        amountUgx,
        note: noteInput.trim(),
        entryDate: new Date().toISOString().slice(0, 10),
      },
      ...prev,
    ]);
    setAmountInput("");
    setNoteInput("");
  }

  async function saveUssdPin() {
    setPinMessage(null);
    if (!/^\d{4,6}$/.test(pin)) {
      setPinMessage("PIN must be 4 to 6 digits.");
      return;
    }
    try {
      const res = await fetch("/v1/clarion/ussd/pin", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin, preferredLocale: locale }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setPinMessage(data.message ?? "Could not update PIN.");
        return;
      }
      setPin("");
      setPinMessage("USSD PIN saved.");
    } catch {
      setPinMessage("Network unavailable.");
    }
  }

  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-24 pt-6">
      <h1 className="page-title">Enterprise Tools</h1>

      <div className="filter-bar mt-4" role="tablist" aria-label="Enterprise tools">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "cashbook"}
          data-active={tab === "cashbook"}
          onClick={() => setTab("cashbook")}
        >
          Cashbook
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "passbook"}
          data-active={tab === "passbook"}
          onClick={() => setTab("passbook")}
        >
          Passbook
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "ussd"}
          data-active={tab === "ussd"}
          onClick={() => setTab("ussd")}
        >
          USSD PIN
        </button>
      </div>

      {tab === "cashbook" && (
        <section className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-[var(--surface-1)] p-3">
              <div className="text-xs opacity-70">Sales</div>
              <div className="mt-1 text-sm font-semibold">{fmtUgx(totals.sales)}</div>
            </div>
            <div className="rounded-xl bg-[var(--surface-1)] p-3">
              <div className="text-xs opacity-70">Spend</div>
              <div className="mt-1 text-sm font-semibold">{fmtUgx(totals.spend)}</div>
            </div>
            <div className="rounded-xl bg-[var(--surface-1)] p-3">
              <div className="text-xs opacity-70">Home Use</div>
              <div className="mt-1 text-sm font-semibold">{fmtUgx(totals.home)}</div>
            </div>
            <div className="rounded-xl bg-[var(--surface-1)] p-3">
              <div className="text-xs opacity-70">Net Kept</div>
              <div className="mt-1 text-sm font-semibold">{fmtUgx(netRetained)}</div>
            </div>
          </div>

          <div className="filter-bar" role="radiogroup" aria-label="Entry type">
            {(["business_sale", "business_spend", "household_draw"] as FlowKind[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={flowKind === k}
                data-active={flowKind === k}
                onClick={() => setFlowKind(k)}
              >
                {FLOW_LABELS[k]}
              </button>
            ))}
          </div>

          <div className="field-box flex items-center gap-2 rounded-xl px-3 py-2">
            <span className="text-sm font-medium opacity-70">UGX</span>
            <input
              type="number"
              inputMode="numeric"
              min="1"
              placeholder="Amount"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              aria-label="Amount in UGX"
            />
          </div>

          <div className="field-box rounded-xl px-3 py-2">
            <input
              type="text"
              placeholder="Short note (optional)"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              aria-label="Entry note"
            />
          </div>

          <button
            type="button"
            className="w-full rounded-xl bg-[var(--gold)] py-3 text-sm font-semibold text-[var(--ink)]"
            onClick={addCashbookEntry}
          >
            Log {FLOW_LABELS[flowKind]}
          </button>

          {entries.length > 0 && (
            <ul className="space-y-2">
              {entries.map((e) => (
                <li key={e.id} className="flex items-center justify-between rounded-xl bg-[var(--surface-1)] px-3 py-2 text-sm">
                  <div>
                    <div className="font-medium">{FLOW_LABELS[e.flowKind]}</div>
                    <div className="text-xs opacity-70">{e.note || e.entryDate}</div>
                  </div>
                  <div className="font-semibold">{fmtUgx(e.amountUgx)}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === "passbook" && (
        <section className="mt-5 space-y-3 rounded-xl bg-[var(--surface-1)] p-4 text-sm">
          <div className="font-semibold">External Loan Passbook</div>
          <p className="opacity-80">
            Track externally held revolving loans (principal, grace period end date, pro-rated annual interest, and dual-confirmed repayments). Records here are informational and never held in Peebee custody.
          </p>
        </section>
      )}

      {tab === "ussd" && (
        <section className="mt-5 space-y-4">
          <div className="field-box rounded-xl px-3 py-2">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              placeholder="4 to 6 digit USSD PIN"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/[^\d]/g, ""))}
              aria-label="USSD PIN"
            />
          </div>

          <div className="filter-bar" role="radiogroup" aria-label="Preferred USSD language">
            {[
              { code: "en", label: "English" },
              { code: "lg", label: "Luganda" },
              { code: "nyn", label: "Runyankole" },
              { code: "luo", label: "Luo" },
              { code: "teo", label: "Ateso" },
            ].map((l) => (
              <button
                key={l.code}
                type="button"
                role="radio"
                aria-checked={locale === l.code}
                data-active={locale === l.code}
                onClick={() => setLocale(l.code)}
              >
                {l.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="w-full rounded-xl bg-[var(--gold)] py-3 text-sm font-semibold text-[var(--ink)]"
            onClick={() => void saveUssdPin()}
          >
            Save USSD PIN
          </button>

          {pinMessage && <p className="text-sm">{pinMessage}</p>}
        </section>
      )}
    </main>
  );
}
