"use client";

import type { CourseBlueprint, LearnStudioCourseDetail, ProfessionalTeachingBrief } from "@peebee/shared";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { cardCls, Notice } from "../ui";

const textInput="min-h-11 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink";
const button="min-h-10 rounded-xl border border-[var(--border-faint)] px-3 text-sm font-bold disabled:opacity-50";
const primary="min-h-11 rounded-xl bg-gold px-4 text-sm font-extrabold text-ink-gold disabled:opacity-50";
const lines=(value:string)=>value.split("\n").map(s=>s.trim()).filter(Boolean);
type Caps=Awaited<ReturnType<typeof api.learnStudioProviderCapabilities>>;
const initialBrief=(topic:string):ProfessionalTeachingBrief=>({topic,outcome:"",audience:"Adult learners",language:"English",pace:"standard",category:"General",teachingApproach:"Worked examples"});

/** A professional draft is never an Explorer course. The server checks eligibility on each mutation. */
export function ProfessionalProviderComposer({initialTopic="",draftId}: {initialTopic?:string;draftId?:string}) {
 const router=useRouter();
 const [caps,setCaps]=useState<Caps|null>(null),[brief,setBrief]=useState(()=>initialBrief(initialTopic));
 const [sources,setSources]=useState(""),[examples,setExamples]=useState(""),[misconceptions,setMisconceptions]=useState("");
 const [blueprint,setBlueprint]=useState<CourseBlueprint|null>(null),[courseId,setCourseId]=useState(draftId??"");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const locked=useRef(false);
 const [loaded,setLoaded]=useState(false);
 useEffect(()=>{let active=true;setLoaded(false);setError("");(async()=>{
  try{
   const c=await api.learnStudioProviderCapabilities();if(!active)return;setCaps(c);
   if(draftId&&c.canAccessStudio){const r=await api.learnStudioCourseDetail(draftId); if(!active)return;
    if(r.course.originMode==="explorer"||!r.course.blueprint)throw Error("Choose a professional blueprint draft.");
    if(r.course.lessonCount>0){router.replace("/create?edit="+encodeURIComponent(draftId));return;}
    setCourseId(draftId);setBlueprint(r.course.blueprint);
   }
  }catch(e){if(active)setError(errorMessage(e));}finally{if(active)setLoaded(true);}
 })();return()=>{active=false;};},[draftId,router]);
 function update<K extends keyof ProfessionalTeachingBrief>(key:K,value:ProfessionalTeachingBrief[K]){setBrief(b=>({...b,[key]:value}));}
 async function run(work:()=>Promise<void>){if(locked.current)return;locked.current=true;setBusy(true);setError("");setNotice("");try{await work();}catch(e){setError(errorMessage(e));}finally{locked.current=false;setBusy(false);}}
 const create=()=>run(async()=>{
  if(!caps?.canAccessStudio||courseId)return;
  const r=await api.learnStudioCreateBlueprint({...brief,sources:lines(sources),examples:lines(examples),misconceptions:lines(misconceptions)});
  setCourseId(r.courseId);setBlueprint(r.blueprint);setNotice("Private blueprint saved. Review the plan before generating lessons.");
  router.replace("/create?blueprint="+encodeURIComponent(r.courseId));
 });
 const save=()=>run(async()=>{if(!blueprint||!courseId)return;const r=await api.learnStudioSaveBlueprint(courseId,blueprint);setBlueprint(r.blueprint);setNotice("Blueprint saved.");});
 const expand=()=>run(async()=>{if(!blueprint||!courseId)return;
  const r=await api.learnStudioSaveBlueprint(courseId,blueprint);setBlueprint(r.blueprint);
  const out=await api.learnStudioExpandBlueprint(courseId,{includeImages:false,includeAudio:false});
  if(!out.course.lessonCount)throw Error("Lessons did not finish. Reopen the saved draft before retrying.");
  router.push("/create?edit="+encodeURIComponent(courseId));
 });
 function editModule(i:number,patch:Partial<CourseBlueprint["modules"][number]>){setBlueprint(b=>b?{...b,modules:b.modules.map((m,k)=>k===i?{...m,...patch}:m)}:b);}
 function move(i:number,delta:number){setBlueprint(b=>{if(!b)return b;const modules=[...b.modules],j=i+delta;if(j<0||j>=modules.length)return b;[modules[i],modules[j]]=[modules[j]!,modules[i]!];return {...b,modules:modules.map((m,k)=>({...m,orderIndex:k}))};});}
 return <section className="mx-auto max-w-4xl space-y-4 pb-24">
   <header className="space-y-1"><h1 className="text-2xl font-black text-ink">Professional Course Studio</h1><p className="text-sm text-ink-500">Build a teaching blueprint, create a private draft, and review the exact edition before publishing. This is distinct from Quick and Deep Learn.</p></header>
   {error&&<Notice tone="error"><p role="alert">{error}</p></Notice>}
   {notice&&<Notice tone="success"><p role="status">{notice}</p></Notice>}
   {!loaded?<p role="status">Checking Provider Studio eligibility…</p>:!caps?.canAccessStudio?<div className={cardCls+" space-y-3 p-4"}>
    <p>{caps?.isProvider&&caps.studioSubscriptionRequired?"Your Provider Studio subscription is not active. Existing drafts and student access are preserved.":"Activate an eligible Learn Provider account before authoring professional courses."}</p>
    <Link href="/create?explore=1" className={button+" inline-flex items-center"}>Study for yourself with AI Learn</Link>
   </div>:!blueprint?<form className={cardCls+" grid gap-4 p-5 sm:grid-cols-2"} onSubmit={e=>{e.preventDefault();void create();}}>
    <label className="sm:col-span-2 font-bold text-sm">Course topic<input required minLength={2} maxLength={300} className={textInput} value={brief.topic} onChange={e=>update("topic",e.target.value)} /></label>
    <label className="sm:col-span-2 font-bold text-sm">What should a learner be able to do afterwards?<textarea required minLength={5} maxLength={500} rows={3} className={textInput} value={brief.outcome} onChange={e=>update("outcome",e.target.value)}/></label>
    <label className="font-bold text-sm">Intended audience<input required maxLength={200} className={textInput} value={brief.audience} onChange={e=>update("audience",e.target.value)}/></label>
    <label className="font-bold text-sm">Prior knowledge<input maxLength={400} className={textInput} value={brief.priorKnowledge??""} onChange={e=>update("priorKnowledge",e.target.value)}/></label>
    <label className="font-bold text-sm">Difficulty / level<input maxLength={60} className={textInput} value={brief.level??"Intermediate"} onChange={e=>update("level",e.target.value)}/></label>
    <label className="font-bold text-sm">Language<input maxLength={60} className={textInput} value={brief.language??"English"} onChange={e=>update("language",e.target.value)}/></label>
    <label className="font-bold text-sm">Category<input maxLength={80} className={textInput} value={brief.category??""} onChange={e=>update("category",e.target.value)}/></label>
    <fieldset className="space-y-1"><legend className="text-sm font-bold">Course depth</legend><div role="group" className="filter-bar flex gap-1">{(["short","standard","deep"] as const).map(v=><button key={v} type="button" aria-pressed={brief.pace===v} className={button+" capitalize"} onClick={()=>update("pace",v)}>{v}</button>)}</div></fieldset>
    <label className="sm:col-span-2 font-bold text-sm">Teaching approach<input maxLength={160} className={textInput} value={brief.teachingApproach??""} onChange={e=>update("teachingApproach",e.target.value)}/></label>
    <label className="sm:col-span-2 font-bold text-sm">References or sources (one per line)<textarea rows={3} maxLength={6000} className={textInput} value={sources} onChange={e=>setSources(e.target.value)}/></label>
    <label className="font-bold text-sm">Your own examples (one per line)<textarea rows={3} maxLength={6000} className={textInput} value={examples} onChange={e=>setExamples(e.target.value)}/></label>
    <label className="font-bold text-sm">Common misconceptions (one per line)<textarea rows={3} maxLength={4500} className={textInput} value={misconceptions} onChange={e=>setMisconceptions(e.target.value)}/></label>
    <button disabled={busy||!!courseId} className={primary+" sm:col-span-2"}>{busy?"Saving…":"Create private blueprint"}</button>
    <Link href="/create?explore=1" className="text-sm font-bold text-gold">Study for yourself instead</Link>
   </form>:<div className={cardCls+" space-y-5 p-5"}>
    <h2 className="text-xl font-black">Review teaching blueprint</h2>
    <label className="block text-sm font-bold">Blueprint title<input required maxLength={180} value={blueprint.title} className={textInput} onChange={e=>setBlueprint(b=>b&&({...b,title:e.target.value}))}/></label>
    <label className="block text-sm font-bold">Learning outcome<textarea maxLength={500} className={textInput} value={blueprint.outcome} onChange={e=>setBlueprint(b=>b&&({...b,outcome:e.target.value}))}/></label>
    {blueprint.qualityWarnings?.map(w=><p key={w} className="text-sm text-ink-500">{w}</p>)}
    {blueprint.modules.map((m,i)=><section key={m.id} className="space-y-3 rounded-xl border border-[var(--border-faint)] p-3">
      <div className="flex items-end gap-2"><label className="min-w-0 flex-1 text-sm font-bold">Module {i+1} title<input maxLength={180} className={textInput} value={m.title} onChange={e=>editModule(i,{title:e.target.value})}/></label><button type="button" aria-label={"Move module "+(i+1)+" up"} disabled={i===0||busy} onClick={()=>move(i,-1)} className={button}>↑</button><button type="button" aria-label={"Move module "+(i+1)+" down"} disabled={i===blueprint.modules.length-1||busy} onClick={()=>move(i,1)} className={button}>↓</button></div>
      {m.lessons.map((l,j)=><div key={l.id} className="grid gap-2 sm:grid-cols-2"><label className="text-xs font-bold">Lesson {i+1}.{j+1} title<input maxLength={180} className={textInput} value={l.title} onChange={e=>editModule(i,{lessons:m.lessons.map((x,k)=>k===j?{...x,title:e.target.value}:x)})}/></label><label className="text-xs font-bold">Lesson {i+1}.{j+1} objective<input maxLength={400} className={textInput} value={l.objective} onChange={e=>editModule(i,{lessons:m.lessons.map((x,k)=>k===j?{...x,objective:e.target.value}:x)})}/></label></div>)}
    </section>)}
    {blueprint.practicalTaskOutline&&<div className="text-sm"><h3 className="font-bold">Practical final task</h3><p>{blueprint.practicalTaskOutline.title}</p><p>{blueprint.practicalTaskOutline.outcomeStatement}</p></div>}
    <p className="text-xs text-ink-500">Expand using the configured teaching model. Image and audio generation are not requested in this step; you can add your own media in the lesson editor.</p>
    <div className="flex flex-wrap gap-2"><button className={button} disabled={busy} onClick={()=>void save()}>Save blueprint</button><button className={primary} disabled={busy} onClick={()=>void expand()}>{busy?"Working…":"Expand blueprint into lessons"}</button></div>
   </div>}
 </section>;
}

export function ProfessionalReviewPanel({course,onReload}:{course:LearnStudioCourseDetail;onReload:()=>Promise<void>}) {
 const [confirmed,setConfirmed]=useState(false),[name,setName]=useState(""),[notes,setNotes]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [reviewed,setReviewed]=useState(false);
 const reviewLock=useRef(false);
 useEffect(()=>{setReviewed(false);setConfirmed(false);setError("");},[course.id,course.currentRevision,course.reviewStatus]);
 async function run(fn:()=>Promise<unknown>){if(reviewLock.current)return;reviewLock.current=true;setBusy(true);setError("");try{await fn();await onReload();}catch(e){setError(errorMessage(e));}finally{reviewLock.current=false;setBusy(false);}}
 if((course.originMode??"explorer")==="explorer")return null;
 return <section className={cardCls+" space-y-3 p-4"}><h2 className="text-base font-extrabold">Publication review</h2><p className="text-sm">Working revision {course.currentRevision??1} · {(course.reviewStatus??"draft").replaceAll("_"," ")}</p>
 {error&&<Notice tone="error"><p role="alert">{error}</p></Notice>}
 {course.rightsConfirmedAt?<p className="text-sm">Material rights have been confirmed.</p>:<div className="space-y-2"><label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I have the necessary rights to use and distribute the materials in this course.</label><button type="button" disabled={!confirmed||busy} className={button} onClick={()=>void run(()=>api.learnStudioSaveAbout(course.id,{...(course.about??{intendedOutcome:course.description||course.title}),rightsConfirmed:true}))}>Save rights confirmation</button></div>}
 {course.reviewStatus==="pending_review"?<div className="space-y-2"><p className="text-sm">Review the current edition, including sources, answers and accessibility. A creator review is not independent.</p><label className="block text-sm font-bold">Reviewer name<input className={textInput} value={name} maxLength={120} onChange={e=>setName(e.target.value)}/></label><label className="block text-sm font-bold">Review comments<textarea className={textInput} maxLength={1500} value={notes} onChange={e=>setNotes(e.target.value)}/></label><label className="flex gap-2 text-sm"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>I have reviewed this exact edition.</label><div className="flex flex-wrap gap-2"><button type="button" className={primary} disabled={busy||!reviewed||name.trim().length<2} onClick={()=>void run(()=>api.learnStudioReviewEdition(course.id,{decision:"approved",reviewerName:name,notes}))}>Approve reviewed edition</button><button type="button" className={button} disabled={busy||name.trim().length<2||!notes.trim()} onClick={()=>void run(()=>api.learnStudioReviewEdition(course.id,{decision:"changes_requested",reviewerName:name,notes}))}>Request changes</button></div></div>:course.reviewStatus==="approved"?<p className="text-sm font-bold">Approved. Use Publish to select visibility and pricing; nothing is published automatically.</p>:<button type="button" className={button} disabled={busy||!course.lessonCount} onClick={()=>void run(()=>api.learnStudioSubmitReview(course.id))}>Submit current edition for review</button>}
 </section>;
}
