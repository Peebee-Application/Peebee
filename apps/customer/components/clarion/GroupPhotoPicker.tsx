"use client";
/* eslint-disable @next/next/no-img-element */
import { ImagePlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getStoredToken } from "../../lib/api";
import { compressImage } from "../../lib/image-compress";
import { isCustomerUiPractice } from "../../lib/practice/mode";

const MEDIA_PREFIX="/v1/clarion/groups/media/";
const API_BASE=(process.env.NEXT_PUBLIC_API_URL??"http://localhost:10000").replace(/\/$/,"");
const auth=()=>({Authorization:`Bearer ${getStoredToken()??""}`});
const isMedia=(path:string)=>path.startsWith(MEDIA_PREFIX);

/** Protected uploads are fetched with the signed-in session, not public media links. */
export function GroupImage({src,alt="",className}:{src:string;alt?:string;className?:string}){
 const [resolved,setResolved]=useState<{path:string;url:string}|null>(null);
 useEffect(()=>{
  if(!isMedia(src)||isCustomerUiPractice())return;
  const controller=new AbortController();let url:string|undefined;
  void fetch(API_BASE+src,{headers:auth(),signal:controller.signal,cache:"no-store"}).then(async r=>{if(!r.ok)throw Error("Photo unavailable");const b=await r.blob();if(controller.signal.aborted)return;url=URL.createObjectURL(b);setResolved({path:src,url});}).catch(()=>{});
  return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
 },[src]);
 const display=isMedia(src)?(resolved?.path===src?resolved.url:undefined):src;
 return display?<img src={display} alt={alt} className={className}/>:<div role="img" aria-label={alt||"Group photo"} className={`${className??""} bg-[rgb(var(--surface-muted))]`}/>;
}

const CROP_W=1280,CROP_H=720,ASPECT=CROP_W/CROP_H;
const clamp=(n:number)=>Math.min(1,Math.max(0,n));
type DraftPhoto={url:string;w:number;h:number};
type Position={x:number;y:number};
const center:Position={x:.5,y:.5};

export function GroupPhotoPicker({value,onChange,onUploading,practice=false,label="Upload photo"}:{value:string;onChange:(path:string)=>void;onUploading?:(busy:boolean)=>void;practice?:boolean;label?:string}){
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const [draft,setDraft]=useState<DraftPhoto|null>(null),[position,setPosition]=useState<Position>(center),[zoom,setZoom]=useState(1);
 const drag=useRef<{id:number;x:number;y:number;start:Position;overflowX:number;overflowY:number}|null>(null);
 const draftUrl=draft?.url;
 useEffect(()=>()=>{if(draftUrl)URL.revokeObjectURL(draftUrl);},[draftUrl]);
 const ratio=draft?draft.w/draft.h:ASPECT;
 const rw=Math.max(1,ratio/ASPECT)*zoom,rh=Math.max(1,ASPECT/ratio)*zoom;

 async function choose(file?:File){
  if(!file||busy||draft)return;
  setError("");setBusy(true);onUploading?.(true);
  let url:string|undefined;
  try{
   if(!file.type.startsWith("image/"))throw Error("Choose an image from your device.");
   const small=await compressImage(file);
   if(!["image/jpeg","image/png","image/webp"].includes(small.type)||!small.size)throw Error("Choose a JPG, PNG or WebP image.");
   url=URL.createObjectURL(small);
   const img=new Image();img.src=url;await img.decode();
   if(!img.naturalWidth||!img.naturalHeight)throw Error("This photo could not be opened.");
   setPosition(center);setZoom(1);setDraft({url,w:img.naturalWidth,h:img.naturalHeight});url=undefined;
  }catch(e){if(url)URL.revokeObjectURL(url);setError(e instanceof Error?e.message:"Photo could not be opened.");onUploading?.(false);}
  finally{setBusy(false);}
 }
 async function applyPhoto(){
  if(!draft||busy)return;
  setBusy(true);setError("");
  try{
   const img=new Image();img.src=draft.url;await img.decode();
   const scale=Math.max(CROP_W/draft.w,CROP_H/draft.h)*zoom;
   const sw=CROP_W/scale,sh=CROP_H/scale;
   const canvas=document.createElement("canvas");canvas.width=CROP_W;canvas.height=CROP_H;
   const ctx=canvas.getContext("2d");if(!ctx)throw Error("Photo editing is not available on this device.");
   ctx.fillStyle="#ffffff";ctx.fillRect(0,0,CROP_W,CROP_H);
   ctx.drawImage(img,(draft.w-sw)*position.x,(draft.h-sh)*position.y,sw,sh,0,0,CROP_W,CROP_H);
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",.88));
   if(!blob)throw Error("Could not save this photo. Please try again.");
   if(practice||isCustomerUiPractice()){
    if(value.startsWith("blob:"))URL.revokeObjectURL(value);
    onChange(URL.createObjectURL(blob));
   }else{
    const form=new FormData();form.set("file",new File([blob],"group-photo.jpg",{type:"image/jpeg"}));
    const res=await fetch(API_BASE+"/v1/clarion/groups/media",{method:"POST",headers:auth(),body:form});
    const body=await res.json().catch(()=>({})) as {path?:string;message?:string};
    if(!res.ok||!body.path||!isMedia(body.path))throw Error(body.message??"Photo upload failed. Please try again.");
    onChange(body.path);
   }
   setDraft(null);onUploading?.(false);
  }catch(e){setError(e instanceof Error?e.message:"Photo upload failed.");}
  finally{setBusy(false);}
 }
 function cancelCrop(){if(busy)return;setDraft(null);setError("");drag.current=null;onUploading?.(false);}
 return <div className="space-y-2">
  {draft?<section className="grp-panel space-y-3" aria-label="Position your photo">
    <div><strong>Position your photo</strong><p className="clr-meta">Drag the image to fit the frame. Zoom in to adjust the framing.</p></div>
    <div role="group" aria-label="Drag photo to reposition" tabIndex={0} className="relative w-full overflow-hidden rounded-2xl focus-visible:outline focus-visible:outline-2 cursor-grab active:cursor-grabbing" style={{aspectRatio:"16 / 9",touchAction:"none",background:"#171717",userSelect:"none"}}
      onPointerDown={e=>{if(busy||e.button!==0)return;const box=e.currentTarget.getBoundingClientRect();drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,start:position,overflowX:box.width*(rw-1),overflowY:box.height*(rh-1)};e.currentTarget.setPointerCapture(e.pointerId);}}
      onPointerMove={e=>{const d=drag.current;if(!d||d.id!==e.pointerId)return;setPosition({x:d.overflowX>0?clamp(d.start.x-(e.clientX-d.x)/d.overflowX):d.start.x,y:d.overflowY>0?clamp(d.start.y-(e.clientY-d.y)/d.overflowY):d.start.y});}}
      onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onLostPointerCapture={()=>{drag.current=null;}}
      onKeyDown={e=>{if(busy||!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key))return;e.preventDefault();setPosition(p=>({x:clamp(p.x+(e.key==="ArrowLeft"?.05:e.key==="ArrowRight"?-.05:0)),y:clamp(p.y+(e.key==="ArrowUp"?.05:e.key==="ArrowDown"?-.05:0))}));}}>
      <img src={draft.url} alt="Photo cropping preview" draggable={false} className="absolute pointer-events-none max-w-none" style={{width:(rw*100)+"%",height:(rh*100)+"%",left:(-position.x*(rw-1)*100)+"%",top:(-position.y*(rh-1)*100)+"%"}}/>
    </div>
    <label className="grp-form-label">Zoom photo <input type="range" min={1} max={3} step={.05} value={zoom} disabled={busy} onChange={e=>setZoom(Number(e.target.value))}/></label>
    <div className="flex flex-wrap items-center gap-2"><button type="button" className="clr-btn" disabled={busy} onClick={()=>{setZoom(1);setPosition(center);}}>Reset</button><button type="button" className="clr-btn" disabled={busy} onClick={cancelCrop}>Cancel</button><button type="button" className="clr-btn clr-btn--gold flex-1" disabled={busy} onClick={()=>void applyPhoto()}>{busy?"Saving photo…":"Use photo"}</button></div>
  </section>:<>
    {value&&(isMedia(value)||value.startsWith("blob:"))&&<div className="grp-cover-wrap"><GroupImage className="grp-cover" src={value} alt="Selected group photo"/><button type="button" className="grp-icon-btn absolute top-2 right-2" aria-label="Remove selected photo" onClick={()=>{if(value.startsWith("blob:"))URL.revokeObjectURL(value);onChange("");}} disabled={busy}><X size={18}/></button></div>}
    <label className="grp-panel grp-status w-full cursor-pointer"><ImagePlus size={24} aria-hidden/><div><strong>{busy?"Opening photo…":value&&(isMedia(value)||value.startsWith("blob:"))?"Change photo":label}</strong><p className="clr-meta">Choose an image from your phone or computer.</p></div><input className="sr-only" type="file" accept="image/*" aria-label={label} disabled={busy} onChange={e=>{void choose(e.currentTarget.files?.[0]);e.currentTarget.value="";}}/></label>
  </>}
  {practice&&<p className="clr-meta">Practice only. The image stays in this session; it is not uploaded.</p>}
  {error&&<p role="alert" className="clr-meta">{error}</p>}
 </div>;
}
