"use client";

import {
  friendlyErrorMessage,
  PETITION_CATEGORIES,
  UGANDA_ELIGIBILITY_AREAS,
  type AuthorityDirectoryEntry,
  type EligibilityMode,
  type PetitionEnvironment,
  type PublicPetitionView,
} from "@peebee/shared";
import { CalendarDays, ChevronRight, Eye, Globe2, Landmark, Lock, MapPin, Save, Send, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useClarionSingleView } from "../clarion/clarion-single-view";
import { CcCalendar, CcChoices, CcSelect, CcSlider, CcStepper, CcTextField } from "../clarion/circles/controls";
import { api } from "../../lib/api";
import type { DemoListing } from "../clarion/clarion-practice-data";
import { PetitionBack, PetitionDock, PetitionSheet, PetitionStatus, PetitionSteps } from "./PetitionUi";
import { Lightbulb, GraduationCap, Droplets, Trees, Bus, Stethoscope, Store } from "lucide-react";

interface Props {
  environment: PetitionEnvironment;
  onCreated: (petition: PublicPetitionView) => void;
  onCancel?: () => void;
  localPractice?: { template: DemoListing; onPublish: (listing: DemoListing) => void };
}

export function PetitionCreateWizard({ environment, onCreated, onCancel, localPractice }: Props) {
  useClarionSingleView(true);
  const [step, setStep] = useState(0);
  const [authorities, setAuthorities] = useState<AuthorityDirectoryEntry[]>([]);
  const [liveAllowed, setLiveAllowed] = useState(false);
  const [publishAllowed, setPublishAllowed] = useState(environment === "practice");
  const draftOnly = environment === "live" && !publishAllowed;

  const [category, setCategory] = useState<string>(localPractice?.template.tag ?? PETITION_CATEGORIES[0]);
  const [title, setTitle] = useState(localPractice?.template.title ?? "");
  const [summary, setSummary] = useState(localPractice?.template.summary ?? "");
  const [requestedAction, setRequestedAction] = useState(localPractice?.template.requestedAction ?? (localPractice ? localPractice.template.summary : ""));

  const [authorityId, setAuthorityId] = useState("");
  const [authorityName, setAuthorityName] = useState("");
  const [authorityOffice, setAuthorityOffice] = useState("");
  const [affectedAreaCode, setAffectedAreaCode] = useState("UG-WKS-ENT");
  const [affectedAreaLabel, setAffectedAreaLabel] = useState("Entebbe Municipality, Wakiso");

  const [eligibilityMode, setEligibilityMode] = useState<EligibilityMode>("area_restricted");
  const [eligibilityAreaCode, setEligibilityAreaCode] = useState("UG-WKS-ENT");
  const [eligibilityAreaLabel, setEligibilityAreaLabel] = useState("Entebbe Municipality, Wakiso");
  const [targetSignatures, setTargetSignatures] = useState(String(localPractice?.template.target ?? 50));
  const [deadlineAt, setDeadlineAt] = useState("");
  const [plannedSubmissionAt, setPlannedSubmissionAt] = useState("");

  const [backupOrganizerName, setBackupOrganizerName] = useState(localPractice ? "Fictional backup organizer" : "");
  const [backupOrganizerUserId, setBackupOrganizerUserId] = useState("");

  const [draftId, setDraftId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (localPractice) return;
    void api
      .clarionPetitionsPublicConfig()
      .then((cfg) => {
        setAuthorities(cfg.authoritiesDirectory.filter((a) => a.environment === environment));
        setLiveAllowed(cfg.liveEnabled && cfg.liveCreationEnabled);
        setPublishAllowed(environment === "practice" || cfg.livePublicationEnabled);
      })
      .catch(() => {});
  }, [environment, localPractice]);

  const selectedDirAuth = authorities.find((a) => a.id === authorityId) ?? null;

  async function saveDraft(publishAfter: boolean) {
    if (localPractice) {
      if (!publishAfter) { setNotice("Draft saved."); return; }
      localPractice.onPublish({...localPractice.template, tag: category, title: title.trim(), summary: summary.trim(), requestedAction: requestedAction.trim(), authority: authorityName.trim() || "Unresolved fictional authority", area: affectedAreaLabel, eligibility: eligibilityMode === "area_restricted" ? "Fictional residents of "+eligibilityAreaLabel : "Fictional Uganda residents", target: Number(targetSignatures) || undefined});
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        environment,
        category,
        title: title.trim(),
        summary: summary.trim(),
        requestedAction: requestedAction.trim(),
        authorityId: selectedDirAuth?.id ?? null,
        authorityName: selectedDirAuth ? selectedDirAuth.name : authorityName.trim() || null,
        authorityOffice: selectedDirAuth ? selectedDirAuth.office : authorityOffice.trim() || null,
        affectedAreaCode: affectedAreaCode || null,
        affectedAreaLabel: affectedAreaLabel.trim(),
        eligibilityMode,
        eligibilityAreaCode: eligibilityMode === "area_restricted" ? eligibilityAreaCode || null : null,
        eligibilityAreaLabel: eligibilityMode === "area_restricted" ? eligibilityAreaLabel.trim() || null : null,
        targetSignatures: targetSignatures.trim() ? Number(targetSignatures) : null,
        deadlineAt: deadlineAt.trim() || null,
        plannedSubmissionAt: plannedSubmissionAt.trim() || null,
        backupOrganizerName: draftOnly ? null : backupOrganizerName.trim() || null,
        backupOrganizerUserId: draftOnly ? null : backupOrganizerUserId.trim() || null,
      };

      const res = draftId
        ? await api.clarionPetitionUpdateDraft(draftId, payload)
        : await api.clarionPetitionCreate(payload);
      setDraftId(res.petition.id);

      if (publishAfter && !draftOnly) {
        const pub = await api.clarionPetitionPublish(res.petition.id);
        onCreated(pub.petition);
      } else {
        if (draftOnly) onCreated(res.petition);
        else setNotice("Draft saved.");
      }
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const [calendar,setCalendar]=useState(false);
  if (environment === "live" && !liveAllowed) {
    return <section className="cp-pet-wrap cc" aria-label="Create a Clarion Petition">
      <div className="cp-pet-empty"><span><Lock size={30}/></span><strong>Starting petitions opens soon</strong></div>
      <PetitionBack onBack={onCancel}/>
    </section>;
  }
  const topicIcons=[Lightbulb,GraduationCap,Droplets,Trees,Bus,Stethoscope,Store];
  const areaOptions=UGANDA_ELIGIBILITY_AREAS.map(a=>({value:a.code,label:a.label,icon:MapPin}));
  const goal=Math.max(1,Number(targetSignatures)||50);
  const setGoal=(n:number)=>setTargetSignatures(String(Math.max(1,Math.min(1000000,Math.round(n)))));
  const dateLabel=(iso:string)=>iso?new Date(iso+"T12:00:00").toLocaleDateString("en-UG",{weekday:"short",day:"numeric",month:"short",year:"numeric"}):"Choose a date";
  const toIso=(d:Date)=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
  const textOk=title.trim().length>=4&&summary.trim().length>=10&&requestedAction.trim().length>=10;
  const row=(Icon:LucideIcon,label:string,value:string,to:number)=><button type="button" className="cc-row-btn" onClick={()=>setStep(to)}><span className="cc-ico sm grey" aria-hidden><Icon size={20}/></span><span className="cc-sp"><span className="cc-s">{label}</span><span className="cc-t">{value}</span></span><ChevronRight size={20} aria-hidden className="cp-pet-chev"/></button>;
  const stepDisabled=busy||(step===0&&title.trim().length<4)||(step===1&&(summary.trim().length<10||requestedAction.trim().length<10));

  return (
    <section className="cp-pet-wrap cp-pet-wizard cc" aria-label="Create a Clarion Petition">
      <PetitionSteps kind="New petition" step={step+1} total={5}/>
      <h2 className="cp-pet-step-title">{["What is it about?","What should change?","Who decides?","Signature goal","Preview"][step]}</h2>
      {notice&&<PetitionStatus tone="ok">{notice}</PetitionStatus>}
      {error&&<PetitionStatus tone="error">{error}</PetitionStatus>}
      {step===0&&<>
        <CcChoices label="Topic" value={category} columns={2} onChange={setCategory} options={PETITION_CATEGORIES.map((c,i)=>({value:c as string,label:c,icon:topicIcons[i%7]}))}/>
        <label className="cc-fieldwrap" htmlFor="cw-title"><span className="cc-label">Title</span><input className="cc-field" id="cw-title" maxLength={160} placeholder="Fix the potholes on Kitoro Road" value={title} onChange={e=>setTitle(e.target.value)}/></label>
      </>}
      {step===1&&<>
        <label className="cc-fieldwrap" htmlFor="cw-action"><span className="cc-label">What should change?</span><textarea className="cc-field cc-textarea" id="cw-action" maxLength={2000} placeholder="Patch and reseal Kitoro Road before the rains." value={requestedAction} onChange={e=>setRequestedAction(e.target.value)}/></label>
        <label className="cc-fieldwrap" htmlFor="cw-summary"><span className="cc-label">Why it matters</span><textarea className="cc-field cc-textarea" id="cw-summary" maxLength={2000} placeholder="What happens today" value={summary} onChange={e=>setSummary(e.target.value)}/></label>
      </>}
      {step===2&&<>
        <CcSelect label="Receiver" sheetTitle="Receiver" icon={Landmark} value={authorityId} placeholder="Not sure yet"
          options={[{value:"",label:"Not sure yet",icon:Landmark},...authorities.map(a=>({value:a.id,label:a.name,sub:a.office,icon:Landmark}))]}
          onChange={id=>{setAuthorityId(id);const found=authorities.find(a=>a.id===id);if(found){setAuthorityName(found.name);setAuthorityOffice(found.office)}}}/>
        {!authorityId&&<CcTextField label="Receiver name (optional)" value={authorityName} onChange={setAuthorityName} placeholder="Town Clerk"/>}
        <CcSelect label="Area" sheetTitle="Area" icon={MapPin} value={affectedAreaCode} options={areaOptions}
          onChange={code=>{setAffectedAreaCode(code);const found=UGANDA_ELIGIBILITY_AREAS.find(a=>a.code===code);if(found)setAffectedAreaLabel(found.label)}}/>
        <CcChoices label="Who can sign" value={eligibilityMode} columns={2} onChange={v=>setEligibilityMode(v as EligibilityMode)}
          options={[{value:"area_restricted",label:"People in this area",icon:UsersRound},{value:"open",label:"Anyone in Uganda",icon:Globe2}]}/>
        {eligibilityMode==="area_restricted"&&<CcSelect label="Signers live in" sheetTitle="Signers live in" icon={MapPin} value={eligibilityAreaCode} options={areaOptions}
          onChange={code=>{setEligibilityAreaCode(code);const found=UGANDA_ELIGIBILITY_AREAS.find(a=>a.code===code);if(found)setEligibilityAreaLabel(found.label)}}/>}
      </>}
      {step===3&&<>
        <CcStepper label="Signature goal" value={goal} min={1} max={1000000} step={10} onChange={setGoal}/>
        <CcSlider label="Signature goal" value={Math.min(goal,Math.max(1000,goal))} min={10} max={Math.max(1000,goal)} step={10} onChange={setGoal}/>
        <div className="cc-fieldwrap"><span className="cc-label">Deliver on</span><button type="button" className="cc-field" onClick={()=>setCalendar(true)}><CalendarDays size={20} aria-hidden/><span className={"cc-field-text"+(plannedSubmissionAt?"":" ph")}>{dateLabel(plannedSubmissionAt)}</span></button></div>
        {!draftOnly&&<CcTextField label="Backup organizer" value={backupOrganizerName} onChange={setBackupOrganizerName} placeholder="Full name"/>}
        {!draftOnly&&<CcTextField label="Backup's Peebee ID (optional)" value={backupOrganizerUserId} onChange={setBackupOrganizerUserId}/>}
      </>}
      {step===4&&<>
        <div className="cc-card cp-pet-preview"><div className="cp-pet-pills"><span className="cp-pet-pill cp-pet-pill--gold"><Eye size={14} aria-hidden/> Preview</span><span className="cp-pet-pill">{category}</span></div><h3>{title||"Untitled petition"}</h3><small><MapPin size={14} className="inline"/> {affectedAreaLabel}</small><p>{requestedAction}</p></div>
        <div className="cc-card cp-pet-rows">
          {row(Landmark,"Receiver",selectedDirAuth?.name||authorityName||"Not sure yet",2)}
          {row(UsersRound,"Who can sign",eligibilityMode==="area_restricted"?eligibilityAreaLabel:"Anyone in Uganda",2)}
          {row(CalendarDays,"Deliver on",(plannedSubmissionAt?dateLabel(plannedSubmissionAt):"No date")+" · Goal "+goal.toLocaleString("en-UG"),3)}
          {!draftOnly&&row(UserRound,"Backup",backupOrganizerName||"Add a backup organizer",3)}
        </div>
        {!draftOnly&&<button type="button" className="cp-pet-btn cp-pet-btn--muted" disabled={busy||!textOk} onClick={()=>void saveDraft(false)}><Save size={18} aria-hidden/> Save draft</button>}
      </>}
      {step<4?<PetitionDock back={step===0?onCancel:()=>setStep(s=>s-1)} action={()=>setStep(s=>s+1)} disabled={stepDisabled} label="Next"/>
        :draftOnly?<PetitionDock back={()=>setStep(3)} icon={Save} action={()=>void saveDraft(false)} disabled={busy||!textOk} busy={busy} label="Save private draft"/>
        :<PetitionDock back={()=>setStep(3)} icon={Send} confirm action={()=>void saveDraft(true)} disabled={busy||!textOk||!backupOrganizerName.trim()} busy={busy} label="Publish petition"/>}
      {calendar&&<PetitionSheet title="Deliver on" close={()=>setCalendar(false)}>
        <CcCalendar value={plannedSubmissionAt?new Date(plannedSubmissionAt+"T12:00:00"):null} min={new Date()} onChange={d=>setPlannedSubmissionAt(toIso(d))}/>
        <PetitionDock icon={CalendarDays} action={()=>setCalendar(false)} label={plannedSubmissionAt?dateLabel(plannedSubmissionAt):"Done"}/>
      </PetitionSheet>}
    </section>
  );
}
