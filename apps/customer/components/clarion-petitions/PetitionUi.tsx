"use client";
/* eslint-disable @next/next/no-img-element */
import { ArrowRight, ChevronLeft, X, Search, MapPin, CheckCircle2, Flag, Target } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import type { PublicPetitionView } from "@peebee/shared";

export function PetitionDock({back,action,label,disabled=false,children}:{back?:()=>void;action:()=>void;label:string;disabled?:boolean;children?:ReactNode}) {
 return <div className="cp-pet-dock">{back&&<button type="button" className="cp-pet-dock-back" onClick={back} aria-label="Back"><ChevronLeft size={22}/></button>}<button type="button" className="cp-pet-dock-primary" onClick={action} disabled={disabled}>{children}<span>{label}</span><ArrowRight className="cp-pet-dock-arrow" size={21}/></button></div>;
}
export function PetitionSteps({kind,step,total}:{kind:string;step:number;total:number}) {return <div className="cp-pet-steps" aria-label={kind+" step "+step+" of "+total}><div><span>{kind}</span><span>{step} / {total}</span></div><div className="cp-pet-step-track">{Array.from({length:total},(_,i)=><span key={i} data-active={i<step}/>)}</div></div>;}
export function PetitionSheet({title,close,children,drawer=false}:{title:string;close:()=>void;children:ReactNode;drawer?:boolean}) {
 const id=useId(),ref=useRef<HTMLDialogElement>(null);useEffect(()=>{const dialog=ref.current;if(!dialog)return;dialog.showModal();return()=>dialog.close()},[]);
 return <dialog ref={ref} className={"cp-pet-sheet "+(drawer?"cp-pet-drawer":"")} aria-labelledby={id} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget)close()}}><div className="cp-pet-sheet-body"><div className="cp-pet-grab"/><div className="cp-pet-sheet-heading"><h2 id={id}>{title}</h2><button type="button" className="cp-pet-icon" onClick={close} aria-label="Close"><X size={20}/></button></div>{children}</div></dialog>;
}
export function PetitionSearch({value,onChange}:{value:string;onChange:(v:string)=>void}) {return <label className="cp-pet-search field-box"><Search size={19}/><input aria-label="Search petitions" placeholder="Search petitions" value={value} onChange={e=>onChange(e.target.value)}/></label>;}
export function goals(target:number|null) {return target?Array.from(new Set([.1,.2,.4,.7,1].map(x=>Math.max(1,Math.round(target*x))))):[];}
type PetitionProgressData = Pick<PublicPetitionView,"targetSignatures"> & {counts: Pick<PublicPetitionView["counts"],"eligible">};
type PetitionTileData = PetitionProgressData & Pick<PublicPetitionView,"coverUrl"|"category"|"title"|"affectedAreaLabel"|"statusLabel">;
export function PetitionProgress({petition,markers=false}:{petition:PetitionProgressData;markers?:boolean}){const target=petition.targetSignatures,count=petition.counts.eligible,pct=target?Math.min(100,100*count/target):0;
 return <div className="cp-pet-progress"><div className="cp-pet-progress-label"><span><strong>{count.toLocaleString("en-UG")}</strong> signed</span>{target&&<span>Goal {target.toLocaleString("en-UG")}</span>}</div>{target&&<div role="progressbar" aria-label="Eligible signatures progress" aria-valuenow={Math.min(count,target)} aria-valuemax={target} aria-valuemin={0} className="cp-pet-progress-track"><span style={{width:pct+"%"}}/></div>}{markers&&target&&<div className="cp-pet-markers">{goals(target).map(goal=><span key={goal} data-reached={count>=goal}>{count>=goal?<CheckCircle2 size={16}/>:goal===target?<Flag size={16}/>:<Target size={16}/>}<small>{goal}</small></span>)}</div>}</div>
}
export function PetitionTile({petition,onOpen,compact=false}:{petition:PetitionTileData;onOpen:()=>void;compact?:boolean}){return <button type="button" className={"cp-pet-tile "+(compact?"cp-pet-tile-compact":"")} onClick={onOpen}><div className="cp-pet-tile-photo"><img src={petition.coverUrl} alt=""/>{!compact&&<span className="cp-pet-pill">{petition.category}</span>}</div><div className="cp-pet-tile-content"><strong>{petition.title}</strong><small><MapPin size={13}/>{petition.affectedAreaLabel}</small><PetitionProgress petition={petition}/><small>{petition.statusLabel}</small></div></button>;}
