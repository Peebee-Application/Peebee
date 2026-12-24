"use client";
import {useEffect,useRef,useState} from "react";
import {startQrCamera,type QrCameraHandle} from "@peebee/shared/qr";
export function PickupScanner({onToken,onClose}:{onToken:(s:string)=>void;onClose:()=>void}){
 const video=useRef<HTMLVideoElement>(null),callback=useRef(onToken),[error,setError]=useState("");
 useEffect(()=>{callback.current=onToken},[onToken]);
 useEffect(()=>{
  let stopped=false,handle:QrCameraHandle|null=null;
  if(!video.current)return;
  startQrCamera(video.current,raw=>{
   handle?.stop(); const token=raw.trim();
   if(!/^[a-f0-9]{64}$/.test(token)){setError("This is not a Sprouts sandbox pass. Close and retry or enter the code.");return;}
   callback.current(token);
  }).then(h=>{if(stopped)h.stop();else handle=h}).catch(()=>{if(!stopped)setError("Camera unavailable. Enter the pass manually instead.")});
  return()=>{stopped=true;handle?.stop()};
 },[]);
 return <div className="rounded-2xl border p-3 space-y-2"><video ref={video} playsInline muted className="w-full rounded-xl max-h-64" aria-label="Sandbox pickup QR scanner" />{error&&<p role="alert">{error}</p>}<p className="text-sm">Scanning fills the pass only; it never releases the child.</p><button type="button" className="rounded-xl border p-2" onClick={onClose}>Close scanner</button></div>
}
