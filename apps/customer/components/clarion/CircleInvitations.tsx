"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookUser, Check, ChevronRight, Search } from "lucide-react";
import type { WalletContact } from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";
import { canPickGuestContact, pickGuestContact } from "../../lib/celebration-contact";
import { contactInputError } from "../../lib/wallet-contact";
import { CcNativeCheckbox, CcNativeSelect } from "./circles/native";

const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";

type SelectedRecipient =
  | { kind: "user"; recipientId: string; name: string; maskedPhone: string }
  | { kind: "code"; accountCode: string };

/** This is an in-app private invitation: no public link or phone is exposed. */
export function CircleInvitationInbox({ onAccepted }: { onAccepted: (circleId: string) => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.circleInvitationInbox>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [consent, setConsent] = useState<Record<string, boolean>>({});
  const load = useCallback(() => api.circleInvitationInbox().then(setData).catch(() => setData(null)), []);
  useEffect(() => { void load(); }, [load]);
  if (!data?.enabled || !data.invitations.length) return null;
  async function respond(id: string, accept: boolean) {
    setBusy(true); setError("");
    try {
      const result = await api.circleInvitationRespond(id, accept, consent[id]);
      await load();
      if (result.circleId) onAccepted(result.circleId);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <section className="clm-panel" aria-label="Private Circle invitations"><strong>Circle invitations</strong>{error && <p role="alert">{error}</p>}{data.invitations.map((i) => <div className="clm-agenda-card" key={i.id}><strong>{i.circle_name}</strong><span>Invited by {i.inviter_name} as {i.role === "admin" ? "finance officer" : "member"}.</span>{i.role === "admin" && <small>Officers independently review financial decisions. An invitation is not permission to move money.</small>}{i.enrollmentRules && <div className="clm-stack"><strong>Prospective offline enrollment · identity reviewed online</strong><span>{i.enrollmentRules.name}: UGX {i.enrollmentRules.sharePrice} per share, loans up to {i.enrollmentRules.maxLoanMultiple}× paid shares, reserve UGX {i.enrollmentRules.reserveAmount}, {i.enrollmentRules.interestBps / 100}% one-time interest, {i.enrollmentRules.loanTermDays} days to repay, {i.enrollmentRules.approvalCount} independent loan approvals{i.enrollmentRules.requireLeadership ? ", including an elected leadership or treasury officer with a finance mandate" : ""}. Up to {i.enrollmentRules.maxInstallments ?? 1} repayment installments; no automatic penalties. Share-out follows confirmed holdings at closure. {(i.enrollmentRules.fineRules ?? []).length ? "Optional assessed fines: " + i.enrollmentRules.fineRules!.map((r) => r.label + " UGX " + r.amount_ugx).join("; ") + ". Two independent approvals; net confirmed income enters proportional share-out, not new shares." : "No agreed fines."}</span>{i.enrollmentRules.available ? <label><CcNativeCheckbox checked={!!consent[i.id]} onChange={(e) => setConsent((v) => ({ ...v, [i.id]: e.target.checked }))} /> I willingly join this private Circle and accept these cycle rules.</label> : <small>These cycle rules are no longer open. Decline or request a fresh invitation.</small>}</div>}<div className="clm-hero-row"><button className="clr-btn" disabled={busy || (!!i.enrollmentRules && (!i.enrollmentRules.available || !consent[i.id]))} onClick={() => void respond(i.id, true)}>Accept invitation</button><button className="clr-btn" disabled={busy} onClick={() => void respond(i.id, false)}>Decline</button></div></div>)}</section>;
}

export function CircleInviteManager({ circleId }: { circleId: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.circleInvitations>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [contacts, setContacts] = useState<WalletContact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<SelectedRecipient | null>(null);
  const [role, setRole] = useState<"member" | "admin">("member");
  const [busy, setBusy] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [supported] = useState(canPickGuestContact);
  const searchInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await api.circleInvitations(circleId);
      setData(res);
    } catch (e) {
      setData(null);
      setLoadError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [circleId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    let active = true;
    setContactsLoading(true);
    void api.getWalletContacts()
      .then((res) => { if (active) setContacts(res.contacts); })
      .catch(() => { if (active) setContacts([]); })
      .finally(() => { if (active) setContactsLoading(false); });
    return () => { active = false; };
  }, []);

  const trimmed = query.trim();
  const normalized = trimmed.toLowerCase();
  const filteredContacts = useMemo(() => {
    if (!normalized) return contacts;
    return contacts.filter((c) =>
      [c.name, c.nickname ?? "", c.maskedPhone].some((v) => v.toLowerCase().includes(normalized))
    );
  }, [contacts, normalized]);

  const isAccountCode = /^pb-[a-z0-9_-]{2,}$/i.test(trimmed);
  const canLookup = trimmed.length >= 3 && !contactInputError(trimmed);

  async function lookupAndSelect(ident: string, fallbackName?: string) {
    setLookupBusy(true);
    setError("");
    setNotice("");
    try {
      const found = await api.lookupRecipient(ident);
      setSelected({
        kind: "user",
        recipientId: found.recipientId,
        name: fallbackName || found.name,
        maskedPhone: found.maskedPhone,
      });
      setQuery("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLookupBusy(false);
    }
  }

  async function pickFromPhoneBook() {
    if (!supported) {
      setNotice("Phone book access is not supported on this device. Search by phone number, email, or Peebee account code.");
      searchInput.current?.focus();
      return;
    }
    setError("");
    setNotice("");
    setPicking(true);
    try {
      const person = await pickGuestContact();
      if (!person) return;
      const ident = (person.phone || person.email).trim();
      if (!ident) {
        setError("That contact has no phone number or email.");
        return;
      }
      await lookupAndSelect(ident, person.name || undefined);
    } catch {
      setError("Could not open the phone book. Enter a phone number or email instead.");
    } finally {
      setPicking(false);
    }
  }

  async function run(fn: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(message);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) {
    return <p role="status" className="px-1 py-3 text-sm text-ink-500">Loading invitations…</p>;
  }

  if (loadError && !data) {
    return (
      <div className="space-y-3 py-2">
        <p role="alert" className="text-sm text-ink-600">{loadError}</p>
        <button type="button" className="clr-btn" onClick={() => void load()}>Retry</button>
      </div>
    );
  }

  if (!data) return null;

  return (
    <section className="space-y-3.5" aria-label="Manage private invitations">
      <p className="text-sm text-ink-600">
        Choose a Peebee contact, import from your phone book, or enter a phone number, email, or account code. They must accept in their own account.
      </p>

      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-gold/15 px-3 py-2 text-sm text-ink-800">{notice}</p>}

      {selected ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api.circleInvite(
                circleId,
                selected.kind === "user"
                  ? { recipientId: selected.recipientId, role }
                  : { accountCode: selected.accountCode, role }
              );
              setSelected(null);
              setRole("member");
            }, "Invitation sent.");
          }}
        >
          <div className="flex items-center gap-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3.5 py-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold text-xs font-extrabold text-ink-gold">
              {selected.kind === "user" ? initials(selected.name) : "PB"}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">
                {selected.kind === "user" ? selected.name : selected.accountCode}
              </span>
              {selected.kind === "user" && selected.maskedPhone && (
                <span className="block truncate text-xs text-ink-500">{selected.maskedPhone}</span>
              )}
            </span>
            <button
              type="button"
              className="text-xs font-bold text-gold"
              disabled={busy}
              onClick={() => { setSelected(null); setError(""); }}
            >
              Change
            </button>
          </div>

          <label className="block space-y-1 text-sm font-medium">
            <span>Access</span>
            <CcNativeSelect value={role} onChange={(e) => setRole(e.target.value === "admin" ? "admin" : "member")}>
              <option value="member">Member</option>
              {data.officer && <option value="admin">Finance officer (requires mandate)</option>}
            </CcNativeSelect>
          </label>

          <button type="submit" className="ph-primary w-full" disabled={busy}>
            {busy ? "Sending…" : "Send invitation"}
          </button>
        </form>
      ) : (
        <div className="space-y-3">
          <label className="field-box flex min-h-11 items-center gap-2 rounded-2xl border border-[var(--border-faint)] px-3">
            <Search size={18} aria-hidden className="shrink-0 text-ink-500" />
            <input
              ref={searchInput}
              type="search"
              className="min-w-0 w-full text-sm outline-none"
              placeholder="Search contacts, phone, email, or PB-code"
              aria-label="Search contacts, phone, email, or account code"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setError(""); }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (isAccountCode) {
                    setSelected({ kind: "code", accountCode: trimmed.toUpperCase() });
                    setQuery("");
                  } else if (canLookup && !lookupBusy) {
                    void lookupAndSelect(trimmed);
                  }
                }
              }}
            />
          </label>

          {isAccountCode && (
            <button
              type="button"
              disabled={busy || lookupBusy}
              onClick={() => { setSelected({ kind: "code", accountCode: trimmed.toUpperCase() }); setQuery(""); }}
              className="flex w-full items-center justify-between rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 py-3 text-left text-sm font-bold"
            >
              <span className="truncate">Use account code &ldquo;{trimmed.toUpperCase()}&rdquo;</span>
              <ChevronRight size={16} className="shrink-0 text-ink-500" />
            </button>
          )}

          {!isAccountCode && canLookup && (
            <button
              type="button"
              disabled={busy || lookupBusy}
              onClick={() => void lookupAndSelect(trimmed)}
              className="flex w-full items-center justify-between rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 py-3 text-left text-sm font-bold"
            >
              <span className="truncate">{lookupBusy ? "Checking…" : `Find "${trimmed}"`}</span>
              <ChevronRight size={16} className="shrink-0 text-ink-500" />
            </button>
          )}

          <button
            type="button"
            disabled={busy || lookupBusy || picking}
            onClick={() => void pickFromPhoneBook()}
            className="flex w-full items-center gap-3 rounded-2xl border border-gold/45 bg-gold/10 px-3.5 py-3 text-left transition hover:bg-gold/15"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gold text-ink-gold">
              <BookUser size={18} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-extrabold">
                {picking ? "Opening phone book…" : "Choose from phone contacts"}
              </span>
              <span className="block text-xs text-ink-500">
                {supported ? "Import a contact from your phone book" : "Enter a phone number or email above"}
              </span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-ink-500" />
          </button>

          <div className="space-y-1.5">
            <p className="px-1 text-[11px] font-extrabold uppercase tracking-wider text-ink-500">Saved contacts</p>
            {contactsLoading ? (
              <p role="status" className="px-1 py-2 text-sm text-ink-500">Loading contacts…</p>
            ) : filteredContacts.length > 0 ? (
              <div className="divide-y divide-[var(--border-faint)] rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))]">
                {filteredContacts.map((person) => (
                  <button
                    type="button"
                    disabled={busy || lookupBusy || picking}
                    key={person.recipientId}
                    onClick={() => {
                      setSelected({
                        kind: "user",
                        recipientId: person.recipientId,
                        name: person.nickname || person.name,
                        maskedPhone: person.maskedPhone,
                      });
                      setError("");
                      setNotice("");
                    }}
                    className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition hover:bg-[rgb(var(--surface-muted)/0.5)]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold text-xs font-extrabold text-ink-gold">
                      {initials(person.nickname || person.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold">{person.nickname || person.name}</span>
                      {person.maskedPhone && (
                        <span className="block truncate text-xs text-ink-500">{person.maskedPhone}</span>
                      )}
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-ink-500" aria-hidden />
                  </button>
                ))}
              </div>
            ) : (
              <p className="px-1 py-2 text-sm text-ink-500">
                {trimmed ? "No matching saved contacts." : "No saved contacts yet."}
              </p>
            )}
          </div>
        </div>
      )}

      {data.invitations.length > 0 && (
        <div className="space-y-2 pt-2">
          <p className="px-1 text-[11px] font-extrabold uppercase tracking-wider text-ink-500">Invitations</p>
          {data.invitations.map((i) => (
            <div className="clm-agenda-card" key={i.id}>
              <strong>
                {i.target_name} · {i.role === "admin" ? "Finance officer" : "Member"}
              </strong>
              <small>
                {i.status}
                {i.role === "admin" ? " · " + i.approvals + " officer approvals" : ""}
              </small>
              {i.status === "pending" && (
                <div className="clm-hero-row">
                  {i.role === "admin" && data.officer && (
                    <button
                      type="button"
                      className="clr-btn"
                      disabled={busy}
                      onClick={() => void run(() => api.circleInviteApprove(circleId, i.id), "Mandate approval recorded.")}
                    >
                      <Check size={14} aria-hidden /> Approve mandate
                    </button>
                  )}
                  <button
                    type="button"
                    className="clr-btn"
                    disabled={busy}
                    onClick={() => void run(() => api.circleInviteRevoke(circleId, i.id), "Invitation revoked.")}
                  >
                    Revoke invitation
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
