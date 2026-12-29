"use client";

import { Bell, CalendarCheck, Clock, Eye, HandCoins, Hourglass, Syringe, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CcSegmented } from "../clarion/circles/controls";
import { api } from "../../lib/api";
import { ago, dayLabel, splitReminderTitle, ugx } from "../../lib/care-ui";
import { careHref, CareEmpty, CareLoading, CareTitle } from "./CareUi";

type Item = { id: string; kind: "visits" | "reminders" | "money"; icon: typeof Bell; gold?: boolean; title: string; sub: string; at: string; when: string; href: string };

export function CareUpdates() {
  const router = useRouter();
  const [items, setItems] = useState<Item[] | null>(null);
  const [tab, setTab] = useState<"all" | "visits" | "reminders">("all");
  useEffect(() => {
    void Promise.allSettled([api.careNotifications(), api.careReminders(), api.careFamilyAccounts(), api.listClearanceRequests(), api.careVaultAccessLogs()]).then(([n, r, f, c, l]) => {
      const out: Item[] = [];
      if (f.status === "fulfilled") for (const a of f.value.accounts) if (a.my_role === "manager") for (const w of a.withdrawal_requests ?? []) if (w.status === "pending") out.push({ id: "w" + w.id, kind: "money", icon: Wallet, gold: true, title: (w.beneficiary_name?.split(" ")[0] ?? "Someone") + " asked to withdraw", sub: "UGX " + ugx(w.requested_amount_ugx) + " · " + a.beneficiary_label, at: w.created_at, when: ago(w.created_at), href: "/care/fund?id=" + encodeURIComponent(a.id) + "&tab=withdrawals&req=" + encodeURIComponent(w.id) });
      if (c.status === "fulfilled") for (const q of c.value.incoming) if (q.status === "pending" && q.mode.startsWith("care_")) out.push({ id: "c" + q.id, kind: "money", icon: HandCoins, gold: true, title: (q.requester_name?.split(" ")[0] ?? "Someone") + " asked you to pay", sub: (q.merchant_or_facility_name ?? "Care") + " · UGX " + ugx(q.amount_ugx), at: q.created_at, when: ago(q.created_at), href: "/care/pay-request?id=" + encodeURIComponent(q.id) });
      if (n.status === "fulfilled") for (const x of n.value.notifications) out.push({ id: "n" + x.id, kind: "visits", icon: x.notification_type === "waitlist_offer" ? Hourglass : x.notification_type === "delay" ? Clock : CalendarCheck, gold: x.notification_type === "waitlist_offer", title: x.title, sub: x.message, at: x.created_at, when: ago(x.created_at), href: x.appointment_id ? "/care/visits?id=" + encodeURIComponent(x.appointment_id) : x.notification_type === "waitlist_offer" ? "/care/visits?tab=waitlist" : "/care/visits" });
      if (r.status === "fulfilled") for (const x of r.value.reminders) {
        const days = (new Date(x.due_date + "T00:00:00").getTime() - Date.now()) / 86400000;
        if ((x.status === "scheduled" || x.status === "sent") && days <= 14 && days >= -7) { const t = splitReminderTitle(x.title); out.push({ id: "r" + x.id, kind: "reminders", icon: Syringe, title: (t.who ? t.who + ": " : "") + (x.schedule_type === "unepi_immunization" ? "vaccine due" : "reminder"), sub: t.what.replace(/,\s*/g, " · ") + " · " + dayLabel(x.due_date, true), at: new Date(new Date(x.due_date + "T00:00:00").getTime() - 7 * 86400000).toISOString(), when: dayLabel(x.due_date, false).split(" ")[0], href: "/care/reminders" }); }
      }
      if (l.status === "fulfilled") for (const x of l.value.logs) if (/^opened/.test(x.action)) out.push({ id: "l" + x.id, kind: "reminders", icon: Eye, title: "Your Records were opened", sub: x.actor_name + " · " + x.action.replace(/^opened\s*/, ""), at: x.created_at, when: ago(x.created_at), href: "/care/records?tab=activity" });
      out.sort((a, b) => b.at.localeCompare(a.at));
      setItems(out);
    });
  }, []);
  const list = (items ?? []).filter((i) => tab === "all" || (tab === "visits" ? i.kind === "visits" : i.kind === "reminders"));
  return <div className="care">
    <CareTitle title="Updates" />
    <CcSegmented value={tab} onChange={setTab} label="Updates" options={[{ value: "all", label: "All" }, { value: "visits", label: "Visits" }, { value: "reminders", label: "Reminders" }]} />
    {!items ? <CareLoading /> : list.length === 0 ? <CareEmpty icon={Bell} title="All caught up" /> : <div className="care-rows">{list.map((i) => <button key={i.id} type="button" className="care-row" style={{ width: "100%", textAlign: "left" }} onClick={() => router.push(careHref(i.href))}>
      <span className={i.gold ? "ci gold" : "ci"}><i.icon size={20} aria-hidden /></span>
      <span className="care-tx"><b style={{ fontSize: 16 }}>{i.title}</b><span className="care-line"><span>{i.sub}</span></span></span>
      <span className="care-line" style={{ alignSelf: "flex-start" }}>{i.when}</span>
    </button>)}</div>}
  </div>;
}
