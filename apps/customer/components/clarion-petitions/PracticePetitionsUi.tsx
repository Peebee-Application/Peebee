"use client";

/* eslint-disable @next/next/no-img-element */
import {useState} from "react";
import {useClarionSingleView} from "../clarion/clarion-single-view";
import {Bell,Plus,ScrollText,SlidersHorizontal,MapPin,MessageCircle,Share2,Megaphone,Info,PenLine,FileText,CheckCircle2,Flag,Target,Lightbulb,GraduationCap,Droplets,Trees,Bus,Stethoscope,Store,LayoutGrid,Link2,Users,Landmark,LockKeyhole,ChevronRight,Check,Copy,Undo2,UserRound,Phone,Eye,Home,type LucideIcon} from "lucide-react";
import {PetitionCodeInput,PetitionDock,PetitionIconTile,PetitionProgress,PetitionRing,PetitionSheet,PetitionStatus,PetitionSteps,PetitionTabs,PetitionTile,goals} from "./PetitionUi";
import {CcChoices,CcConfirm,CcSelect,CcToggle} from "../clarion/circles/controls";
import type {DemoListing} from "../clarion/clarion-practice-data";
import type {PetitionPracticeExtra} from "../clarion/ClarionPracticeExtras";
import {ClarionActionRow,ClarionCommentsDrawer,useClarionEngagement} from "../clarion/ClarionEngagement";
import "./clarion-petitions.css";

const fixture=(d:DemoListing)=>({title:d.title,category:d.tag,coverUrl:d.image,affectedAreaLabel:d.area,statusLabel:d.target&&d.supporters>=d.target?"Target reached":"Collecting signatures",counts:{eligible:d.supporters},targetSignatures:d.target??null});
const ICONS=[Lightbulb,GraduationCap,Droplets,Trees,Bus,Stethoscope,Store];
const row=(Icon:LucideIcon,title:string,sub:string|null,onClick?:()=>void,danger=false)=><button type="button" className={"cc-row-btn"+(danger?" cp-pet-danger-row":"")} disabled={!onClick} onClick={onClick}><span className={"cc-ico sm "+(danger?"red":"grey")} aria-hidden><Icon size={20}/></span><span className="cc-sp"><span className="cc-t">{title}</span>{sub&&<span className="cc-s">{sub}</span>}</span>{onClick&&<ChevronRight size={20} aria-hidden className="cp-pet-chev"/>}</button>;

/** Practice (demo data) uses the same Petitions screens as live. */
export function PracticePetitionsBrowse({listings,signed,created,onOpen,onCreate,query}:{listings:DemoListing[];signed:(id:string)=>boolean;created:(id:string)=>boolean;onOpen:(d:DemoListing)=>void;onCreate:()=>void;query:string}) {
  const [view,setView]=useState<"browse"|"signed"|"mine"|"notices">("browse"),search="",[filterOpen,setFilterOpen]=useState(false),[topic,setTopic]=useState("all"),[area,setArea]=useState("all"),[status,setStatus]=useState("all"),[showAll,setShowAll]=useState(false);
  useClarionSingleView(view==="notices");
  const topics=Array.from(new Set(listings.map(p=>p.tag))),areas=Array.from(new Set(listings.map(p=>p.area)));
  const filtered=listings.filter(p=>(topic==="all"||p.tag===topic)&&(area==="all"||p.area===area)&&(status==="all"||status==="open")&&[query,search].every(q=>!q.trim()||[p.title,p.tag,p.area,p.summary].some(v=>v.toLowerCase().includes(q.trim().toLowerCase()))));
  const trending=[...filtered].sort((a,b)=>b.supporters-a.supporters);
  const empty=(title:string,sub?:string)=><div className="cp-pet-empty"><span><ScrollText size={32}/></span><strong>{title}</strong>{sub&&<p>{sub}</p>}</div>;
  const tiles=(ds:DemoListing[],compact=false)=>ds.map(d=><PetitionTile key={d.id} petition={fixture(d)} compact={compact} onOpen={()=>onOpen(d)}/>);
  const filterCount=(topic!=="all"?1:0)+(area!=="all"?1:0)+(status!=="all"?1:0);
  const mine=filtered.filter(p=>created(p.id)),mySigned=filtered.filter(p=>signed(p.id));
  return <section className="cp-pet-wrap cp-pet-home cc" aria-label="Clarion Petitions" data-petitions-ui-practice="browse">
    {view==="notices"&&<div className="cp-pet-toolbar"><h2>Notices</h2></div>}
    {view==="notices"?<><div className="cp-pet-empty"><span><Bell size={30}/></span><strong>No notices yet</strong></div><PetitionDock back={()=>setView("browse")} icon={Plus} action={onCreate} label="Start a petition"/></>:<>
      <div className="cp-pet-search-row"><PetitionTabs label="Petition views" value={view} onChange={setView} options={[{value:"browse",label:"Near me"},{value:"signed",label:"Signed",count:mySigned.length},{value:"mine",label:"Mine",count:mine.length}]}/><button type="button" className="cp-pet-icon cp-pet-filter" aria-label={filterCount?"Filters, "+filterCount+" on":"Filters"} onClick={()=>setFilterOpen(true)}><SlidersHorizontal size={22}/>{filterCount>0&&<span className="cp-pet-badge">{filterCount}</span>}</button><button type="button" className="cp-pet-icon" aria-label="Notices" onClick={()=>setView("notices")}><Bell size={22}/></button></div>
      {view==="browse"?(filtered.length?<><div className="cp-pet-section-head"><h3>Trending</h3><button type="button" onClick={()=>setShowAll(v=>!v)}>{showAll?"Show less":"See all"}</button></div><div className={showAll?"cp-pet-list":"cp-pet-carousel"}>{tiles(showAll?trending:trending.slice(0,5))}</div><h3>{area==="all"?"Near you":area}</h3>{tiles(filtered,true)}</>:empty("No petitions yet","Try another topic or area.")):view==="signed"?(mySigned.length?tiles(mySigned,true):empty("Nothing signed yet")):(mine.length?<><h3>Started by me</h3>{tiles(mine,true)}</>:empty("No petitions yet","Start one for your area."))}
      <PetitionDock back={view!=="browse"?()=>setView("browse"):undefined} icon={Plus} action={onCreate} label="Start a petition"/>
    </>}
    {filterOpen&&<PetitionSheet title="Filter" close={()=>setFilterOpen(false)}>
      <CcChoices label="Topic" value={topic} columns={2} onChange={setTopic} options={[{value:"all",label:"All topics",icon:LayoutGrid},...topics.map((c,i)=>({value:c,label:c,icon:ICONS[i%ICONS.length]}))]}/>
      <CcSelect label="Area" sheetTitle="Area" icon={MapPin} value={area} onChange={setArea} options={[{value:"all",label:"All areas",icon:MapPin},...areas.map(a=>({value:a,label:a,icon:MapPin}))]}/>
      <PetitionTabs label="Status" value={status} onChange={setStatus} options={[{value:"open",label:"Open"},{value:"delivered",label:"Delivered"},{value:"all",label:"All"}]}/>
      <PetitionDock action={()=>setFilterOpen(false)} label={"Show "+filtered.length+" "+(filtered.length===1?"petition":"petitions")}/>
    </PetitionSheet>}
  </section>;
}

export function PracticePetitionDetail({listing,signed,extra,onUpdate,onWithdraw,onSign,onBack,feedback}:{listing:DemoListing;signed:boolean;extra:PetitionPracticeExtra;onUpdate:(e:PetitionPracticeExtra)=>void;onWithdraw:()=>void;onSign:()=>void;onBack:()=>void;feedback:string}){
  const [tab,setTab]=useState<"overview"|"updates"|"timeline"|"receipt"|"sign"|"manage">("overview"),[sheet,setSheet]=useState<"share"|"details"|"goals"|null>(null),[step,setStep]=useState(1),[assent,setAssent]=useState(false),[disclose,setDisclose]=useState(false),[copied,setCopied]=useState(false),[withdraw,setWithdraw]=useState(false);
  const engagement=useClarionEngagement("petition",listing.id),[comments,setComments]=useState(false);
  const p=fixture(listing),target=p.targetSignatures,pct=target?Math.min(100,Math.round(100*p.counts.eligible/target)):0;
  const receiptCode=extra.receiptCode??"PRC-PET-"+listing.id.slice(0,4).toUpperCase()+"-2026";
  const begin=()=>{setSheet(null);setStep(1);setAssent(false);setDisclose(false);setTab("sign")};
  const toOverview=()=>setTab("overview");
  const share=async()=>{try{await navigator.clipboard.writeText(new URL("/clarion/petitions?practice=ui&open="+encodeURIComponent(listing.id),window.location.origin).href);setCopied(true)}catch{setCopied(false)}};
  const receiptCard=<section className="cc-card cp-pet-receipt-card" aria-label="Your private receipt"><div className="cp-pet-pills"><span className="cp-pet-pill cp-pet-pill--ok">Counted</span></div><strong>{listing.title}</strong><div className="cp-pet-ref"><small>Receipt code:</small><span className="cp-pet-code">{receiptCode}</span><button type="button" className="cc-x" aria-label="Copy receipt code" onClick={()=>void navigator.clipboard?.writeText(receiptCode).catch(()=>{})}><Copy size={18} aria-hidden/></button></div></section>;
  const eligible=!listing.eligibility||!!extra.eligibleConfirmed;
  return <article className="cp-pet-wrap cp-pet-detail cc" data-clarion-practice-detail="petition" data-petitions-ui-practice="detail" aria-label={listing.title}>
    {tab==="sign"?signed?<>
      <div className="cp-pet-success"><span className="cp-pet-success-mark"><Check size={40} strokeWidth={3} aria-hidden/></span><h2>Signed!</h2>{target&&<p>You are signer {p.counts.eligible.toLocaleString("en-UG")} of {target.toLocaleString("en-UG")}</p>}</div>
      {receiptCard}<PetitionProgress petition={p}/>
      <PetitionDock icon={Check} action={toOverview} label="Done"/>
    </>:<div className="cp-pet-wizard">
      <PetitionSteps kind="Sign petition" step={step} total={4}/><h2 className="cp-pet-step-title">{["Your name & phone","Enter the code","Where you live","Confirm"][step-1]}</h2>
      {step===1&&<div className="cc-card cp-pet-rows">{row(UserRound,"Practice resident","Demo profile")}{row(Phone,"+256 7•• ••• 000","Demo phone")}</div>}
      {step===2&&<PetitionCodeInput value="123456" onChange={()=>{}}/>}
      {step===3&&<><div className="cc-card cp-pet-rows">{row(Home,listing.area,"Demo address")}</div>{listing.eligibility&&<div className="cc-card"><CcToggle label={"I live in "+listing.area} sub={listing.eligibility} checked={!!extra.eligibleConfirmed} onChange={on=>onUpdate({...extra,eligibleConfirmed:on})}/></div>}</>}
      {step===4&&<><div className="cc-card cp-pet-confirm-head"><strong>{listing.title}</strong><small>Version 1</small></div><div className="cc-card cp-pet-rows"><CcToggle icon={PenLine} label="I support this petition" checked={assent} onChange={setAssent}/><CcToggle icon={Eye} label="Share my name and area with the receiver" checked={disclose} onChange={setDisclose}/>{row(Info,"What is shared",null,()=>setSheet("details"))}</div></>}
      <PetitionDock back={()=>step>1?setStep(step-1):toOverview()} icon={step===1?Phone:step===4?PenLine:undefined} disabled={step===3&&!eligible||step===4&&!(assent&&disclose)} action={()=>step<4?setStep(step+1):onSign()} label={step===1?"Send code":step===2?"Confirm code":step<4?"Next":"Sign petition"}/>
    </div>:tab==="receipt"?<>
      <div className="cp-pet-toolbar"><h2>My signature</h2></div>
      {signed?<>{receiptCard}<div className="cc-card cp-pet-rows">{row(UserRound,"Practice resident","+256 7•• ••• 000")}{row(MapPin,listing.area,"Self-declared")}{row(Undo2,"Withdraw signature",null,()=>setWithdraw(true),true)}</div></>:<div className="cp-pet-empty"><span><FileText size={30}/></span><strong>Not signed yet</strong></div>}
      <PetitionDock back={toOverview} action={signed?toOverview:begin} icon={signed?undefined:PenLine} label={signed?"Done":"Sign petition"}/>
    </>:tab==="manage"?<>
      <div className="cp-pet-toolbar"><h2>Manage</h2></div>
      <div className="cc-card cp-pet-manage-head"><img src={listing.image} alt=""/><div><strong>{listing.title}</strong><small>{listing.area}</small><PetitionProgress petition={p}/></div></div>
      <div className="cp-pet-stats"><div className="cp-pet-stat"><strong>{p.counts.eligible}</strong><span>Signed</span></div><div className="cp-pet-stat"><strong>0</strong><span>To review</span></div></div>
      <PetitionDock back={toOverview} action={toOverview} label="Done"/>
    </>:<>
      <div className="cp-pet-detail-hero"><img src={listing.image} alt=""/><div className="cp-pet-card cp-pet-hero-card"><div className="cp-pet-pills"><span className="cp-pet-pill cp-pet-pill--gold">{p.statusLabel}</span><span className="cp-pet-pill">{listing.tag}</span></div><h2>{listing.title}</h2><small><MapPin size={14} className="inline"/> {listing.area}{listing.authority?" · "+listing.authority:""}</small><button className="cp-pet-plain" type="button" aria-label="Signature goals" onClick={()=>setSheet("goals")}><PetitionProgress petition={p} markers/></button></div></div>
      <div className="cp-pet-tiles">
        <PetitionIconTile label="Comments" icon={MessageCircle} onClick={()=>setComments(true)}/>
        <PetitionIconTile label="Share" icon={Share2} onClick={()=>setSheet("share")}/>
        <PetitionIconTile label="Updates" icon={Megaphone} count={listing.update?1:0} active={tab==="updates"} onClick={()=>setTab("updates")}/>
        <PetitionIconTile label="My signature" icon={FileText} onClick={()=>setTab("receipt")}/>
        {listing.organizer==="You"&&<PetitionIconTile label="Manage" icon={Landmark} onClick={()=>setTab("manage")}/>}
      </div>
      <PetitionTabs label="Petition views" value={tab as "overview"|"updates"|"timeline"} onChange={setTab} options={[{value:"overview",label:"About"},{value:"updates",label:"Updates",count:listing.update?1:0},{value:"timeline",label:"Timeline"}]}/>
      {tab==="overview"&&<section className="cc-card cp-pet-about"><h3>What should change?</h3><p>{listing.requestedAction??listing.summary}</p><h3>About</h3><p>{listing.story??listing.summary}</p><div className="cp-pet-rows">{row(Users,listing.organizer,"Organizer")}{row(Info,"Details","Who can sign · Privacy · Receiver",()=>setSheet("details"))}</div></section>}
      {tab==="updates"&&(listing.update?<div className="cp-pet-update-grid"><div className="cc-card cp-pet-update">{listing.updateImage&&<img src={listing.updateImage} alt=""/>}<p>{listing.update}</p></div></div>:<div className="cp-pet-empty"><span><Megaphone size={30}/></span><strong>No updates yet</strong></div>)}
      {tab==="timeline"&&<section className="cc-card"><div className="cp-pet-timeline"><div className="cp-pet-timeline-item"><strong>Started</strong><span>{listing.area}</span></div>{listing.update&&<div className="cp-pet-timeline-item"><strong>Update</strong><span>{listing.update}</span></div>}{target&&goals(target).filter(m=>p.counts.eligible>=m).map(m=><div key={m} className="cp-pet-timeline-item"><strong>{m.toLocaleString("en-UG")} signatures</strong></div>)}</div></section>}
      <ClarionActionRow state={engagement} onComments={()=>setComments(true)}/>
      {signed?<PetitionDock back={onBack} icon={FileText} action={()=>setTab("receipt")} label="Signed" sublabel="View receipt"/>:<PetitionDock back={onBack} icon={PenLine} action={begin} label="Sign petition" sublabel={target?"Goal "+target.toLocaleString("en-UG"):undefined}/>}
    </>}
    <ClarionCommentsDrawer open={comments} onClose={()=>setComments(false)} title={listing.title} kind="petition" state={engagement} onAction={begin}/>
    {feedback&&feedback!=="Signature added."&&<PetitionStatus tone="ok">{feedback}</PetitionStatus>}
    {sheet==="details"&&<PetitionSheet title="Details" close={()=>setSheet(null)}><div className="cc-card cp-pet-rows">{row(Users,"Who can sign",listing.eligibility??"Residents of "+listing.area)}{row(LockKeyhole,"Privacy","Name & area only are shared")}{row(Landmark,"Receiver",listing.authority??"Not confirmed yet")}</div><PetitionDock action={()=>setSheet(null)} label="Done"/></PetitionSheet>}
    {sheet==="goals"&&<PetitionSheet title="Signature goals" close={()=>setSheet(null)}><div className="cp-pet-goal-summary"><PetitionRing pct={pct}/><div><strong>{p.counts.eligible.toLocaleString("en-UG")}{target?" / "+target.toLocaleString("en-UG"):""}</strong></div></div><div className="cc-card">{goals(target).map(m=><div key={m} className="cp-pet-goal" data-reached={p.counts.eligible>=m}>{p.counts.eligible>=m?<CheckCircle2 size={20}/>:m===target?<Flag size={20}/>:<Target size={20}/>}<strong>{m.toLocaleString("en-UG")} signatures</strong><small>{p.counts.eligible>=m?"Reached":m===target?"Goal":"Next"}</small></div>)}</div><PetitionDock action={signed?()=>setSheet(null):begin} icon={signed?undefined:PenLine} label={signed?"Done":"Sign petition"}/></PetitionSheet>}
    {sheet==="share"&&<PetitionSheet title="Share" close={()=>{setSheet(null);setCopied(false)}}><div className="cp-pet-choice-grid"><button type="button" className="cp-pet-choice" onClick={()=>void share()}><span><MessageCircle size={20}/></span>WhatsApp</button><button type="button" className="cp-pet-choice" onClick={()=>void share()}><span><MessageCircle size={20}/></span>SMS</button><button type="button" className="cp-pet-choice" onClick={()=>void share()}><span><Link2 size={20}/></span>Copy link</button></div>{copied&&<PetitionStatus tone="ok">Link copied.</PetitionStatus>}<PetitionDock action={()=>void share()} icon={Link2} label="Copy link"/></PetitionSheet>}
    <CcConfirm open={withdraw} icon={Undo2} title="Withdraw signature?" body="You can sign again later." confirmLabel="Withdraw" cancelLabel="Keep" onCancel={()=>setWithdraw(false)} onConfirm={()=>{setWithdraw(false);onWithdraw();setTab("overview")}}/>
  </article>;
}
