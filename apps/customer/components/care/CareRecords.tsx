"use client";

import { AlertTriangle, Camera, Clock, Copy, Eye, FileText, FlaskConical, FolderLock, KeyRound, Lock, Plus, QrCode, ScanLine, Share2, Stethoscope, Syringe, Timer, Upload, FileHeart, Ban } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CarePractitionerListing } from "@peebee/shared";
import { CcSegmented, CcSelect } from "../clarion/circles/controls";
import { CodeQr } from "../CodeQr";
import { api, errorMessage } from "../../lib/api";
import { ago, minutesLeft, timeLabel } from "../../lib/care-ui";
import { careSandbox, CareBack, CareDock, CareEmpty, CareKv, CareLoading, CareRoundButton, CareSheet, CareStatus, CareTitle, CareToggleCard, CareOption } from "./CareUi";

type DocType = "lab_result" | "imaging" | "vaccination_card" | "allergy_card" | "discharge_summary" | "other";
type VaultDoc = { id: string; document_type: string; title: string; issuer_name: string; mime_type: string; issued_date: string | null; created_at: string };
type Grant = { id: string; pass_code: string; expires_at: string; doctor: string; scopes: DocType[] };
const TYPES: Array<{ value: DocType; label: string; icon: typeof FlaskConical }> = [
  { value: "lab_result", label: "Lab results", icon: FlaskConical },
  { value: "imaging", label: "Scans", icon: ScanLine },
  { value: "vaccination_card", label: "Vaccine cards", icon: Syringe },
  { value: "allergy_card", label: "Allergies", icon: AlertTriangle },
  { value: "discharge_summary", label: "Discharge", icon: FileHeart },
  { value: "other", label: "Other", icon: FileText },
];
const typeLabel = (t: string) => TYPES.find((x) => x.value === t)?.label ?? "Other";
/* The pass lives only on this screen: the API has no list of share passes yet. */
let activeGrant: Grant | null = null;

export function CareRecords() {
  const sandbox = careSandbox();
  const [tab, setTab] = useState<"files" | "shared" | "activity">("files");
  const [docs, setDocs] = useState<VaultDoc[] | null>(null);
  const [logs, setLogs] = useState<Array<{ id: string; actor_name: string; action: string; created_at: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [grant, setGrant] = useState<Grant | null>(activeGrant);
  const [typeOpen, setTypeOpen] = useState<DocType | null>(null);
  const [sharing, setSharing] = useState<DocType[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [passOpen, setPassOpen] = useState(false);
  const load = useCallback(async () => {
    setError(null);
    const [d, l] = await Promise.allSettled([api.careVaultDocuments(sandbox), api.careVaultAccessLogs()]);
    if (d.status === "fulfilled") setDocs(d.value.documents); else { setDocs([]); setError(errorMessage(d.reason)); }
    setLogs(l.status === "fulfilled" ? l.value.logs : []);
  }, [sandbox]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load once on mount; state is set when the request returns
  useEffect(() => { void load(); }, [load]);
  const live = grant && minutesLeft(grant.expires_at) > 0 ? grant : null;
  const stop = async () => {
    if (!grant) return;
    try { await api.careRevokeShareGrant(grant.id); } catch (e) { setError(errorMessage(e)); return; }
    activeGrant = null; setGrant(null); setPassOpen(false); void load();
  };
  if (passOpen && live) return <SharePass grant={live} back={() => setPassOpen(false)} stop={stop} />;
  if (typeOpen) {
    const files = (docs ?? []).filter((d) => d.document_type === typeOpen);
    return <div className="care">
      <CareTitle title={typeLabel(typeOpen)} />
      {files.length ? <div className="care-rows">{files.map((d) => <div key={d.id} className="care-row"><span className="ci gold"><FileText size={20} aria-hidden /></span><span className="care-tx"><b style={{ fontSize: 16 }}>{d.title}</b><span className="care-line"><span>{[d.issuer_name, d.issued_date ?? ago(d.created_at)].filter(Boolean).join(" · ")}</span></span></span></div>)}</div> : <CareEmpty icon={FolderLock} title="Nothing here yet" />}
      {!sharing && <CareDock label="Share with a doctor" icon={Share2} back={() => setTypeOpen(null)} disabled={!files.length} onClick={() => setSharing([typeOpen])} />}
      {sharing && <ShareSheet initial={sharing} close={() => setSharing(null)} created={(g) => { activeGrant = g; setGrant(g); setSharing(null); setTypeOpen(null); setPassOpen(true); void load(); }} />}
    </div>;
  }
  return <div className="care">
    <CareTitle title="Records"><CareRoundButton icon={Plus} label="Add to Records" onClick={() => setAdding(true)} /></CareTitle>
    <p className="care-line" style={{ margin: "-8px 0 0" }}><Lock size={14} aria-hidden /><span>Only you can open these</span></p>
    <CcSegmented value={tab} onChange={setTab} label="Records" options={[{ value: "files", label: "Files" }, { value: "shared", label: "Shared", count: live ? 1 : 0 }, { value: "activity", label: "Activity" }]} />
    {error && <CareStatus tone="error">{error}</CareStatus>}
    {(tab === "files" || tab === "shared") && live && <div className="care-card care-pick on care-up">
      <span className="care-av lg"><Stethoscope size={22} aria-hidden /></span>
      <button type="button" className="care-tx" style={{ border: 0, background: "none", padding: 0, textAlign: "left" }} onClick={() => setPassOpen(true)}>
        <b style={{ fontSize: 16 }}>{live.doctor}</b>
        <span className="care-line"><span>{live.scopes.map(typeLabel).join(" · ")}</span></span>
        <span className="care-line" style={{ color: "var(--cc-goldtx)" }}><Clock size={14} aria-hidden /><span>{minutesLeft(live.expires_at)} min left</span></span>
      </button>
      <button type="button" className="care-btn" style={{ height: 40, padding: "0 14px", background: "var(--cc-card)" }} onClick={() => void stop()}>Stop</button>
    </div>}
    {tab === "files" && (!docs ? <CareLoading rows={2} /> : <div className="care-grid">{TYPES.map((t) => { const n = docs.filter((d) => d.document_type === t.value).length; return <button key={t.value} type="button" className="care-card" style={{ display: "flex", flexDirection: "column", gap: 8 }} onClick={() => setTypeOpen(t.value)}>
      <span className="care-av" style={{ borderRadius: 14 }}><t.icon size={22} aria-hidden /></span><b style={{ fontSize: 16 }}>{t.label}</b><span className="care-line"><span>{n} file{n === 1 ? "" : "s"}</span></span>
    </button>; })}</div>)}
    {tab === "shared" && !live && <CareEmpty icon={Share2} title="Not shared with anyone"><button type="button" className="care-btn ink full" onClick={() => setSharing(["lab_result"])}><Share2 size={18} aria-hidden />Share with a doctor</button></CareEmpty>}
    {tab === "activity" && (logs.length ? <div className="care-rows">{logs.map((l) => <div key={l.id} className="care-row"><span className="ci">{/opened/.test(l.action) ? <Eye size={20} aria-hidden /> : /shar/.test(l.action) ? <KeyRound size={20} aria-hidden /> : /ended|stop/.test(l.action) ? <Timer size={20} aria-hidden /> : <Upload size={20} aria-hidden />}</span><span className="care-tx"><b style={{ fontSize: 16 }}>{l.actor_name} {l.action.split(" ")[0]}</b><span className="care-line"><span>{l.action.split(" ").slice(1).join(" ")}{l.action.split(" ").length > 1 ? " · " : ""}{ago(l.created_at)}</span></span></span></div>)}</div> : <CareEmpty icon={Eye} title="No activity yet" />)}
    {adding && <AddSheet sandbox={sandbox} close={() => setAdding(false)} saved={() => { setAdding(false); void load(); }} />}
    {sharing && <ShareSheet initial={sharing} close={() => setSharing(null)} created={(g) => { activeGrant = g; setGrant(g); setSharing(null); setPassOpen(true); void load(); }} />}
  </div>;
}

function ShareSheet({ initial, close, created }: { initial: DocType[]; close: () => void; created: (g: Grant) => void }) {
  const [doctors, setDoctors] = useState<CarePractitionerListing[]>([]);
  const [doctor, setDoctor] = useState("");
  const [scopes, setScopes] = useState<DocType[]>(initial);
  const [minutes, setMinutes] = useState(60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { void api.careDirectoryPractitioners({ sort: "name_asc" }).then((r) => { const seen = new Set<string>(); setDoctors(r.practitioners.filter((p) => !seen.has(p.practitioner_id) && seen.add(p.practitioner_id))); }, () => undefined); }, []);
  const toggle = (t: DocType) => setScopes((s) => s.includes(t) ? s.filter((x) => x !== t) : [...s, t]);
  const create = async () => {
    setBusy(true); setError(null);
    try {
      const g = await api.careCreateShareGrant({ practitioner_id: doctor, scopes, duration_minutes: minutes, is_synthetic_sandbox: careSandbox() });
      created({ id: g.id, pass_code: g.pass_code, expires_at: g.expires_at, doctor: doctors.find((d) => d.practitioner_id === doctor)?.full_name ?? "Doctor", scopes });
    } catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  return <CareSheet title="Share" close={close}>
    <CcSelect label="Doctor" value={doctor} onChange={setDoctor} placeholder="Choose a doctor" icon={Stethoscope} options={doctors.map((d) => ({ value: d.practitioner_id, label: d.full_name, sub: d.facility_name, avatar: d.photo_url || null }))} />
    <p className="care-sec">What they can see</p>
    <div className="care-grid c3">{TYPES.map((t) => <CareToggleCard key={t.value} col on={scopes.includes(t.value)} onClick={() => toggle(t.value)} icon={t.icon} label={t.label} />)}</div>
    <p className="care-sec">For</p>
    <div className="care-grid c3" role="radiogroup" aria-label="For how long">{[{ m: 30, l: "30 min" }, { m: 60, l: "1 hour" }, { m: 1440, l: "1 day" }].map((o) => <CareOption key={o.m} on={minutes === o.m} onClick={() => setMinutes(o.m)} label={o.l} col />)}</div>
    {error && <CareStatus tone="error">{error}</CareStatus>}
    <CareDock label="Create pass" icon={KeyRound} disabled={!doctor || !scopes.length} busy={busy} onClick={create} />
  </CareSheet>;
}

function SharePass({ grant, back, stop }: { grant: Grant; back: () => void; stop: () => void }) {
  const [qr, setQr] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const left = minutesLeft(grant.expires_at, now);
  const total = Math.max(1, Math.round((new Date(grant.expires_at).getTime() - now) / 60000) + 1);
  const pct = Math.min(100, Math.round((left / Math.max(left, total, 60)) * 100));
  const chars = grant.pass_code.replace(/[^A-Z0-9]/gi, "").slice(-6).toUpperCase().split("");
  return <div className="care">
    <CareBack onBack={back} />
    <div className="care-ring" style={{ background: "conic-gradient(var(--cc-gold) " + pct + "%, var(--cc-line) 0)" }}><div><b>{left}</b><small>min left</small></div></div>
    <h1 className="care-center">Show this pass</h1>
    <div className="care-ticket-pass" aria-label={"Pass code " + grant.pass_code}>{chars.map((c, i) => <span key={i} style={i === 3 ? { marginLeft: 12 } : undefined}>{c}</span>)}</div>
    <div className="care-pair">
      <button type="button" className="care-btn" onClick={() => void navigator.clipboard?.writeText(grant.pass_code)}><Copy size={18} aria-hidden />Copy</button>
      <button type="button" className="care-btn ink" onClick={() => setQr((x) => !x)}><QrCode size={18} aria-hidden />QR code</button>
    </div>
    {qr && <div style={{ display: "grid", placeItems: "center" }}><CodeQr value={grant.pass_code} size={200} /></div>}
    <div className="care-card"><CareKv rows={[{ icon: Stethoscope, label: "Doctor", value: grant.doctor }, { icon: Eye, label: "Can see", value: grant.scopes.map(typeLabel).join(" · ") }, { icon: Clock, label: "Ends", value: "Today · " + timeLabel(new Date(grant.expires_at).toTimeString().slice(0, 5)) }]} /></div>
    <CareDock label="Stop sharing" icon={Ban} back={back} onClick={stop} />
  </div>;
}

function AddSheet({ sandbox, close, saved }: { sandbox: boolean; close: () => void; saved: () => void }) {
  const [type, setType] = useState<DocType>("lab_result");
  const [title, setTitle] = useState("");
  const [issuer, setIssuer] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photo = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const ext = file?.name.split(".").pop()?.toLowerCase() || "pdf";
      await api.careUploadVaultDocument({ document_type: type, title: title.trim(), issuer_name: issuer.trim() || undefined, storage_key: "vault/" + Date.now() + "_" + title.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_") + "." + ext, is_synthetic_sandbox: sandbox });
      saved();
    } catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  return <CareSheet title="Add file" close={close}>
    <div className="care-grid c3" role="radiogroup" aria-label="Kind of file">{TYPES.map((t) => <CareOption key={t.value} col on={type === t.value} onClick={() => setType(t.value)} icon={t.icon} label={t.label} />)}</div>
    <div className="care-grid">
      <CareOption col on={!!file && file.type.startsWith("image/")} onClick={() => photo.current?.click()} icon={Camera} label="Take photo" />
      <CareOption col on={!!file && !file.type.startsWith("image/")} onClick={() => pick.current?.click()} icon={Upload} label={file ? file.name.slice(0, 18) : "Choose file"} />
    </div>
    <input ref={photo} type="file" accept="image/*" capture="environment" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
    <input ref={pick} type="file" accept="image/*,application/pdf" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
    <label className="care-field"><input aria-label="Name" placeholder="Name, like Full blood count" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} /></label>
    <label className="care-field"><input aria-label="Lab or clinic" placeholder="Lab or clinic" value={issuer} maxLength={80} onChange={(e) => setIssuer(e.target.value)} /></label>
    {error && <CareStatus tone="error">{error}</CareStatus>}
    <CareDock label="Save to Records" icon={Lock} disabled={!title.trim()} busy={busy} onClick={save} />
  </CareSheet>;
}
