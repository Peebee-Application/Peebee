"use client";
/* eslint-disable @next/next/no-img-element */
import { Bell, Check, ChevronRight, Grid2X2, Plus, Search, SlidersHorizontal, Users, X } from "lucide-react";
import { useState } from "react";
import { BottomDrawer } from "../BottomDrawer";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { AvatarStack } from "./ClarionCards";
import { GroupPhotoPicker } from "./GroupPhotoPicker";
import type { DemoListing } from "./clarion-practice-data";

type Admission = "all"|"public"|"approval";
type Topic = "all"|"farming"|"skills"|"sports"|"books";
const topics: {id:Topic;label:string}[]=[{id:"all",label:"All"},{id:"farming",label:"Farming"},{id:"skills",label:"Skills"},{id:"sports",label:"Sports"},{id:"books",label:"Books"}];
const topicOf=(g:DemoListing):Topic=>/grow|garden|farm/i.test(g.title)?"farming":/skill|training/i.test(g.title)?"skills":/run|football|sport/i.test(g.title)?"sports":/book|reading/i.test(g.title)?"books":"all";
const admissionLabel=(g:DemoListing)=>g.visibility==="approval"?"Approval":g.visibility==="private"?"Invite only":"Open";
const fmt=(amount:number)=>"UGX "+amount.toLocaleString("en-UG");

export function ClarionGroupsPracticeHome({groups,joined,pending,onOpen,onCreate}:{groups:DemoListing[];joined:(id:string)=>boolean;pending:(id:string)=>boolean;onOpen:(group:DemoListing)=>void;onCreate:()=>void}){
 const [search,setSearch]=useState(""),[topic,setTopic]=useState<Topic>("all"),[admission,setAdmission]=useState<Admission>("all"),[area,setArea]=useState(""),[filterOpen,setFilterOpen]=useState(false),[alerts,setAlerts]=useState(false);
 const show=groups.filter(g=>(!search.trim()||(g.title+" "+g.summary+" "+g.area).toLowerCase().includes(search.trim().toLowerCase()))&&(topic==="all"||topicOf(g)===topic)&&(admission==="all"||(g.visibility??"public")===admission)&&(!area||g.area.toLowerCase().includes(area.toLowerCase())));
 const mine=show.filter(g=>joined(g.id)),discover=show.filter(g=>!joined(g.id)&&!pending(g.id)&&g.visibility!=="private"),requests=groups.filter(g=>pending(g.id)&&!joined(g.id));
 const clear=()=>{setSearch("");setTopic("all");setAdmission("all");setArea("");};
 useRegisterNavPrimaryAction(filterOpen||alerts?null:{tone:"gold",label:"Create group",icon:Plus,onClick:onCreate},5);
 useRegisterNavBack(filterOpen||alerts,()=>{setFilterOpen(false);setAlerts(false);},6);
 return <section className="grp-ui grp-practice-home space-y-4" aria-label="Practice Groups discovery" data-groups-practice-redesign="home">
  <div className="grp-home-head">
   <div className="grp-search-row"><label className="grp-search field-box"><Search size={19} aria-hidden/><span className="sr-only">Search Practice groups</span><input placeholder="Search groups" value={search} onChange={e=>setSearch(e.target.value)}/>{search&&<button type="button" className="grp-icon-btn" aria-label="Clear search" onClick={()=>setSearch("")}><X size={16}/></button>}</label><button type="button" className="grp-icon-btn" aria-label="Filter Practice groups" onClick={()=>setFilterOpen(true)}><SlidersHorizontal size={20}/></button><button type="button" className="grp-icon-btn grp-alert-button" aria-label="Practice group alerts" onClick={()=>setAlerts(true)}><Bell size={20}/>{requests.length>0&&<span className="grp-count">{requests.length}</span>}</button></div>
   <div role="group" className="grp-chips filter-bar" aria-label="Group topics">{topics.map(t=><button type="button" key={t.id} aria-pressed={topic===t.id} onClick={()=>setTopic(t.id)}>{t.id==="all"&&<Grid2X2 size={14} aria-hidden/>}{t.label}</button>)}</div>
  </div>
  <section aria-label="Your groups"><h2 className="grp-section-title">Your groups</h2>{mine.length?<div className="grp-carousel">{mine.map(g=><button key={g.id} type="button" className="grp-carousel-card" onClick={()=>onOpen(g)}><img className="grp-cover" src={g.image} alt=""/><strong>{g.title}</strong><span className="clr-meta">Member</span></button>)}</div>:<div className="grp-panel grp-status"><Users size={26} aria-hidden/><div><strong>No joined groups yet</strong><p className="clr-meta">Join a fictional community to try the member experience.</p></div></div>}</section>
  {requests.length>0&&<section aria-label="Pending requests"><h2 className="grp-section-title">Requests and invitations</h2>{requests.map(g=><button type="button" key={g.id} className="grp-panel grp-status w-full" onClick={()=>onOpen(g)}><Bell size={19} aria-hidden/><div><strong>{g.title}</strong><p className="clr-meta">Waiting for approval</p></div><ChevronRight size={18} aria-hidden/></button>)}</section>}
  <section className="grp-discover" aria-label="Discover Practice groups"><h2 className="grp-section-title">Discover</h2>{discover.map(g=><button type="button" className="grp-discover-card" key={g.id} aria-label={g.title} onClick={()=>onOpen(g)}><div className="grp-cover-wrap"><img className="grp-cover" src={g.image} alt=""/><span className="grp-overlay-badge">{admissionLabel(g)}</span></div><div className="grp-card-copy"><strong>{g.title}</strong><p>{g.summary}</p><div className="flex items-center gap-2 text-xs col-span-full"><AvatarStack people={g.people} count={g.supporters}/><span>{g.supporters} members</span></div><span className="grp-badge">{g.fee?fmt(g.fee)+" / mo":"Free to join"}</span><ChevronRight size={18} aria-hidden/></div></button>)}</section>
  {!show.length&&<div className="grp-empty"><Users size={30}/><h2>No groups found</h2><button type="button" className="clr-btn" onClick={clear}>Clear search</button></div>}
  <p className="clr-meta">Practice groups are fictional. All membership, messages and payments are simulated.</p>
  <BottomDrawer className="grp-sheet" isOpen={filterOpen} onClose={()=>setFilterOpen(false)} title="Filter groups">
   <p className="grp-label">Topic</p><div className="grp-choices">{topics.map(t=><button type="button" className="grp-choice" key={t.id} aria-pressed={topic===t.id} onClick={()=>setTopic(t.id)}>{t.label}</button>)}</div>
   <p className="grp-label">Who can join</p><div className="grp-choices">{([["all","Any"],["public","Open"],["approval","Approval"]] as const).map(([v,l])=><button type="button" className="grp-choice" key={v} aria-pressed={admission===v} onClick={()=>setAdmission(v)}>{l}</button>)}</div>
   <label className="grp-form-label">Area<input className="clr-field" placeholder="Choose area (e.g. Entebbe)" value={area} onChange={e=>setArea(e.target.value)}/></label>
   <div className="grp-dock"><button type="button" className="clr-btn" onClick={clear}>Clear</button><button type="button" className="clr-btn clr-btn--gold grp-primary" onClick={()=>setFilterOpen(false)}>Show {show.length}<ChevronRight size={18}/></button></div>
  </BottomDrawer>
  <BottomDrawer className="grp-sheet" isOpen={alerts} onClose={()=>setAlerts(false)} title="Alerts and invites">{requests.length?requests.map(g=><button key={g.id} type="button" className="grp-panel grp-status w-full" onClick={()=>{setAlerts(false);onOpen(g);}}><Bell size={20}/><div><strong>{g.title}</strong><p className="clr-meta">Waiting for approval</p></div><ChevronRight size={18}/></button>):<div className="grp-empty"><Bell size={26}/><h3>No group alerts yet</h3></div>}<div className="grp-dock"><button className="clr-btn clr-btn--gold grp-primary" onClick={()=>setAlerts(false)}>Done</button></div></BottomDrawer>
 </section>;
}

export function ClarionGroupsPracticeCreate({template,onCancel,onPublish}:{template:DemoListing;onCancel:()=>void;onPublish:(listing:DemoListing)=>void}){
 const [step,setStep]=useState(0),[name,setName]=useState(template.title),[desc,setDesc]=useState(template.summary),[area,setArea]=useState(template.area),[cover,setCover]=useState(template.image),[visibility,setVisibility]=useState<"public"|"approval"|"private">("public"),[topic,setTopic]=useState<Topic>("books"),[paid,setPaid]=useState(false),[fee,setFee]=useState(10000),[uploading,setUploading]=useState(false);
 const steps=["Name your group","Photo and about","Who can join?","Membership","Preview"];
 const listing:DemoListing={...template,title:name.trim(),summary:desc.trim(),area:area.trim(),image:cover||template.image,visibility,tag:paid?fmt(fee)+" / mo":visibility==="private"?"Invite only":visibility==="approval"?"Approval":"Free",fee:paid?fee:undefined,actions:paid?["paid"]:["join"]};
 const next=()=>{if(step===steps.length-1){onPublish(listing);return;}setStep(n=>n+1);};
 const back=()=>step>0?setStep(n=>n-1):onCancel();
 const valid=!uploading&&name.trim().length>=2&&(!paid||Number.isSafeInteger(fee)&&fee>0);
 useRegisterNavPrimaryAction({tone:"gold",label:step===steps.length-1?"Create group":"Next",icon:step===steps.length-1?Check:ChevronRight,disabled:!valid,onClick:next},6);
 useRegisterNavBack(true,back,6);
 return <section className="grp-ui grp-practice-create space-y-4" data-groups-practice-redesign="create" aria-label="Create Practice group">
  <div className="grp-step-track" aria-label={`Step ${step+1} of ${steps.length}`}>{steps.map((s,i)=><span key={s} className={i<=step?"is-complete":""}/>)}</div>
  <h1 className="page-title">{steps[step]}</h1>
  {step===0&&<><label className="grp-form-label">Group name<input className="clr-field" value={name} onChange={e=>setName(e.target.value)} maxLength={120}/></label><p className="grp-label">Topic</p><div className="grp-choices">{topics.filter(t=>t.id!=="all").map(t=><button type="button" key={t.id} className="grp-choice" aria-pressed={topic===t.id} onClick={()=>setTopic(t.id)}>{t.label}</button>)}</div></>}
  {step===1&&<><p className="grp-label">Cover photo</p><div className="grp-cover-choices">{[template.image,"/clarion/garden.webp","/clarion/skills.webp","/clarion/runners.webp"].filter((src,i,all)=>all.indexOf(src)===i).map((src,i)=><button className="grp-cover-choice" type="button" key={src} aria-label={"Choose cover "+(i+1)} aria-pressed={cover===src} disabled={uploading} onClick={()=>{if(cover.startsWith("blob:"))URL.revokeObjectURL(cover);setCover(src);}}><img src={src} alt=""/></button>)}</div><GroupPhotoPicker value={cover} onChange={setCover} onUploading={setUploading} practice label="Upload cover photo"/><label className="grp-form-label">About<textarea className="clr-field" value={desc} onChange={e=>setDesc(e.target.value)} maxLength={400}/></label><label className="grp-form-label">Area<input className="clr-field" value={area} onChange={e=>setArea(e.target.value)}/></label></>}
  {step===2&&<div className="grp-choices">{([["public","Anyone"],["approval","I approve"],["private","Invite only"]] as const).map(([v,l])=><button className="grp-choice" type="button" aria-pressed={visibility===v} key={v} onClick={()=>setVisibility(v)}>{l}</button>)}</div>}
  {step===3&&<><label className="grp-switch-row"><span>Offer paid membership in Practice</span><input type="checkbox" role="switch" checked={paid} onChange={e=>setPaid(e.target.checked)}/></label>{paid&&<><div className="grp-plan-price"><span>{fmt(fee)}</span><small>per month (simulated)</small></div><div className="grp-price-range"><button type="button" className="grp-icon-btn" onClick={()=>setFee(n=>Math.max(1000,n-1000))}>−</button><input type="range" aria-label="Practice membership price" min={1000} max={50000} step={1000} value={fee} onChange={e=>setFee(Number(e.target.value))}/><button type="button" className="grp-icon-btn" onClick={()=>setFee(n=>Math.min(50000,n+1000))}>+</button></div></>}<p className="clr-meta">No real subscription or payment is created.</p></>}
  {step===4&&<article className="grp-panel"><img className="grp-cover" src={listing.image} alt=""/><h2 className="grp-title">{listing.title}</h2><p>{listing.summary}</p><dl className="grp-facts"><div><dt>Topic</dt><dd>{topics.find(t=>t.id===topic)?.label}</dd></div><div><dt>Area</dt><dd>{area}</dd></div><div><dt>Who can join</dt><dd>{admissionLabel(listing)}</dd></div><div><dt>Membership</dt><dd>{paid?fmt(fee)+" / mo":"Free"}</dd></div></dl><p className="clr-meta">Practice only. This group will not appear in live discovery.</p></article>}
 </section>;
}
