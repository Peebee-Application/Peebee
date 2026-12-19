"use client";

import { DatePicker } from "@peebee/shared/date-time-picker";
import {
  HIRE_CATEGORIES, hireRoleDbId, searchHireRoles,
  type HireDocument, type HireDocumentKind, type HireMyCv, type HireResidenceType, type HireReusable, type TalentRateType,
} from "@peebee/shared";
import {
  ArrowLeft, BadgeCheck, Camera, ChevronDown, Clock3, FileText, IdCard, Link2, Lock, Plus, Search, ShieldCheck, Trash2, Upload, UserRound, Users, Video, X, Home as HomeIcon, Repeat2,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, errorMessage } from "../../lib/api";
import { hireIcon } from "../../lib/hire-icons";

const STEPS = ["roles", "education", "experience", "work", "skills", "rate", "documents"] as const;
type Step = (typeof STEPS)[number] | "status";
const MEDIA_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000").replace(/\/$/, "");
const src = (p: string | null | undefined) => (!p ? "" : /^(https?:|blob:|data:)/.test(p) ? p : `${MEDIA_BASE}${p}`);

const LANGUAGES = ["English", "Luganda", "Kiswahili", "Runyankole", "Lusoga", "Acholi", "Ateso", "Lugbara", "French"];
const RATES: { key: TalentRateType; label: string }[] = [{ key: "day", label: "Day" }, { key: "week", label: "Week" }, { key: "month", label: "Month" }, { key: "job", label: "Job" }];
const RESIDENCE: { key: HireResidenceType; label: string; hint: string }[] = [
  { key: "utility_bill", label: "Bill in my name", hint: "Water, power or other bill, last 3 months" },
  { key: "rental", label: "Rent agreement or receipt", hint: "Rental agreement or rent receipt, last 3 months" },
  { key: "host_letter", label: "Letter from my host", hint: "Landlord, parent or guardian I live with" },
];
const DOC_META: Record<HireDocumentKind, { title: string; sub: string; icon: typeof FileText }> = {
  lc1_letter: { title: "LC1 letter", sub: "From your village or zone chairperson", icon: FileText },
  national_id: { title: "National ID", sub: "NIN and both sides", icon: IdCard },
  referee: { title: "Referee", sub: "Someone who can recommend you", icon: Users },
  residence: { title: "Proof of residence", sub: "Where you live now", icon: HomeIcon },
};
const STATUS: Record<HireDocument["status"], { label: string; cls: string }> = {
  missing: { label: "Missing", cls: "miss" }, pending: { label: "Pending review", cls: "wait" }, approved: { label: "Approved", cls: "ok" }, rejected: { label: "Fix this", cls: "no" },
};

type Profile = { headline: string; bio: string; skills: string[]; languages: string[]; area: string; rateType: TalentRateType; rateUgx: number };

/** Hire sign-up: pick roles, build a CV, add private documents, then wait for staff review. */
export function HireFlow() {
  const router = useRouter();
  const search = useSearchParams();
  const [cv, setCv] = useState<HireMyCv | null>(null);
  const [docs, setDocs] = useState<{ documents: HireDocument[]; reusable: HireReusable[]; billMaxAgeDays: number } | null>(null);
  const [profile, setProfile] = useState<Profile>({ headline: "", bio: "", skills: [], languages: ["English"], area: "", rateType: "day", rateUgx: 0 });
  const [roles, setRoles] = useState<Set<string>>(new Set());
  const [step, setStepState] = useState<Step>("roles");
  const [blocked, setBlocked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setStep = useCallback((s: Step) => {
    setStepState(s);
    setError(null);
    const q = new URLSearchParams(window.location.search);
    q.set("step", s);
    router.replace(`/hire?${q.toString()}`, { scroll: false });
    window.scrollTo({ top: 0 });
  }, [router]);

  const reload = useCallback(async () => {
    const [mine, d] = await Promise.all([api.hireMyCv(), api.hireDocuments()]);
    setCv(mine);
    setDocs(d);
    return mine;
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const mine = await reload();
        setRoles(new Set(mine.roles.map((r) => r.id)));
        const me = await api.talentMe().catch(() => null);
        const p = me?.profile;
        if (p) setProfile({ headline: p.headline, bio: p.bio, skills: p.skills, languages: p.languages.length ? p.languages : ["English"], area: p.area ?? "", rateType: (mine.profile?.ratePeriod ?? p.rateType) as TalentRateType, rateUgx: p.rateUgx });
        const wanted = search.get("step") as Step | null;
        if (wanted && (STEPS as readonly string[]).concat("status").includes(wanted)) setStepState(wanted);
        else if (mine.profile?.submittedAt) setStepState("status");
      } catch (err) {
        const code = (err as { code?: string; status?: number }).code;
        setBlocked(code === "hire_cv_upgrade_pending" ? "Hire sign-up opens very soon. Please check back shortly." : errorMessage(err));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const index = STEPS.indexOf(step as (typeof STEPS)[number]);
  const back = () => (index > 0 ? setStep(STEPS[index - 1]) : step === "status" ? setStep("documents") : router.push("/"));

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }

  const roleNames = useMemo(() => {
    const byId = new Map<string, string>();
    for (const c of HIRE_CATEGORIES) for (const r of c.roles) byId.set(hireRoleDbId(c.id, r), r);
    return byId;
  }, []);

  const saveProfile = async () => {
    const years = Math.max(0, ...((cv?.experience ?? []).map((e) => {
      const from = Number((e.startDate ?? "").slice(0, 4));
      const to = e.current ? new Date().getFullYear() : Number((e.endDate ?? "").slice(0, 4));
      return from && to ? to - from : 0;
    })));
    const firstRole = [...roles].map((id) => roleNames.get(id)).find(Boolean) ?? "Worker";
    await api.talentSaveProfile({
      headline: profile.headline.trim().length >= 3 ? profile.headline.trim() : firstRole, bio: profile.bio, skills: profile.skills, languages: profile.languages,
      categoryIds: [...roles], area: profile.area || undefined, rateType: profile.rateType, rateUgx: profile.rateUgx, experienceYears: Math.min(70, years),
    });
  };

  const next = () => run(async () => {
    if (step === "roles") { await api.hireSetRoles([...roles]); await reload(); }
    if (step === "rate") await saveProfile();
    if (step === "documents") { await api.hireSubmit(); await reload(); setStep("status"); return; }
    if (step === "status") { router.push("/"); return; }
    setStep(STEPS[index + 1]);
  });

  const nextLabel = step === "documents" ? "Submit for review" : step === "status" ? "Done" : "Next";
  const docsReady = (docs?.documents ?? []).every((d) => d.status === "pending" || d.status === "approved");
  const canNext = !busy && (step !== "roles" || roles.size > 0) && (step !== "rate" || profile.rateUgx > 0) && (step !== "documents" || docsReady);

  if (blocked) {
    return (
      <div className="cv-page"><div className="cv-status"><span className="big"><Clock3 size={44} aria-hidden /></span><h1>Peebee Hire</h1><p>{blocked}</p></div>
        <Foot onBack={() => router.push("/")} label="Back" onNext={() => router.push("/")} /></div>
    );
  }
  if (!cv || !docs) return <div className="cv-page" aria-busy="true"><p className="cv-hint">Loading…</p></div>;

  return (
    <div className="cv-page">
      {step !== "status" ? (
        <div className="cv-step"><b>Step {index + 1} of {STEPS.length}</b><span className="cv-dots" aria-hidden>{STEPS.map((s, i) => <i key={s} className={i === index ? "on" : ""} />)}</span></div>
      ) : null}
      {step === "roles" ? <RolesStep selected={roles} onChange={setRoles} roleNames={roleNames} /> : null}
      {step === "education" ? <EducationStep cv={cv} reload={reload} run={run} /> : null}
      {step === "experience" ? <ExperienceStep cv={cv} reload={reload} run={run} /> : null}
      {step === "work" ? <WorkStep cv={cv} reload={reload} run={run} /> : null}
      {step === "skills" ? <SkillsStep cv={cv} profile={profile} setProfile={setProfile} reload={reload} run={run} /> : null}
      {step === "rate" ? <RateStep profile={profile} setProfile={setProfile} /> : null}
      {step === "documents" ? <DocumentsStep docs={docs} reload={reload} run={run} /> : null}
      {step === "status" ? <StatusStep cv={cv} docs={docs.documents} onEdit={() => setStep("roles")} onDocs={() => setStep("documents")} /> : null}
      {error ? <p className="cv-error" role="alert">{error}</p> : null}
      <Foot onBack={back} label={busy ? "Saving…" : nextLabel} disabled={!canNext} onNext={next} />
    </div>
  );
}

function Foot({ onBack, onNext, label, disabled }: { onBack: () => void; onNext: () => void; label: string; disabled?: boolean }) {
  return (
    <div className="cv-foot"><div>
      <button type="button" className="cv-backbtn" aria-label="Back" onClick={onBack}><ArrowLeft size={22} aria-hidden /></button>
      <button type="button" className="cv-next" disabled={disabled} onClick={onNext}>{label}</button>
    </div></div>
  );
}

function Sheet({ title, onClose, children, action }: { title: string; onClose: () => void; children: ReactNode; action?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="cv-dim" onClick={onClose} aria-hidden />
      <div className="cv-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <span className="cv-handle" aria-hidden />
        <div className="cv-sheet-h"><h2>{title}</h2><button type="button" className="cv-x" aria-label="Close" onClick={onClose}><X size={20} aria-hidden /></button></div>
        <div className="cv-sheet-body">{children}</div>
        {action}
      </div>
    </>
  );
}

// ---- 1. Roles ------------------------------------------------------------------------------------

function RolesStep({ selected, onChange, roleNames }: { selected: Set<string>; onChange: (s: Set<string>) => void; roleNames: Map<string, string> }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (id: string) => {
    const nextSet = new Set(selected);
    if (nextSet.has(id)) nextSet.delete(id);
    else if (nextSet.size < 10) nextSet.add(id);
    onChange(nextSet);
  };
  const matches = q.trim() ? searchHireRoles(q, 8) : [];
  const cat = HIRE_CATEGORIES.find((c) => c.id === open);
  return (
    <>
      <h1 className="cv-title">What work do you do?</h1>
      <p className="cv-hint">Pick every role you can be hired for.</p>
      <label className="cv-search"><Search size={20} aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Role or skill" aria-label="Search roles" /></label>
      {selected.size ? <div className="cv-pills">{[...selected].map((id) => <button key={id} type="button" className="cv-pill" onClick={() => toggle(id)}>{roleNames.get(id) ?? id}<X size={14} aria-label="Remove" /></button>)}</div> : null}
      {matches.length ? (
        <div className="cv-roles" style={{ marginTop: 12 }}>
          {matches.map((m) => { const id = hireRoleDbId(m.categoryId, m.role); return (
            <button key={id} type="button" className={`cv-role ${selected.has(id) ? "is-on" : ""}`} aria-pressed={selected.has(id)} onClick={() => toggle(id)}><span>{m.role}<small>{m.categoryLabel}</small></span></button>
          ); })}
        </div>
      ) : (
        <div className="cv-tiles">
          {HIRE_CATEGORIES.map((c) => {
            const Icon = hireIcon(c.icon);
            const n = c.roles.filter((r) => selected.has(hireRoleDbId(c.id, r))).length;
            return (
              <button key={c.id} type="button" className={`cv-tile ${n ? "is-on" : ""}`} onClick={() => setOpen(c.id)}>
                <span className="cv-ic"><Icon size={20} aria-hidden /></span><b>{c.label}</b>{n ? <span className="cv-count">{n}</span> : null}
              </button>
            );
          })}
        </div>
      )}
      {cat ? (
        <Sheet title={cat.label} onClose={() => setOpen(null)} action={<button type="button" className="cv-next" onClick={() => setOpen(null)}>Done</button>}>
          <div className="cv-roles">
            {cat.roles.map((r) => { const id = hireRoleDbId(cat.id, r); return (
              <button key={id} type="button" className={`cv-role ${selected.has(id) ? "is-on" : ""}`} aria-pressed={selected.has(id)} onClick={() => toggle(id)}>{r}</button>
            ); })}
          </div>
        </Sheet>
      ) : null}
    </>
  );
}

type StepProps = { cv: HireMyCv; reload: () => Promise<HireMyCv>; run: (fn: () => Promise<void>) => Promise<void> };

// ---- 2. Education ----------------------------------------------------------------------------------

function EducationStep({ cv, reload, run }: StepProps) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ school: "", qualification: "", startYear: "", endYear: "", ongoing: false });
  const save = () => run(async () => {
    await api.hireAddCvItem("education", { school: f.school, qualification: f.qualification, startYear: Number(f.startYear) || undefined, endYear: f.ongoing ? undefined : Number(f.endYear) || undefined, ongoing: f.ongoing });
    await reload();
    setOpen(false);
    setF({ school: "", qualification: "", startYear: "", endYear: "", ongoing: false });
  });
  return (
    <>
      <h1 className="cv-title">Your education</h1>
      <p className="cv-hint">Schools, colleges and courses.</p>
      <div className="cv-list">
        {cv.education.map((e) => (
          <div key={e.id} className="cv-card cv-row">
            <span className="cv-ic"><FileText size={20} aria-hidden /></span>
            <div className="t"><div className="cv-v">{e.qualification || e.school}</div><div className="cv-k">{[e.school, [e.startYear, e.ongoing ? "now" : e.endYear].filter(Boolean).join(" – ")].filter(Boolean).join(" · ")}</div></div>
            <button type="button" className="cv-del" aria-label="Remove" onClick={() => run(async () => { await api.hireDeleteCvItem("education", e.id); await reload(); })}><Trash2 size={18} aria-hidden /></button>
          </div>
        ))}
      </div>
      <button type="button" className="cv-add" onClick={() => setOpen(true)}><Plus size={20} aria-hidden />Add school</button>
      {open ? (
        <Sheet title="Add school" onClose={() => setOpen(false)} action={<button type="button" className="cv-next" disabled={f.school.trim().length < 2} onClick={save}>Save</button>}>
          <label className="cv-field"><span className="cv-lab">School or college</span><input className="cv-input" value={f.school} onChange={(e) => setF({ ...f, school: e.target.value })} /></label>
          <label className="cv-field"><span className="cv-lab">What you studied</span><input className="cv-input" value={f.qualification} onChange={(e) => setF({ ...f, qualification: e.target.value })} placeholder="e.g. Diploma in Catering" /></label>
          <div className="cv-grid2 cv-field">
            <label><span className="cv-lab">From</span><input className="cv-input" inputMode="numeric" maxLength={4} value={f.startYear} onChange={(e) => setF({ ...f, startYear: e.target.value.replace(/\D/g, "") })} placeholder="2018" /></label>
            <label><span className="cv-lab">To</span><input className="cv-input" inputMode="numeric" maxLength={4} disabled={f.ongoing} value={f.ongoing ? "" : f.endYear} onChange={(e) => setF({ ...f, endYear: e.target.value.replace(/\D/g, "") })} placeholder={f.ongoing ? "Now" : "2020"} /></label>
          </div>
          <Toggle label="Still studying" on={f.ongoing} onChange={(v) => setF({ ...f, ongoing: v })} />
        </Sheet>
      ) : null}
    </>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return <div className="cv-toggle"><span>{label}</span><button type="button" role="switch" aria-checked={on} aria-label={label} className="cv-switch" onClick={() => onChange(!on)} /></div>;
}

// ---- 3. Experience --------------------------------------------------------------------------------

function ExperienceStep({ cv, reload, run }: StepProps) {
  const [open, setOpen] = useState(false);
  const blank = { title: "", organization: "", startDate: "", endDate: "", current: false, description: "" };
  const [f, setF] = useState(blank);
  const save = () => run(async () => {
    await api.hireAddCvItem("experience", { title: f.title, organization: f.organization, startDate: f.startDate || undefined, endDate: f.current ? undefined : f.endDate || undefined, current: f.current, description: f.description });
    await reload();
    setOpen(false);
    setF(blank);
  });
  const month = (v: string | null) => (v ? new Date(`${v.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }) : "");
  return (
    <>
      <h1 className="cv-title">Where have you worked?</h1>
      <p className="cv-hint">Homes, shops or companies. Newest first.</p>
      <div className="cv-time">
        {cv.experience.map((e) => (
          <div key={e.id} className="cv-card cv-row">
            <div className="t"><div className="cv-v">{e.title}</div><div className="cv-k">{e.organization}</div><div className="cv-k">{[month(e.startDate), e.current ? "now" : month(e.endDate)].filter(Boolean).join(" – ")}</div></div>
            <button type="button" className="cv-del" aria-label="Remove" onClick={() => run(async () => { await api.hireDeleteCvItem("experience", e.id); await reload(); })}><Trash2 size={18} aria-hidden /></button>
          </div>
        ))}
      </div>
      <button type="button" className="cv-add" onClick={() => setOpen(true)}><Plus size={20} aria-hidden />Add work</button>
      {open ? (
        <Sheet title="Add work" onClose={() => setOpen(false)} action={<button type="button" className="cv-next" disabled={f.title.trim().length < 2} onClick={save}>Save</button>}>
          <label className="cv-field"><span className="cv-lab">Job</span><input className="cv-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Nanny" /></label>
          <label className="cv-field"><span className="cv-lab">Where</span><input className="cv-input" value={f.organization} onChange={(e) => setF({ ...f, organization: e.target.value })} placeholder="e.g. A family home in Ntinda" /></label>
          <div className="cv-grid2 cv-field">
            <label><span className="cv-lab">From</span><input className="cv-input" type="month" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></label>
            <label><span className="cv-lab">To</span><input className="cv-input" type="month" disabled={f.current} value={f.current ? "" : f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></label>
          </div>
          <Toggle label="I still work here" on={f.current} onChange={(v) => setF({ ...f, current: v })} />
          <label className="cv-field"><span className="cv-lab">What you did (optional)</span><textarea className="cv-input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
        </Sheet>
      ) : null}
    </>
  );
}

// ---- 4. Work: profile photo, photos, videos, links ------------------------------------------------

function WorkStep({ cv, reload, run }: StepProps) {
  const photoInput = useRef<HTMLInputElement | null>(null);
  const [sheet, setSheet] = useState<"media" | "link" | null>(null);
  const [f, setF] = useState<{ file: File | null; before: File | null; title: string; url: string }>({ file: null, before: null, title: "", url: "" });
  const reset = () => { setSheet(null); setF({ file: null, before: null, title: "", url: "" }); };
  const uploadPhoto = (file: File) => run(async () => {
    const up = await api.hireUploadMedia(file);
    await api.hireSetPhoto({ photoKey: up.key });
    await reload();
  });
  const saveMedia = () => run(async () => {
    if (!f.file) return;
    const up = await api.hireUploadMedia(f.file);
    const before = f.before && up.kind === "photo" ? await api.hireUploadMedia(f.before) : null;
    await api.hireAddCvItem("portfolio", { kind: up.kind, mediaKey: up.key, beforeKey: before?.key, title: f.title });
    await reload();
    reset();
  });
  const saveLink = () => run(async () => { await api.hireAddCvItem("portfolio", { kind: "link", url: f.url, title: f.title }); await reload(); reset(); });
  const media = cv.portfolio.filter((p) => p.kind !== "link");
  const links = cv.portfolio.filter((p) => p.kind === "link");
  return (
    <>
      <h1 className="cv-title">Show your work</h1>
      <p className="cv-hint">A clear photo of you, and photos or short videos of your work.</p>
      <div className="cv-me">
        <button type="button" className={`cv-me-photo ${cv.photoUrl ? "has" : ""}`} onClick={() => photoInput.current?.click()} aria-label="Add your photo">
          {cv.photoUrl ? <img src={src(cv.photoUrl)} alt="" /> : <Camera size={32} aria-hidden />}
        </button>
        <div><div className="cv-v">Your photo</div><div className="cv-k">Face clear, good light</div></div>
        <input ref={photoInput} className="cv-file" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) uploadPhoto(file); e.target.value = ""; }} />
      </div>
      <h2 className="cv-h2">Photos and videos</h2>
      <div className="cv-grid">
        {media.map((p) => (
          <div key={p.id} className="cv-photo">
            {p.kind === "video" ? <video src={src(p.mediaUrl)} muted playsInline preload="metadata" /> : <img src={src(p.mediaUrl)} alt="" />}
            {p.kind === "video" ? <em><Video size={12} aria-hidden />Video</em> : p.beforeUrl ? <em>Before · After</em> : null}
            {p.title ? <span>{p.title}</span> : null}
            <button type="button" className="cv-del" aria-label="Remove" onClick={() => run(async () => { await api.hireDeleteCvItem("portfolio", p.id); await reload(); })}><Trash2 size={16} aria-hidden /></button>
          </div>
        ))}
        <button type="button" className="cv-photoadd" onClick={() => setSheet("media")}><Plus size={28} aria-hidden />Add photo or video</button>
      </div>
      {links.map((l) => (
        <div key={l.id} className="cv-card cv-row" style={{ marginTop: 12 }}>
          <span className="cv-ic"><Link2 size={20} aria-hidden /></span><div className="t"><div className="cv-v">{l.title || "Link"}</div><div className="cv-k" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.url}</div></div>
          <button type="button" className="cv-del" aria-label="Remove" onClick={() => run(async () => { await api.hireDeleteCvItem("portfolio", l.id); await reload(); })}><Trash2 size={18} aria-hidden /></button>
        </div>
      ))}
      <button type="button" className="cv-add" onClick={() => setSheet("link")}><Link2 size={20} aria-hidden />Add a link</button>
      {sheet === "media" ? (
        <Sheet title="Add photo or video" onClose={reset} action={<button type="button" className="cv-next" disabled={!f.file} onClick={saveMedia}>Save</button>}>
          <FilePick label={f.file ? f.file.name : "Choose photo or video"} accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" has={!!f.file} onPick={(file) => setF({ ...f, file })} icon={<Upload size={22} aria-hidden />} />
          {f.file && f.file.type.startsWith("image/") ? <FilePick label={f.before ? f.before.name : "Before photo (optional)"} accept="image/jpeg,image/png,image/webp" has={!!f.before} onPick={(before) => setF({ ...f, before })} icon={<Repeat2 size={22} aria-hidden />} /> : null}
          <label className="cv-field"><span className="cv-lab">Title (optional)</span><input className="cv-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Kitchen tiles" /></label>
        </Sheet>
      ) : null}
      {sheet === "link" ? (
        <Sheet title="Add a link" onClose={reset} action={<button type="button" className="cv-next" disabled={!/^https:\/\/\S+\.\S+/.test(f.url)} onClick={saveLink}>Save</button>}>
          <label className="cv-field"><span className="cv-lab">Link</span><input className="cv-input" inputMode="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value.trim() })} placeholder="https://" /></label>
          <label className="cv-field"><span className="cv-lab">Name (optional)</span><input className="cv-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. My Instagram" /></label>
        </Sheet>
      ) : null}
    </>
  );
}

function FilePick({ label, sub, accept, has, onPick, icon }: { label: string; sub?: string; accept: string; has: boolean; onPick: (f: File) => void; icon: ReactNode }) {
  const ref = useRef<HTMLInputElement | null>(null);
  return (
    <button type="button" className={`cv-docshot ${has ? "has" : ""}`} style={{ width: "100%", marginTop: 12 }} onClick={() => ref.current?.click()}>
      {icon}<span>{label}</span>{sub ? <small>{sub}</small> : null}
      <input ref={ref} className="cv-file" type="file" accept={accept} onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ""; }} />
    </button>
  );
}

// ---- 5. Skills, languages, certificates -----------------------------------------------------------

function SkillsStep({ cv, profile, setProfile, reload, run }: StepProps & { profile: Profile; setProfile: (p: Profile) => void }) {
  const [skill, setSkill] = useState("");
  const [open, setOpen] = useState(false);
  const [c, setC] = useState({ name: "", issuer: "", year: "" });
  const addSkill = () => {
    const s = skill.trim();
    if (s && !profile.skills.includes(s) && profile.skills.length < 50) setProfile({ ...profile, skills: [...profile.skills, s] });
    setSkill("");
  };
  const toggleLang = (l: string) => setProfile({ ...profile, languages: profile.languages.includes(l) ? profile.languages.filter((x) => x !== l) : [...profile.languages, l].slice(0, 10) });
  const saveCert = () => run(async () => { await api.hireAddCvItem("certifications", { name: c.name, issuer: c.issuer, year: Number(c.year) || undefined }); await reload(); setOpen(false); setC({ name: "", issuer: "", year: "" }); });
  return (
    <>
      <h1 className="cv-title">Skills and languages</h1>
      <p className="cv-hint">What you are good at.</p>
      <h2 className="cv-h2">Skills</h2>
      <div className="cv-chips">{profile.skills.map((s) => <button key={s} type="button" className="cv-chip is-on" onClick={() => setProfile({ ...profile, skills: profile.skills.filter((x) => x !== s) })}>{s}<X size={14} aria-label="Remove" /></button>)}</div>
      <div className="cv-grid2" style={{ gridTemplateColumns: "1fr auto", marginTop: 12 }}>
        <input className="cv-input" value={skill} onChange={(e) => setSkill(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSkill(); } }} placeholder="e.g. First aid" aria-label="New skill" />
        <button type="button" className="cv-backbtn" aria-label="Add skill" onClick={addSkill}><Plus size={22} aria-hidden /></button>
      </div>
      <h2 className="cv-h2">Languages</h2>
      <div className="cv-chips">{LANGUAGES.map((l) => <button key={l} type="button" className={`cv-chip ${profile.languages.includes(l) ? "is-on" : ""}`} aria-pressed={profile.languages.includes(l)} onClick={() => toggleLang(l)}>{l}</button>)}</div>
      <h2 className="cv-h2">Certificates</h2>
      <div className="cv-list" style={{ marginTop: 8 }}>
        {cv.certifications.map((x) => (
          <div key={x.id} className="cv-card cv-row">
            <span className="cv-ic"><BadgeCheck size={20} aria-hidden /></span><div className="t"><div className="cv-v">{x.name}</div><div className="cv-k">{[x.issuer, x.year].filter(Boolean).join(" · ")}</div></div>
            <button type="button" className="cv-del" aria-label="Remove" onClick={() => run(async () => { await api.hireDeleteCvItem("certifications", x.id); await reload(); })}><Trash2 size={18} aria-hidden /></button>
          </div>
        ))}
      </div>
      <button type="button" className="cv-add" onClick={() => setOpen(true)}><Plus size={20} aria-hidden />Add certificate</button>
      {open ? (
        <Sheet title="Add certificate" onClose={() => setOpen(false)} action={<button type="button" className="cv-next" disabled={c.name.trim().length < 2} onClick={saveCert}>Save</button>}>
          <label className="cv-field"><span className="cv-lab">Certificate</span><input className="cv-input" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} placeholder="e.g. First aid" /></label>
          <label className="cv-field"><span className="cv-lab">Given by</span><input className="cv-input" value={c.issuer} onChange={(e) => setC({ ...c, issuer: e.target.value })} placeholder="e.g. Uganda Red Cross" /></label>
          <label className="cv-field"><span className="cv-lab">Year</span><input className="cv-input" inputMode="numeric" maxLength={4} value={c.year} onChange={(e) => setC({ ...c, year: e.target.value.replace(/\D/g, "") })} /></label>
        </Sheet>
      ) : null}
    </>
  );
}

// ---- 6. Rate and area ---------------------------------------------------------------------------

function RateStep({ profile, setProfile }: { profile: Profile; setProfile: (p: Profile) => void }) {
  return (
    <>
      <h1 className="cv-title">Your rate</h1>
      <p className="cv-hint">What you charge, in UGX.</p>
      <div className="cv-rates" role="radiogroup" aria-label="Charged per">
        {RATES.map((r) => <button key={r.key} type="button" role="radio" aria-checked={profile.rateType === r.key} className={`cv-rate ${profile.rateType === r.key ? "is-on" : ""}`} onClick={() => setProfile({ ...profile, rateType: r.key })}><span>Per</span><b>{r.label}</b></button>)}
      </div>
      <label className="cv-field"><span className="cv-lab">Amount</span><div className="cv-money"><span>UGX</span><input className="cv-input" inputMode="numeric" value={profile.rateUgx ? profile.rateUgx.toLocaleString("en-US") : ""} onChange={(e) => setProfile({ ...profile, rateUgx: Number(e.target.value.replace(/\D/g, "")) || 0 })} placeholder="0" /></div></label>
      <label className="cv-field"><span className="cv-lab">Where you work</span><input className="cv-input" value={profile.area} onChange={(e) => setProfile({ ...profile, area: e.target.value })} placeholder="e.g. Ntinda, Kampala" /></label>
      <label className="cv-field"><span className="cv-lab">About you</span><textarea className="cv-input" maxLength={2000} value={profile.bio} onChange={(e) => setProfile({ ...profile, bio: e.target.value })} placeholder="A few lines customers will read first." /></label>
    </>
  );
}

// ---- 7. Documents (private) ----------------------------------------------------------------------

type DocsState = { documents: HireDocument[]; reusable: HireReusable[]; billMaxAgeDays: number };
function DocumentsStep({ docs, reload, run }: { docs: DocsState; reload: () => Promise<HireMyCv>; run: StepProps["run"] }) {
  return (
    <>
      <h1 className="cv-title">Your documents</h1>
      <p className="cv-hint">Needed before you can be approved.</p>
      <p className="cv-private"><Lock size={16} aria-hidden />Private. Customers only see a Verified badge.</p>
      {docs.documents.map((d) => <DocCard key={d.kind} doc={d} reusable={docs.reusable.filter((r) => r.kind === d.kind)} reload={reload} run={run} />)}
    </>
  );
}

const REUSE_LABEL: Record<HireReusable["source"], string> = { rider: "Use the one you gave for riding", car_partner: "Use the one from your car listing", selfdrive: "Use the one from Self-drive" };
const today = () => new Date().toISOString().slice(0, 10);
function DocCard({ doc, reusable, reload, run }: { doc: HireDocument; reusable: HireReusable[]; reload: () => Promise<HireMyCv>; run: StepProps["run"] }) {
  const meta = DOC_META[doc.kind];
  const Icon = meta.icon;
  const st = STATUS[doc.status];
  const editable = doc.status === "missing" || doc.status === "rejected";
  const [editing, setEditing] = useState(editable);
  const [file, setFile] = useState<File | null>(null);
  const [back, setBack] = useState<File | null>(null);
  const [nin, setNin] = useState("");
  const [ref, setRef] = useState({ name: "", phone: "", relationship: "" });
  const [type, setType] = useState<HireResidenceType | null>(doc.residenceType ?? null);
  const [issued, setIssued] = useState("");
  const [typeSheet, setTypeSheet] = useState(false);
  const needsDate = type === "utility_bill" || type === "rental";
  const ready =
    doc.kind === "lc1_letter" ? !!file :
    doc.kind === "national_id" ? /^C[MF][A-Z0-9]{12}$/.test(nin.trim().toUpperCase()) && !!file && !!back :
    doc.kind === "referee" ? ref.name.trim().length > 1 && ref.phone.replace(/\D/g, "").length >= 9 && ref.relationship.trim().length > 1 :
    !!type && !!file && (!needsDate || !!issued);
  const send = () => run(async () => {
    const fields: Record<string, string> =
      doc.kind === "national_id" ? { nin: nin.trim().toUpperCase() } :
      doc.kind === "referee" ? { refereeName: ref.name, refereePhone: ref.phone, refereeRelationship: ref.relationship } :
      doc.kind === "residence" ? { residenceType: type ?? "", issuedOn: needsDate ? issued : "" } : {};
    await api.hireUploadDocument(doc.kind, fields, { file, back });
    await reload();
    setEditing(false);
  });
  const reuse = (r: HireReusable) => run(async () => {
    if (doc.kind === "national_id" && !r.hasNin && !/^C[MF][A-Z0-9]{12}$/.test(nin.trim().toUpperCase())) throw new Error("Type your NIN first, then use the saved ID.");
    await api.hireReuseDocument(doc.kind, { source: r.source, nin: nin.trim().toUpperCase() || undefined });
    await reload();
    setEditing(false);
  });
  const masked = doc.nin ? `${doc.nin.slice(0, 4)}•••••${doc.nin.slice(-4)}` : null;
  return (
    <section className={`cv-doc ${doc.status === "approved" ? "is-on" : ""}`}>
      <div className="cv-doc-head">
        <span className="cv-ic"><Icon size={20} aria-hidden /></span>
        <div className="t"><div className="cv-v">{meta.title}</div><div className="cv-k">{doc.kind === "national_id" && masked ? `NIN ${masked}` : doc.kind === "referee" && doc.refereeName ? doc.refereeName : doc.kind === "residence" && doc.residenceType ? RESIDENCE.find((r) => r.key === doc.residenceType)?.label : meta.sub}</div></div>
        <span className={`cv-st ${st.cls}`}>{st.label}</span>
      </div>
      {doc.status === "rejected" && doc.rejectReason ? <p className="cv-why">{doc.rejectReason}</p> : null}
      {!editing ? (
        doc.status !== "approved" ? <button type="button" className="cv-link" onClick={() => setEditing(true)}>Replace</button> : null
      ) : (
        <>
          {reusable.map((r) => <button key={r.source} type="button" className="cv-reuse" onClick={() => reuse(r)}><Repeat2 size={18} aria-hidden />{REUSE_LABEL[r.source]}</button>)}
          {doc.kind === "national_id" ? <label className="cv-field"><span className="cv-lab">NIN number</span><input className="cv-input" value={nin} maxLength={14} autoCapitalize="characters" onChange={(e) => setNin(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="CM00000000XXXX" /></label> : null}
          {doc.kind === "referee" ? (
            <>
              <label className="cv-field"><span className="cv-lab">Name</span><input className="cv-input" value={ref.name} onChange={(e) => setRef({ ...ref, name: e.target.value })} /></label>
              <label className="cv-field"><span className="cv-lab">Phone</span><input className="cv-input" inputMode="tel" value={ref.phone} onChange={(e) => setRef({ ...ref, phone: e.target.value })} placeholder="07XX XXX XXX" /></label>
              <label className="cv-field"><span className="cv-lab">How you know them</span><input className="cv-input" value={ref.relationship} onChange={(e) => setRef({ ...ref, relationship: e.target.value })} placeholder="e.g. Former employer" /></label>
            </>
          ) : null}
          {doc.kind === "residence" ? (
            <div className="cv-field"><span className="cv-lab">Type of proof</span>
              <button type="button" className={`cv-dd ${type ? "" : "is-ph"}`} onClick={() => setTypeSheet(true)}>{type ? RESIDENCE.find((r) => r.key === type)?.label : "Choose"}<ChevronDown size={20} aria-hidden /></button>
            </div>
          ) : null}
          {doc.kind === "residence" && needsDate ? <label className="cv-field"><span className="cv-lab">Date on it</span><DatePicker className="cv-input" max={today()} value={issued} onValueChange={(__val) => setIssued(__val)} /></label> : null}
          {doc.kind !== "referee" ? (
            <div className="cv-docs" style={doc.kind === "national_id" ? undefined : { gridTemplateColumns: "1fr" }}>
              <PickTile label={doc.kind === "national_id" ? "Front" : doc.kind === "lc1_letter" ? "Letter" : "Photo"} file={file} onPick={setFile} />
              {doc.kind === "national_id" ? <PickTile label="Back" file={back} onPick={setBack} /> : null}
            </div>
          ) : null}
          <button type="button" className="cv-send" disabled={!ready} onClick={send}><ShieldCheck size={18} aria-hidden />Send</button>
        </>
      )}
      {typeSheet ? (
        <Sheet title="Type of proof" onClose={() => setTypeSheet(false)}>
          <div className="cv-roles">
            {RESIDENCE.map((r) => <button key={r.key} type="button" className={`cv-role ${type === r.key ? "is-on" : ""}`} aria-pressed={type === r.key} onClick={() => { setType(r.key); setTypeSheet(false); }}><span>{r.label}<small>{r.hint}</small></span></button>)}
          </div>
        </Sheet>
      ) : null}
    </section>
  );
}

function PickTile({ label, file, onPick }: { label: string; file: File | null; onPick: (f: File) => void }) {
  const ref = useRef<HTMLInputElement | null>(null);
  return (
    <button type="button" className={`cv-docshot ${file ? "has" : ""}`} onClick={() => ref.current?.click()}>
      {file ? <FileText size={22} aria-hidden /> : <Camera size={22} aria-hidden />}<span>{label}</span><small>{file ? "Added" : "Take or choose"}</small>
      <input ref={ref} className="cv-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ""; }} />
    </button>
  );
}

// ---- Status --------------------------------------------------------------------------------------

function StatusStep({ cv, docs, onEdit, onDocs }: { cv: HireMyCv; docs: HireDocument[]; onEdit: () => void; onDocs: () => void }) {
  const status = cv.profile?.status ?? "pending";
  const fix = docs.some((d) => d.status === "rejected" || d.status === "missing");
  const live = status === "approved";
  return (
    <>
      <div className="cv-status">
        <span className="big">{live ? <BadgeCheck size={48} aria-hidden /> : fix ? <FileText size={44} aria-hidden /> : <Clock3 size={44} aria-hidden />}</span>
        <h1>{live ? "You're live" : fix ? "One thing to fix" : "We're checking"}</h1>
        <p>{live ? "Customers can find and hire you now." : fix ? "A document needs another look." : "We review documents within 2 working days. We'll message you."}</p>
      </div>
      <div className="cv-list">
        {docs.map((d) => (
          <div key={d.kind} className="cv-card cv-row">
            <span className="cv-ic">{(() => { const I = DOC_META[d.kind].icon; return <I size={20} aria-hidden />; })()}</span>
            <div className="t"><div className="cv-v">{DOC_META[d.kind].title}</div>{d.status === "rejected" && d.rejectReason ? <div className="cv-k">{d.rejectReason}</div> : null}</div>
            <span className={`cv-st ${STATUS[d.status].cls}`}>{STATUS[d.status].label}</span>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "center", gap: 16, marginTop: 16 }}>
        {fix ? <button type="button" className="cv-link" onClick={onDocs}><Upload size={16} aria-hidden />Fix documents</button> : null}
        <button type="button" className="cv-link" onClick={onEdit}><UserRound size={16} aria-hidden />Edit profile</button>
      </div>
    </>
  );
}
