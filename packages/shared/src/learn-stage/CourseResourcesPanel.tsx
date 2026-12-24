"use client";
import { useEffect, useRef, useState } from "react";
import {originalResumeKey,readOriginalResume,saveOriginalResume,fingerprintOriginal,confirmedOriginalBytes,type ResumableUploadConfig,type OriginalUploadResume} from "../learn-resumable-upload.js";
import {originalCaptionVtt,parseOriginalAccessibility,MAX_CAPTION_TEXT} from "../learn-original-captions.js";
import type { LearnStudioCourseDetail, LessonAttachment } from "../ai/providers.js";
import type { learnStudioMethods } from "../learn-studio-client.js";
import { friendlyErrorMessage } from "../api-client.js";

type Api = ReturnType<typeof learnStudioMethods>;
const supported:Record<string,LessonAttachment["kind"]>={
  "image/jpeg":"image","image/png":"image","image/webp":"image",
  "video/mp4":"video","video/webm":"video","video/quicktime":"video",
  "audio/mpeg":"audio","audio/mp4":"audio","audio/webm":"audio","audio/wav":"audio","audio/x-wav":"audio","audio/ogg":"audio",
  "application/pdf":"document","application/vnd.openxmlformats-officedocument.wordprocessingml.document":"document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":"slide_deck",
};
const data64=(file:File,progress:(value:number)=>void)=>new Promise<string>((resolve,reject)=>{
  const reader=new FileReader();
  reader.onerror=()=>reject(new Error("Could not read the file."));
  reader.onprogress=e=>{if(e.lengthComputable&&e.total>0)progress(Math.min(100,Math.round(e.loaded/e.total*100)));};
  reader.onload=()=>resolve(String(reader.result).split(",")[1]??"");
  reader.readAsDataURL(file);
});

export function CourseResourcesPanel({course,api,onUpdated}:{course:LearnStudioCourseDetail;api:Api;onUpdated:()=>Promise<void>|void}){
  const lessons=course.modules.flatMap(m=>m.lessons).filter(l=>!l.isLocked);
  const canUpload=course.isOwner && (course.originMode==="provider" || course.originMode==="admin");
  const [lesson,setLesson]=useState("");
  const [file,setFile]=useState<File|null>(null);
  const [rights,setRights]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [opened,setOpened]=useState<{attachment:LessonAttachment;url:string;lessonId:string}|null>(null);
  const [editing,setEditing]=useState<{attachment:LessonAttachment;lessonId:string;expectedRevision:number}|null>(null);
  const [transcript,setTranscript]=useState("");
  const [vtt,setVtt]=useState("");
  const [captionLanguage,setCaptionLanguage]=useState("en");
  const [trackUrl,setTrackUrl]=useState<string|null>(null);
  const cues=opened?.attachment.accessibility?.captions;
  useEffect(()=>{
    if(!cues?.length){setTrackUrl(null);return;}
    const url=URL.createObjectURL(new Blob([originalCaptionVtt(cues,true)],{type:"text/vtt"}));
    setTrackUrl(url);return()=>URL.revokeObjectURL(url);
  },[cues]);
  useEffect(()=>{setOpened(null);setEditing(null);},[course.id,course.publishedRevision,course.currentRevision]);
  const [notice,setNotice]=useState<string|null>(null);
  const [uploadState,setUploadState]=useState<{phase:"prepare"|"send"|"fingerprint"|"parts"|"complete";percent:number}|null>(null);
  const [filePickerKey,setFilePickerKey]=useState(0);
  const [largeConfig,setLargeConfig]=useState<ResumableUploadConfig|null>(null);
  const resumeKey=originalResumeKey(course.viewerId,course.id,lesson);
  const [resume,setResume]=useState<OriginalUploadResume|null>(null);
  const sessionStillCurrent=useRef(resumeKey);sessionStillCurrent.current=resumeKey;
  useEffect(()=>{
    let active=true;setLargeConfig(null);
    if(canUpload)api.learnStudioResumableOriginalConfig(course.id).then(value=>{if(active)setLargeConfig(value);}).catch(()=>{});
    return()=>{active=false;};
  },[api,canUpload,course.id,course.viewerId]);
  useEffect(()=>{setResume(readOriginalResume(resumeKey));},[resumeKey]);

  async function openResource(attachment:LessonAttachment,lessonId:string){
    if(!attachment.assetId || busy)return;
    setBusy(true);setError(null);setOpened(null);
    try{
      const access=await api.learnStudioOriginalAssetAccess(attachment.assetId);
      const url=api.learnStudioMediaUrl(access.url);
      if(!url)throw new Error("The material is unavailable.");
      setOpened({attachment,url,lessonId});
    }catch(err){setError(friendlyErrorMessage(err));}
    finally{setBusy(false);}
  }

  function editAccessibility(attachment:LessonAttachment,lessonId:string){
    if(!canUpload||busy)return;
    setEditing({attachment,lessonId,expectedRevision:Number(course.currentRevision??1)});
    setTranscript(attachment.accessibility?.transcript??"");
    setVtt(originalCaptionVtt(attachment.accessibility?.captions??[]));
    setCaptionLanguage(attachment.accessibility?.captionLanguage??"en");
    setError(null);setNotice(null);
  }

  async function saveAccessibility(){
    if(!editing||busy||!canUpload)return;
    if(!parseOriginalAccessibility({transcript,captionLanguage,captionsVtt:vtt})){
      setError("Use a language code such as en or lg and plain WEBVTT with sequential non-overlapping times. Remove styling or markup.");return;
    }
    setBusy(true);setError(null);setNotice(null);
    try{
      await api.learnStudioSaveOriginalAccessibility(course.id,editing.lessonId,editing.attachment.id,{expectedRevision:editing.expectedRevision,transcript,captionLanguage,captionsVtt:vtt});
      setEditing(null);setOpened(null);await onUpdated();
      setNotice("Accessibility material saved to the working draft. Review and publish before it reaches students.");
    }catch(err){setError(friendlyErrorMessage(err));}
    finally{setBusy(false);}
  }

  async function uploadLarge(file:File,kind:"audio"|"video"){
    const config=largeConfig;
    if(!config?.enabled||file.size>config.maxBytes)throw new Error("Large original uploads are not enabled or this file is too large.");
    const key=resumeKey;
    // Keep file identity and ETags scoped to this account, course, and lesson.
    // Never persist file bytes or an unscoped upload credential.
    setUploadState({phase:"fingerprint",percent:0});
    const fingerprint=await fingerprintOriginal(file,config.partBytes,percent=>setUploadState({phase:"fingerprint",percent}));
    let active=resume??readOriginalResume(key);
    if(active){
      if(Date.parse(active.session.expiresAt)<=Date.now())throw new Error("This upload session expired. Cancel or clear the expired session, then start again.");
      if(active.fingerprint!==fingerprint||active.bytes!==file.size||active.mimeType!==file.type)throw new Error("A different original upload is pending. Reselect the same file to resume, or cancel the pending upload.");
    }else{
      const session=await api.learnStudioBeginOriginalUpload(course.id,{lessonId:lesson,kind,title:file.name.slice(0,180),mimeType:file.type,bytes:file.size,fingerprint,rightsConfirmed:true});
      active={fingerprint,bytes:file.size,mimeType:file.type,session,parts:[]};
      if(sessionStillCurrent.current!==key)throw new Error("The signed-in course or account changed. Reopen the draft.");
      setResume(active);saveOriginalResume(key,active);
    }
    for(let n=1;n<=active.session.parts;n++){
      if(sessionStillCurrent.current!==key)throw new Error("The selected account or lesson changed.");
      if(active.parts.some(p=>p.partNumber===n))continue;
      setUploadState({phase:"parts",percent:Math.round(confirmedOriginalBytes(active)/active.bytes*100)});
      const start=(n-1)*active.session.partBytes,end=Math.min(active.bytes,start+active.session.partBytes);
      const part=await api.learnStudioOriginalUploadPart(course.id,active.session,n,file.slice(start,end));
      if(sessionStillCurrent.current!==key)throw new Error("The selected account or lesson changed.");
      if(part.partNumber!==n||!part.etag)throw new Error("File part was not confirmed. Resume the same original.");
      active={...active,parts:[...active.parts.filter(p=>p.partNumber!==n),part]};
      setResume(active);saveOriginalResume(key,active);
    }
    setUploadState({phase:"complete",percent:100});
    try{
      await api.learnStudioCompleteOriginalUpload(course.id,active.session,[...active.parts].sort((a,b)=>a.partNumber-b.partNumber));
      if(sessionStillCurrent.current===key){setResume(null);saveOriginalResume(key,null);}
    }catch(err){
      // If part ETags were lost at R2 or overwritten during a weak connection,
      // a safe reattempt of this same session may resend the parts. A retry
      // after successful completion reuses the exact existing asset.
      if(err instanceof Error&&/part|incomplete/i.test(err.message)){
        active={...active,parts:[]};if(sessionStillCurrent.current===key){setResume(active);saveOriginalResume(key,active);}
      }
      throw err;
    }
  }

  async function cancelUpload(){
    if(!resume||busy)return;
    setBusy(true);setError(null);
    try{
      await api.learnStudioCancelOriginalUpload(course.id,resume.session);
      setResume(null);saveOriginalResume(resumeKey,null);setNotice("Pending original upload canceled.");
    }catch(err){
      if(Date.parse(resume.session.expiresAt)+24*60*60*1000<=Date.now()){
        setResume(null);saveOriginalResume(resumeKey,null);setNotice("Expired local session cleared. It was not published. Start a new upload.");
      }else setError(friendlyErrorMessage(err));
    }finally{setBusy(false);}
  }

  async function upload(){
    if(!file || !lesson || !rights || !canUpload || busy)return;
    const kind=supported[file.type];
    const large=file.size>9_000_000;
    if(!kind || file.size<1 || (large&&(!(kind==="audio"||kind==="video")||!largeConfig?.enabled||file.size>largeConfig.maxBytes))){setError(largeConfig?.enabled?"Select a supported original (images/documents up to 9 MB; large audio/video within the configured limit).":"Choose a supported file up to 9 MB.");return;}
    if(!large&&resume){setError("A larger original upload is pending for this lesson. Resume or cancel it first.");return;}
    setBusy(true);setError(null);setNotice(null);
    try{
      if(large&&(kind==="audio"||kind==="video"))await uploadLarge(file,kind);
      else{
        setUploadState({phase:"prepare",percent:0});
        const dataBase64=await data64(file,percent=>setUploadState({phase:"prepare",percent}));
        setUploadState({phase:"send",percent:100});
        await api.learnStudioUploadOriginalAsset(course.id,{lessonId:lesson,kind,title:file.name.slice(0,180),mimeType:file.type,dataBase64,rightsConfirmed:true});
      }
      setFile(null);setFilePickerKey(k=>k+1);setRights(false);await onUpdated();
      setNotice(course.status==="published"?"Added to the working draft. Submit for review before students can access it.":"Added to the lesson draft.");
    }catch(err){setError(friendlyErrorMessage(err));}
    finally{setUploadState(null);setBusy(false);}
  }

  return <section className="space-y-3 rounded-2xl border border-[var(--border-faint)] p-3">
    <h3 className="text-sm font-black text-ink">Lesson resources</h3>
    {!lessons.some(l=>l.attachments?.length) && <p className="text-xs text-ink-500">No original resources attached to these lessons yet.</p>}
    {lessons.filter(l=>l.attachments?.length).map(l=><div key={l.id} className="space-y-1">
      <h4 className="text-xs font-bold text-ink">{l.title}</h4>
      {l.attachments?.filter(a=>a.assetId).map(a=><div key={a.id} className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={()=>void openResource(a,l.id)} className="flex min-w-0 flex-1 items-center justify-between rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-left text-xs text-ink disabled:opacity-50">
        <span>{a.title}{a.accessibility?.transcript||a.accessibility?.captions?.length?<span className="ml-2 text-ink-500">Accessible text</span>:null}</span><span className="font-bold">{a.kind==="slide_deck"?"Slides":a.kind}</span>
        </button>
        {canUpload&&(a.kind==="video"||a.kind==="audio")&&<button type="button" disabled={busy} onClick={()=>editAccessibility(a,l.id)} className="rounded-xl border border-[var(--border-faint)] px-2 py-2 text-xs font-bold">Edit captions / transcript</button>}
      </div>)}
    </div>)}
    {opened && <div className="space-y-2 rounded-xl bg-[rgb(var(--surface-muted))] p-3">
      <p className="text-xs font-bold text-ink">{opened.attachment.title}</p>
      {opened.attachment.kind==="image" && <img src={opened.url} alt={opened.attachment.title} className="max-h-64 w-full rounded-xl object-contain" referrerPolicy="no-referrer"/>}
      {opened.attachment.kind==="video" && <video src={opened.url} controls playsInline preload="metadata" className="max-h-64 w-full rounded-xl">{trackUrl&&<track kind="captions" src={trackUrl} srcLang={opened.attachment.accessibility?.captionLanguage??"en"} label="Reviewed captions" default/>}</video>}
      {opened.attachment.kind==="audio" && <audio src={opened.url} controls preload="metadata" className="w-full">{trackUrl&&<track kind="captions" src={trackUrl} srcLang={opened.attachment.accessibility?.captionLanguage??"en"} label="Reviewed captions"/>}</audio>}
      {(opened.attachment.accessibility?.transcript||opened.attachment.accessibility?.captions.length)?<details className="rounded-xl border border-[var(--border-faint)] p-3 text-sm">
        <summary className="cursor-pointer font-bold">Read transcript / captions</summary>
        <p className="mt-2 whitespace-pre-wrap break-words">{opened.attachment.accessibility.transcript||opened.attachment.accessibility.captions.map(c=>c.text).join("\n\n")}</p>
      </details>:null}
      <a href={opened.url} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-10 items-center rounded-xl bg-gold px-4 text-xs font-black text-ink-gold">Open file</a>
      <button type="button" className="ml-2 text-xs font-bold text-ink" onClick={()=>setOpened(null)}>Close resource</button>
      <p className="text-[11px] text-ink-500">Private access expires after five minutes. Reopen the resource to refresh access.</p>
    </div>}
    {editing&&<div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
      <h4 className="text-sm font-bold">Accessibility: {editing.attachment.title}</h4>
      <p className="text-xs text-ink-500">Add or edit a reviewed transcript and optional timed WebVTT captions. No AI or external transcription service is used.</p>
      <label className="block text-xs font-bold">Transcript<textarea aria-label="Original media transcript" maxLength={40000} rows={6} value={transcript} onChange={e=>setTranscript(e.target.value)} className="mt-1 w-full rounded-xl bg-[rgb(var(--surface-muted))] p-2 text-sm font-normal"/></label>
      <label className="block text-xs font-bold">Caption language code<input maxLength={16} value={captionLanguage} onChange={e=>setCaptionLanguage(e.target.value)} aria-label="Caption language code" className="ml-2 rounded-lg bg-[rgb(var(--surface-muted))] p-2"/></label>
      <label className="block text-xs font-bold">WebVTT captions<textarea aria-label="WebVTT captions" maxLength={MAX_CAPTION_TEXT} rows={7} value={vtt} onChange={e=>setVtt(e.target.value)} placeholder={"WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nFirst caption"} className="mt-1 w-full rounded-xl bg-[rgb(var(--surface-muted))] p-2 font-mono text-xs font-normal"/></label>
      <label className="block text-xs">Or choose a .vtt file<input aria-label="Import WebVTT captions" type="file" accept=".vtt,text/vtt" onChange={async e=>{const f=e.target.files?.[0];if(!f)return;if(f.size>MAX_CAPTION_TEXT){setError("Choose a caption file smaller than 64 KB.");return;}try{setVtt(await f.text());}catch{setError("Could not read this caption file.");}}}/></label>
      <div className="flex gap-3"><button type="button" disabled={busy} onClick={()=>void saveAccessibility()} className="rounded-xl bg-gold px-3 py-2 text-xs font-bold text-ink-gold">Save to draft</button><button type="button" disabled={busy} onClick={()=>setEditing(null)} className="text-xs font-bold">Cancel</button></div>
    </div>}
    {canUpload && <div className="space-y-2 border-t border-[var(--border-faint)] pt-3">
      <h4 className="text-xs font-black text-ink">Add your own material</h4>
      <p className="text-xs text-ink-500">Choose the lesson, then an original image, video, audio, PDF, Word or PowerPoint file (up to 9 MB). {largeConfig?.enabled&&<>Audio/video up to {Math.floor(largeConfig.maxBytes/1024/1024)} MiB can resume within 24 hours in this tab. Reselect the same file; no automatic transcoding.</>}</p>
      <div className="flex flex-wrap gap-2">{lessons.map(l=><button type="button" key={l.id} aria-pressed={lesson===l.id} disabled={busy} onClick={()=>{setLesson(l.id);setFile(null);setFilePickerKey(k=>k+1);setRights(false);}} className={`rounded-xl border border-[var(--border-faint)] px-3 py-2 text-xs font-bold ${lesson===l.id?"bg-gold text-ink-gold":"bg-[rgb(var(--surface-muted))] text-ink"}`}>{l.title}</button>)}</div>
      <input key={filePickerKey} type="file" aria-label="Choose original lesson material" accept={Object.keys(supported).join(",")} onChange={e=>setFile(e.target.files?.[0]??null)} className="block w-full text-xs text-ink"/>
      <label className="flex items-start gap-2 text-xs text-ink"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/>I have the rights and permissions to distribute this material to learners.</label>
      {resume&&<div className="space-y-1 rounded-xl border border-[var(--border-faint)] p-2 text-xs">
        <p>Pending original upload · {Math.round(confirmedOriginalBytes(resume)/resume.bytes*100)}% confirmed. Reselect the same file to resume.</p>
        <button type="button" disabled={busy} onClick={()=>void cancelUpload()} className="font-bold underline">Cancel pending upload</button>
      </div>}
      {uploadState&&<div role="status" className="space-y-1 text-xs text-ink-500">
        {["prepare","fingerprint","parts"].includes(uploadState.phase)?<><span>{uploadState.phase==="parts"?"Uploaded and confirmed":uploadState.phase==="fingerprint"?"Checking the original file":"Preparing file"} · {uploadState.percent}%</span><progress aria-label="Original upload progress" value={uploadState.percent} max={100} className="block w-full"/></>:<span>{uploadState.phase==="complete"?"Verifying and attaching to the draft…":"Uploading and verifying original material…"}</span>}
      </div>}
      <button type="button" disabled={busy||!file||!lesson||!rights} onClick={()=>void upload()} className="min-h-10 rounded-xl bg-gold px-4 text-xs font-black text-ink-gold disabled:opacity-50">{busy?"Working…":resume?"Resume original upload":"Upload to lesson"}</button>
    </div>}
    {notice && <p role="status" className="text-xs font-bold text-ink">{notice}</p>}
    {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
  </section>;
}
