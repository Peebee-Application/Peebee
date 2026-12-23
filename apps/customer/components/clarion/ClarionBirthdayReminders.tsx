"use client";

import { BellOff, Cake, Heart } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorMessage, getStoredToken } from "../../lib/api";
import { Pill, SectionTitle } from "./circles/screens";
import { WriteWishSheet } from "./celebrations/gift-social";
import "./circles/cc.css";
import "./celebrations/cb.css";

export type BirthdayReminderItem = {
  event_id: string;
  title: string;
  starts_at: string;
  today: number;
};

export function BirthdayRemindersRail({
  reminders,
  onSendWish,
  onMute,
}: {
  reminders: BirthdayReminderItem[];
  onSendWish: (eventId: string, wish: string) => Promise<void>;
  onMute: (eventId: string) => Promise<void>;
}) {
  const [selected, setSelected] = useState<BirthdayReminderItem | null>(null);
  const [wish, setWish] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!reminders.length) return null;

  return (
    <section className="cc-sec" aria-label="Your private birthday reminders">
      <SectionTitle title="Birthday reminders" />
      <div className="cb-rail">
        {reminders.map((r) => (
          <article key={r.event_id} className="cb-rail-card">
            <div className="cc-row">
              <span className="cc-ico sm" aria-hidden><Cake size={18} /></span>
              <div className="cc-sp">
                <div className="cc-t" style={{ fontSize: 15 }}>{r.title}</div>
                <div className="cc-s">
                  {new Date(r.starts_at).toLocaleDateString("en-UG", {
                    timeZone: "Africa/Kampala",
                    day: "numeric",
                    month: "short",
                  })}
                </div>
              </div>
              <Pill tone={r.today ? "gold" : undefined}>{r.today ? "Today" : "Soon"}</Pill>
            </div>
            <div className="cc-pair">
              <button
                type="button"
                className="cc-btn sm"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError("");
                  try {
                    await onMute(r.event_id);
                  } catch (e) {
                    setError(errorMessage(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <BellOff size={15} aria-hidden /> Mute
              </button>
              <button
                type="button"
                className="cc-btn sm gold"
                disabled={busy}
                onClick={() => {
                  setSelected(r);
                  setWish("");
                  setMessage("");
                  setError("");
                }}
              >
                <Heart size={15} aria-hidden /> Wish
              </button>
            </div>
          </article>
        ))}
      </div>

      <WriteWishSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title="Birthday wish"
        sub={selected?.title}
        value={wish}
        onChange={setWish}
        busy={busy}
        error={error}
        showInlineSubmit
        onSubmit={async () => {
          if (!selected || !wish.trim()) return;
          setBusy(true);
          setError("");
          try {
            await onSendWish(selected.event_id, wish.trim());
            setMessage("Your birthday wish was saved.");
            setSelected(null);
            setWish("");
          } catch (e) {
            setError(errorMessage(e));
          } finally {
            setBusy(false);
          }
        }}
      />

      {!selected && message && <div className="cc-ok" role="status">{message}</div>}
      {!selected && error && <div className="cc-err" role="alert">{error}</div>}
    </section>
  );
}

export function ClarionBirthdayReminders({ todayOnly = false }: { todayOnly?: boolean }) {
  const [rows, setRows] = useState<BirthdayReminderItem[]>([]);

  useEffect(() => {
    if (!getStoredToken()) return;
    let active = true;
    void api.getCelebrationBirthdayReminders().then((r) => {
      if (active) setRows(r.reminders);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const visible = rows.filter((r) => !todayOnly || r.today);
  if (!visible.length) return null;

  return (
    <BirthdayRemindersRail
      reminders={visible}
      onSendWish={async (eventId, text) => {
        await api.writeBirthdayReminderWish(eventId, text);
      }}
      onMute={async (eventId) => {
        await api.disableCelebrationBirthdayReminder(eventId);
        setRows((previous) => previous.filter((x) => x.event_id !== eventId));
      }}
    />
  );
}
