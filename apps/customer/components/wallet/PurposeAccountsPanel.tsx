"use client";

import { useCallback, useEffect, useState } from "react";
import {
  PURPOSE_CATEGORY_LABELS,
  type PurposeAccount,
  type PurposeAccountCategory,
} from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";

const ALL_CATEGORIES = Object.keys(PURPOSE_CATEGORY_LABELS) as PurposeAccountCategory[];

function ugx(n: number) {
  return `UGX ${Math.round(n || 0).toLocaleString("en-UG")}`;
}

export function PurposeAccountsPanel() {
  const [accounts, setAccounts] = useState<PurposeAccount[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<"all" | "category_locked" | "monitor_only">("all");
  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Create form state
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [purposeNote, setPurposeNote] = useState("");
  const [mode, setMode] = useState<"category_locked" | "monitor_only">("category_locked");
  const [selectedCats, setSelectedCats] = useState<PurposeAccountCategory[]>(["groceries_household"]);
  const [monthlyLimit, setMonthlyLimit] = useState("500000");
  const [spenderIdentifier, setSpenderIdentifier] = useState("");

  // Per-account action forms
  const [fundAmount, setFundAmount] = useState<Record<string, string>>({});
  const [fundSource, setFundSource] = useState<Record<string, "wallet" | "mtn_momo" | "airtel_money">>({});
  const [fundPhone, setFundPhone] = useState<Record<string, string>>({});
  const [memberInput, setMemberInput] = useState<Record<string, string>>({});
  const [memberRole, setMemberRole] = useState<Record<string, "spender" | "funder" | "manager">>({});

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await api.listPurposeAccounts();
      setEnabled(res.enabled !== false);
      setAccounts(res.accounts ?? []);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function toggleCategory(cat: PurposeAccountCategory) {
    setSelectedCats((prev) => (prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("create");
    setErr(null);
    setNotice(null);
    try {
      await api.createPurposeAccount({
        name: name.trim(),
        purpose_note: purposeNote.trim() || undefined,
        restriction_mode: mode,
        allowed_categories: mode === "category_locked" ? selectedCats : [],
        monthly_limit_ugx: Number(monthlyLimit) || 500000,
        spender_identifier: spenderIdentifier.trim() || undefined,
      });
      setName("");
      setPurposeNote("");
      setSpenderIdentifier("");
      setShowCreate(false);
      setNotice("Purpose Account created.");
      await load();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function handleFund(acc: PurposeAccount) {
    const amount = Number(fundAmount[acc.id] || 0);
    if (!amount || amount < 1000) {
      setErr("Enter at least UGX 1,000 to fund.");
      return;
    }
    const source = fundSource[acc.id] ?? "wallet";
    setBusyId(`fund:${acc.id}`);
    setErr(null);
    setNotice(null);
    try {
      const res = await api.fundPurposeAccount(acc.id, {
        amount_ugx: amount,
        funding_source: source,
        phone_number: source === "wallet" ? undefined : fundPhone[acc.id]?.trim(),
      });
      setFundAmount((p) => ({ ...p, [acc.id]: "" }));
      setNotice(res.pending ? (res.message ?? "Approve the Mobile Money prompt on your phone.") : `Funded ${ugx(amount)} into ${acc.name}.`);
      await load();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function handleAddMember(acc: PurposeAccount) {
    const identifier = memberInput[acc.id]?.trim();
    if (!identifier) return;
    setBusyId(`mem:${acc.id}`);
    setErr(null);
    setNotice(null);
    try {
      const res = await api.addPurposeAccountMember(acc.id, {
        identifier,
        role: memberRole[acc.id] ?? "spender",
      });
      setMemberInput((p) => ({ ...p, [acc.id]: "" }));
      setNotice(`Added ${res.member.name} as ${res.member.role}.`);
      await load();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleFreeze(acc: PurposeAccount) {
    setBusyId(`freeze:${acc.id}`);
    setErr(null);
    try {
      await api.updatePurposeAccount(acc.id, { status: acc.status === "frozen" ? "active" : "frozen" });
      await load();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  const filtered = accounts.filter((a) => filterMode === "all" || a.restriction_mode === filterMode);

  if (!enabled) {
    return (
      <div className="rounded-2xl border border-ink/10 bg-surface-1 p-5 text-sm text-ink/70">
        Purpose Accounts are currently turned off by Admin.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="filter-bar" role="tablist" aria-label="Filter Purpose Accounts">
          {(
            [
              ["all", "All Accounts"],
              ["category_locked", "Category-locked"],
              ["monitor_only", "Monitor-only"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filterMode === key}
              onClick={() => setFilterMode(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="rounded-xl bg-ink px-4 py-2.5 text-sm font-semibold text-cream"
        >
          {showCreate ? "Close" : "New Purpose Account"}
        </button>
      </div>

      {notice ? (
        <div className="rounded-xl border border-gold/40 bg-surface-1 px-4 py-3 text-sm text-ink">{notice}</div>
      ) : null}
      {err ? (
        <div className="rounded-xl border border-ink/20 bg-surface-2 px-4 py-3 text-sm font-medium text-ink">{err}</div>
      ) : null}

      {showCreate ? (
        <form onSubmit={handleCreate} className="space-y-4 rounded-2xl border border-ink/10 bg-surface-1 p-5">
          <div className="text-base font-bold text-ink">Create Purpose Account</div>
          <p className="text-xs text-ink/70">
            Funds placed in a Purpose Account can only be spent inside Peebee (never withdrawn to cash or Mobile Money). You see every item purchased and its price; medical/Care payments stay treatment-private.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-semibold text-ink/80">
              <span>Account name</span>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Household Groceries or Junior School List"
                className="w-full rounded-xl px-3 py-2.5 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-ink/80">
              <span>Monthly cap (UGX)</span>
              <input
                type="number"
                min={10000}
                step={5000}
                value={monthlyLimit}
                onChange={(e) => setMonthlyLimit(e.target.value)}
                className="w-full rounded-xl px-3 py-2.5 text-sm"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-semibold text-ink/80">
              <span>Purpose note (optional)</span>
              <input
                value={purposeNote}
                onChange={(e) => setPurposeNote(e.target.value)}
                placeholder="e.g. Weekly food & home essentials only"
                className="w-full rounded-xl px-3 py-2.5 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-ink/80">
              <span>Invite spender (phone or email, optional)</span>
              <input
                value={spenderIdentifier}
                onChange={(e) => setSpenderIdentifier(e.target.value)}
                placeholder="+2567... or name@email.com"
                className="w-full rounded-xl px-3 py-2.5 text-sm"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-ink/80">Spending rule</div>
            <div className="filter-bar" role="radiogroup" aria-label="Spending rule">
              <button
                type="button"
                role="radio"
                aria-checked={mode === "category_locked"}
                onClick={() => setMode("category_locked")}
              >
                Category-locked
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={mode === "monitor_only"}
                onClick={() => setMode("monitor_only")}
              >
                Monitor-only (all Peebee)
              </button>
            </div>
          </div>

          {mode === "category_locked" ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-ink/80">Allowed Peebee categories</div>
              <div className="flex flex-wrap gap-2">
                {ALL_CATEGORIES.map((cat) => {
                  const active = selectedCats.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      aria-pressed={active}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                        active ? "bg-ink text-cream" : "bg-surface-2 text-ink/80"
                      }`}
                    >
                      {PURPOSE_CATEGORY_LABELS[cat]}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={busyId === "create"}
            className="rounded-xl bg-ink px-5 py-2.5 text-sm font-semibold text-cream disabled:opacity-50"
          >
            {busyId === "create" ? "Creating..." : "Create Purpose Account"}
          </button>
        </form>
      ) : null}

      {loading ? (
        <div className="rounded-2xl border border-ink/10 bg-surface-1 p-6 text-sm text-ink/60">Loading Purpose Accounts...</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-ink/10 bg-surface-1 p-6 text-sm text-ink/70">
          No Purpose Accounts yet. Create one to fund household items, school requirements, or monitored family spending inside Peebee.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((acc) => (
            <div key={acc.id} className="space-y-4 rounded-2xl border border-ink/10 bg-surface-1 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-ink">{acc.name}</h2>
                    <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-semibold text-ink/80">
                      {acc.restriction_mode === "category_locked" ? "Category-locked" : "Monitor-only"}
                    </span>
                    {acc.status === "frozen" ? (
                      <span className="rounded-full bg-gold/25 px-2.5 py-0.5 text-[11px] font-semibold text-ink">Frozen</span>
                    ) : null}
                  </div>
                  {acc.purpose_note ? <p className="mt-1 text-xs text-ink/70">{acc.purpose_note}</p> : null}
                  {acc.restriction_mode === "category_locked" && acc.allowed_categories.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {acc.allowed_categories.map((cat) => (
                        <span key={cat} className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] text-ink/80">
                          {PURPOSE_CATEGORY_LABELS[cat] ?? cat}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div className="text-right">
                  <div className="text-xl font-extrabold text-ink">{ugx(acc.balance_ugx)}</div>
                  <div className="text-xs text-ink/65">
                    Month spent: {ugx(acc.month_spent_ugx)} / {ugx(acc.monthly_limit_ugx)}
                  </div>
                  {acc.can_manage ? (
                    <button
                      type="button"
                      onClick={() => handleToggleFreeze(acc)}
                      disabled={busyId === `freeze:${acc.id}`}
                      className="mt-1.5 text-xs font-semibold text-ink underline"
                    >
                      {acc.status === "frozen" ? "Unfreeze account" : "Freeze account"}
                    </button>
                  ) : null}
                </div>
              </div>

              {acc.can_fund && acc.status === "active" ? (
                <div className="grid gap-2 sm:grid-cols-4">
                  <input
                    type="number"
                    min={1000}
                    placeholder="Amount (UGX)"
                    value={fundAmount[acc.id] ?? ""}
                    onChange={(e) => setFundAmount((p) => ({ ...p, [acc.id]: e.target.value }))}
                    className="rounded-xl px-3 py-2 text-sm"
                  />
                  <select
                    value={fundSource[acc.id] ?? "wallet"}
                    onChange={(e) =>
                      setFundSource((p) => ({ ...p, [acc.id]: e.target.value as "wallet" | "mtn_momo" | "airtel_money" }))
                    }
                    className="rounded-xl px-3 py-2 text-sm"
                  >
                    <option value="wallet">Peebee Wallet</option>
                    <option value="mtn_momo">MTN MoMo</option>
                    <option value="airtel_money">Airtel Money</option>
                  </select>
                  {(fundSource[acc.id] ?? "wallet") !== "wallet" ? (
                    <input
                      placeholder="Phone (+2567...)"
                      value={fundPhone[acc.id] ?? ""}
                      onChange={(e) => setFundPhone((p) => ({ ...p, [acc.id]: e.target.value }))}
                      className="rounded-xl px-3 py-2 text-sm"
                    />
                  ) : (
                    <div className="hidden sm:block" />
                  )}
                  <button
                    type="button"
                    onClick={() => handleFund(acc)}
                    disabled={busyId === `fund:${acc.id}`}
                    className="rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-cream disabled:opacity-50"
                  >
                    {busyId === `fund:${acc.id}` ? "Funding..." : "Fund account"}
                  </button>
                </div>
              ) : null}

              {acc.can_manage ? (
                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    placeholder="Add member (phone or email)"
                    value={memberInput[acc.id] ?? ""}
                    onChange={(e) => setMemberInput((p) => ({ ...p, [acc.id]: e.target.value }))}
                    className="rounded-xl px-3 py-2 text-sm"
                  />
                  <select
                    value={memberRole[acc.id] ?? "spender"}
                    onChange={(e) =>
                      setMemberRole((p) => ({ ...p, [acc.id]: e.target.value as "spender" | "funder" | "manager" }))
                    }
                    className="rounded-xl px-3 py-2 text-sm"
                  >
                    <option value="spender">Spender (Peebee spend only)</option>
                    <option value="funder">Funder & Monitor</option>
                    <option value="manager">Manager</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => handleAddMember(acc)}
                    disabled={busyId === `mem:${acc.id}`}
                    className="rounded-xl border border-ink/20 px-4 py-2 text-sm font-semibold text-ink"
                  >
                    Add member
                  </button>
                </div>
              ) : null}

              {acc.transactions.length > 0 ? (
                <div className="space-y-2 border-t border-ink/10 pt-3">
                  <div className="text-xs font-bold uppercase tracking-wide text-ink/60">Activity & Itemized Receipts</div>
                  <div className="space-y-2">
                    {acc.transactions.slice(0, 8).map((tx) => (
                      <div key={tx.id} className="rounded-xl bg-surface-2 p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-semibold text-ink">
                            {tx.merchant_name || tx.tx_type.replace(/_/g, " ")}{" "}
                            {tx.category ? (
                              <span className="font-normal text-ink/65">
                                · {PURPOSE_CATEGORY_LABELS[tx.category] ?? tx.category}
                              </span>
                            ) : null}
                          </div>
                          <div className="font-bold text-ink">
                            {tx.tx_type === "spend" || tx.tx_type === "return_to_funder" ? "-" : "+"}
                            {ugx(tx.amount_ugx)}
                          </div>
                        </div>
                        <div className="mt-0.5 text-[11px] text-ink/65">
                          By {tx.actor_name} · {tx.receipt_ref ?? tx.id}
                        </div>
                        {tx.is_medical_private ? (
                          <div className="mt-1 text-[11px] italic text-ink/65">
                            Medical/Care payment — treatment details kept private.
                          </div>
                        ) : tx.items.length > 0 ? (
                          <ul className="mt-2 space-y-1 border-t border-ink/10 pt-1.5">
                            {tx.items.map((it) => (
                              <li key={it.id} className="flex items-center justify-between text-[11px] text-ink/85">
                                <span>
                                  {it.quantity} × {it.item_name}
                                </span>
                                <span className="font-semibold">{ugx(it.line_total_ugx)}</span>
                              </li>
                            ))}
                          </ul>
                        ) : tx.note ? (
                          <div className="mt-1 text-[11px] text-ink/70">{tx.note}</div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
