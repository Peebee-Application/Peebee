"use client";

import { Archive, Check, ChevronDown, ChevronLeft, ChevronRight, Image as ImageIcon, Loader2, Lock, Mic, Minimize2, SlidersHorizontal, Sparkles, Square, X } from "lucide-react";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  suggestsArchivalMode,
  type CourseDepth,
  type ImageMode,
  type ImageProviderInfo,
  type LearnStudioCourseSummary,
  type LearnStudioJobStatus,
} from "./ai/providers.js";
import {ApiError,friendlyErrorMessage} from "./api-client.js";
import {LearnPlayPass} from "./LearnPlayPass.js";
import {LearnVoicePicker} from "./LearnVoicePicker.js";
import type {GenerateCourseInput,learnStudioMethods} from "./learn-studio-client.js";

const LEARNER_PROFILES = [
  {
    id: "self",
    label: "Self-learner",
    value: "Curious adult reading for themselves",
    hint: "Engaging, clear, conversational depth",
  },
  {
    id: "school",
    label: "School class",
    value: "Secondary school class",
    hint: "Story-driven, clear scaffolding, vivid examples",
  },
  {
    id: "university",
    label: "University",
    value: "University seminar",
    hint: "Analytical, evidence-based, critical debate",
  },
  {
    id: "community",
    label: "Community",
    value: "Church, fellowship, or community group",
    hint: "Warm discussion hooks & shared reflection",
  },
  {
    id: "business",
    label: "Work team",
    value: "Business or professional team",
    hint: "Practical context, cultural literacy & decisions",
  },
] as const;

const LANGUAGE_OPTIONS = ["English"] as const;

type LearnStudioApi = ReturnType<typeof learnStudioMethods>;

type SpeechRecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const emptySubscribe = () => () => {};

const ACTIVE_GEN_STORAGE_KEY = "peebee_learn_active_gen_course_v1";
const PENDING_GEN_REQUEST_KEY="peebee_learn_pending_generation_request_v1";
type PendingGeneration={key:string;fingerprint:string};
function readPendingGeneration():PendingGeneration|null{
 try{const p=JSON.parse(window.sessionStorage.getItem(PENDING_GEN_REQUEST_KEY)||"null");return typeof p?.key==="string"&&typeof p?.fingerprint==="string"?p:null;}catch{return null;}
}
async function fingerprintGeneration(input:GenerateCourseInput):Promise<string>{
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(input)));
 return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
}

function narrationStageHeading(job: LearnStudioJobStatus | null): string {
  const n = job?.narration;
  if (n?.phase === "setup_pending") return "Narration setup pending";
  if (n?.phase === "needs_attention") return "Narration needs attention";
  if (n?.phase === "ready_to_play") return "Ready to play";
  if (n?.phase === "preparing_narration") {
    return n.totalLessons > 0
      ? `Preparing narration (${n.readyLessons} of ${n.totalLessons} lessons)`
      : "Preparing narration…";
  }
  return "Creating course…";
}

function stageSummary(job: LearnStudioJobStatus | null, elapsedSec: number): string {
  const n = job?.narration;
  if (n?.phase === "setup_pending") {
    return (
      n.setupMessage ||
      "Narration setup is pending. Complete lesson audio cannot be verified until setup finishes."
    );
  }
  if (n?.phase === "needs_attention") {
    return `${n.failedLessons} of ${n.totalLessons} narrated lessons failed. Completed recordings are preserved — retry only the missing audio.`;
  }
  if (n?.phase === "preparing_narration") {
    return n.totalLessons > 0
      ? `Rendering saved server narration (${n.readyLessons} of ${n.totalLessons} lessons complete). Safe to refresh or reconnect.`
      : "Rendering saved server narration…";
  }
  if (n?.phase === "ready_to_play") {
    return "All lesson recordings are verified and ready to play.";
  }
  switch (job?.stage) {
    case "transcribe":
    case "research":
    case "outline":
      return "Planning modules…";
    case "slides":
      return "Writing lessons and full narration scripts…";
    case "audio":
      return "Preparing narration…";
    case "quizzes":
    case "exam":
      return "Saving lessons, quizzes, and exam…";
    default:
      return job?"Waiting for the server to report the next stage.":`Waiting for server acknowledgement (${elapsedSec}s)…`;
  }
}

/** Which of the three visible steps (Plan, Lessons, Quizzes) a job is on, from its real stage. */
function generationStepIndex(job: LearnStudioJobStatus | null): number {
  const phase = job?.narration?.phase;
  if (phase === "preparing_narration" || phase === "ready_to_play" || phase === "needs_attention" || phase === "setup_pending") return 1;
  switch (job?.stage) {
    case "slides":
    case "audio":
      return 1;
    case "quizzes":
    case "exam":
    case "ready":
      return 2;
    default:
      return 0;
  }
}

const GENERATION_STEPS = ["Plan", "Lessons", "Quizzes"] as const;

export type LearnGenerationSheetControls = {
  /** The course is saved server-side, so it can keep building in the background. */
  canBackground: boolean;
  continueInBackground: () => void;
  canStop: boolean;
  stopBusy: boolean;
  stop: () => void;
};

const LEARN_SHEET_CSS = `
@keyframes pbSheetUp { from { transform: translateY(100%); opacity: 0.6; } to { transform: translateY(0); opacity: 1; } }
@keyframes pbGenPulse { 0%, 100% { transform: scale(1); opacity: .55; } 50% { transform: scale(1.18); opacity: 0; } }
@keyframes pbGenTwinkle { 0%, 100% { transform: scale(1) rotate(0deg); } 50% { transform: scale(1.12) rotate(8deg); } }
@keyframes pbGenSlide { 0% { transform: translateX(-100%); } 100% { transform: translateX(320%); } }
.pb-learn-sheet-overlay { padding: 12px 12px calc(20px + env(safe-area-inset-bottom)); }
.pb-learn-sheet { animation: pbSheetUp 220ms cubic-bezier(0.22, 1, 0.36, 1) both; max-height: calc(100dvh - 44px - env(safe-area-inset-bottom)); }
.pb-gen-visual { position: relative; display: flex; align-items: center; justify-content: center; width: 64px; height: 64px; margin: 2px auto 0; }
.pb-gen-visual::before, .pb-gen-visual::after { content: ""; position: absolute; inset: 0; border-radius: 999px; border: 2px solid rgb(var(--color-gold) / .55); animation: pbGenPulse 2.2s ease-in-out infinite; }
.pb-gen-visual::after { animation-delay: 1.1s; }
.pb-gen-visual-core { display: flex; align-items: center; justify-content: center; width: 48px; height: 48px; border-radius: 999px; background: rgb(var(--color-gold) / .16); color: rgb(var(--color-gold)); }
.pb-gen-visual-core svg { animation: pbGenTwinkle 2.2s ease-in-out infinite; }
.pb-gen-visual.is-still::before, .pb-gen-visual.is-still::after, .pb-gen-visual.is-still .pb-gen-visual-core svg { animation: none; }
.pb-gen-visual.is-still::after { display: none; }
.pb-gen-bar { position: relative; height: 6px; width: 100%; overflow: hidden; border-radius: 999px; background: rgb(var(--surface-muted)); }
.pb-gen-bar > span { display: block; height: 100%; border-radius: 999px; background: rgb(var(--color-gold)); transition: width 500ms ease; }
.pb-gen-bar.is-waiting > span { width: 32% !important; animation: pbGenSlide 1.6s ease-in-out infinite; }
.pb-gen-steps { display: flex; align-items: flex-start; justify-content: center; }
.pb-gen-step { display: flex; flex-direction: column; align-items: center; gap: 5px; width: 64px; font-size: 11px; font-weight: 700; color: rgb(var(--color-ink-500)); }
.pb-gen-step-dot { display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 999px; border: 2px solid var(--border-faint); background: rgb(var(--surface-card)); font-size: 11px; font-weight: 800; }
.pb-gen-step.is-done .pb-gen-step-dot { border-color: rgb(var(--color-gold)); background: rgb(var(--color-gold)); color: rgb(var(--color-ink-gold)); }
.pb-gen-step.is-current .pb-gen-step-dot { border-color: rgb(var(--color-gold)); color: rgb(var(--color-ink)); box-shadow: 0 0 0 4px rgb(var(--color-gold) / .18); }
.pb-gen-step.is-current, .pb-gen-step.is-done { color: rgb(var(--color-ink)); }
.pb-gen-step-link { flex: 0 1 36px; height: 2px; margin-top: 10px; border-radius: 2px; background: var(--border-faint); }
.pb-gen-step-link.is-done { background: rgb(var(--color-gold)); }
.pb-learn-sheet .customer-nav-shell { height: 72px; }
.pb-learn-sheet-black { display: flex; flex: 0 0 auto; align-items: stretch; gap: 7px; padding: 0 10px 0 2px; }
.pb-learn-sheet-black-button { display: flex; align-items: center; justify-content: center; width: 44px; background: transparent; color: rgb(247 243 238); }
.pb-learn-sheet-black-button svg { width: 26px; height: 26px; }
.pb-learn-sheet-black-button:disabled { opacity: .42; }
.pb-learn-sheet-black-button[aria-pressed="true"] { color: rgb(var(--color-gold)); }
.pb-learn-sheet-gold { display: flex; }
.pb-learn-sheet-gold > .customer-nav-item { gap: 4px; }
.pb-learn-sheet-gold > .customer-nav-item > span { font-size: 12px; }
.pb-learn-sheet .customer-nav-anchor-button:disabled { opacity: .42; }
.pb-learn-sheet-actions { display: flex; flex: 1; min-width: 0; gap: 7px; padding: 3px; border-radius: 20px; background: rgb(var(--color-gold)); }
.pb-learn-sheet-actions > button { flex: 1 1 0; min-width: 0; }
.pb-learn-sheet-actions .customer-nav-item.is-active, .pb-learn-sheet-actions .customer-nav-item.is-active svg { transform: none; }
@media (min-width: 640px) { .pb-learn-sheet-overlay { align-items: center; padding-bottom: 24px; } }
@media (prefers-reduced-motion: reduce) {
  .pb-learn-sheet { animation: none; }
  .pb-gen-visual::before, .pb-gen-visual::after, .pb-gen-visual-core svg { animation: none; }
  .pb-gen-visual::after { display: none; }
  .pb-gen-bar > span { transition: none; }
  .pb-gen-bar.is-waiting > span { animation: none; width: 100% !important; opacity: .35; }
}
`;

export function LearnOneFormStudio({
  api,
  initialTopic = "",
  autoStart = false,
  title = "Create a course",
  customerTitleOnly = false,
  compact = false,
  playHref,
  onCourseReady,
  onGeneratingChange,
  onBackground,
  onSheetControls,
  sheetStopConfirm = false,
  onSheetStopConfirmChange,
}: {
  api: LearnStudioApi;
  initialTopic?: string;
  autoStart?: boolean;
  title?: string;
  customerTitleOnly?: boolean;
  compact?: boolean;
  playHref: (courseId: string) => string;
  onCourseReady: (courseId: string) => void;
  onGeneratingChange?: (generating: boolean) => void;
  onBackground?: () => void;
  /** Compact sheet only: hands the modal the background/stop actions for its nav-style action bar. */
  onSheetControls?: (controls: LearnGenerationSheetControls | null) => void;
  /** Compact sheet only: the action bar asked to stop; show the inline confirm. */
  sheetStopConfirm?: boolean;
  onSheetStopConfirmChange?: (confirm: boolean) => void;
}) {
  const [topic, setTopic] = useState(initialTopic);
  const [learnerMode, setLearnerMode] = useState<"quick" | "deep_trial" | "deep_paid">("quick");
  const [pass,setPass]=useState<Awaited<ReturnType<LearnStudioApi["learnStudioDeepPass"]>>|null>(null);
  const [confirmPass,setConfirmPass]=useState(false);
  const [purchaseBusy,setPurchaseBusy]=useState(false);
  const [purchaseError,setPurchaseError]=useState<string|null>(null);
  const purchaseKey=useRef<string|null>(null);
  const webStorefront=typeof window!=="undefined"&&window.location.origin==="https://learn.peebee.online";
  const buyPass=async()=>{
    if(!pass?.webCheckoutAvailable||!webStorefront||!confirmPass||purchaseBusy)return;
    setPurchaseBusy(true);setPurchaseError(null);
    try{
      const requestKey=purchaseKey.current??(purchaseKey.current=crypto.randomUUID());
      await api.learnStudioPurchaseDeepPass({requestKey,expectedPriceUgx:pass.priceUgx,expectedDurationDays:pass.durationDays,confirm:true});
      const current=await api.learnStudioDeepPass();
      setPass(current);setConfirmPass(false);purchaseKey.current=null;
      if(current.generationEnabled)setLearnerMode("deep_paid");
    }catch(err){setPurchaseError(friendlyErrorMessage(err));}
    finally{setPurchaseBusy(false);}
  };
  useEffect(()=>{let current=true;api.learnStudioDeepPass().then(p=>{if(current)setPass(p);}).catch(()=>undefined);return()=>{current=false;};},[api]);
  const [priorKnowledge, setPriorKnowledge] = useState("");
  const [curriculum, setCurriculum] = useState("");
  const [studyTime, setStudyTime] = useState("");
  const [deepTrialPerDay, setDeepTrialPerDay] = useState(0);
  const [audienceId, setAudienceId] = useState<(typeof LEARNER_PROFILES)[number]["id"]>("self");
  const depth: CourseDepth = learnerMode !== "quick" ? "deep" : "short";
  const [learningGoal, setLearningGoal] = useState("");
  const [misconceptions, setMisconceptions] = useState("");
  const [language, setLanguage] = useState<string>("English");
  const [voiceId, setVoiceId] = useState<string>("af_heart");
  const [imageMode, setImageMode] = useState<ImageMode>("ai");
  const [imageProviderId, setImageProviderId] = useState<string>("");
  const [imageProviders, setImageProviders] = useState<ImageProviderInfo[]>([]);
  const [proPromptMsg, setProPromptMsg] = useState<string | null>(null);
  const [availableLanguages, setAvailableLanguages] = useState<string[]>([...LANGUAGE_OPTIONS]);
  const [showBriefFields, setShowBriefFields] = useState(true);
  const [courseId, setCourseId] = useState<string>("");
  const [job, setJob] = useState<LearnStudioJobStatus | null>(null);
  const [courses, setCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [generating, setGenerating] = useState(false);
  const [retryingAudio, setRetryingAudio] = useState(false);
  const [generationControlBusy,setGenerationControlBusy]=useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasSpeech = useSyncExternalStore(
    emptySubscribe,
    () => Boolean(getSpeechCtor()),
    () => false,
  );
  const recognitionRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);
  const autoStartedRef = useRef(false);
  const completedSentRef = useRef(false);
  const startingRef=useRef(false);
  const pendingRef=useRef<PendingGeneration|null>(null);
  const onReadyRef = useRef(onCourseReady);

  useEffect(() => {
    onReadyRef.current = onCourseReady;
  }, [onCourseReady]);

  useEffect(() => {
    onGeneratingChange?.(generating);
  }, [generating, onGeneratingChange]);

  // Recover the accepted request even if the HTTP response was lost before
  // the course ID arrived. Store only an opaque key and a local fingerprint.
  useEffect(() => {
    if (typeof window === "undefined" || autoStart) return;
    let active=true;
    const recover=async()=>{
      try{
        const savedId=window.sessionStorage.getItem(ACTIVE_GEN_STORAGE_KEY);
        const pending=readPendingGeneration();pendingRef.current=pending;
        if(!savedId&&!pending)return;
        const recovered=savedId?{courseId:savedId,...await api.learnStudioCourseStatus(savedId)}:await api.learnStudioRecoverGeneration(pending!.key);
        if(!active)return;
        const id=recovered.courseId;
        setCourseId(id);setJob(recovered.job);
        window.sessionStorage.setItem(ACTIVE_GEN_STORAGE_KEY,id);
        if(recovered.job.narration?.canOpenCourse||recovered.job.status==="completed"){
          window.sessionStorage.removeItem(ACTIVE_GEN_STORAGE_KEY);window.sessionStorage.removeItem(PENDING_GEN_REQUEST_KEY);
          pendingRef.current=null;completedSentRef.current=true;onReadyRef.current(id);
        }else if(recovered.job.interrupted||(recovered.job.status==="failed"&&recovered.job.narration?.phase!=="needs_attention"&&recovered.job.narration?.phase!=="setup_pending")){
          window.sessionStorage.removeItem(PENDING_GEN_REQUEST_KEY);pendingRef.current=null;
          setGenerating(false);setError(recovered.job.interrupted?"This request stopped responding. You can explicitly retry the same course.":recovered.job.errorMessage||"Could not create this course.");
        }else setGenerating(true);
      }catch(err){
        if(!active)return;
        // A missing pending request may still be in admission. Keep its
        // nonce for the identical retry; never clear it on network failure.
        if(err instanceof ApiError&&err.status===404){
          try{window.sessionStorage.removeItem(ACTIVE_GEN_STORAGE_KEY);}catch{}
        }else setError("Could not check the existing course request. Reconnect or retry the same topic.");
      }
    };
    void recover();return()=>{active=false;};
  },[api,autoStart]);

  useEffect(() => {
    if (!generating) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [generating]);

  useEffect(() => {
    let active = true;
    api
      .learnStudioImageProviders()
      .then((res) => {
        if (!active || !Array.isArray(res.providers)) return;
        setImageProviders(res.providers);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api]);

  // Load active course languages configured in Admin -> Learning AIs (English-only unless Admin turns others on)
  useEffect(() => {
    let active = true;
    api
      .learnStudioConfig()
      .then((cfg) => {
        if (!active) return;
        setDeepTrialPerDay(cfg.deepTrialPerDay ?? 0);
        if (Array.isArray(cfg.supportedLanguages) && cfg.supportedLanguages.length > 1) {
          setAvailableLanguages(["Auto", ...cfg.supportedLanguages]);
        } else {
          const single = cfg.supportedLanguages?.[0] || "English";
          setAvailableLanguages([single]);
          setLanguage(single);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api]);

  // Load existing courses quietly in the background (full page mode only)
  useEffect(() => {
    if (compact) return;
    let active = true;
    (async () => {
      try {
        const res = await api.learnStudioMyCourses();
        if (!active) return;
        const seen = new Set<string>();
        const combined: LearnStudioCourseSummary[] = [];
        for (const item of [...res.enrolled, ...res.created]) {
          if (!seen.has(item.id) && (item.status === "ready" || item.status === "published" || item.status === "generating")) {
            seen.add(item.id);
            combined.push(item);
          }
        }
        setCourses(combined);
      } catch {
        /* signed-out or unavailable: leave empty quietly */
      }
    })();
    return () => {
      active = false;
    };
  }, [api, compact]);

  // Stop speech recognition if component unmounts
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        /* ignore */
      }
    };
  }, []);

  const clearSavedGeneration = () => {
    pendingRef.current=null;
    if (typeof window === "undefined") return;
    try {
      window.sessionStorage.removeItem(ACTIVE_GEN_STORAGE_KEY);
      window.sessionStorage.removeItem(PENDING_GEN_REQUEST_KEY);pendingRef.current=null;
    } catch {
      /* ignore */
    }
  };

  const forgetPendingOnly=()=>{
    pendingRef.current=null;try{window.sessionStorage.removeItem(PENDING_GEN_REQUEST_KEY);}catch{}
  };
  const useJobResult=(id:string,latest:LearnStudioJobStatus)=>{
    setCourseId(id);setJob(latest);
    try{window.sessionStorage.setItem(ACTIVE_GEN_STORAGE_KEY,id);}catch{}
    if(latest.narration?.canOpenCourse||latest.status==="completed"){
      clearSavedGeneration();completedSentRef.current=true;setGenerating(false);onReadyRef.current(id);
    }else if(latest.interrupted||(latest.status==="failed"&&latest.narration?.phase!=="needs_attention"&&latest.narration?.phase!=="setup_pending")){
      forgetPendingOnly();setGenerating(false);setError(latest.interrupted?"This request stopped responding. Retry the same course when ready.":latest.errorMessage||"Could not create this course.");
    }else{setError(null);setGenerating(true);}
  };
  const handleGenerationControl=async(action:"cancel"|"retry"|"status")=>{
    if(!courseId||generationControlBusy)return;
    setGenerationControlBusy(true);setError(null);
    try{
      const result=action==="cancel"?await api.learnStudioCancelGeneration(courseId):action==="retry"?
        await api.learnStudioRetryGeneration(courseId,{confirm:true,wait:false}):await api.learnStudioCourseStatus(courseId);
      completedSentRef.current=false;useJobResult(courseId,result.job);
    }catch(err){setError(friendlyErrorMessage(err));}
    finally{setGenerationControlBusy(false);}
  };

  const startCourseGeneration = useCallback(
    async (rawTopic: string) => {
      const cleaned = rawTopic.trim();
      if (cleaned.length < 2 || generating||startingRef.current) {
        if (cleaned.length < 2) setError("Enter what you want to study.");
        return;
      }
      startingRef.current=true;completedSentRef.current = false;
      try{window.sessionStorage.removeItem(ACTIVE_GEN_STORAGE_KEY);}catch{}
      setElapsedSec(0);
      setGenerating(true);
      setError(null);
      setJob(null);
      try {
        const selectedProfile =
          LEARNER_PROFILES.find((p) => p.id === audienceId) ?? LEARNER_PROFILES[0];
        const input:GenerateCourseInput={
          topic: cleaned,
          learnerMode,
          audience: learnerMode !== "quick" ? selectedProfile.value : "Everyday self-learner",
          depth: learnerMode !== "quick" ? depth : "short",
          wait: false,
          ...(learnerMode !== "quick" ? {
            priorKnowledge, curriculum, studyTime,
            ...(learningGoal.trim() ? { learningGoal: learningGoal.trim() } : {}),
            ...(misconceptions.trim() ? { misconceptions: misconceptions.trim() } : {}),
          } : {}),
          ...(language !== "Auto" ? { language } : {}),
          voiceId,
          imageMode,
          ...(imageProviderId ? { imageProvider: imageProviderId } : {}),
        };
        const fingerprint=await fingerprintGeneration(input);
        const previous=pendingRef.current??readPendingGeneration();
        const pending=previous?.fingerprint===fingerprint?previous:{key:crypto.randomUUID(),fingerprint};
        pendingRef.current=pending;
        try{window.sessionStorage.setItem(PENDING_GEN_REQUEST_KEY,JSON.stringify(pending));}catch{}
        const res=await api.learnStudioGenerateCourse({...input,requestKey:pending.key});
        setCourseId(res.courseId);
        setJob(res.job);
        if (typeof window !== "undefined") {
          try {
            window.sessionStorage.setItem(ACTIVE_GEN_STORAGE_KEY, res.courseId);
          } catch {
            /* ignore */
          }
        }
        const canOpenNow = res.job.narration ? res.job.narration.canOpenCourse : res.job.status === "completed";
        const isNarrationHold =
          res.job.narration?.phase === "needs_attention" || res.job.narration?.phase === "setup_pending";
        if (canOpenNow) {
          clearSavedGeneration();
          completedSentRef.current = true;
          onReadyRef.current(res.courseId);
        } else if (res.job.interrupted||(res.job.status === "failed" && !isNarrationHold)) {
          forgetPendingOnly();
          setGenerating(false);
          setError(res.job.interrupted?"This request stopped responding. Retry the same course when ready.":res.job.errorMessage || "Could not create this course. Please try again.");
        }
      } catch (err) {
        const definitive=err instanceof ApiError&&err.status>=400&&err.status<500&&err.code!=="generation_request_pending";
        if(definitive)clearSavedGeneration();
        setGenerating(false);
        setError(definitive?friendlyErrorMessage(err):"The course request may already be accepted. Reconnect or retry the same topic; it will not start a second course.");
      }finally{startingRef.current=false;}
    },
    [api, audienceId, depth, generating, language, voiceId, learningGoal, misconceptions, learnerMode, priorKnowledge, curriculum, studyTime],
  );

  useEffect(() => {
    if (autoStart && initialTopic.trim().length >= 2 && !autoStartedRef.current) {
      autoStartedRef.current = true;
      queueMicrotask(() => void startCourseGeneration(initialTopic));
    }
  }, [autoStart, initialTopic, startCourseGeneration]);

  // Poll durable job status (survives transient network blips; pauses polling only when ready or needs user retry)
  useEffect(() => {
    if (!generating || !courseId) return;
    const isNarrationStopped =
      (job?.narration?.phase === "needs_attention" || job?.narration?.phase === "setup_pending") &&
      job.status === "failed";
    if (isNarrationStopped) return;
    if (job && (job.narration?.canOpenCourse || (job.status === "completed" && !job.narration))) return;

    let active = true;
    const poll = () => {
      api
        .learnStudioCourseStatus(courseId)
        .then((res) => {
          if (!active) return;
          setJob(res.job);
          const canOpenNow = res.job.narration
            ? res.job.narration.canOpenCourse
            : res.job.status === "completed";
          const isHold =
            res.job.narration?.phase === "needs_attention" || res.job.narration?.phase === "setup_pending";
          if (canOpenNow && !completedSentRef.current) {
            clearSavedGeneration();
            completedSentRef.current = true;
            onReadyRef.current(courseId);
          } else if (res.job.interrupted||(res.job.status === "failed" && !isHold)) {
            forgetPendingOnly();
            setGenerating(false);
            setError(res.job.interrupted?"This request stopped responding. Retry the same course when ready.":res.job.errorMessage || "Could not create this course. Please try again.");
          }
        })
        .catch(() => {
          /* keep polling cleanly on transient weak-connection blips */
        });
    };

    const timer = window.setInterval(poll, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [api, generating, courseId, job]);

  const handleRetryMissingAudio = async (lessonId?: string) => {
    if (!courseId || retryingAudio) return;
    setRetryingAudio(true);
    setError(null);
    try {
      const res = await api.learnStudioRetryNarration(courseId, { lessonId, wait: false });
      if (res.job) setJob(res.job);
      else {
        const latest = await api.learnStudioCourseStatus(courseId);
        setJob(latest.job);
      }
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setRetryingAudio(false);
    }
  };

  const sheetCanBackground = Boolean(courseId && job && onBackground);
  const sheetCanStop = Boolean(job?.cancelEligible && courseId);
  useEffect(() => {
    if (!compact || !onSheetControls) return;
    if (!generating) {
      onSheetControls(null);
      return;
    }
    onSheetControls({
      canBackground: sheetCanBackground,
      continueInBackground: () => { clearSavedGeneration(); onBackground?.(); },
      canStop: sheetCanStop,
      stopBusy: generationControlBusy,
      stop: () => void handleGenerationControl("cancel"),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact, generating, sheetCanBackground, sheetCanStop, generationControlBusy, onSheetControls]);
  useEffect(() => {
    if (compact && onSheetControls) return () => onSheetControls(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact]);
  useEffect(() => {
    if (!generating || !sheetCanStop) onSheetStopConfirmChange?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generating, sheetCanStop]);

  const toggleVoice = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = "en-UG";
    rec.interimResults = false;
    rec.continuous = false;
    recognitionRef.current = rec;
    rec.onresult = (event) => {
      const spoken = Array.from(event.results)
        .map((res) => res[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (spoken) {
        setTopic((prev) => (prev ? `${prev} ${spoken}` : spoken));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void startCourseGeneration(topic);
  };

  const cardCls =
    "rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-sm";

  const failedLessons = (job?.narration?.lessons ?? []).filter((l) => l.required && l.status === "failed");
  const isNeedsAttention = job?.narration?.phase === "needs_attention";
  const isSetupPending = job?.narration?.phase === "setup_pending";

  return (
    <div className={compact ? "space-y-3" : "mx-auto max-w-2xl space-y-6 pb-8"}>
      {!compact && (
        <header>
          <h1 className={customerTitleOnly ? "page-title" : "text-2xl font-black text-ink sm:text-3xl"}>
            {title}
          </h1>
        </header>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-ink"
        >
          {error}
          {courseId&&job&&(job.status==="failed"||job.interrupted)&&!generating&&<div className="mt-2 flex flex-wrap gap-2">
            {job.retryEligible&&<button type="button" disabled={generationControlBusy} className="rounded-xl bg-gold px-3 py-2 text-xs font-bold text-ink-gold disabled:opacity-50" onClick={()=>void handleGenerationControl("retry")}>Retry same course</button>}
            <button type="button" disabled={generationControlBusy} className="rounded-xl border border-[var(--border-faint)] px-3 py-2 text-xs font-bold" onClick={()=>void handleGenerationControl("status")}>Check request status</button>
          </div>}
        </div>
      )}

      {generating && compact ? (
        <section className="space-y-4 pb-1 pt-1 text-center" aria-live="polite">
          <div className={"pb-gen-visual" + (isNeedsAttention || isSetupPending ? " is-still" : "")} aria-hidden>
            <span className="pb-gen-visual-core">
              <Sparkles className="h-6 w-6" strokeWidth={2} />
            </span>
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-extrabold text-ink">{narrationStageHeading(job)}</h3>
            <p className="text-sm text-ink-500">{stageSummary(job, elapsedSec)}</p>
          </div>

          {!isNeedsAttention && !isSetupPending && (
            <ol className="pb-gen-steps" aria-label="Course creation steps">
              {GENERATION_STEPS.map((label, i) => {
                const current = generationStepIndex(job);
                const state = i < current ? "is-done" : i === current ? "is-current" : "";
                return (
                  <Fragment key={label}>
                    {i > 0 && <li aria-hidden className={"pb-gen-step-link" + (i <= current ? " is-done" : "")} />}
                    <li className={"pb-gen-step " + state} aria-current={i === current ? "step" : undefined}>
                      <span className="pb-gen-step-dot" aria-hidden>
                        {i < current ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
                      </span>
                      <span>{label}</span>
                    </li>
                  </Fragment>
                );
              })}
            </ol>
          )}

          <div
            className={"pb-gen-bar" + (job ? "" : " is-waiting")}
            role="progressbar"
            aria-label="Course creation progress"
            aria-valuemin={0}
            aria-valuemax={100}
            {...(job ? { "aria-valuenow": Math.min(100, Math.max(0, Math.round(job.progressPct))) } : {})}
          >
            <span style={{ width: (job ? Math.min(100, Math.max(0, job.progressPct)) : 12) + "%" }} />
          </div>

          {courseId && job && onBackground && (
            <p className="text-xs text-ink-500">We&apos;ll notify you when it&apos;s ready. Find it in AI Courses.</p>
          )}

          {sheetStopConfirm && job?.cancelEligible && courseId && (
            <div role="group" aria-label="Stop creating this course?" className="space-y-2.5 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3 text-left">
              <p className="text-sm font-bold text-ink">Stop creating this course?</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onSheetStopConfirmChange?.(false)}
                  className="inline-flex min-h-10 flex-1 items-center justify-center rounded-xl border border-[var(--border-faint)] px-3 text-sm font-bold text-ink"
                >
                  Keep creating
                </button>
                <button
                  type="button"
                  disabled={generationControlBusy}
                  onClick={() => { onSheetStopConfirmChange?.(false); void handleGenerationControl("cancel"); }}
                  className="inline-flex min-h-10 flex-1 items-center justify-center rounded-xl bg-gold px-3 text-sm font-extrabold text-ink-gold disabled:opacity-50"
                >
                  {generationControlBusy ? "Stopping…" : "Stop"}
                </button>
              </div>
            </div>
          )}
          {isNeedsAttention && (
            <div className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-4">
              <p className="text-xs font-bold text-ink">
                Lessons needing narration ({failedLessons.length})
              </p>
              <ul className="space-y-2">
                {failedLessons.map((les) => (
                  <li key={les.lessonId} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink truncate">{les.title}</p>
                      {les.error && <p className="text-ink-500 break-words">{les.error}</p>}
                    </div>
                    <button
                      type="button"
                      disabled={retryingAudio}
                      onClick={() => void handleRetryMissingAudio(les.lessonId)}
                      className="shrink-0 rounded-xl border border-gold bg-gold/15 px-3 py-1.5 font-bold text-ink disabled:opacity-50"
                    >
                      Retry lesson
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={retryingAudio}
                  onClick={() => void handleRetryMissingAudio()}
                  className="inline-flex min-h-10 items-center rounded-xl bg-gold px-4 text-xs font-extrabold text-ink-gold disabled:opacity-50"
                >
                  {retryingAudio ? "Retrying missing audio…" : "Retry missing audio"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearSavedGeneration();
                    setGenerating(false);
                    setJob(null);
                    setCourseId("");
                  }}
                  className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-faint)] px-3.5 text-xs font-bold text-ink"
                >
                  Start another course
                </button>
              </div>
            </div>
          )}
        </section>
      ) : generating ? (
        <section className={compact ? "space-y-4 py-2" : `${cardCls} space-y-4 p-6`} aria-live="polite">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gold/15 text-gold">
              <Loader2 className={`h-5 w-5 ${isNeedsAttention || isSetupPending ? "" : "animate-spin"}`} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-extrabold text-ink">{narrationStageHeading(job)}</h2>
              <p className="text-sm text-ink-500">{stageSummary(job, elapsedSec)}</p>
            </div>
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
            <div
              className="h-full rounded-full bg-gold transition-all duration-500"
              style={{
                width: `${job?Math.min(100,Math.max(0,job.progressPct)):12}%`,
              }}
            />
          </div>

          {courseId && job && onBackground && <div className="space-y-2">
            <button type="button" onClick={() => { clearSavedGeneration(); onBackground(); }} className="inline-flex min-h-11 w-full items-center justify-center rounded-2xl bg-gold px-4 text-sm font-extrabold text-ink-gold">Continue in background</button>
            <p className="text-xs text-ink-500">Your course is saved in AI Courses. You can return later; we'll notify you when it's ready if notifications are enabled.</p>
          </div>}
          {job?.cancelEligible&&courseId&&<div className="flex flex-wrap items-center gap-2 text-xs text-ink-500">
            <button type="button" disabled={generationControlBusy} className="rounded-xl border border-[var(--border-faint)] px-3 py-2 font-bold disabled:opacity-50" onClick={()=>void handleGenerationControl("cancel")}>Stop generation</button>
            <span>Stops further work; a request already in progress may finish.</span>
          </div>}
          {isNeedsAttention && (
            <div className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-4">
              <p className="text-xs font-bold text-ink">
                Lessons needing narration ({failedLessons.length})
              </p>
              <ul className="space-y-2">
                {failedLessons.map((les) => (
                  <li key={les.lessonId} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink truncate">{les.title}</p>
                      {les.error && <p className="text-ink-500 break-words">{les.error}</p>}
                    </div>
                    <button
                      type="button"
                      disabled={retryingAudio}
                      onClick={() => void handleRetryMissingAudio(les.lessonId)}
                      className="shrink-0 rounded-xl border border-gold bg-gold/15 px-3 py-1.5 font-bold text-ink disabled:opacity-50"
                    >
                      Retry lesson
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={retryingAudio}
                  onClick={() => void handleRetryMissingAudio()}
                  className="inline-flex min-h-10 items-center rounded-xl bg-gold px-4 text-xs font-extrabold text-ink-gold disabled:opacity-50"
                >
                  {retryingAudio ? "Retrying missing audio…" : "Retry missing audio"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearSavedGeneration();
                    setGenerating(false);
                    setJob(null);
                    setCourseId("");
                  }}
                  className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-faint)] px-3.5 text-xs font-bold text-ink"
                >
                  Start another course
                </button>
              </div>
            </div>
          )}
        </section>
      ) : (
        <form onSubmit={handleSubmit} className={compact ? "space-y-3.5" : `${cardCls} space-y-4 p-4 sm:p-5`}>
          <div className="filter-bar flex gap-2" role="group" aria-label="Learning experience">
            <button type="button" aria-pressed={learnerMode === "quick"} onClick={() => setLearnerMode("quick")} className="flex-1 rounded-xl px-3 py-3 text-left">
              <span className="block font-bold">Quick Learn</span><span className="text-xs text-ink-500">Free · Get a useful answer now</span>
            </button>
            <button type="button" aria-pressed={learnerMode !== "quick"} disabled={deepTrialPerDay <= 0&&!pass?.generationEnabled} onClick={() => setLearnerMode(pass?.generationEnabled?"deep_paid":"deep_trial")} className="flex-1 rounded-xl px-3 py-3 text-left disabled:opacity-50">
              <span className="block font-bold">Deep Learn</span><span className="text-xs text-ink-500">{pass?.generationEnabled?"Active pass · Tailored study & certificate":deepTrialPerDay > 0 ? "Free to try · Tailored study" : "Preview not available"}</span>
            </button>
          </div>
          {webStorefront&&pass?.webCheckoutAvailable&&!pass.activePass&&<section className="rounded-2xl border border-[var(--border-faint)] p-3 space-y-2">
            <p className="text-sm font-bold">Deep Learn pass · UGX {pass.priceUgx.toLocaleString()} / {pass.durationDays} days</p>
            <p className="text-xs text-ink-500">Includes verified certificates on completion. One-time wallet payment. No automatic renewal. Existing free courses remain available.</p>
            {!confirmPass?<button type="button" onClick={()=>setConfirmPass(true)} className="rounded-xl border px-3 py-2 text-sm font-bold">Review purchase</button>:<>
              <p className="text-sm">Confirm a single UGX {pass.priceUgx.toLocaleString()} debit from your Peebee wallet for {pass.durationDays} days.</p>
              <div className="flex gap-2"><button type="button" disabled={purchaseBusy} onClick={()=>void buyPass()} className="rounded-xl bg-gold px-3 py-2 font-bold text-ink-gold">{purchaseBusy?"Confirming…":"Confirm wallet payment"}</button>
              <button type="button" disabled={purchaseBusy} onClick={()=>setConfirmPass(false)} className="rounded-xl border px-3 py-2">Cancel</button></div>
            </>}
            {purchaseError&&<p role="alert" className="text-sm text-red-600">{purchaseError}</p>}
          </section>}
          {!webStorefront&&<LearnPlayPass api={api} active={!!pass?.activePass} onVerified={()=>{void api.learnStudioDeepPass().then(current=>{setPass(current);if(current.generationEnabled)setLearnerMode("deep_paid");}).catch(()=>undefined);}}/>}
          {pass?.activePass&&<p className="text-xs text-ink-500">Deep Learn pass valid until {pass.activePass.expiresAt.slice(0,10)} UTC. No automatic renewal.</p>}
          <div className="field-box flex items-end gap-1 rounded-2xl border border-[var(--border-faint)] px-3 py-2">
            <textarea
              rows={compact ? 2 : 3}
              value={topic}
              autoFocus={compact}
              onChange={(e) => setTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void startCourseGeneration(topic);
                }
              }}
              placeholder="What do you want to study? e.g. History of Germany"
              aria-label="What do you want to study?"
              className="w-full resize-none py-1.5 text-base text-ink"
            />
            {hasSpeech && (
              <button
                type="button"
                onClick={toggleVoice}
                aria-label={listening ? "Stop voice input" : "Speak topic"}
                className={`flex h-11 w-11 shrink-0 items-center justify-center bg-transparent transition ${
                  listening ? "text-gold" : "text-ink-500 hover:text-ink"
                }`}
              >
                {listening ? (
                  <Square className="h-4 w-4 fill-current animate-pulse" aria-hidden />
                ) : (
                  <Mic className="h-5 w-5" aria-hidden />
                )}
              </button>
            )}
          </div>

          {learnerMode !== "quick" && <>
          <div className="space-y-3 rounded-2xl border border-[var(--border-faint)] p-3">
            <p className="text-sm text-ink-500">{learnerMode==="deep_paid"?"Your active pass enables personalized study with a verified certificate on completion. No extra charge for generating within your allowance.":`Try a personalized study course. No payment or automatic subscription. Up to ${deepTrialPerDay} previews per day.`}</p>
            <label className="block space-y-1"><span className="text-sm font-bold">What do you already know?</span>
              <textarea rows={2} maxLength={400} value={priorKnowledge} onChange={e => setPriorKnowledge(e.target.value)} placeholder="A little, already studied the basics, or starting from scratch" className="w-full rounded-xl px-3 py-2 text-sm" />
            </label>
            <label className="block space-y-1"><span className="text-sm font-bold">Curriculum or examination (optional)</span>
              <input maxLength={160} value={curriculum} onChange={e => setCurriculum(e.target.value)} placeholder="e.g. Uganda S4 Physics" className="w-full rounded-xl px-3 py-2 text-sm" />
            </label>
            <label className="block space-y-1"><span className="text-sm font-bold">Available study time (optional)</span>
              <input maxLength={120} value={studyTime} onChange={e => setStudyTime(e.target.value)} placeholder="e.g. 30 minutes every weekday" className="w-full rounded-xl px-3 py-2 text-sm" />
            </label>
          </div>
          {/* 1. Who is learning */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-ink-500">
                1. Who is learning?
              </span>
              <span className="truncate text-[11px] font-medium text-ink-500">
                {(LEARNER_PROFILES.find((p) => p.id === audienceId) ?? LEARNER_PROFILES[0]).hint}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {LEARNER_PROFILES.map((profile) => {
                const active = audienceId === profile.id;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    onClick={() => setAudienceId(profile.id)}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? "bg-gold text-ink-gold shadow-sm"
                        : "border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink hover:border-gold/60"
                    }`}
                  >
                    {profile.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3 & 4. Optional goal, myths & language */}
          <div className="space-y-2.5 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/60 p-3">
            <button
              type="button"
              onClick={() => setShowBriefFields((v) => !v)}
              className="flex w-full items-center justify-between gap-2 text-left"
              aria-expanded={showBriefFields}
            >
              <span className="flex items-center gap-1.5 text-xs font-extrabold text-ink">
                <SlidersHorizontal className="h-3.5 w-3.5 text-gold" aria-hidden />
                <span>Shape the outcome &amp; myths</span>
                <span className="font-medium text-ink-500">(optional)</span>
              </span>
              <ChevronDown
                className={`h-4 w-4 text-ink-500 transition-transform ${showBriefFields ? "rotate-180" : ""}`}
                aria-hidden
              />
            </button>

            {showBriefFields && (
              <div className="space-y-3 pt-1">
                <label className="block space-y-1">
                  <span className="block text-xs font-bold text-ink">
                    3. What should they be able to DO afterwards?
                  </span>
                  <input
                    type="text"
                    value={learningGoal}
                    onChange={(e) => setLearningGoal(e.target.value)}
                    maxLength={500}
                    placeholder="e.g. Explain why Germany unified late, read historical cartoons, debate causes"
                    className="min-h-11 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-sm text-ink placeholder:text-ink-500/80"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="block text-xs font-bold text-ink">
                    4. What myths or assumptions should we challenge?
                  </span>
                  <input
                    type="text"
                    value={misconceptions}
                    onChange={(e) => setMisconceptions(e.target.value)}
                    maxLength={500}
                    placeholder="e.g. Common stereotypes or shortcuts people already believe about this topic"
                    className="min-h-11 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-sm text-ink placeholder:text-ink-500/80"
                  />
                </label>

                {availableLanguages.length > 1 && (
                  <div className="space-y-1">
                    <span className="block text-xs font-bold text-ink">Language</span>
                    <div className="flex flex-wrap gap-1.5">
                      {availableLanguages.map((lang) => {
                        const active = language === lang;
                        return (
                          <button
                            key={lang}
                            type="button"
                            onClick={() => setLanguage(lang)}
                            className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                              active
                                ? "bg-gold text-ink-gold"
                                : "border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500 hover:text-ink"
                            }`}
                          >
                            {lang}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          </>}
          {learnerMode === "quick" && availableLanguages.length > 1 && <label className="block space-y-1 text-sm font-bold">Language
            <span className="filter-bar flex gap-1.5">{availableLanguages.map(lang => <button key={lang} type="button" aria-pressed={language === lang} onClick={() => setLanguage(lang)} className="rounded-xl px-3 py-2 text-xs">{lang}</button>)}</span>
          </label>}
          {(!language || language === "Auto" || language.toLowerCase().startsWith("en")) && (
            <LearnVoicePicker
              value={voiceId}
              onChange={setVoiceId}
              loadVoices={() => api.learnStudioVoices()}
            />
          )}
          <div className="space-y-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                Course Visuals
              </span>
              {suggestsArchivalMode(topic) && imageMode !== "archival" && (
                <button
                  type="button"
                  onClick={() => {
                    setImageMode("archival");
                    setImageProviderId("");
                    setProPromptMsg(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-gold/15 px-2.5 py-0.5 text-[10px] font-bold text-ink transition hover:bg-gold/25"
                >
                  <Archive className="h-3 w-3 text-gold" aria-hidden />
                  Recommended: Historical &amp; Archival
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "stock" as const, label: "Stock Images", icon: ImageIcon },
                  { id: "archival" as const, label: "Archival", icon: Archive },
                  { id: "ai" as const, label: "AI Generated", icon: Sparkles },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = imageMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setImageMode(m.id);
                      setImageProviderId("");
                      setProPromptMsg(null);
                    }}
                    className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl px-2 text-[11px] font-bold transition ${
                      active
                        ? "bg-gold text-ink-gold shadow-sm"
                        : "border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500 hover:text-ink"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="truncate">{m.label}</span>
                  </button>
                );
              })}
            </div>

            {imageProviders.filter((p) => p.mode === imageMode).length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {imageProviders
                  .filter((p) => p.mode === imageMode)
                  .map((p) => {
                    const selected = imageProviderId === p.id || (!imageProviderId && p.isDefault);
                    const locked = !p.allowed_for_user;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          if (locked) {
                            setProPromptMsg(
                              `${p.label} is a Pro AI image provider. Upgrade to a Pro Pass or Provider Studio plan to unlock it — or continue free with Stock, Archival, and Free AI.`,
                            );
                            return;
                          }
                          setProPromptMsg(null);
                          setImageProviderId(p.id);
                        }}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                          locked
                            ? "border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink-500 opacity-80"
                            : selected
                              ? "bg-ink text-[rgb(var(--surface-card))]"
                              : "border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink hover:border-gold"
                        }`}
                      >
                        {locked && <Lock className="h-3 w-3 shrink-0" aria-hidden />}
                        <span>{p.label}</span>
                        {p.category === "ai_paid" && (
                          <span className="rounded bg-gold/25 px-1 py-0.5 text-[9px] font-black uppercase text-ink">
                            Pro
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            )}

            {proPromptMsg && (
              <p className="rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 text-[11px] font-medium text-ink">
                {proPromptMsg}
              </p>
            )}
          </div>
          <button
            type="submit"
            disabled={topic.trim().length < 2}
            className="inline-flex min-h-14 w-full items-center justify-center rounded-2xl bg-gold px-6 text-base font-extrabold text-ink-gold transition active:scale-[0.98] disabled:opacity-50"
          >
            {learnerMode === "quick" ? "Learn now — free" : learnerMode==="deep_paid"?"Create my personalized course":"Create my free study preview"}
          </button>
        </form>
      )}

      {!compact && !generating && courses.length > 0 && (
        <section aria-labelledby="recent-courses-h" className="space-y-3">
          <h2 id="recent-courses-h" className="text-lg font-extrabold text-ink">
            Your courses
          </h2>
          <div className="space-y-2">
            {courses.map((c) => {
              const pct = Math.min(100, Math.max(0, Math.round(c.progressPct ?? 0)));
              const thumbUrl = api.learnStudioMediaUrl(c.coverImageUrl);
              return (
                <Link
                  key={c.id}
                  href={playHref(c.id)}
                  className={`${cardCls} flex items-center justify-between gap-3 px-4 py-3.5 transition hover:border-gold`}
                >
                  {thumbUrl && (
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={thumbUrl} alt={c.title} loading="lazy" className="h-full w-full object-cover" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="truncate text-base font-bold text-ink">{c.title}</p>
                    <p className="text-xs text-ink-500">
                      {c.moduleCount} {c.moduleCount === 1 ? "module" : "modules"} · {pct}% complete
                    </p>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-ink-500" aria-hidden />
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

export function LearnOneFormModal({
  open,
  onClose,
  api,
  playHref,
  onCourseReady,
  title = "Create a course",
}: {
  open: boolean;
  onClose: () => void;
  api: LearnStudioApi;
  playHref: (courseId: string) => string;
  onCourseReady: (courseId: string) => void;
  title?: string;
}) {
  const [busy, setBusy] = useState(false);
  // Generation actions for the nav-style action bar, reported by the compact studio while it generates.
  const controlsRef = useRef<LearnGenerationSheetControls | null>(null);
  const [bar, setBar] = useState<{ canBackground: boolean; canStop: boolean; stopBusy: boolean } | null>(null);
  const [stopConfirm, setStopConfirm] = useState(false);
  const handleSheetControls = useCallback((controls: LearnGenerationSheetControls | null) => {
    controlsRef.current = controls;
    setBar((prev) => {
      if (!controls) return prev === null ? prev : null;
      const next = { canBackground: controls.canBackground, canStop: controls.canStop, stopBusy: controls.stopBusy };
      if (prev && prev.canBackground === next.canBackground && prev.canStop === next.canStop && prev.stopBusy === next.stopBusy) return prev;
      return next;
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, busy, onClose]);

  useEffect(() => {
    if (!open) setStopConfirm(false);
  }, [open]);

  if (!open) return null;

  const generating = busy && bar !== null;
  const continueInBackground = () => controlsRef.current?.continueInBackground();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="learn-create-modal-title"
      className="pb-learn-sheet-overlay fixed inset-0 z-[90] flex items-end justify-center bg-black/55 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <style>{LEARN_SHEET_CSS}</style>
      <div className="pb-learn-sheet flex w-full max-w-xl flex-col overflow-hidden rounded-[28px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-2xl">
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-3">
          <div className="mx-auto mb-2 h-1.5 w-11 rounded-full bg-[rgb(var(--surface-muted))]" aria-hidden />
          <div className="mb-2 flex min-h-10 items-center justify-between gap-2">
            <h2 id="learn-create-modal-title" className="text-lg font-extrabold text-ink">
              {title}
            </h2>
            {!busy && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="-mr-2 flex h-10 w-10 items-center justify-center text-ink-500 transition hover:text-ink"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            )}
          </div>
          <div className={generating ? "pb-3" : "pb-5"}>
            <LearnOneFormStudio
              api={api}
              compact
              playHref={playHref}
              onGeneratingChange={setBusy}
              onBackground={() => { setBusy(false); onClose(); }}
              onSheetControls={handleSheetControls}
              sheetStopConfirm={stopConfirm}
              onSheetStopConfirmChange={setStopConfirm}
              onCourseReady={(id) => {
                setBusy(false);
                onClose();
                onCourseReady(id);
              }}
            />
          </div>
        </div>
        {generating && bar && (
          <div className="shrink-0 px-3 pb-3 pt-2">
            <div className="customer-nav-shell flex w-full items-stretch" role="group" aria-label="Course creation actions">
              <div className="pb-learn-sheet-black">
                <button
                  type="button"
                  className="pb-learn-sheet-black-button"
                  aria-label={bar.canBackground ? "Continue in background" : "Back"}
                  disabled={!bar.canBackground}
                  onClick={continueInBackground}
                >
                  <ChevronLeft aria-hidden />
                </button>
                {bar.canStop && (
                  <button
                    type="button"
                    className="pb-learn-sheet-black-button"
                    aria-label="Stop generation"
                    aria-pressed={stopConfirm}
                    disabled={bar.stopBusy}
                    onClick={() => setStopConfirm((v) => !v)}
                  >
                    <X aria-hidden />
                  </button>
                )}
              </div>
              <div className="customer-nav-menu-track pb-learn-sheet-gold">
                <button
                  type="button"
                  className="customer-nav-item"
                  disabled={!bar.canBackground}
                  onClick={continueInBackground}
                >
                  <Minimize2 strokeWidth={2.2} aria-hidden />
                  <span>Continue in background</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
