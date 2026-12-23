"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorMessage } from "../../lib/api";

const money = (n: number) => "UGX " + n.toLocaleString("en-UG");

export function CircleOptionalFeatures({ circleId, admin }: { circleId: string; admin: boolean }) {
  const [rem, setRem] = useState<Awaited<ReturnType<typeof api.circleRepaymentReminderPrefs>> | null>(null);
  const [social, setSocial] = useState<Awaited<ReturnType<typeof api.circleSocialFund>> | null>(null);
  const [geo, setGeo] = useState<Awaited<ReturnType<typeof api.circleGeoProfile>> | null>(null);
  const [leadDays, setLeadDays] = useState("3");
  const [socialAmount, setSocialAmount] = useState("");
  const [socialMethod, setSocialMethod] = useState<"wallet" | "external_cash">("wallet");
  const [socialNote, setSocialNote] = useState("");
  const [district, setDistrict] = useState("");
  const [subcounty, setSubcounty] = useState("");
  const [parish, setParish] = useState("");
  const [fieldAgentName, setFieldAgentName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [r, s, g] = await Promise.all([
      api.circleRepaymentReminderPrefs(circleId).catch(() => null),
      api.circleSocialFund(circleId).catch(() => null),
      api.circleGeoProfile(circleId).catch(() => null),
    ]);
    if (r) {
      setRem(r);
      setLeadDays(String(r.leadDays));
    }
    if (s) setSocial(s);
    if (g) {
      setGeo(g);
      setDistrict(g.profile?.district ?? "");
      setSubcounty(g.profile?.subcounty ?? "");
      setParish(g.profile?.parish ?? "");
      setFieldAgentName(g.profile?.field_agent_name ?? "");
    }
  }, [circleId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!rem?.available && !social?.available && !geo?.available) return null;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function submitSocial(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await api.circleSocialFundContribute(circleId, {
        amountUgx: Number(socialAmount),
        method: socialMethod,
        requestKey: crypto.randomUUID(),
        referenceNote: socialNote.trim(),
      });
      setSocialAmount("");
      setSocialNote("");
      setNotice("Social fund contribution recorded separately from share savings.");
    });
  }

  function submitGeo(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await api.circleSaveGeoProfile(circleId, {
        district: district.trim(),
        subcounty: subcounty.trim() || null,
        parish: parish.trim() || null,
        fieldAgentName: fieldAgentName.trim() || null,
      });
      setNotice("Circle geographic profile saved.");
    });
  }

  return (
    <div className="cc-legacy cc-col" style={{ gap: 12 }}>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {rem?.available && (
        <section className="clm-panel space-y-2" aria-label="Repayment reminders">
          <h3 className="clr-h3">Loan repayment reminders</h3>
          <p className="clr-meeting-muted">Privacy-safe push reminders before/after due dates (no amounts on lock screen).</p>
          <label>
            Lead days (1–14)
            <input type="number" min={1} max={14} value={leadDays} onChange={(e) => setLeadDays(e.target.value)} />
          </label>
          <button
            type="button"
            className="clr-btn"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api.circleSaveRepaymentReminderPrefs(circleId, !rem.enabled, Number(leadDays) || 3);
                setNotice(!rem.enabled ? "Repayment reminders enabled." : "Repayment reminders paused.");
              })
            }
          >
            {rem.enabled ? "Pause reminders" : "Enable reminders"}
          </button>
        </section>
      )}

      {social?.available && (
        <section className="clm-panel space-y-2" aria-label="Social welfare fund">
          <h3 className="clr-h3">Social / Welfare Fund</h3>
          <p className="clr-meeting-muted">Isolated from share savings and loans. Balance: <strong>{money(social.balanceUgx)}</strong></p>
          <form className="clm-stack" onSubmit={submitSocial}>
            <label>
              Contribution (UGX)
              <input type="number" min={1} required value={socialAmount} onChange={(e) => setSocialAmount(e.target.value)} />
            </label>
            <label>
              Method
              <select value={socialMethod} onChange={(e) => setSocialMethod(e.target.value as "wallet" | "external_cash")}>
                <option value="wallet">Peebee Wallet</option>
                <option value="external_cash">External cash (officer review)</option>
              </select>
            </label>
            <label>
              Reference / note
              <input required minLength={3} maxLength={300} value={socialNote} onChange={(e) => setSocialNote(e.target.value)} />
            </label>
            <button type="submit" className="clr-btn" disabled={busy}>Contribute to Social Fund</button>
          </form>
          {social.entries.map((entry) => (
            <div key={entry.id} className="clm-agenda-card">
              <strong>{entry.kind === "grant" ? "Emergency grant" : "Welfare contribution"} · {money(entry.amount_ugx)} · {entry.status}</strong>
              <small>{entry.reference_note}</small>
              {social.isOfficer && entry.status === "pending" && (
                <div className="clm-hero-row">
                  <button type="button" className="clr-btn" disabled={busy} onClick={() => void run(async () => { await api.circleSocialFundVote(circleId, entry.id, "approve"); setNotice("Approval recorded."); })}>Approve</button>
                  <button type="button" className="clr-btn" disabled={busy} onClick={() => void run(async () => { await api.circleSocialFundVote(circleId, entry.id, "reject"); setNotice("Rejection recorded."); })}>Reject</button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {geo?.available && (
        <section className="clm-panel space-y-2" aria-label="Geographic profile">
          <h3 className="clr-h3">Location &amp; Field Profile</h3>
          {geo.profile && (
            <p className="clr-meeting-muted">
              {[geo.profile.district, geo.profile.subcounty, geo.profile.parish].filter(Boolean).join(" · ")}
              {geo.profile.field_agent_name ? ` · Field facilitator: ${geo.profile.field_agent_name}` : ""}
            </p>
          )}
          {admin && (
            <form className="clm-stack" onSubmit={submitGeo}>
              <label>District<input required minLength={2} maxLength={80} value={district} onChange={(e) => setDistrict(e.target.value)} /></label>
              <label>Subcounty<input maxLength={80} value={subcounty} onChange={(e) => setSubcounty(e.target.value)} /></label>
              <label>Parish<input maxLength={80} value={parish} onChange={(e) => setParish(e.target.value)} /></label>
              <label>Field facilitator name (optional)<input maxLength={80} value={fieldAgentName} onChange={(e) => setFieldAgentName(e.target.value)} /></label>
              <button type="submit" className="clr-btn" disabled={busy}>Save location profile</button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
