"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LessonRoomNav } from "./LessonRoomNav.js";
import { LessonDrawer } from "./LessonDrawer.js";
import { ReviewFeedbackSheet } from "./ReviewFeedbackSheet.js";
import { CourseCompleteFree } from "./CourseCompleteFree.js";
import { AudioErrorLine, NarrationSlideDots, getSyncedCaptionPart } from "./NarrationPill.js";
import { DEFAULT_PRO_CTA_ICON, DEFAULT_PRO_CTA_LABEL, resolveProCtaIcon } from "./proCtaIcon.js";
import { LessonRoomActionProvider, LessonRoomStyles, type LessonRoomAction } from "../learn-templates/lesson-room.js";
import {
  Award,
  Captions,
  CheckCircle2,
  Columns2,
  Contrast,
  Edit3,
  Globe,
  Monitor,
  MoreVertical,
  RotateCcw,
  Save,
  Share2,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Volume2,
  VolumeX,
  WifiOff,
} from "lucide-react";
import type {
  AppMode,
  AssessmentRecord,
  ConditionMode,
  CourseData,
  CourseSlideV2,
  CourseVisibility,
  InspectorTab,
  SelectedElementTarget,
  VoiceEngine,
} from "../ai/providers.js";
import type { learnStudioMethods } from "../learn-studio-client.js";
import { collectMediaAttributions, computeWeightedGrade } from "./grading.js";
import { LeftStageRail } from "./LeftStageRail.js";
import { ShareOfflineModal } from "./ShareOfflineModal.js";
import { SlideRenderer } from "./SlideRenderer.js";
import { StudioInspector } from "./StudioInspector.js";

type LearnStudioApi = ReturnType<typeof learnStudioMethods>;
import {StudioBlockControls,editStudioBlocks,type StudioBlockAction} from "./StudioBlockControls.js";

import {useAuthorizedSlideVisuals} from "./visual-display.js";

import {useFormativeState} from "./formative-state.js";
import type {InteractionScope} from "../learn-interactions.js";

type ViewLayoutMode = "desktop" | "mobile" | "compare";

interface FlatSlideRef {
  stageNumber: number;
  slideIndex: number;
  slideId: string;
}

function flattenCourseSlides(course: CourseData, trailerOnly: boolean): FlatSlideRef[] {
  const list: FlatSlideRef[] = [];
  for (const stage of course.stages) {
    if (trailerOnly && stage.stageNumber > 4) continue;
    stage.slides.forEach((sl, idx) => {
      list.push({ stageNumber: stage.stageNumber, slideIndex: idx, slideId: sl.id });
    });
  }
  return list;
}

export interface PeebeeStagePlayerProps {
  api: LearnStudioApi;
  initialCourse: CourseData;
  language?: string;
  visibility?: CourseVisibility;
  isOwner?: boolean;
  canEdit?: boolean;
  initialMode?: AppMode;
  initialTrailerMode?: boolean;
  backHref?: string;
  examHref?: string;
  onSaveCourse?: (course: CourseData) => Promise<number|void>;
  onOpenPublish?: () => void;
  onSaveOffline?: () => Promise<string | void>;
  onRetryLessonNarration?: (lessonId: string) => Promise<void> | void;
  formativeScope?:InteractionScope|null;
  studyTarget?: {lessonId:string;blockId:string}|null;
  onStudyPosition?: (position:{lessonId:string;blockId:string})=>void;
  /** Optional metadata for the refined LessonDrawer & CourseCompleteFree screens. */
  courseDescription?: string;
  courseCategory?: string;
  courseDepth?: string;
  estimatedMinutes?: number;
  isFreeCourse?: boolean;
  proCtaLabel?: string;
  proCtaIcon?: string;
  proPriceUgx?: number;
  proDurationDays?: number;
  proAutoRenews?: boolean;
  onUpgradePro?: () => void;
  reviewContent?: React.ReactNode;
  onOpenChapters?: () => void;
}

export const PeebeeStagePlayer: React.FC<PeebeeStagePlayerProps> = ({
  api,
  initialCourse,
  language = "English",
  visibility = "private",
  isOwner = false,
  canEdit = isOwner,
  initialMode = "learner",
  initialTrailerMode = false,
  backHref = "/learn",
  examHref,
  onSaveCourse,
  onOpenPublish,
  onSaveOffline,
  onRetryLessonNarration,
  studyTarget,onStudyPosition,formativeScope,
  courseDescription,
  courseCategory,
  courseDepth,
  estimatedMinutes,
  isFreeCourse = false,
  proCtaLabel = DEFAULT_PRO_CTA_LABEL,
  proCtaIcon = DEFAULT_PRO_CTA_ICON,
  proPriceUgx,
  proDurationDays = 30,
  proAutoRenews = false,
  onUpgradePro,
  reviewContent,
  onOpenChapters,
}) => {

  const [course, setCourse] = useState<CourseData>(initialCourse);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [undoStack,setUndoStack]=useState<CourseData[]>([]);
  const [redoStack,setRedoStack]=useState<CourseData[]>([]);
  const [saving, setSaving] = useState(false);
  const [autoSave,setAutoSave]=useState(false);
  const [saveStatus,setSaveStatus]=useState("Not edited");
  const courseRef=useRef(course);courseRef.current=course;
  const savingRef=useRef(false);
  const [retryingLessonId, setRetryingLessonId] = useState<string | null>(null);

  // Live-sync background narration updates (when Admin switch is OFF) without requiring a page reload
  useEffect(() => {
    if (!hasUnsavedChanges) {
      if(courseRef.current.draftRevision!==initialCourse.draftRevision){setUndoStack([]);setRedoStack([]);}
      courseRef.current=initialCourse;setCourse(initialCourse);
    }
  }, [initialCourse, hasUnsavedChanges]);

  // Studio preview grading stays in memory; the server is the authority for formal results.
  const [assessments,setAssessments]=useState<Record<number,AssessmentRecord>>({});
  const [appMode, setAppMode] = useState<AppMode>(canEdit ? initialMode : "learner");
  useEffect(()=>{if(!canEdit)setAppMode("learner");},[canEdit]);
  const [isTrailerMode, setIsTrailerMode] = useState<boolean>(initialTrailerMode);
  const [viewLayout, setViewLayout] = useState<ViewLayoutMode>("desktop");
  const [conditionMode, setConditionMode] = useState<ConditionMode>(() => {
    if (typeof window === "undefined") return "standard";
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "light") return "daylight";
    if (attr === "dark") return "standard";
    return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "daylight" : "standard";
  });

  // Stay synced with the Peebee app's live Light / Dark mode setting
  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncTheme = () => {
      const attr = document.documentElement.getAttribute("data-theme");
      setConditionMode((prev) => {
        if (prev === "data_saver") return prev;
        if (attr === "light") return "daylight";
        if (attr === "dark") return "standard";
        return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "daylight" : "standard";
      });
    };
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    mq?.addEventListener?.("change", syncTheme);
    return () => {
      observer.disconnect();
      mq?.removeEventListener?.("change", syncTheme);
    };
  }, []);
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngine>("server_tts");

  const [lessonsOpen, setLessonsOpen] = useState<boolean>(false);
  const [reviewOpen, setReviewOpen] = useState<boolean>(false);
  const [showCompleteScreen, setShowCompleteScreen] = useState<boolean>(false);
  const [toolsOpen, setToolsOpen] = useState<boolean>(false);
  const [shareModalOpen, setShareModalOpen] = useState<boolean>(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState<boolean>(false);

  const [currentStageNumber, setCurrentStageNumber] = useState<number>(1);
  const [currentSlideIndex, setCurrentSlideIndex] = useState<number>(0);
  const [visitedSlideIds, setVisitedSlideIds] = useState<Record<string, boolean>>(() => {
    const firstId = initialCourse.stages[0]?.slides[0]?.id;
    return firstId ? { [firstId]: true } : {};
  });

  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Lesson room: a template (e.g. a quiz) can hand its main action to the nav's gold section.
  const [roomActions, setRoomActions] = useState<Record<string, LessonRoomAction>>({});
  const setRoomAction = useCallback((owner: string, action: LessonRoomAction | null) => {
    setRoomActions((prev) => {
      if (!action) {
        if (!(owner in prev)) return prev;
        const next = { ...prev };
        delete next[owner];
        return next;
      }
      return { ...prev, [owner]: action };
    });
  }, []);
  const roomAction = Object.values(roomActions)[0] ?? null;
  const [activeCueIndex, setActiveCueIndex] = useState<number>(0);
  const [cueManuallyFocused, setCueManuallyFocused] = useState<boolean>(false);
  const [activeHotspotIndex, setActiveHotspotIndex] = useState<number | null>(null);
  const [captionOverride, setCaptionOverride] = useState<string | null>(null);
  const [audioLoading, setAudioLoading] = useState<boolean>(false);
  const [audioError, setAudioError] = useState<boolean>(false);
  const [captionsEnabled, setCaptionsEnabled] = useState<boolean>(true);

  const formative=useFormativeState(formativeScope,course);

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("layout");
  const [selectedTarget, setSelectedTarget] = useState<SelectedElementTarget>({ kind: "slide" });
  const [bindingCueId, setBindingCueId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const timerRef = useRef<number | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  // Lesson nav Play/Pause: remember a user pause so resuming continues instead of restarting.
  const userPausedRef = useRef(false);
  const pausedSlideIdRef = useRef<string | null>(null);
  const pausedCueRef = useRef(0);
  const [narrationProgress, setNarrationProgress] = useState(0);
  const ttsCacheRef = useRef<Map<string, string>>(new Map());

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  const flatSlides = useMemo(() => flattenCourseSlides(course, isTrailerMode), [course, isTrailerMode]);

  const currentStage = useMemo(
    () => course.stages.find((s) => s.stageNumber === currentStageNumber) ?? course.stages[0],
    [course, currentStageNumber],
  );

  const currentSlide = useMemo(
    () => currentStage?.slides[currentSlideIndex] ?? currentStage?.slides[0],
    [currentStage, currentSlideIndex],
  );

  const visualSlide=useAuthorizedSlideVisuals(currentSlide,api,course.id);

  const flatIndex = useMemo(() => {
    if (!currentSlide) return 0;
    const idx = flatSlides.findIndex((f) => f.slideId === currentSlide.id);
    return idx >= 0 ? idx : 0;
  }, [flatSlides, currentSlide]);

  const gradeSummary = useMemo(() => computeWeightedGrade(course, assessments), [course, assessments]);
  const mediaAttributions = useMemo(() => collectMediaAttributions(course), [course]);

  const stopPlaybackMedia = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      try{audioElRef.current.currentTime=0;}catch{/* resource may not be loaded */}
      audioElRef.current.removeAttribute("src");audioElRef.current.load();
    }
    setAudioLoading(false);
    setAudioError(false);
  }, []);

  useEffect(() => () => stopPlaybackMedia(), [stopPlaybackMedia]);

  const navigateToSlide = useCallback(
    (stageNumber: number, slideIndex = 0) => {
      if (isTrailerMode && stageNumber > 4) {
        showToast("Trailer Preview covers Stages 1–4. Unlock full access to continue.");
        return;
      }
      stopPlaybackMedia();
      setIsPlaying(false);
      setActiveCueIndex(0);
      setCueManuallyFocused(false);
      setActiveHotspotIndex(null);
      setCaptionOverride(null);
      setBindingCueId(null);
      setSelectedTarget({ kind: "slide" });

      const targetStage = course.stages.find((s) => s.stageNumber === stageNumber) ?? course.stages[0];
      if (!targetStage) return;
      const clampedIdx = Math.max(0, Math.min(slideIndex, targetStage.slides.length - 1));
      setCurrentStageNumber(targetStage.stageNumber);
      setCurrentSlideIndex(clampedIdx);
      const targetSlide = targetStage.slides[clampedIdx];
      if (targetSlide) {
        setVisitedSlideIds((prev) => ({ ...prev, [targetSlide.id]: true }));
        if(appMode==="learner"&&!isTrailerMode&&targetSlide.lessonId)onStudyPosition?.({lessonId:targetSlide.lessonId,blockId:targetSlide.id});
      }
    },
    [course.stages, isTrailerMode, showToast, stopPlaybackMedia,appMode,onStudyPosition],
  );

  const lastStudyTarget=useRef<typeof studyTarget>(null);
  useEffect(()=>{
    if(!studyTarget||studyTarget===lastStudyTarget.current)return;
    const stage=course.stages.find(s=>s.slides.some(sl=>sl.lessonId===studyTarget.lessonId&&sl.id===studyTarget.blockId));
    if(!stage)return;
    const index=stage.slides.findIndex(sl=>sl.lessonId===studyTarget.lessonId&&sl.id===studyTarget.blockId);
    lastStudyTarget.current=studyTarget;
    navigateToSlide(stage.stageNumber,index);
  },[studyTarget,course.stages,navigateToSlide]);

  const goPrev = useCallback(() => {
    if (flatIndex <= 0) return;
    const prev = flatSlides[flatIndex - 1];
    if (prev) navigateToSlide(prev.stageNumber, prev.slideIndex);
  }, [flatIndex, flatSlides, navigateToSlide]);

  const goNext = useCallback(() => {
    if (flatIndex >= flatSlides.length - 1) return;
    const next = flatSlides[flatIndex + 1];
    if (next) navigateToSlide(next.stageNumber, next.slideIndex);
  }, [flatIndex, flatSlides, navigateToSlide]);

  // Lessons: slides carry lessonId; slides without one fall back to their stage.
  const lessonKeyOf = useCallback(
    (ref: FlatSlideRef) => {
      const st = course.stages.find((x) => x.stageNumber === ref.stageNumber);
      const sl = st?.slides[ref.slideIndex];
      return sl?.lessonId ?? "stage-" + ref.stageNumber;
    },
    [course.stages],
  );
  const lessonStarts = useMemo(() => {
    const starts: number[] = [];
    let last: string | null = null;
    flatSlides.forEach((ref, i) => {
      const k = lessonKeyOf(ref);
      if (k !== last) starts.push(i);
      last = k;
    });
    return starts;
  }, [flatSlides, lessonKeyOf]);
  const currentLessonIdx = useMemo(() => {
    let idx = 0;
    lessonStarts.forEach((s, i) => {
      if (s <= flatIndex) idx = i;
    });
    return idx;
  }, [lessonStarts, flatIndex]);
  const goToFlat = useCallback(
    (i: number) => {
      const ref = flatSlides[i];
      if (ref) navigateToSlide(ref.stageNumber, ref.slideIndex);
    },
    [flatSlides, navigateToSlide],
  );
  const hasPrevLesson = currentLessonIdx > 0;
  const hasNextLesson = currentLessonIdx < lessonStarts.length - 1;
  const goPrevLesson = useCallback(() => {
    if (currentLessonIdx > 0) goToFlat(lessonStarts[currentLessonIdx - 1]);
  }, [currentLessonIdx, lessonStarts, goToFlat]);
  const goNextLesson = useCallback(() => {
    if (currentLessonIdx < lessonStarts.length - 1) goToFlat(lessonStarts[currentLessonIdx + 1]);
  }, [currentLessonIdx, lessonStarts, goToFlat]);

  const replaySlide = useCallback(() => {
    stopPlaybackMedia();
    setActiveCueIndex(0);
    setCueManuallyFocused(false);
    setCaptionOverride(null);
    setIsPlaying(true);
  }, [stopPlaybackMedia]);

  const recordEdit=(next:CourseData)=>{
    if(!canEdit||savingRef.current)return;
    const prior=courseRef.current;
    setUndoStack(prev=>[...prev.slice(-19),prior]);setRedoStack([]);
    courseRef.current=next;setCourse(next);setHasUnsavedChanges(true);setSaveStatus("Unsaved draft");
  };
  const selectAfterEdit=(next:CourseData,id:string)=>{
    stopPlaybackMedia();setIsPlaying(false);setActiveCueIndex(0);setCaptionOverride(null);
    const target=next.stages.find(st=>st.slides.some(sl=>sl.id===id))??next.stages[0];
    if(target){setCurrentStageNumber(target.stageNumber);setCurrentSlideIndex(Math.max(0,target.slides.findIndex(sl=>sl.id===id)));}
    setSelectedTarget({kind:"slide"});setBindingCueId(null);
  };
  const updateCurrentSlide=(updater:(prev:CourseSlideV2)=>CourseSlideV2)=>{
    if(!canEdit||savingRef.current||!currentSlide)return;
    const latest=courseRef.current,targetId=currentSlide.id;
    if(!latest.stages.some(st=>st.stageNumber===currentStageNumber&&st.slides.some(sl=>sl.id===targetId)))return;
    recordEdit({...latest,stages:latest.stages.map(st=>st.stageNumber===currentStageNumber?{...st,slides:st.slides.map(sl=>sl.id===targetId?updater(sl):sl)}:st)});
  };
  const blockAction=(action:StudioBlockAction)=>{
    if(!canEdit||savingRef.current)return;
    const result=editStudioBlocks(courseRef.current,currentStageNumber,action);
    if(result){recordEdit(result.course);selectAfterEdit(result.course,result.selectedId);}
  };
  const undoEdit=()=>{
    if(saving||!canEdit||!undoStack.length)return;
    const target=undoStack[undoStack.length-1];setUndoStack(prev=>prev.slice(0,-1));setRedoStack(prev=>[...prev.slice(-19),course]);
    courseRef.current=target;setCourse(target);setHasUnsavedChanges(true);setSaveStatus("Unsaved draft");selectAfterEdit(target,currentSlide?.id??"");
  };
  const redoEdit=()=>{
    if(saving||!canEdit||!redoStack.length)return;
    const target=redoStack[redoStack.length-1];setRedoStack(prev=>prev.slice(0,-1));setUndoStack(prev=>[...prev.slice(-19),course]);
    courseRef.current=target;setCourse(target);setHasUnsavedChanges(true);setSaveStatus("Unsaved draft");selectAfterEdit(target,currentSlide?.id??"");
  };
  const blockControls=currentStage&&currentSlide&&canEdit?<StudioBlockControls stage={currentStage} currentId={currentSlide.id} disabled={saving}
    onSelect={id=>navigateToSlide(currentStage.stageNumber,currentStage.slides.findIndex(sl=>sl.id===id))}
    onAction={blockAction} onUndo={undoEdit} onRedo={redoEdit} canUndo={!!undoStack.length} canRedo={!!redoStack.length}/>:null;

  const handleSaveCourse = async (automatic=false) => {
    if (!onSaveCourse || savingRef.current || !canEdit) return;
    savingRef.current=true;setSaving(true);setSaveStatus("Saving private draft…");
    try {
      const revision=await onSaveCourse(courseRef.current);
      if(typeof revision==="number"){
        const saved={...courseRef.current,draftRevision:revision};courseRef.current=saved;setCourse(saved);
        setUndoStack(prev=>prev.map(item=>({...item,draftRevision:revision})));
        setRedoStack(prev=>prev.map(item=>({...item,draftRevision:revision})));
      }else{setUndoStack([]);setRedoStack([]);}
      setHasUnsavedChanges(false);setSaveStatus("Private draft saved");
      if(!automatic)showToast("Saved changes to course.");
    } catch {
      setAutoSave(false);setSaveStatus("Save failed · draft not lost. Refresh only after copying your edits.");
      showToast("Could not save changes. The draft may have changed elsewhere. Your edits remain here.");
    } finally {
      savingRef.current=false;setSaving(false);
    }
  };
  useEffect(()=>{
    if(!autoSave||!canEdit||!onSaveCourse||!hasUnsavedChanges||saving||!course.draftRevision||appMode!=="studio")return;
    const timer=window.setTimeout(()=>void handleSaveCourse(true),2000);
    return()=>window.clearTimeout(timer);
  },[autoSave,canEdit,hasUnsavedChanges,course,appMode,saving,onSaveCourse]);
  useEffect(()=>{
    if(!hasUnsavedChanges)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};
    window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);
  },[hasUnsavedChanges]);
  const draftSaveControls=canEdit&&onSaveCourse&&course.draftRevision?<div className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]">
    <label className="flex gap-1.5 items-center"><input type="checkbox" checked={autoSave} onChange={e=>setAutoSave(e.target.checked)}/>Auto-save draft</label>
    <span role="status">{saveStatus}</span>
  </div>:null;

  const silentCueIndex=voiceEngine==="silent"?activeCueIndex:0;
  // Saved canonical audio playback engine — NEVER triggers AI speech requests on open, Play, or slide change,
  // and NEVER substitutes a browser voice for missing server narration.
  useEffect(() => {
    if (!isPlaying || !currentSlide) {
      // Paused by the learner: keep the audio position so Play resumes where it stopped.
      if (!isPlaying && userPausedRef.current) return;
      stopPlaybackMedia();
      setNarrationProgress(0);
      return;
    }
    const resuming = userPausedRef.current && pausedSlideIdRef.current === currentSlide.id;
    userPausedRef.current = false;

    const cues = currentSlide.captions;
    const savedAudioUrl = currentSlide.narrationPlayable !== false ? currentSlide.audioUrl : null;
    let cancelled = false;

    if (voiceEngine === "silent") {
      if (resuming) setActiveCueIndex(pausedCueRef.current);
      if (!cues || cues.length === 0) {
        setIsPlaying(false);
        return;
      }
      const cue = cues[activeCueIndex];
      if (!cue) {
        setIsPlaying(false);
        return;
      }
      setActiveHotspotIndex(typeof cue.hotspotIndex === "number" ? cue.hotspotIndex : null);
      timerRef.current = window.setTimeout(() => {
        if (cancelled) return;
        if (activeCueIndex < cues.length - 1) setActiveCueIndex((i) => i + 1);
        else setIsPlaying(false);
      }, Math.max(2500, cue.estSeconds * 1000));
      return () => {
        cancelled = true;
        stopPlaybackMedia();
      };
    }

    const scriptText = currentSlide.audioScript?.trim() || "";
    const isFrameOrCheckSlide = !currentSlide.lessonId && Boolean(scriptText);
    if (!savedAudioUrl && !isFrameOrCheckSlide) {
      setIsPlaying(false);
      return;
    }

    const audio = audioElRef.current ?? new Audio();
    audioElRef.current = audio;
    audio.preload = "metadata";
    setAudioLoading(true);

    const onCanPlay = () => {
      if (!cancelled) {
        setAudioLoading(false);
        setAudioError(false);
      }
    };
    const onTimeUpdate = () => {
      if (cancelled) return;
      const dur = audio.duration;
      if (!Number.isFinite(dur) || dur <= 0) return;
      const ratio = Math.min(0.9999, Math.max(0, audio.currentTime / dur));
      setNarrationProgress(Math.min(1, Math.max(0, audio.currentTime / dur)));
      if (!cues || cues.length === 0) return;
      const nextIdx = Math.min(cues.length - 1, Math.floor(ratio * cues.length));
      setActiveCueIndex(nextIdx);
      const nextCue = cues[nextIdx];
      setActiveHotspotIndex(typeof nextCue?.hotspotIndex === "number" ? nextCue.hotspotIndex : null);
    };
    const onEnded = () => {
      if (cancelled) return;
      setAudioLoading(false);
      setIsPlaying(false);
    };
    const cacheKey = `${currentSlide.id}:${language}`;
    let retriedExpiredCache = false;

    const onError = () => {
      if (cancelled) return;
      if (!savedAudioUrl && !retriedExpiredCache && ttsCacheRef.current.has(cacheKey)) {
        retriedExpiredCache = true;
        ttsCacheRef.current.delete(cacheKey);
        void resolvePlayableUrl(true)
          .then((freshUrl) => {
            if (cancelled || !freshUrl) throw new Error("Audio is unavailable");
            audio.src = freshUrl;
            return audio.play();
          })
          .catch(() => {
            if (!cancelled) {
              setAudioLoading(false);
              setIsPlaying(false);
              setAudioError(true);
            }
          });
        return;
      }
      setAudioLoading(false);
      setIsPlaying(false);
      setAudioError(true);
    };

    audio.addEventListener("canplay", onCanPlay);
    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);

    const resolvePlayableUrl = async (forceRefresh = false): Promise<string | null> => {
      if (savedAudioUrl) {
        return api.learnStudioAudioPlaybackUrl(savedAudioUrl, {
          courseId: course.id,
          lessonId: currentSlide.lessonId,
        });
      }
      if (!forceRefresh) {
        const cachedUrl = ttsCacheRef.current.get(cacheKey);
        if (cachedUrl) return cachedUrl;
      }
      const synth = await api.learnStudioSynthesizeTts({
        text: scriptText.slice(0, 3800),
        lang: language,
      });
      if (synth.audioUrl) {
        ttsCacheRef.current.set(cacheKey, synth.audioUrl);
        return synth.audioUrl;
      }
      return null;
    };

    void resolvePlayableUrl().then(url=>{
      if(cancelled)return;
      if(!url)throw new Error("Audio is unavailable");
      if (resuming && audio.getAttribute("src") === url && audio.paused && audio.currentTime > 0) {
        return audio.play();
      }
      audio.src=url;
      return audio.play();
    }).catch((err: unknown)=>{
      if(cancelled)return;
      setAudioLoading(false);
      const status = (err as { status?: number } | null)?.status;
      if (status === 401 && !savedAudioUrl) {
        setVoiceEngine("silent");
        showToast("Sign in to hear voiced narration — showing synced captions.");
        return;
      }
      setIsPlaying(false);
      setAudioError(true);
    });

    return () => {
      cancelled = true;
      audio.removeEventListener("canplay", onCanPlay);
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
      // Effect re-run because the learner pressed Pause: pause in place instead of unloading.
      if (userPausedRef.current && audioElRef.current) {
        audioElRef.current.pause();
        setAudioLoading(false);
        return;
      }
      stopPlaybackMedia();
    };
  }, [isPlaying, currentSlide, voiceEngine, stopPlaybackMedia, showToast, silentCueIndex, course.id, api, language]);

  const handleSelectQuizAnswer = (stageNumber: number, questionId: string, optionId: string) => {
    setAssessments((prev) => {
      const stage = course.stages.find((s) => s.stageNumber === stageNumber);
      const total = stage?.slides[0]?.quiz?.length ?? 0;
      const existing = prev[stageNumber] ?? {
        stageNumber,
        weight: stage?.assessmentWeight ?? 0,
        correct: 0,
        total,
        answers: {},
        submitted: false,
      };
      return {
        ...prev,
        [stageNumber]: {
          ...existing,
          answers: { ...existing.answers, [questionId]: optionId },
        },
      };
    });
  };

  const handleSubmitQuiz = (stageNumber: number) => {
    const stage = course.stages.find((s) => s.stageNumber === stageNumber);
    const questions = stage?.slides[0]?.quiz ?? [];
    if (questions.length === 0) return;

    setAssessments((prev) => {
      const existing = prev[stageNumber];
      const answers = existing?.answers ?? {};
      const correct = questions.filter((q) => answers[q.id] === q.correctOptionId).length;
      return {
        ...prev,
        [stageNumber]: {
          stageNumber,
          weight: stage?.assessmentWeight ?? 0,
          correct,
          total: questions.length,
          answers,
          submitted: true,
        },
      };
    });
  };

  const handleResetQuiz = (stageNumber: number) => {
    setAssessments((prev) => {
      const next = { ...prev };
      delete next[stageNumber];
      return next;
    });
  };

  const simulateState = (preset: "poll" | "remediation" | "fail_floor" | "distinction") => {
    setMoreMenuOpen(false);
    if (preset === "poll") {
      navigateToSlide(3, 0);
      showToast("Simulated: Stage 3 Poll");
    } else if (preset === "remediation") {
      const stage6 = course.stages.find((s) => s.stageNumber === 6);
      const qs = stage6?.slides[0]?.quiz ?? [];
      const wrongAnswers: Record<string, string> = {};
      qs.forEach((q) => {
        const wrong = q.options.find((o) => o.id !== q.correctOptionId);
        if (wrong) wrongAnswers[q.id] = wrong.id;
      });
      setAssessments((prev) => ({
        ...prev,
        6: { stageNumber: 6, weight: 15, correct: 0, total: qs.length, answers: wrongAnswers, submitted: true },
      }));
      navigateToSlide(6, 0);
      showToast("Simulated: Quiz Remediation");
    } else if (preset === "fail_floor") {
      const next: Record<number, AssessmentRecord> = {};
      [4, 6, 8].forEach((sn) => {
        const st = course.stages.find((s) => s.stageNumber === sn);
        const qs = st?.slides[0]?.quiz ?? [];
        const ans: Record<string, string> = {};
        qs.forEach((q) => {
          ans[q.id] = q.correctOptionId;
        });
        next[sn] = { stageNumber: sn, weight: st?.assessmentWeight ?? 0, correct: qs.length, total: qs.length, answers: ans, submitted: true };
      });
      const st10 = course.stages.find((s) => s.stageNumber === 10);
      const qs10 = st10?.slides[0]?.quiz ?? [];
      const ans10: Record<string, string> = {};
      qs10.forEach((q, idx) => {
        const opt = idx === 0 ? q.correctOptionId : (q.options.find((o) => o.id !== q.correctOptionId)?.id ?? q.correctOptionId);
        ans10[q.id] = opt;
      });
      next[10] = { stageNumber: 10, weight: 60, correct: Math.min(1, qs10.length), total: qs10.length, answers: ans10, submitted: true };
      setAssessments(next);
      navigateToSlide(10, 0);
      showToast("Simulated: <40% Final Exam Floor");
    } else if (preset === "distinction") {
      const next: Record<number, AssessmentRecord> = {};
      [4, 6, 8, 10].forEach((sn) => {
        const st = course.stages.find((s) => s.stageNumber === sn);
        const qs = st?.slides[0]?.quiz ?? [];
        const ans: Record<string, string> = {};
        qs.forEach((q) => {
          ans[q.id] = q.correctOptionId;
        });
        next[sn] = { stageNumber: sn, weight: st?.assessmentWeight ?? 0, correct: qs.length, total: qs.length, answers: ans, submitted: true };
      });
      setAssessments(next);
      navigateToSlide(10, 0);
      showToast("Simulated: Distinction Certificate");
    }
  };

  const toggleNarration = useCallback(() => {
    if (isPlaying) {
      userPausedRef.current = true;
      pausedSlideIdRef.current = currentSlide?.id ?? null;
      pausedCueRef.current = activeCueIndex;
      setIsPlaying(false);
    } else {
      setIsPlaying(true);
    }
  }, [isPlaying, currentSlide, activeCueIndex]);

  if (!currentSlide || !currentStage) return null;

  const activeCue = currentSlide.captions[activeCueIndex] ?? currentSlide.captions[0] ?? null;
  const activeHighlightIndex = isPlaying || cueManuallyFocused ? (activeCue?.highlightIndex ?? null) : null;
  const isDaylight = conditionMode === "daylight";
  const isLastSlide = flatIndex >= flatSlides.length - 1;
  const silentCueCount = currentSlide?.captions?.length ?? 0;
  const shownNarrationProgress =
    voiceEngine === "silent" && silentCueCount > 0
      ? Math.min(1, (activeCueIndex + (isPlaying ? 1 : 0)) / silentCueCount)
      : narrationProgress;

  const handleElementClickInStudio = (target: SelectedElementTarget) => {
    if (appMode !== "studio") return;
    if (bindingCueId && target.kind === "item" && typeof target.index === "number") {
      updateCurrentSlide((prev) => ({
        ...prev,
        captions: prev.captions.map((c) => (c.id === bindingCueId ? { ...c, highlightIndex: target.index! } : c)),
      }));
      setBindingCueId(null);
      showToast(`Bound caption cue to item #${target.index + 1}`);
      return;
    }
    setSelectedTarget(target);
    if (target.kind === "media" || target.kind === "hotspot") setInspectorTab("media");
    else if (target.kind === "item") setInspectorTab("icons");
    else if (target.kind === "caption") setInspectorTab("sync");
    else setInspectorTab("layout");
    setToolsOpen(true);
  };

  const renderStageFrame = (isMobileSim = false) => (
    <div
      className={`stage-container relative flex flex-col overflow-hidden transition-all duration-300 ${
        isMobileSim
          ? `w-[390px] max-w-full h-full max-h-[720px] rounded-[24px] border ${isDaylight ? "border-black/10" : "border-white/10"}`
          : "w-full h-full max-w-4xl"
      }`}
    >
      {/* Full-Bleed Slide Canvas + Bottom Blur-Fade & Play-Only Captions */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        {showCompleteScreen && isFreeCourse ? (
          <div className="h-full overflow-y-auto pb-[140px]">
            <CourseCompleteFree
              courseTitle={course.title}
              completedLessons={course.stages.length}
              totalLessons={course.stages.length}
              isDaylight={isDaylight}
              showProCard={Boolean(onUpgradePro)}
              priceUgx={proPriceUgx}
              durationDays={proDurationDays}
              autoRenews={proAutoRenews}
              onDismiss={() => {
                if (typeof window !== "undefined") window.location.assign(backHref);
              }}
            />
          </div>
        ) : (
        <LessonRoomActionProvider value={setRoomAction}>
        <div className="flex h-full min-h-0 flex-col">
          {/* Lesson eyebrow + slide dots + title on the page background (Screen A/F) */}
          <div className="shrink-0 px-5 pt-4 pb-3 max-w-[540px] w-full mx-auto">
            <div className="flex items-center justify-between gap-3">
              <p
                className={`text-[12px] font-extrabold uppercase tracking-[0.08em] ${
                  isDaylight ? "text-[#8A6A10]" : "text-[#E0B93D]"
                }`}
              >
                {currentSlide.template?.includes("quiz")
                  ? "Quick check"
                  : `Lesson ${currentStage.stageNumber} of ${course.stages.length}`}
              </p>
              {currentStage.slides.length > 1 && (
                <NarrationSlideDots
                  slides={currentStage.slides}
                  activeIndex={currentSlideIndex}
                  progress={shownNarrationProgress}
                  loading={audioLoading}
                  isDaylight={isDaylight}
                />
              )}
            </div>
            <h2
              data-testid="lesson-title"
              className="mt-1 line-clamp-2 text-[26px] font-extrabold leading-[1.15] tracking-[-0.015em]"
              title={currentStage.title}
            >
              {currentStage.title}
            </h2>
          </div>
          <div className="relative min-h-0 flex-1 overflow-hidden">
        <SlideRenderer
          slide={visualSlide??currentSlide}
          stageNumber={currentStage.stageNumber}
          conditionMode={conditionMode}
          isStudioMode={appMode === "studio"}
          isPlaying={isPlaying}
          bindingCueId={bindingCueId}
          activeHighlightIndex={activeHighlightIndex}
          activeHotspotIndex={activeHotspotIndex}
          onSelectHotspot={setActiveHotspotIndex}
          onSelectElement={handleElementClickInStudio}
          onBindCard={(idx: number) => handleElementClickInStudio({ kind: "item", index: idx })}
          onJumpToCueByHighlight={(idx: number) => {
            const cueIdx = currentSlide.captions.findIndex((c) => c.highlightIndex === idx);
            if (cueIdx >= 0) {
              setActiveCueIndex(cueIdx);
              setCueManuallyFocused(true);
            }
          }}
          pollSelection={formative.poll(currentSlide)}
          onVotePoll={(optionId: string, followUp: string) => {
            formative.selectPoll(currentSlide.id,optionId);
            setCaptionOverride(followUp);
          }}
          decisionSelection={formative.decision(currentSlide)}
          onSelectDecision={(choiceId: string) => {
            formative.selectDecision(currentSlide.id,choiceId);
            const found = currentSlide.decision?.choices.find((c) => c.id === choiceId);
            if (found) setCaptionOverride(found.feedback);
          }}
          checkedItems={formative.checked(currentSlide)}
          onToggleCheck={(id: string) => formative.toggleCheck(currentSlide.id,id)}
          assessmentRecord={assessments[currentStage.stageNumber]}
          onAnswerQuiz={(stageNum: number, qId: string, optId: string) =>
            handleSelectQuizAnswer(stageNum, qId, optId)
          }
          onSubmitQuiz={(stageNum: number) => handleSubmitQuiz(stageNum)}
          onResetQuiz={(stageNum: number) => handleResetQuiz(stageNum)}
          onJumpToStage={(stNum: number) => navigateToSlide(stNum, 0)}
          gradeSummary={gradeSummary}
          attributions={mediaAttributions}
        />
          </div>
        </div>
        </LessonRoomActionProvider>
        )}

        {/* Bottom Blur-Fade Curtain (2-line synced captions when enabled, or inline red audio error) */}
        {audioError ? (
          <AudioErrorLine
            isDaylight={isDaylight}
            onRetry={() => {
              setAudioError(false);
              setIsPlaying(true);
            }}
          />
        ) : (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col justify-end">
            <div
              aria-hidden="true"
              className="absolute inset-0 backdrop-blur-[6px]"
              style={{
                WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, black 52%, black 100%)",
                maskImage: "linear-gradient(to bottom, transparent 0%, black 52%, black 100%)",
              }}
            />
            <div
              aria-hidden="true"
              className={`absolute inset-0 bg-gradient-to-b ${
                isDaylight
                  ? "from-transparent via-[#FBF9F4]/80 to-[#FBF9F4]"
                  : "from-transparent via-[#171717]/82 to-[#171717]"
              }`}
            />
            <div
              className={`relative px-6 flex items-center justify-center transition-all duration-200 ${
                captionsEnabled && !audioLoading && (isPlaying || captionOverride) ? "pt-8 pb-3 min-h-[72px]" : "h-12"
              }`}
            >
              {captionsEnabled && !audioLoading && (isPlaying || captionOverride) && (
                <p
                  data-testid="lesson-caption-text"
                  style={{ textWrap: "balance" }}
                  className="text-[13px] leading-snug font-bold text-center max-w-[38ch] min-h-[2.7em] flex items-center justify-center"
                >
                  {getSyncedCaptionPart(
                    captionOverride || activeCue?.text || currentSlide.subtitle || currentSlide.title,
                    shownNarrationProgress,
                  )}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      data-theme={isDaylight ? "light" : "dark"}
      className={`lr-room h-[100dvh] w-full overflow-hidden flex flex-col select-none safe-top transition-colors ${
        isDaylight ? "bg-[#EFE8D8] text-[#0A0A0A]" : "bg-[#0E0E0E] text-[#F5F5F5]"
      }`}
    >
      <LessonRoomStyles />
      {/* REFINED HEADER: PEEBEE LEARN eyebrow + one-line course title + Share & Kebab */}
      <header className="shrink-0 px-5 pt-2.5 pb-3.5 flex items-center justify-between gap-2 z-30">
        <div className="min-w-0 flex-1">
          <p className={`text-[11px] font-extrabold uppercase tracking-[0.12em] ${isDaylight ? "text-[#8A6A10]" : "text-[#E0B93D]"}`}>
            Peebee Learn
          </p>
          <h1
            className="text-[18px] font-extrabold truncate leading-tight mt-0.5 tracking-tight"
            title={course.title}
          >
            {course.title}
          </h1>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {canEdit && onSaveCourse && hasUnsavedChanges && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveCourse()}
              className="inline-flex items-center gap-1 rounded-full bg-[#1B7A4E] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50 mr-1"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? "Saving…" : "Save"}</span>
            </button>
          )}

          <button
            type="button"
            aria-label="Share course"
            onClick={() => (isOwner && onOpenPublish ? onOpenPublish() : setShareModalOpen(true))}
            className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition ${
              isDaylight ? "hover:bg-black/10 text-[#0A0A0A]" : "hover:bg-white/10 text-[#F5F5F5]"
            }`}
          >
            <Share2 className="w-5 h-5" strokeWidth={2.1} />
          </button>

          {/* Kebab Menu for Extended Options */}
          <div className="relative">
            <button
              type="button"
              aria-label="Extended options"
              onClick={() => setMoreMenuOpen((v) => !v)}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition ${
                isDaylight ? "hover:bg-black/10 text-[#0A0A0A]" : "hover:bg-white/10 text-[#F5F5F5]"
              }`}
            >
              <MoreVertical className="w-5 h-5" strokeWidth={2.2} />
            </button>

            {moreMenuOpen && (
              <>
                <div className="fixed inset-0 z-40 bg-black/[0.18]" onClick={() => setMoreMenuOpen(false)} />
                <div
                  className={`absolute right-0 mt-2 w-[276px] rounded-[22px] border shadow-2xl p-2 z-50 space-y-1 ${
                    isDaylight
                      ? "bg-white border-black/[0.08] text-[#0A0A0A]"
                      : "bg-[#222222] border-white/[0.12] text-[#F5F5F5]"
                  }`}
                >
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = appMode === "studio" ? "learner" : "studio";
                        setAppMode(next);
                        setToolsOpen(next === "studio");
                        setMoreMenuOpen(false);
                      }}
                      className="w-full min-h-[48px] flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[15px] font-bold transition"
                    >
                      <span className="inline-flex items-center gap-3 min-w-0">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]">
                          <Edit3 className="w-[18px] h-[18px]" />
                        </span>
                        <span className="truncate">{appMode === "studio" ? "Exit Studio" : "Edit Slide"}</span>
                      </span>
                    </button>
                  )}

                  {appMode === "studio" && (
                    <button
                      type="button"
                      onClick={() => {
                        setToolsOpen((v) => !v);
                        setMoreMenuOpen(false);
                      }}
                      className="w-full min-h-[48px] flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[15px] font-bold transition"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]">
                        <SlidersHorizontal className="w-[18px] h-[18px]" />
                      </span>
                      <span>Slide Inspector</span>
                    </button>
                  )}

                  {isOwner && onOpenPublish && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onOpenPublish();
                      }}
                      className="w-full min-h-[48px] flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[15px] font-bold transition"
                    >
                      <span className="inline-flex items-center gap-3 min-w-0">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]">
                          <Globe className="w-[18px] h-[18px]" />
                        </span>
                        <span className="truncate">Publish</span>
                      </span>
                      <span className="rounded-full bg-black/[0.06] dark:bg-white/[0.1] px-2.5 py-1 text-xs font-bold capitalize">
                        {visibility}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setVoiceEngine((v) => (v === "server_tts" ? "silent" : "server_tts"));
                    }}
                    className="w-full min-h-[48px] flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[15px] font-bold transition"
                  >
                    <span className="inline-flex items-center gap-3 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]">
                        {voiceEngine === "silent" ? <VolumeX className="w-[18px] h-[18px]" /> : <Volume2 className="w-[18px] h-[18px]" />}
                      </span>
                      <span>Audio</span>
                    </span>
                    <span className="rounded-full bg-[#C9A227]/20 text-[#9A7815] dark:text-[#E0B93D] px-2.5 py-1 text-xs font-extrabold">
                      {voiceEngine === "silent" ? "Muted" : "Saved audio"}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={captionsEnabled}
                    onClick={() => setCaptionsEnabled((v) => !v)}
                    className="w-full min-h-[48px] flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[15px] font-bold transition"
                  >
                    <span className="inline-flex items-center gap-3 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]">
                        <Captions className="w-[18px] h-[18px]" />
                      </span>
                      <span>Captions</span>
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${
                        captionsEnabled
                          ? "bg-[#C9A227]/20 text-[#9A7815] dark:text-[#E0B93D]"
                          : "bg-black/[0.06] dark:bg-white/[0.1] opacity-75"
                      }`}
                    >
                      {captionsEnabled ? "On" : "Off"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setConditionMode((c) => (c === "daylight" ? "standard" : "daylight"));
                      setMoreMenuOpen(false);
                    }}
                    className="w-full min-h-[48px] flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[15px] font-bold transition"
                  >
                    <span className="inline-flex items-center gap-3 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]">
                        <Contrast className="w-[18px] h-[18px]" />
                      </span>
                      <span>Appearance</span>
                    </span>
                    <span className="rounded-full bg-black/[0.06] dark:bg-white/[0.1] px-2.5 py-1 text-xs font-bold">
                      {isDaylight ? "Light" : "Dark"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setConditionMode((c) => (c === "data_saver" ? "standard" : "data_saver"));
                      setMoreMenuOpen(false);
                    }}
                    className="w-full min-h-[48px] flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[15px] font-bold transition"
                  >
                    <span className="inline-flex items-center gap-3 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]">
                        <WifiOff className="w-[18px] h-[18px]" />
                      </span>
                      <span>Data Saver</span>
                    </span>
                    <span className="rounded-full bg-black/[0.06] dark:bg-white/[0.1] px-2.5 py-1 text-xs font-bold">
                      {conditionMode === "data_saver" ? "On" : "Off"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      replaySlide();
                      setMoreMenuOpen(false);
                    }}
                    className="w-full min-h-[48px] flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[15px] font-bold transition"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]">
                      <RotateCcw className="w-[18px] h-[18px]" />
                    </span>
                    <span>Replay lesson</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setShareModalOpen(true);
                    }}
                    className="w-full min-h-[48px] flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[15px] font-bold transition"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]">
                      <Share2 className="w-[18px] h-[18px]" />
                    </span>
                    <span>Share &amp; Offline</span>
                  </button>

                  <div className="hidden lg:block pt-1 mt-1 border-t border-black/10 dark:border-white/10">
                    <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider opacity-50">
                      Preview Frame
                    </div>
                    <div className="flex gap-1 px-2 pb-1">
                      {(
                        [
                          { id: "mobile", icon: Smartphone, label: "390px" },
                          { id: "desktop", icon: Monitor, label: "Full" },
                          { id: "compare", icon: Columns2, label: "Split" },
                        ] as const
                      ).map(({ id, icon: Icon, label }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setViewLayout(id);
                            setMoreMenuOpen(false);
                          }}
                          className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-bold ${
                            viewLayout === id ? "bg-[#C9A227] text-[#0A0A0A]" : "bg-black/5 dark:bg-white/10"
                          }`}
                        >
                          <Icon className="w-3 h-3" />
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {appMode === "studio" && (
                    <div className="pt-1 mt-1 border-t border-black/10 dark:border-white/10">
                      <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider opacity-50 flex items-center gap-1">
                        <Sparkles className="w-3 h-3" /> State Simulator
                      </div>
                      <button type="button" onClick={() => simulateState("poll")} className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10">
                        Stage 3 Poll
                      </button>
                      <button type="button" onClick={() => simulateState("remediation")} className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10">
                        Quiz Remediation
                      </button>
                      <button type="button" onClick={() => simulateState("fail_floor")} className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-rose-500">
                        Fail (&lt;40% Floor)
                      </button>
                      <button type="button" onClick={() => simulateState("distinction")} className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-emerald-600 dark:text-emerald-400">
                        Distinction Certificate
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* ROUNDED-TOP COURSE BODY SPACE WITH CURVED TOP-ONLY INSET SHADOW */}
      <div
        className={`relative flex-1 min-h-0 flex flex-col overflow-hidden rounded-t-[28px] transition-colors before:pointer-events-none before:absolute before:inset-0 before:z-[3] before:rounded-[inherit] before:shadow-[inset_0_14px_14px_-12px_rgba(0,0,0,0.18)] dark:before:shadow-[inset_0_14px_14px_-12px_rgba(0,0,0,0.6)] ${
          isDaylight ? "bg-[#FBF9F4] text-[#0A0A0A]" : "bg-[#171717] text-[#F5F5F5]"
        }`}
      >
        {/* Soft Ambient Golden Blob positioned away from the solid top edge */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-16 -right-16 w-72 h-72 rounded-full blur-3xl ${
            isDaylight ? "bg-[#C9A227]/20" : "bg-[#C9A227]/14"
          }`}
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-28 -left-20 w-56 h-56 rounded-full blur-3xl ${
            isDaylight ? "bg-[#E0B93D]/15" : "bg-[#C9A227]/10"
          }`}
        />

      {/* MAIN STAGE BODY */}
      <div className="flex-1 min-h-0 flex relative z-10 overflow-hidden pt-0">
        <main className="flex-1 min-w-0 h-full flex items-center justify-center gap-4 overflow-hidden">
          {viewLayout === "compare" ? (
            <>
              <div className="flex-1 min-w-0 h-full flex items-center justify-center">{renderStageFrame(false)}</div>
              <div className="hidden xl:flex shrink-0 h-full items-center justify-center">{renderStageFrame(true)}</div>
            </>
          ) : (
            renderStageFrame(viewLayout === "mobile")
          )}
        </main>

        {appMode === "studio" && toolsOpen && (
          <aside className="hidden lg:flex flex-col w-80 xl:w-96 shrink-0 h-full">
            {draftSaveControls}{blockControls}
            <div className="min-h-0 flex-1 overflow-hidden"><StudioInspector
              courseId={course.id}
              draftRevision={course.draftRevision}
              api={api}
              slide={currentSlide}
              activeTab={inspectorTab}
              onChangeTab={setInspectorTab}
              selectedTarget={selectedTarget}
              onSelectTarget={setSelectedTarget}
              bindingCueId={bindingCueId}
              onSetBindingCueId={setBindingCueId}
              onUpdateSlide={updateCurrentSlide}
              onPreviewCueAudio={(cueId) => {
                const idx = currentSlide.captions.findIndex((c) => c.id === cueId);
                if (idx >= 0) {
                  setActiveCueIndex(idx);
                  setCueManuallyFocused(true);
                  setIsPlaying(true);
                }
              }}
            /></div>
          </aside>
        )}

        {/* Mobile Studio Inspector Bottom Sheet */}
        {appMode === "studio" && toolsOpen && (
          <div
            onClick={() => setToolsOpen(false)}
            className="lg:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-end"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full h-[72dvh] rounded-t-3xl overflow-hidden shadow-2xl flex flex-col"
            >
              {draftSaveControls}{blockControls}<div className="flex-1 min-h-0 overflow-hidden"><StudioInspector
              courseId={course.id}
              draftRevision={course.draftRevision}
                api={api}
                slide={currentSlide}
                activeTab={inspectorTab}
                onChangeTab={setInspectorTab}
                selectedTarget={selectedTarget}
                onSelectTarget={setSelectedTarget}
                bindingCueId={bindingCueId}
                onSetBindingCueId={setBindingCueId}
                onUpdateSlide={updateCurrentSlide}
                onPreviewCueAudio={(cueId) => {
                  const idx = currentSlide.captions.findIndex((c) => c.id === cueId);
                  if (idx >= 0) {
                    setActiveCueIndex(idx);
                    setCueManuallyFocused(true);
                    setIsPlaying(true);
                  }
                }}
                onCloseMobile={() => setToolsOpen(false)}
              /></div>
            </div>
          </div>
        )}
      </div>

      {/* Per-lesson narration status strip when Switch is OFF and audio is still preparing or failed */}
      {currentSlide && (currentSlide.narrationStatus === "pending" || currentSlide.narrationStatus === "rendering" || currentSlide.narrationStatus === "failed") && (
        <div className="shrink-0 px-3 pb-1 flex justify-center z-30">
          <div
            role="status"
            aria-live="polite"
            className="w-full max-w-[540px] rounded-2xl border border-[#C9A227]/35 bg-[#FAF8F2] dark:bg-[#171612] px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
          >
            <span className="font-semibold text-[#141310] dark:text-[#F7F5EE] truncate">
              {currentSlide.narrationStatus === "failed"
                ? `Narration needs attention${currentSlide.narrationError ? `: ${currentSlide.narrationError}` : ""}`
                : "Preparing narration for this lesson…"}
            </span>
            {currentSlide.narrationStatus === "failed" && isOwner && currentSlide.lessonId && onRetryLessonNarration && (
              <button
                type="button"
                disabled={retryingLessonId === currentSlide.lessonId}
                onClick={() => {
                  if (!currentSlide.lessonId) return;
                  setRetryingLessonId(currentSlide.lessonId);
                  Promise.resolve(onRetryLessonNarration(currentSlide.lessonId)).finally(() =>
                    setRetryingLessonId(null),
                  );
                }}
                className="shrink-0 rounded-xl bg-[#C9A227] px-3 py-1 font-extrabold text-[#141310] disabled:opacity-50"
              >
                {retryingLessonId === currentSlide.lessonId ? "Retrying…" : "Retry audio"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* REFINED LESSON ROOM BOTTOM NAV: black Exit + Lessons + gold section */}
      {(() => {
        const hasSavedAudio = Boolean(currentSlide?.narrationPlayable !== false && currentSlide?.audioUrl);
        const canSynthesizeFrameAudio = Boolean(!currentSlide?.lessonId && currentSlide?.audioScript?.trim());
        const ProIcon = resolveProCtaIcon(proCtaIcon);
        const centerActionProp =
          showCompleteScreen && isFreeCourse
            ? {
                label: proCtaLabel,
                icon: ProIcon,
                onPress: () => onUpgradePro?.(),
                wide: true,
              }
            : roomAction
              ? {
                  label: roomAction.label,
                  icon: CheckCircle2,
                  onPress: roomAction.onPress,
                  disabled: roomAction.disabled,
                }
              : null;
        const nextOverrideProp =
          !showCompleteScreen && isLastSlide && !isFreeCourse
            ? examHref
              ? { kind: "exam" as const, href: examHref }
              : { kind: "finish" as const, href: backHref }
            : !showCompleteScreen && isLastSlide && isFreeCourse
              ? {
                  kind: "finish" as const,
                  onPress: () => setShowCompleteScreen(true),
                }
              : null;
        return (
          <LessonRoomNav
            exitHref={backHref}
            onOpenLessons={() => setLessonsOpen((v) => !v)}
            lessonsOpen={lessonsOpen}
            onPrevLesson={() => {
              if (showCompleteScreen) {
                setShowCompleteScreen(false);
                return;
              }
              goPrev();
            }}
            prevDisabled={!showCompleteScreen && flatIndex <= 0}
            onNextLesson={() => {
              if (isLastSlide && isFreeCourse) {
                setShowCompleteScreen(true);
                return;
              }
              goNext();
            }}
            nextDisabled={!isLastSlide ? false : !isFreeCourse && !examHref}
            playing={isPlaying}
            onTogglePlay={toggleNarration}
            playDisabled={!hasSavedAudio && !canSynthesizeFrameAudio}
            progress={shownNarrationProgress}
            centerAction={centerActionProp}
            nextOverride={nextOverrideProp}
          />
        );
      })()}
      </div>

      {/* Refined Left Lessons Drawer (Screen C) */}
      <LessonDrawer
        open={lessonsOpen}
        onClose={() => setLessonsOpen(false)}
        isDaylight={isDaylight}
        courseTitle={course.title}
        courseSubtitle={courseDescription}
        category={courseCategory}
        depth={courseDepth}
        estimatedMinutes={estimatedMinutes}
        doneCount={course.stages.filter((s) => s.slides.some((sl) => Boolean(visitedSlideIds[sl.id]))).length}
        totalCount={course.stages.length}
        modules={course.stages.map((st) => ({
          stageNumber: st.stageNumber,
          title: st.title,
          subtitle: `${st.slides.length} ${st.slides.length === 1 ? "slide" : "slides"}`,
          isLocked: isTrailerMode && st.stageNumber > 4,
          slides: st.slides.map((sl) => ({ id: sl.id, title: sl.title || st.title })),
        }))}
        currentStageNumber={currentStageNumber}
        currentSlideIndex={currentSlideIndex}
        onSelectSlide={(stNum, slIdx) => {
          setShowCompleteScreen(false);
          navigateToSlide(stNum, slIdx);
        }}
        onOpenReview={reviewContent || isFreeCourse ? () => setReviewOpen(true) : undefined}
        onOpenChapters={onOpenChapters}
      />

      {/* Review & Feedback Bottom Sheet (Screen E) */}
      <ReviewFeedbackSheet
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        isDaylight={isDaylight}
        showProCard={Boolean(isFreeCourse && onUpgradePro)}
        proCtaLabel={proCtaLabel}
        proCtaIcon={proCtaIcon}
        onProAction={
          onUpgradePro
            ? () => {
                setReviewOpen(false);
                setLessonsOpen(false);
                onUpgradePro();
              }
            : undefined
        }
      >
        {reviewContent}
      </ReviewFeedbackSheet>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 rounded-full bg-[#111111] text-white border border-[#C9A227]/50 px-4 py-2 text-xs font-semibold shadow-2xl">
          {toastMessage}
        </div>
      )}

      {/* Share & Offline Modal */}
      {shareModalOpen && (
        <ShareOfflineModal
          course={course}
          visibility={visibility}
          isOwner={isOwner}
          isTrailerMode={isTrailerMode}
          onToggleTrailerPreview={(enable) => {
            setIsTrailerMode(enable);
            if (enable && currentStageNumber > 4) navigateToSlide(1, 0);
          }}
          onOpenPublish={onOpenPublish}
          onSaveOffline={onSaveOffline}
          onClose={() => setShareModalOpen(false)}
        />
      )}
    </div>
  );
};
