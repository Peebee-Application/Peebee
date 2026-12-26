"use client";
import { useEffect, useRef, useState } from "react";
import { isPracticeMode, type SchoolTuitionRecord, type SchoolTuitionReceipt, type SchoolTuitionPaymentIntent } from "@peebee/shared";
import { api, getStoredToken, TOKEN_KEY } from "../../../lib/api";
import { isCustomerUiPractice } from "../../../lib/practice/mode";

const money = (n: number) => "UGX " + n.toLocaleString("en-UG");
type PayMethod = "wallet" | "mtn_momo" | "airtel_money" | "card";

function downloadReceipt(record: SchoolTuitionRecord, receipt: SchoolTuitionReceipt) {
  const lines = [
    "SCHOOL TUITION PAYMENT RECEIPT",
    record.schoolName,
    record.label,
    record.termLabel,
    "Receipt: " + receipt.id,
    "Amount: " + money(receipt.amountUgx),
    "Paid (UTC): " + receipt.paidAt,
    receipt.reconciled ? "Reconciled ledger debit" : "Requires reconciliation",
    receipt.refund ? "Reversal: " + receipt.refund.status : "No reversal recorded",
  ];
  const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "school-tuition-" + receipt.id + ".txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function MySchoolTuition({ kind }: { kind: SchoolTuitionRecord["payerKind"] }) {
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [methods, setMethods] = useState<Record<string, PayMethod>>({});
  const [phones, setPhones] = useState<Record<string, string>>({});
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [intents, setIntents] = useState<SchoolTuitionPaymentIntent[]>([]);
  const [env, setEnv] = useState<"live" | "sandbox" | null>(null);
  const pending = useRef<Record<string, { id: string; amount: number; balance: number; revision: number; method: PayMethod }>>({});
  const [rows, setRows] = useState<SchoolTuitionRecord[]>([]);
  const scope = useRef<string | null>(null);
  const seq = useRef(0);

  async function load() {
    const n = ++seq.current;
    const token = getStoredToken();
    if (token !== scope.current) {
      scope.current = token;
      setRows([]);
      setIntents([]);
      setEnv(null);
      setMethods({});
      setPhones({});
      setAmounts({});
      setChecks({});
      pending.current = {};
      setMessage("");
    }
    if (!token || isPracticeMode() || isCustomerUiPractice()) {
      setRows([]);
      setIntents([]);
      return;
    }
    try {
      const [r, iRes] = await Promise.all([
        api.mySchoolTuition(),
        api.myTuitionPaymentIntents().catch(() => null),
      ]);
      if (n === seq.current && getStoredToken() === token && !isPracticeMode() && !isCustomerUiPractice()) {
        setRows(r.ready ? r.records.filter((x) => x.payerKind === kind) : []);
        if (iRes?.ready) {
          setIntents(iRes.intents);
          setEnv(iRes.environment);
        } else {
          setIntents([]);
          setEnv(null);
        }
      }
    } catch {
      if (n === seq.current) setRows([]);
    }
  }

  useEffect(() => {
    void load();
    const f = () => void load();
    const reset = (e: StorageEvent) => {
      if (e.key === TOKEN_KEY || e.key === null) {
        setRows([]);
        void load();
      }
    };
    window.addEventListener("focus", f);
    window.addEventListener("storage", reset);
    const t = setInterval(f, 30000);
    return () => {
      seq.current++;
      window.removeEventListener("focus", f);
      window.removeEventListener("storage", reset);
      clearInterval(t);
    };
  }, [kind]);

  async function pay(r: SchoolTuitionRecord) {
    if (!env || busy || !checks[r.id] || !r.settlementEnabled || !r.balanceUgx) return;
    const amount = Number(amounts[r.id]);
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > r.balanceUgx || (r.finalBalanceOnly && amount !== r.balanceUgx)) return;
    const method: PayMethod = env === "live" ? "wallet" : methods[r.id] ?? "wallet";
    const token = getStoredToken();
    const previous = pending.current[r.id];
    const req =
      previous && previous.amount === amount && previous.balance === r.balanceUgx && previous.revision === r.revision && previous.method === method
        ? previous
        : { id: crypto.randomUUID(), amount, balance: r.balanceUgx, revision: r.revision, method };
    pending.current[r.id] = req;
    setBusy(true);
    setMessage("");
    try {
      if (env === "live" || method !== "wallet") {
        const res = await api.payTuitionObligationIntent(r.id, {
          revision: r.revision,
          amountUgx: amount,
          expectedBalanceUgx: r.balanceUgx,
          method,
          ...(phones[r.id]?.trim() ? { payerPhone: phones[r.id].trim() } : {}),
          requestId: req.id,
          confirmed: true,
        });
        if (getStoredToken() !== token) return;
        if (res.intent.status === "verified") {
          setMessage("Tuition payment verified and receipt recorded.");
          delete pending.current[r.id];
          setAmounts({ ...amounts, [r.id]: "" });
        } else {
          setMessage(`Payment intent submitted (${res.intent.status}). Balance updates only after authoritative rail verification.`);
        }
      } else {
        const result = await api.schoolTuitionPay(r.id, r.revision, amount, r.balanceUgx, req.id);
        if (getStoredToken() !== token) return;
        setMessage(result.receipt.reconciled ? "Tuition receipt reconciled." : "Receipt requires reconciliation. Do not pay again.");
        if (result.receipt.reconciled) {
          delete pending.current[r.id];
          setAmounts({ ...amounts, [r.id]: "" });
        }
      }
    } catch {
      if (getStoredToken() === token) setMessage("Payment not confirmed. Refresh the receipt and balance before retrying.");
    } finally {
      setBusy(false);
      setChecks({});
      await load();
    }
  }

  if (isPracticeMode() || isCustomerUiPractice() || getStoredToken() !== scope.current || !rows.length) return null;

  return (
    <section className="rounded-2xl border p-4 space-y-3">
      <h2 className="font-bold">My school tuition</h2>
      <p className="text-sm">
        Private tuition obligations issued by your verified school. Tuition payments are recorded separately from
        institutional subscriptions and course purchases; balance is credited only after authoritative verification.
      </p>
      {message && <p role="status">{message}</p>}
      {rows.map((r) => {
        const method: PayMethod = env === "live" ? "wallet" : methods[r.id] ?? "wallet";
        const obIntents = intents.filter((i) => i.obligationId === r.id);
        return (
          <article className="border-t pt-3 space-y-2" key={r.id}>
            <p className="font-semibold">
              {r.schoolName} · {r.label}
            </p>
            <p>
              {r.learnerRef} · {r.termLabel}
            </p>
            <p>
              Gross {money(r.grossUgx)} · waiver {money(r.waiverUgx)}
            </p>
            <p>{r.status === "void" ? "Voided by school" : money(r.netUgx) + " · due " + r.dueDay}</p>
            {r.settlementReady && (
              <>
                <p>Outstanding: {money(r.balanceUgx ?? r.netUgx)}</p>
                {r.receipts?.map((x) => (
                  <div className="border-t pt-2" key={x.id}>
                    <p>
                      {money(x.amountUgx)} · {x.reconciled ? "Reconciled receipt" : "Needs reconciliation"}
                    </p>
                    <p className="text-xs break-all">{x.id}</p>
                    {x.reconciled && (
                      <button className="rounded-xl border p-2 text-xs" onClick={() => downloadReceipt(r, x)}>
                        Download receipt
                      </button>
                    )}
                    {x.refund && (
                      <p>
                        Reversal {x.refund.status}
                        {x.refund.status === "approved" && (x.refund.reconciled ? " · reconciled" : " · needs reconciliation")}
                      </p>
                    )}
                  </div>
                ))}
              </>
            )}
            {!!obIntents.length && (
              <div className="border-t pt-2 text-xs space-y-1">
                <p className="font-semibold">Payment rail attempts</p>
                {obIntents.map((it) => (
                  <p key={it.id}>
                    {money(it.amountUgx)} via {it.method} · {it.status}
                    {it.providerRef ? ` · ref ${it.providerRef}` : ""}
                  </p>
                ))}
              </div>
            )}
            {env && r.settlementEnabled && !!r.balanceUgx && (
              <div className="space-y-2">
                {r.finalBalanceOnly && <p>Pay the remaining balance in full; the installment limit has been reached.</p>}
                <label className="block text-sm">
                  Payment method
                  <select
                    className="mt-1 w-full rounded-xl border p-2.5"
                    value={method}
                    onChange={(e) => setMethods({ ...methods, [r.id]: e.target.value as PayMethod })}
                  >
                    <option value="wallet">Peebee Personal Wallet</option>
                    {env === "sandbox" && <>
                      <option value="mtn_momo">MTN Mobile Money (simulation)</option>
                      <option value="airtel_money">Airtel Money (simulation)</option>
                      <option value="card">Card (simulation)</option>
                    </>}
                  </select>
                </label>
                {(method === "mtn_momo" || method === "airtel_money") && (
                  <label className="block text-sm">
                    Mobile money phone
                    <input
                      type="tel"
                      placeholder="+2567..."
                      className="mt-1 w-full rounded-xl border p-2.5"
                      value={phones[r.id] ?? ""}
                      onChange={(e) => setPhones({ ...phones, [r.id]: e.target.value })}
                    />
                  </label>
                )}
                <label className="block text-sm">
                  Amount UGX
                  <input
                    inputMode="numeric"
                    type="number"
                    min={1}
                    max={r.balanceUgx}
                    className="mt-1 w-full rounded-xl border p-2.5"
                    value={amounts[r.id] ?? ""}
                    onChange={(e) => {
                      setAmounts({ ...amounts, [r.id]: e.target.value });
                      setChecks({ ...checks, [r.id]: false });
                    }}
                  />
                </label>
                <label className="flex gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={!!checks[r.id]}
                    onChange={(e) => setChecks({ ...checks, [r.id]: e.target.checked })}
                  />
                  Confirm this exact tuition payment amount and rail.
                </label>
                <button
                  disabled={
                    busy ||
                    !checks[r.id] ||
                    !Number.isSafeInteger(Number(amounts[r.id])) ||
                    Number(amounts[r.id]) <= 0 ||
                    Number(amounts[r.id]) > r.balanceUgx ||
                    (r.finalBalanceOnly && Number(amounts[r.id]) !== r.balanceUgx)
                  }
                  className="rounded-xl bg-gold text-black p-3 text-sm font-semibold disabled:opacity-50"
                  onClick={() => void pay(r)}
                >
                  Pay tuition ({method.replace("_", " ")})
                </button>
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
