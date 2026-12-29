"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type {
  CareFacilityService,
  CareFamilyWallet,
  CareFamilyWalletLedgerEntry,
  CareLocale,
  CareReminderSchedule,
  CareWaitlistEntry,
} from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";

export const CARE_LOCALE_COPY: Record<
  CareLocale,
  {
    label: string;
    emergencyTitle: string;
    emergencyText: string;
    ambulanceCta: string;
    goToClinic: string;
    joinWaitlist: string;
  }
> = {
  en: {
    label: "English",
    emergencyTitle: "Emergency? Do not wait for a routine appointment.",
    emergencyText: "For chest pain, severe bleeding, difficulty breathing, seizures, or sudden collapse, seek emergency care immediately.",
    ambulanceCta: "Request Peebee Ambulance",
    goToClinic: "Go to Clinic (Book Ride)",
    joinWaitlist: "Join Waitlist for Earlier Slot",
  },
  lg: {
    label: "Luganda",
    emergencyTitle: "Obulwadde obw’amangu? Tolinda ssawa za bulijjo.",
    emergencyText: "Bw’oba olina obulumi mu kifuba, okuvaamu omusaayi omungi, oba okuziyira, genda mangu mu ddwaliro oba kuba 999.",
    ambulanceCta: "Saba Ambyulensi ya Peebee",
    goToClinic: "Funa Emotoka / Boda Okugenda mu Ddwaliro",
    joinWaitlist: "Weewandiise ku Lukalala lw’Abalinda",
  },
  nyn: {
    label: "Runyankole",
    emergencyTitle: "Oine oburwaire bw’ahonaaho? Otategyereza.",
    emergencyText: "Waaba oine obusaasi omu kifuba, eshagama nyingi, ninga okubura omwitsyo, za ah’irwariro ahonaaho ninga teera 999.",
    ambulanceCta: "Shaba Ambyulensi ya Peebee",
    goToClinic: "Shaba Emotoka Okugyenda ah’Irwariro",
    joinWaitlist: "Yegaita ah’Orutonde rw’Abarikugyereza",
  },
  xog: {
    label: "Lusoga",
    emergencyTitle: "Obulwaire obw’amangu? Tolinda.",
    emergencyText: "Bwooba n’obulumi mu kifuba oba okuziyira, ja mangu mu idwaliro oba kuba 999.",
    ambulanceCta: "Saba Ambyulensi ya Peebee",
    goToClinic: "Funa Emotoka Okwija mu Idwaliro",
    joinWaitlist: "Wewandiise ku Lukalala",
  },
  sw: {
    label: "Kiswahili",
    emergencyTitle: "Dharura? Usisubiri miadi ya kawaida.",
    emergencyText: "Kwa maumivu ya kifua, kutokwa damu nyingi, au kushindwa kupumua, nenda hospitali haraka au piga 999.",
    ambulanceCta: "Omba Ambulensi ya Peebee",
    goToClinic: "Agiza Usafiri Kwenda Kliniki",
    joinWaitlist: "Jiunge na Orodha ya Kusubiri",
  },
};

export function EmergencyGuidanceBanner({ locale }: { locale: CareLocale }) {
  const copy = CARE_LOCALE_COPY[locale] ?? CARE_LOCALE_COPY.en;
  return (
    <div role="region" aria-label="Emergency guidance" className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-950">
      <p className="font-semibold">{copy.emergencyTitle}</p>
      <p className="mt-0.5 text-xs text-red-900">{copy.emergencyText}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Link href="/ride/ambulance" className="rounded-xl bg-red-700 px-3 py-1.5 text-xs font-medium text-white">
          {copy.ambulanceCta}
        </Link>
        <a href="tel:999" className="rounded-xl border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-800">
          Call 999 / 911
        </a>
      </div>
    </div>
  );
}

export function CareServicesDirectoryPanel() {
  const [category, setCategory] = useState("");
  const [district, setDistrict] = useState("");
  const [q, setQ] = useState("");
  const [services, setServices] = useState<CareFacilityService[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.careDirectoryServices({
        category: category || undefined,
        district: district.trim() || undefined,
        q: q.trim() || undefined,
      });
      setServices(res.services ?? []);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [category, district, q]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <select aria-label="Service category" value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-xl px-3 py-2 text-sm">
          <option value="">All Labs & Services</option>
          <option value="laboratory">Laboratory Tests</option>
          <option value="imaging">Imaging (Ultrasound / X-Ray)</option>
          <option value="dental">Dental</option>
          <option value="optical">Optical</option>
          <option value="vaccination">Vaccination</option>
        </select>
        <div className="field-box rounded-xl px-3 py-2">
          <input type="text" placeholder="Search test (e.g. CBC, Ultrasound)" value={q} onChange={(e) => setQ(e.target.value)} className="w-full text-sm outline-none" />
        </div>
        <div className="field-box rounded-xl px-3 py-2">
          <input type="text" placeholder="District or area" value={district} onChange={(e) => setDistrict(e.target.value)} className="w-full text-sm outline-none" />
        </div>
      </div>

      {error && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</div>}
      {loading ? (
        <p className="rounded-2xl bg-[var(--surface-1,#fff)] p-5 text-sm">Loading verified diagnostics & services…</p>
      ) : services.length === 0 ? (
        <p className="rounded-2xl bg-[var(--surface-1,#fff)] p-5 text-sm text-[var(--ink-muted,#666)]">No matching facility services found yet.</p>
      ) : (
        <div className="space-y-3">
          {services.map((s) => (
            <article key={s.id} className="rounded-2xl bg-[var(--surface-1,#fff)] p-4 shadow-sm space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold">{s.service_name}</h2>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.availability_status === "available" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
                  {s.availability_status.replace("_", " ")}
                </span>
              </div>
              <p className="text-sm text-[var(--ink-muted,#555)]">
                {s.facility_name} · {s.district} {s.area} · {s.category}
              </p>
              <p className="text-xs font-semibold">
                {s.is_estimate ? "Estimate: " : "Price: "}UGX {Number(s.price_ugx).toLocaleString()}
                {s.turnaround_text ? ` · Results: ${s.turnaround_text}` : ""}
              </p>
              {s.prep_instructions && <p className="text-xs text-[var(--ink-muted,#555)]">Prep: {s.prep_instructions}</p>}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function CareWaitlistRemindersWalletPanel({ locale }: { locale: CareLocale }) {
  const [waitlist, setWaitlist] = useState<CareWaitlistEntry[]>([]);
  const [reminders, setReminders] = useState<CareReminderSchedule[]>([]);
  const [wallets, setWallets] = useState<CareFamilyWallet[]>([]);
  const [ledger, setLedger] = useState<CareFamilyWalletLedgerEntry[]>([]);
  const [birthDate, setBirthDate] = useState("");
  const [walletLabel, setWalletLabel] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [wRes, rRes, fRes] = await Promise.all([
        api.careWaitlist(),
        api.careReminders(),
        api.careFamilyWallets(),
      ]);
      setWaitlist(wRes.waitlist ?? []);
      setReminders(rRes.reminders ?? []);
      setWallets(fRes.wallets ?? []);
      setLedger(fRes.ledger ?? []);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleClaim = async (id: string) => {
    setError(null);
    try {
      const res = await api.careClaimWaitlist(id);
      setNotice(`Waitlist slot claimed! Booking ref: ${res.booking_ref}.`);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const handleGenerateUnepi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!birthDate) return;
    setError(null);
    try {
      const res = await api.careCreateReminder({
        schedule_type: "unepi_immunization",
        birth_date: birthDate,
        preferred_language: locale,
      });
      setNotice(`Scheduled ${res.created_count} Uganda UNEPI immunization reminders.`);
      setBirthDate("");
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleCreateWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletLabel.trim()) return;
    setError(null);
    try {
      await api.careCreateFamilyWallet({ beneficiary_label: walletLabel.trim(), monthly_limit_ugx: 500000 });
      setNotice("Family Care Wallet created. Receipts show only facility name & UGX amount.");
      setWalletLabel("");
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <section className="space-y-5">
      {notice && <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</div>}

      <div className="rounded-2xl bg-[var(--surface-1,#fff)] p-4 shadow-sm space-y-2">
        <h2 className="text-base font-semibold">Smart Waitlist ({waitlist.length})</h2>
        {waitlist.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted,#666)]">No active waitlist requests.</p>
        ) : (
          waitlist.map((w) => (
            <div key={w.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs">
              <div>
                <p className="font-semibold">{w.practitioner_name} · {w.facility_name}</p>
                <p className="text-[var(--ink-muted,#666)]">Date: {w.preferred_date} · Status: {w.status.toUpperCase()}</p>
              </div>
              {w.status === "offered" && (
                <button type="button" onClick={() => void handleClaim(w.id)} className="rounded-lg bg-[var(--ink,#18181b)] px-3 py-1.5 text-xs font-medium text-white">
                  Claim {w.offered_slot_start} Slot
                </button>
              )}
            </div>
          ))
        )}
      </div>

      <div className="rounded-2xl bg-[var(--surface-1,#fff)] p-4 shadow-sm space-y-3">
        <h2 className="text-base font-semibold">Uganda UNEPI Immunization & Checkup Reminders</h2>
        <form onSubmit={handleGenerateUnepi} className="flex flex-wrap items-center gap-2">
          <input type="date" required aria-label="Child date of birth" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} className="rounded-xl px-3 py-2 text-sm" />
          <button type="submit" className="rounded-xl bg-[var(--ink,#18181b)] px-4 py-2 text-xs font-medium text-white">
            Generate UNEPI Milestones
          </button>
        </form>
        {reminders.length > 0 && (
          <div className="space-y-1.5">
            {reminders.slice(0, 6).map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-xl border px-3 py-2 text-xs">
                <span><strong>{r.due_date}</strong> — {r.title}</span>
                <span className="uppercase text-[var(--ink-muted,#666)]">{r.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl bg-[var(--surface-1,#fff)] p-4 shadow-sm space-y-3">
        <h2 className="text-base font-semibold">Family & Diaspora Care Wallets</h2>
        <p className="text-xs text-[var(--ink-muted,#666)]">Fund a loved one’s verified clinic visits. Sponsors receive financial-only receipts—never private medical details.</p>
        <form onSubmit={handleCreateWallet} className="flex flex-wrap items-center gap-2">
          <div className="field-box flex-1 rounded-xl px-3 py-2">
            <input type="text" required placeholder="Beneficiary label (e.g. Mum — Kampala)" value={walletLabel} onChange={(e) => setWalletLabel(e.target.value)} className="w-full text-sm outline-none" />
          </div>
          <button type="submit" className="rounded-xl bg-[var(--ink,#18181b)] px-4 py-2 text-xs font-medium text-white">
            Create Care Wallet
          </button>
        </form>
        {wallets.map((w) => (
          <div key={w.id} className="rounded-xl border p-3 text-xs flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold">{w.beneficiary_label}</p>
              <p>Balance: UGX {Number(w.balance_ugx).toLocaleString()} · Limit: UGX {Number(w.monthly_limit_ugx).toLocaleString()}/mo</p>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await api.careTopUpFamilyWallet(w.id, 50000);
                setNotice(`Topped up UGX 50,000 (${res.receipt_ref}).`);
                await load();
              }}
              className="rounded-lg border px-3 py-1 text-xs font-medium"
            >
              +UGX 50,000
            </button>
          </div>
        ))}
        {ledger.length > 0 && (
          <div className="space-y-1 pt-2">
            <p className="text-xs font-semibold">Financial-Only Receipts</p>
            {ledger.slice(0, 5).map((l) => (
              <div key={l.id} className="text-xs text-[var(--ink-muted,#555)]">
                {l.receipt_ref} · {l.facility_name} · UGX {Number(l.amount_ugx).toLocaleString()} ({l.entry_type})
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
