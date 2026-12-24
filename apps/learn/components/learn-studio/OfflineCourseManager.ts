import type { LearnStudioOfflineBundle,LearnStudyPosition } from "@peebee/shared";

import {visibleStudyLessons,studyBlocks} from "@peebee/shared/learn-study-plan";
import {currentOfflineViewer} from "../../lib/offline-session.js";
const STORAGE_PREFIX="peebee_learn_offline_v2:";
const POSITION_KEY="peebee_learn_offline_position_v2:";
const INDEX_KEY="peebee_learn_offline_index_v2:";
const OFFLINE_MEDIA_CACHE="peebee-learn-offline-v2:";
const scope=(viewer:string,courseId:string)=>`${encodeURIComponent(viewer)}:${encodeURIComponent(courseId)}`;
const activeUrls=new Set<string>();
const leaseValid=(bundle:LearnStudioOfflineBundle,viewer:string)=>bundle.version===2&&bundle.viewerId===viewer&&typeof bundle.validUntil==="string"&&Date.parse(bundle.validUntil)>Date.now();
export function revokeOfflineMedia(){for(const u of activeUrls)URL.revokeObjectURL(u);activeUrls.clear();}
export function purgeOfflineCourses(){
  revokeOfflineMedia();
  if(typeof window==="undefined")return;
  try{
    const keys=Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)).filter((k):k is string=>!!k);
    for(const k of keys)if(k.startsWith("peebee_learn_offline_")||k.startsWith("peebee_stage_assess_"))localStorage.removeItem(k);
  }catch{}
  if("caches" in window)void caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("peebee-learn-offline-")).map(k=>caches.delete(k)))).catch(()=>undefined);
}
export function purgeLegacyOfflineCourses(){
  if(typeof window==="undefined")return;
  try{for(const k of Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)))if(k?.startsWith("peebee_learn_offline_v1:")||k==="peebee_learn_offline_index_v1")localStorage.removeItem(k);}catch{}
  if("caches" in window)void caches.delete("peebee-learn-offline-courses-v1").catch(()=>undefined);
}

export type OfflineSaveResult = {
  ok: boolean;
  readyOffline: boolean;
  savedAudioCount: number;
  requiredAudioCount: number;
  failedAudioUrls: string[];
  savedImageCount: number;
  totalImageCount: number;
  message: string;
};

export function listOfflineCourseIds():string[]{
  const viewer=currentOfflineViewer();if(!viewer)return [];
  try{
    const ids=JSON.parse(localStorage.getItem(INDEX_KEY+encodeURIComponent(viewer))??"[]");
    return Array.isArray(ids)?ids.filter((id:string)=>{
      const b=JSON.parse(localStorage.getItem(STORAGE_PREFIX+scope(viewer,id))??"null");
      if(b&&leaseValid(b,viewer))return true;
      removeOfflineCourse(id);return false;
    }):[];
  }catch{return [];}
}
export function isCourseOffline(courseId:string){return listOfflineCourseIds().includes(courseId);}
export async function getOfflineCourse(courseId:string,resolveMediaUrl:(u:string)=>string|null):Promise<LearnStudioOfflineBundle|null>{
  const viewer=currentOfflineViewer();if(!viewer)return null;
  try{
    const bundle=JSON.parse(localStorage.getItem(STORAGE_PREFIX+scope(viewer,courseId))??"null") as LearnStudioOfflineBundle|null;
    if(!bundle||!leaseValid(bundle,viewer)||!isCourseOffline(courseId)){removeOfflineCourse(courseId);return null;}
    const cache=await caches.open(OFFLINE_MEDIA_CACHE+scope(viewer,courseId));
    const replacements=new Map<string,string>();
    for(const raw of bundle.mediaUrls){
      const full=resolveMediaUrl(raw);if(!full)continue;
      const hit=await cache.match(full);if(!hit||!hit.ok)continue;
      const blob=await hit.blob();if(!blob.size)continue;
      const url=URL.createObjectURL(blob);activeUrls.add(url);replacements.set(raw,url);replacements.set(full,url);
    }
    if(currentOfflineViewer()!==viewer||!leaseValid(bundle,viewer)){revokeOfflineMedia();return null;}
    if(collectRequiredAudioUrls(bundle).some(u=>!replacements.has(u))){removeOfflineCourse(courseId);return null;}
    // Do not fetch a revoked or unavailable server URI in offline state.
    function hydrate(value:unknown,key=""):unknown{
      if(typeof value==="string"&&key!=="sourceUrl"&&key!=="licenseUrl")return replacements.get(value)??value;
      if(Array.isArray(value))return value.map(v=>hydrate(v,key));
      if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,hydrate(v,k)]));
      return value;
    }
    return {...bundle,course:hydrate(bundle.course) as LearnStudioOfflineBundle["course"]};
  }catch{return null;}
}

export function getOfflinePosition(courseId:string):LearnStudyPosition|null{
  const viewer=currentOfflineViewer();if(!viewer)return null;
  try{
    const key=scope(viewer,courseId),bundle=JSON.parse(localStorage.getItem(STORAGE_PREFIX+key)??"null") as LearnStudioOfflineBundle|null;
    if(!bundle||!leaseValid(bundle,viewer))return null;
    const p=JSON.parse(localStorage.getItem(POSITION_KEY+key)??"null") as LearnStudyPosition|null;
    return p&&p.revision===bundle.studyRevision?p:null;
  }catch{return null;}
}
export function saveOfflinePosition(courseId:string,p:{lessonId:string;blockId:string}){
  const viewer=currentOfflineViewer();if(!viewer)return;
  try{
    const key=scope(viewer,courseId),bundle=JSON.parse(localStorage.getItem(STORAGE_PREFIX+key)??"null") as LearnStudioOfflineBundle|null;
    if(!bundle||!leaseValid(bundle,viewer)||!bundle.studyRevision)return;
    const lesson=visibleStudyLessons(bundle.course).find(l=>l.lesson.id===p.lessonId)?.lesson;
    if(!lesson||!studyBlocks(lesson).some(b=>b.id===p.blockId))return;
    localStorage.setItem(POSITION_KEY+key,JSON.stringify({...p,revision:bundle.studyRevision}));
  }catch{}
}
export function clearOfflinePosition(courseId:string){const viewer=currentOfflineViewer();if(viewer)try{localStorage.removeItem(POSITION_KEY+scope(viewer,courseId));}catch{}}

export function collectRequiredAudioUrls(bundle: LearnStudioOfflineBundle): string[] {
  if (Array.isArray(bundle.requiredAudioUrls) && bundle.requiredAudioUrls.length > 0) {
    return [...new Set(bundle.requiredAudioUrls)];
  }
  const set = new Set<string>();
  for (const mod of bundle.course.modules) {
    for (const les of mod.lessons) {
      if (les.audioUrl && les.narrationRequired !== false) {
        set.add(les.audioUrl);
      }
    }
  }
  return [...set];
}

/**
 * Downloads and verifies all required lesson audio before marking a course "Ready offline".
 * Never calls AI synthesis — only fetches saved server audio URLs.
 * If any required lesson audio fails (e.g. connection drop), the course is NOT marked Ready offline
 * and the caller can offer a Retry download button.
 */
export async function saveCourseOffline(
  bundle: LearnStudioOfflineBundle,
  resolveMediaUrl: (pathOrUrl: string) => string | null,
  deps?: {
    fetchImpl?: typeof fetch;
    cachesImpl?: CacheStorage;
    storageImpl?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
    viewerId?:string;
    authorizeVisual?:(url:string)=>Promise<string|null>;
    authorizeAudio?:(url:string)=>Promise<string|null>;
  },
): Promise<OfflineSaveResult> {
  const fetchFn = deps?.fetchImpl ?? (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
  const cachesObj =
    deps?.cachesImpl ?? (typeof window !== "undefined" && "caches" in window ? window.caches : null);
  const storage = deps?.storageImpl ?? (typeof window !== "undefined" ? window.localStorage : null);

  const courseId = bundle.course.id;
  const viewer=deps?.viewerId??currentOfflineViewer();
  if(!viewer||!leaseValid(bundle,viewer))return {ok:false,readyOffline:false,savedAudioCount:0,requiredAudioCount:0,failedAudioUrls:[],savedImageCount:0,totalImageCount:0,message:"Reconnect and verify access before downloading this course."};
  const indexKey=INDEX_KEY+encodeURIComponent(viewer),storageKey=STORAGE_PREFIX+scope(viewer,courseId),cacheKey=OFFLINE_MEDIA_CACHE+scope(viewer,courseId);
  const requiredAudio = collectRequiredAudioUrls(bundle);
  const requiredAudioSet = new Set(requiredAudio);
  const otherMedia = bundle.mediaUrls.filter((u) => !requiredAudioSet.has(u));

  // Verify no required narrated lesson is still missing audio on the server
  const missingServerAudio = bundle.course.modules
    .flatMap((m) => m.lessons)
    .filter((l) => l.narrationRequired && (!l.audioUrl || l.narrationPlayable === false));

  if (missingServerAudio.length > 0) {
    return {
      ok: false,
      readyOffline: false,
      savedAudioCount: 0,
      requiredAudioCount: requiredAudio.length + missingServerAudio.length,
      failedAudioUrls: missingServerAudio.map((l) => l.id),
      savedImageCount: 0,
      totalImageCount: otherMedia.length,
      message: `Cannot save offline yet: ${missingServerAudio.length} lesson recording(s) are not ready on the server.`,
    };
  }

  if (!fetchFn || !cachesObj) {
    return {
      ok: false,
      readyOffline: false,
      savedAudioCount: 0,
      requiredAudioCount: requiredAudio.length,
      failedAudioUrls: requiredAudio,
      savedImageCount: 0,
      totalImageCount: otherMedia.length,
      message: "Offline audio storage is unavailable in this browser. Retry when supported.",
    };
  }

  const cache = await cachesObj.open(cacheKey);
  let savedAudioCount = 0;
  const failedAudioUrls: string[] = [];

  for (const rawUrl of requiredAudio) {
    const full = resolveMediaUrl(rawUrl);
    if (!full) {
      failedAudioUrls.push(rawUrl);
      continue;
    }
    try {
      // Reuse already-verified cached audio on retry so we don't re-download completed lessons
      const existing = await cache.match(full);
      if (existing && existing.ok) {
        const existingBuf = await existing.clone().arrayBuffer();
        if (existingBuf.byteLength > 0) {
          savedAudioCount += 1;
          continue;
        }
      }
      const authorized=deps?.authorizeAudio?await deps.authorizeAudio(rawUrl):full;
      if(!authorized){failedAudioUrls.push(rawUrl);continue;}
      const res = await fetchFn(authorized);
      if (!res.ok) {
        failedAudioUrls.push(rawUrl);
        continue;
      }
      const buf = await res.clone().arrayBuffer();
      if (buf.byteLength === 0) {
        failedAudioUrls.push(rawUrl);
        continue;
      }
      await cache.put(full, res);
      const verified = await cache.match(full);
      if (!verified) {
        failedAudioUrls.push(rawUrl);
        continue;
      }
      savedAudioCount += 1;
    } catch {
      failedAudioUrls.push(rawUrl);
    }
  }

  // Fetch non-audio media (images) independently so large images never block audio verification
  let savedImageCount = 0;
  await Promise.all(
    otherMedia.map(async (rawUrl) => {
      const full = resolveMediaUrl(rawUrl);
      if (!full) return;
      try {
        const existing = await cache.match(full);
        if (existing && existing.ok) {
          savedImageCount += 1;
          return;
        }
        const authorized=deps?.authorizeVisual?await deps.authorizeVisual(rawUrl):full;
        if(!authorized)return;
        const res = await fetchFn(authorized);
        if (res.ok) {
          await cache.put(full, res);
          savedImageCount += 1;
        }
      } catch {
        /* non-audio image failure does not block audio readiness */
      }
    }),
  );

  if (failedAudioUrls.length > 0) {
    // Never mark Ready offline while any required lesson audio failed to download!
    if (storage) {
      try {
        const rawIdx = storage.getItem(indexKey);
        const existingIds = rawIdx ? (JSON.parse(rawIdx) as string[]) : [];
        storage.setItem(
          indexKey,
          JSON.stringify(existingIds.filter((id) => id !== courseId)),
        );
      } catch {
        /* ignore */
      }
    }
    return {
      ok: false,
      readyOffline: false,
      savedAudioCount,
      requiredAudioCount: requiredAudio.length,
      failedAudioUrls,
      savedImageCount,
      totalImageCount: otherMedia.length,
      message: `Offline download incomplete (${savedAudioCount} of ${requiredAudio.length} lesson recordings saved). Tap Retry download to finish.`,
    };
  }

  if(!storage||!leaseValid(bundle,viewer)||(!deps?.viewerId&&currentOfflineViewer()!==viewer)){
    if(typeof cachesObj.delete==="function")await cachesObj.delete(cacheKey);
    return {ok:false,readyOffline:false,savedAudioCount,requiredAudioCount:requiredAudio.length,failedAudioUrls:[],savedImageCount,totalImageCount:otherMedia.length,message:"The session or access expired before the download finished."};
  }
  if (storage) {
    storage.setItem(storageKey, JSON.stringify(bundle));
    const rawIdx = storage.getItem(indexKey);
    const existingIds = rawIdx ? (JSON.parse(rawIdx) as string[]) : [];
    const nextIds = [...new Set([courseId, ...(Array.isArray(existingIds) ? existingIds : [])])];
    storage.setItem(indexKey, JSON.stringify(nextIds));
  }

  return {
    ok: true,
    readyOffline: true,
    savedAudioCount,
    requiredAudioCount: requiredAudio.length,
    failedAudioUrls: [],
    savedImageCount,
    totalImageCount: otherMedia.length,
    message:
      requiredAudio.length > 0
        ? `Ready offline: all ${savedAudioCount} lesson recordings saved and playable.`
        : `Ready offline: "${bundle.course.title}" saved for offline study.`,
  };
}

export function removeOfflineCourse(courseId:string):void{
  const viewer=currentOfflineViewer();if(!viewer)return;
  try{
    localStorage.removeItem(STORAGE_PREFIX+scope(viewer,courseId));
    localStorage.removeItem(POSITION_KEY+scope(viewer,courseId));
    const k=INDEX_KEY+encodeURIComponent(viewer),ids=JSON.parse(localStorage.getItem(k)??"[]");
    localStorage.setItem(k,JSON.stringify(Array.isArray(ids)?ids.filter((id:string)=>id!==courseId):[]));
    void caches.delete(OFFLINE_MEDIA_CACHE+scope(viewer,courseId)).catch(()=>undefined);
  }catch{}
}
