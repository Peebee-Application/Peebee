"use client";

import { ArrowRight, Cake, FolderHeart, Megaphone, PiggyBank, ScrollText, UsersRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { isSandboxDemo,isServerPractice } from "@peebee/shared";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { createOptions, type CreateKind } from "./create-options";
import { ClarionProjectsLive } from "../clarion/ClarionProjectsLive";
import { WebCampaignEditor } from "./WebCampaignEditor";
import { PetitionCreateWizard } from "../clarion-petitions/PetitionCreateWizard";
import { useRouter } from "next/navigation";

const icons = { campaign:Megaphone,project:FolderHeart,celebration:Cake,petition:ScrollText,group:UsersRound,circle:PiggyBank };
const fields = {
  project: { basics:"What should the project achieve?", details:"What help do you need?", prompt:"Describe the first milestone and what people can offer." },
  celebration: { basics:"Who or what are you celebrating?", details:"Add a welcome note", prompt:"Use fictional details. Don’t enter a private address or a real guest list." },
  petition: { basics:"What should change?", details:"Who can make the change?", prompt:"Name the fictional decision-maker and what you want them to do." },
  group: { basics:"What brings the group together?", details:"How can people take part?", prompt:"Describe an activity and how a request to join would work." },
  circle: { basics:"What does this Circle aim to do?", details:"How would members join?", prompt:"Describe the fictional invite and approval process. Don’t add anyone’s contact information." },
};
const subscribe = () => () => {};

export function WebCreateFlow({ selected }: { selected?: CreateKind }) {
  const router = useRouter();
  const practice = useSyncExternalStore(subscribe, isCustomerUiPractice, () => null);
  const suffix = practice ? "&practice=ui" : "";
  const [stage, setStage] = useState(0);
  const [title,setTitle] = useState("");
  const [basics,setBasics] = useState("");
  const [details,setDetails] = useState("");
  const [occasion,setOccasion] = useState<"Birthday" | "Wedding">("Birthday");
  const [saved,setSaved] = useState(false);
  const [error,setError] = useState("");
  const choice = createOptions.find(option => option.id === selected);
  useEffect(() => {
    if (practice !== true || !selected || selected === "campaign") return;
    try {
      const draft = JSON.parse(sessionStorage.getItem("clarion.web.practice.draft." + selected) ?? "null");
      if (typeof draft?.title !== "string" || typeof draft.basics !== "string" || typeof draft.details !== "string") return;
      setTitle(draft.title);setBasics(draft.basics);setDetails(draft.details);
      setOccasion(draft.occasion === "Wedding" ? "Wedding" : "Birthday");setStage(2);
    } catch { /* Practice still works without storage. */ }
  }, [practice, selected]);
  function saveSample() {
    if (practice !== true || !selected) return;
    try {
      sessionStorage.setItem("clarion.web.practice.draft." + selected, JSON.stringify({title,basics,details,occasion}));
      setSaved(true);
    } catch { setError("The example couldn’t be saved in this session. Your preview is still here."); }
  }
  if (selected === "campaign") return <><Link className="cw-choice-back" href={"/clarion-web/create" + (practice ? "?practice=ui" : "")}>Choose another type</Link><WebCampaignEditor view="new" /></>;
  if (selected === "project" && practice === false) return <><Link className="cw-choice-back" href="/clarion-web/create">Choose another type</Link><ClarionProjectsLive desktop fallback={<section className="cw-empty"><h2>Project workspace is not activated</h2><p>Explore the fictional walkthrough in Practice.</p><Link className="cw-button" href="/clarion-web/create?type=project&practice=ui">Open Practice</Link></section>} /></>;
  if (selected === "petition" && practice === false) {
    const serverPractice = isSandboxDemo() || isServerPractice();
    const pilotSuffix = serverPractice ? "?practice=server" : "";
    return (
      <section className="cw-create">
        <Link className="cw-choice-back" href="/clarion-web/create">Choose another type</Link>
        <h1 className="page-title">Create a petition</h1>
        <PetitionCreateWizard
          environment={serverPractice ? "practice" : "live"}
          onCreated={(p) => router.push(`/clarion-web/petitions/${encodeURIComponent(p.slug)}${pilotSuffix}`)}
          onCancel={() => router.push(`/clarion-web/petitions${pilotSuffix}`)}
        />
      </section>
    );
  }

  if (!selected || !choice) return <section className="cw-create">
    <h1 className="page-title">What would you like to create?</h1><p>Choose a starting point. You’ll review it before anything is published.</p>
    <div className="cw-create-choices">{createOptions.map(option => { const Icon = icons[option.id]; return <Link key={option.id} href={"/clarion-web/create?type=" + option.id + suffix}>
      <span className="cw-create-icon"><Icon size={25} aria-hidden /></span><div><h2>{option.label}</h2><p>{option.description}</p></div>
      {((option.id !== "campaign" && option.id !== "project") || practice) && <span className="cw-create-tag">Practice</span>}<ArrowRight className="cw-create-arrow" size={18} aria-hidden />
    </Link>; })}</div>
  </section>;
  const hints = fields[selected];
  return <section className="cw-create">
    <Link className="cw-choice-back" href={"/clarion-web/create" + (practice ? "?practice=ui" : "")}>Choose another type</Link>
    <h1 className="page-title">Create a {choice.label.toLowerCase()}</h1>
    {practice !== true ? <div className="cw-empty"><h2>Try this in Practice</h2><p>Live {choice.label.toLowerCase()} creation isn’t connected yet. The walkthrough won’t publish or send anything.</p><a className="cw-button" href={"/clarion-web/create?type=" + selected + "&practice=ui"}>Open Practice</a></div> : <>
      <ol className="cw-steps" aria-label="Creation steps">{["Basics","Details","Preview"].map((label, index) => <li key={label} aria-current={stage === index ? "step" : undefined}><span>{index+1}</span>{label}</li>)}</ol>
      <div className="cw-detail-columns cw-editor-grid"><div className="cw-story"><section>
        {stage < 2 ? <form className="cw-editor" onSubmit={event => {event.preventDefault();if ((stage === 0 && (!title.trim() || !basics.trim())) || (stage === 1 && !details.trim())) {setError("Add the requested details before continuing.");return;}setError("");setStage(s => s+1);}}>
          <h2>{stage === 0 ? "Start with the basics" : hints.details}</h2>
          {stage === 0 ? <>{selected === "celebration" && <label>Occasion<select value={occasion} onChange={e => setOccasion(e.target.value === "Wedding" ? "Wedding" : "Birthday")}><option>Birthday</option><option>Wedding</option></select></label>}<label>Title<input required maxLength={100} value={title} onChange={e => setTitle(e.target.value)} /></label><label>{hints.basics}<textarea required rows={4} maxLength={1000} value={basics} onChange={e => setBasics(e.target.value)} /></label></> : <><p>{hints.prompt}</p><label>{hints.details}<textarea required rows={4} maxLength={1000} value={details} onChange={e => setDetails(e.target.value)} /></label></>}
          <div className="cw-actions">{stage > 0 && <button type="button" className="cw-secondary" onClick={() => {setError("");setStage(s => s-1);}}>Back</button>}<button type="submit" className="cw-button">{stage === 0 ? "Continue to details" : "Preview"}</button></div>
        </form> : <><p className="cw-kicker">{selected === "celebration" ? occasion : choice.label} · Practice draft</p><h2>{title}</h2><p className="cw-storycopy">{basics}</p><h3>{hints.details}</h3><p className="cw-storycopy">{details}</p><div className="cw-actions">
          <button type="button" className="cw-secondary" disabled={saved} onClick={() => setStage(1)}>Back to details</button>
          <button type="button" className="cw-button" disabled={saved} onClick={saveSample}>{saved ? "Sample draft saved" : "Save sample draft"}</button>
        </div>{saved && <p role="status">Sample draft saved in this Practice session. Nothing was published or sent.</p>}</>}
        {error && <p role="alert">{error}</p>}
      </section></div><aside className="cw-actionbox"><span className="cw-kicker">Practice only</span><h2>Try the full setup</h2><p>Use made-up details. This walkthrough doesn’t store a live record, contact anyone, or collect money.</p></aside></div>
    </>}
  </section>;
}
