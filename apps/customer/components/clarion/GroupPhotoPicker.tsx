"use client";
/* eslint-disable @next/next/no-img-element */
import { ImagePlus, X } from "lucide-react";
import { useEffect, useState } from "react";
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

export function GroupPhotoPicker({value,onChange,onUploading,practice=false,label="Upload photo"}:{value:string;onChange:(path:string)=>void;onUploading?:(busy:boolean)=>void;practice?:boolean;label?:string}){
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 async function choose(file?:File){
  if(!file||busy)return;
  setError("");setBusy(true);onUploading?.(true);
  try{
   if(!file.type.startsWith("image/"))throw Error("Choose an image from your device.");
   const small=await compressImage(file);
   if(!["image/jpeg","image/png","image/webp"].includes(small.type)||!small.size)throw Error("Choose a JPG, PNG or WebP image.");
   if(practice||isCustomerUiPractice()){
    if(value.startsWith("blob:"))URL.revokeObjectURL(value);
    onChange(URL.createObjectURL(small));return;
   }
   const form=new FormData();form.set("file",small);
   const res=await fetch(API_BASE+"/v1/clarion/groups/media",{method:"POST",headers:auth(),body:form});
   const body=await res.json().catch(()=>({})) as {path?:string;message?:string};
   if(!res.ok||!body.path||!isMedia(body.path))throw Error(body.message??"Photo upload failed. Please try again.");
   onChange(body.path);
  }catch(e){setError(e instanceof Error?e.message:"Photo upload failed.");}
  finally{setBusy(false);onUploading?.(false);}
 }
 return <div className="space-y-2">
  {value&&(isMedia(value)||value.startsWith("blob:"))&&<div className="grp-cover-wrap"><GroupImage className="grp-cover" src={value} alt="Selected group photo"/><button type="button" className="grp-icon-btn absolute top-2 right-2" aria-label="Remove selected photo" onClick={()=>{if(value.startsWith("blob:"))URL.revokeObjectURL(value);onChange("");}} disabled={busy}><X size={18}/></button></div>}
  <label className="grp-panel grp-status w-full cursor-pointer"><ImagePlus size={24} aria-hidden/><div><strong>{busy?"Uploading…":value&&isMedia(value)?"Change photo":label}</strong><p className="clr-meta">Choose an image from your phone or computer.</p></div><input className="sr-only" type="file" accept="image/*" aria-label={label} disabled={busy} onChange={e=>{void choose(e.currentTarget.files?.[0]);e.currentTarget.value="";}}/></label>
  {practice&&<p className="clr-meta">Practice only. The image stays in this session; it is not uploaded.</p>}
  {error&&<p role="alert" className="clr-meta">{error}</p>}
 </div>;
}
