"use client";
import { useState } from "react";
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
const data64=(file:File)=>new Promise<string>((resolve,reject)=>{
  const reader=new FileReader();
  reader.onerror=()=>reject(new Error("Could not read the file."));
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
  const [opened,setOpened]=useState<{attachment:LessonAttachment;url:string}|null>(null);
  const [notice,setNotice]=useState<string|null>(null);

  async function openResource(attachment:LessonAttachment){
    if(!attachment.assetId || busy)return;
    setBusy(true);setError(null);setOpened(null);
    try{
      const access=await api.learnStudioOriginalAssetAccess(attachment.assetId);
      const url=api.learnStudioMediaUrl(access.url);
      if(!url)throw new Error("The material is unavailable.");
      setOpened({attachment,url});
    }catch(err){setError(friendlyErrorMessage(err));}
    finally{setBusy(false);}
  }

  async function upload(){
    if(!file || !lesson || !rights || !canUpload || busy)return;
    const kind=supported[file.type];
    if(!kind || file.size<1 || file.size>9_000_000){setError("Choose a supported file up to 9 MB.");return;}
    setBusy(true);setError(null);setNotice(null);
    try{
      await api.learnStudioUploadOriginalAsset(course.id,{lessonId:lesson,kind,title:file.name.slice(0,180),mimeType:file.type,dataBase64:await data64(file),rightsConfirmed:true});
      setFile(null);setRights(false);await onUpdated();
      setNotice(course.status==="published"?"Added to the working draft. Submit for review before students can access it.":"Added to the lesson draft.");
    }catch(err){setError(friendlyErrorMessage(err));}
    finally{setBusy(false);}
  }

  return <section className="space-y-3 rounded-2xl border border-[var(--border-faint)] p-3">
    <h3 className="text-sm font-black text-ink">Lesson resources</h3>
    {!lessons.some(l=>l.attachments?.length) && <p className="text-xs text-ink-500">No original resources attached to these lessons yet.</p>}
    {lessons.filter(l=>l.attachments?.length).map(l=><div key={l.id} className="space-y-1">
      <h4 className="text-xs font-bold text-ink">{l.title}</h4>
      {l.attachments?.filter(a=>a.assetId).map(a=><button key={a.id} type="button" disabled={busy} onClick={()=>void openResource(a)} className="flex w-full items-center justify-between rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-left text-xs text-ink disabled:opacity-50">
        <span>{a.title}</span><span className="font-bold">{a.kind==="slide_deck"?"Slides":a.kind}</span>
      </button>)}
    </div>)}
    {opened && <div className="space-y-2 rounded-xl bg-[rgb(var(--surface-muted))] p-3">
      <p className="text-xs font-bold text-ink">{opened.attachment.title}</p>
      {opened.attachment.kind==="image" && <img src={opened.url} alt={opened.attachment.title} className="max-h-64 w-full rounded-xl object-contain" referrerPolicy="no-referrer"/>}
      {opened.attachment.kind==="video" && <video src={opened.url} controls playsInline preload="metadata" className="max-h-64 w-full rounded-xl" />}
      {opened.attachment.kind==="audio" && <audio src={opened.url} controls preload="metadata" className="w-full"/>}
      <a href={opened.url} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-10 items-center rounded-xl bg-gold px-4 text-xs font-black text-ink-gold">Open file</a>
      <button type="button" className="ml-2 text-xs font-bold text-ink" onClick={()=>setOpened(null)}>Close resource</button>
      <p className="text-[11px] text-ink-500">Private access expires after five minutes. Reopen the resource to refresh access.</p>
    </div>}
    {canUpload && <div className="space-y-2 border-t border-[var(--border-faint)] pt-3">
      <h4 className="text-xs font-black text-ink">Add your own material</h4>
      <p className="text-xs text-ink-500">Choose the lesson, then an original image, video, audio, PDF, Word or PowerPoint file (up to 9 MB).</p>
      <div className="flex flex-wrap gap-2">{lessons.map(l=><button type="button" key={l.id} aria-pressed={lesson===l.id} onClick={()=>setLesson(l.id)} className={`rounded-xl border border-[var(--border-faint)] px-3 py-2 text-xs font-bold ${lesson===l.id?"bg-gold text-ink-gold":"bg-[rgb(var(--surface-muted))] text-ink"}`}>{l.title}</button>)}</div>
      <input type="file" aria-label="Choose original lesson material" accept={Object.keys(supported).join(",")} onChange={e=>setFile(e.target.files?.[0]??null)} className="block w-full text-xs text-ink"/>
      <label className="flex items-start gap-2 text-xs text-ink"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/>I have the rights and permissions to distribute this material to learners.</label>
      <button type="button" disabled={busy||!file||!lesson||!rights} onClick={()=>void upload()} className="min-h-10 rounded-xl bg-gold px-4 text-xs font-black text-ink-gold disabled:opacity-50">{busy?"Working…":"Upload to lesson"}</button>
    </div>}
    {notice && <p role="status" className="text-xs font-bold text-ink">{notice}</p>}
    {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
  </section>;
}
