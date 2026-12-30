"use client";

import { useEffect, useState } from "react";
import { ArrowRight, CalendarCheck2, ExternalLink, Plus, Stethoscope } from "lucide-react";
import type { CarePartnerAffiliation, CarePartnerFacility, CarePartnerPractitioner } from "@peebee/shared";
import type { ProviderDirectory } from "@peebee/shared/provider-workspaces";
import { ApiError, api, TOKEN_KEY } from "../../lib/api";
import { ProviderShell } from "../components/ProviderShell";
import { SkeletonRows, StatusChip } from "../components/ui";
import { statusChip } from "../components/services";

export default function ProviderCareHubPage() {
  const [directory, setDirectory] = useState<ProviderDirectory | null>(null);
  const [user, setUser] = useState<{ name: string } | null>(null);
  const [facilities, setFacilities] = useState<CarePartnerFacility[]>([]);
  const [practitioner, setPractitioner] = useState<CarePartnerPractitioner | null>(null);
  const [affiliations, setAffiliations] = useState<CarePartnerAffiliation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const login = () => window.location.replace("/login?next=/care");
    if (!localStorage.getItem(TOKEN_KEY)) {
      login();
      return;
    }
    void Promise.all([api.me(), api.providerAccounts(), api.carePartnerWorkspace()])
      .then(([me, dir, ws]) => {
        if (!active) return;
        setUser(me.user);
        setDirectory(dir);
        setFacilities(ws.facilities ?? []);
        setPractitioner(ws.practitioner ?? null);
        setAffiliations(ws.affiliations ?? []);
      })
      .catch((cause) => {
        if (!active) return;
        if (cause instanceof ApiError && cause.status === 401) {
          localStorage.removeItem(TOKEN_KEY);
          login();
          return;
        }
        setError(cause instanceof Error ? cause.message : "Could not load your Peebee Care workspace.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const hasAny = Boolean(practitioner || facilities.length > 0);

  return (
    <ProviderShell context="Peebee Care" active="care" directory={directory} user={user}>
      <main id="main" className="pv-main pv-narrow">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
          <h1 className="pv-title">Peebee Care</h1>
          <a className="pv-button pv-button--primary" href="/onboarding?service=care">
            <Plus size={16} aria-hidden />
            Register clinician or facility
          </a>
        </div>

        {error && (
          <p role="alert" className="pv-alert">
            {error}
          </p>
        )}

        {loading ? (
          <SkeletonRows rows={4} label="Loading Peebee Care workspace" />
        ) : !hasAny ? (
          <section className="pv-card pv-form-card">
            <div className="pv-detail-head">
              <span className="pv-well pv-well--lg">
                <Stethoscope size={24} aria-hidden />
              </span>
              <div>
                <p className="pv-label">Healthcare onboarding</p>
                <h2 className="pv-h2">Onboard as a Doctor, Nurse, Clinic or Hospital</h2>
              </div>
            </div>
            <p className="pv-muted">
              Complete the Uganda healthcare verification workflow (UMDPC, UNMC, AHPC or Ministry of Health) to list your
              practice, manage verified appointment slots, run digital reception queues, and operate waiting-room displays.
            </p>
            <div className="pv-footer-actions">
              <a className="pv-button pv-button--primary" href="/onboarding?service=care">
                Start Care onboarding
                <ArrowRight size={17} aria-hidden />
              </a>
            </div>
          </section>
        ) : (
          <div className="pv-stack">
            <section className="pv-card pv-form-card">
              <div className="pv-detail-head">
                <span className="pv-well pv-well--lg">
                  <CalendarCheck2 size={24} aria-hidden />
                </span>
                <div>
                  <p className="pv-label">Operations desk</p>
                  <h2 className="pv-h2">Appointments, Schedules &amp; Live Queues</h2>
                </div>
              </div>
              <p className="pv-muted">
                Confirm patient bookings, register walk-ins, call queue tickets, manage visiting doctor schedules, and
                launch zero-PII waiting-room TV displays in the Care Partner Desk.
              </p>
              <div className="pv-footer-actions">
                <a className="pv-button" href="/onboarding?service=care">
                  Add facility / affiliation
                </a>
                <a className="pv-button pv-button--primary" href="https://partner.peebee.online/care">
                  Open Care Partner Desk
                  <ExternalLink size={16} aria-hidden />
                </a>
              </div>
            </section>

            {practitioner && (
              <section className="pv-card pv-rows" aria-label="Practitioner profile">
                <div className="pv-row">
                  <span className="pv-row-text">
                    <strong>{practitioner.full_name}</strong>
                    <small>
                      {practitioner.licensing_body} · {practitioner.registration_number} ·{" "}
                      {practitioner.practitioner_type.replaceAll("_", " ")}
                    </small>
                  </span>
                  <StatusChip {...statusChip(practitioner.verification_status)} />
                </div>
              </section>
            )}

            {facilities.length > 0 && (
              <section className="pv-stack">
                <h2 className="pv-label">Facilities &amp; Consulting Rooms</h2>
                <div className="pv-card pv-rows">
                  {facilities.map((f) => (
                    <div key={f.id} className="pv-row">
                      <span className="pv-row-text">
                        <strong>{f.name}</strong>
                        <small>
                          {f.facility_type.replaceAll("_", " ")} · {f.licensing_body} {f.license_number} · {f.district}
                        </small>
                      </span>
                      <StatusChip {...statusChip(f.verification_status)} />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {affiliations.length > 0 && (
              <section className="pv-stack">
                <h2 className="pv-label">Practice Affiliations</h2>
                <div className="pv-card pv-rows">
                  {affiliations.map((a) => (
                    <div key={a.id} className="pv-row">
                      <span className="pv-row-text">
                        <strong>
                          {a.practitioner_name ?? "Clinician"} @ {a.facility_name ?? "Facility"}
                        </strong>
                        <small>
                          {a.affiliation_type.replaceAll("_", " ")} · UGX {Number(a.consultation_fee_ugx ?? 0).toLocaleString()}
                        </small>
                      </span>
                      <StatusChip {...statusChip(a.status)} />
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </main>
    </ProviderShell>
  );
}
