"use client";
import {useCallback,useEffect,useState,useRef} from "react";
import type {LearnStudioCourseDetail,LearnStudioExamSubmissionResult,LearnStudyPlan,LearnStudyPosition,LearnStudyTutorReply} from "../ai/providers.js";
import type {learnStudioMethods} from "../learn-studio-client.js";
import {friendlyErrorMessage} from "../api-client.js";

type Api=ReturnType<typeof learnStudioMethods>;
type Target={lessonId:string;blockId:string};
const statusLabel={review_revision:"Revisit updated material",needs_review:"Review weak areas",revision_due:"Revision due",not_studied:"Next study",practice_needed:"Practice check",studied:"Studied"};
export function useStudyPosition(api:Api,course:LearnStudioCourseDetail|null){
  const [target,setTarget]=useState<Target|null>(null);
  const [plan,setPlan]=useState<LearnStudyPlan|null>(null);
  const [syncWarning,setSyncWarning]=useState<string|null>(null);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const work=useRef(Promise.resolve());
  const active=useRef<string|null>(null);
  const courseId=course?.hasAccess?course.id:null;
  useEffect(()=>{
    active.current=courseId;
    setPlan(null);setTarget(null);setSyncWarning(null);
    let cancelled=false;
    if(courseId)void api.learnStudioStudyPlan(courseId).then(p=>{if(!cancelled)setPlan(p);}).catch(()=>{});
    return()=>{cancelled=true;active.current=null;if(timer.current)clearTimeout(timer.current);};
  },[api,courseId]);
  const select=useCallback((p:Target)=>setTarget({...p}),[]);
  const save=useCallback((p:Target)=>{
    if(!courseId||!plan?.storageReady)return;
    if(timer.current)clearTimeout(timer.current);
    const position:LearnStudyPosition={...p,revision:plan.revision};
    timer.current=setTimeout(()=>{
      work.current=work.current.catch(()=>{}).then(async()=>{
        if(active.current===courseId){try{await api.learnStudioSaveResume(courseId,position);setSyncWarning(null);}catch{setSyncWarning("Your last position could not sync. Reopen a lesson block to retry.");}}
      });
    },500);
  },[api,courseId,plan?.storageReady,plan?.revision]);
  return {target,select,save,syncWarning};
}

export function StudyCompanionPanel({course,api,onOpenBlock,onUpdated,syncWarning}:{course:LearnStudioCourseDetail;api:Api;onOpenBlock:(p:Target)=>void;onUpdated:()=>Promise<void>|void;syncWarning?:string|null}){
  const [plan,setPlan]=useState<LearnStudyPlan|null>(null);
  const [selected,setSelected]=useState("");
  const [note,setNote]=useState("");
  const [question,setQuestion]=useState("");
  const [reply,setReply]=useState<LearnStudyTutorReply|null>(null);
  const [answers,setAnswers]=useState<Record<string,number>>({});
  const [quizResult,setQuizResult]=useState<LearnStudioExamSubmissionResult|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [notice,setNotice]=useState<string|null>(null);
  const load=useCallback(async()=>{
    const result=await api.learnStudioStudyPlan(course.id);
    setPlan(result);setSelected(prev=>result.lessons.some(l=>l.lessonId===prev)?prev:result.nextLessonId??result.lessons[0]?.lessonId??"");
    return result;
  },[api,course.id]);
  useEffect(()=>{void load().catch(e=>setError(friendlyErrorMessage(e)));},[load]);
  useEffect(()=>{
    setNote(plan?.notes.find(n=>n.lessonId===selected)?.note??"");
    setQuestion("");setReply(null);setAnswers({});setQuizResult(null);setNotice(null);setError(null);
  // Reset only on actual lesson switch, not refreshes after marking studied.
  },[selected]);
  const lesson=course.modules.flatMap(m=>m.lessons).find(l=>l.id===selected&&!l.isLocked);
  const line=plan?.lessons.find(l=>l.lessonId===selected);
  const quiz=lesson?.quiz;
  // Non-MCQ assessments retain their existing dedicated player; do not grade
  // teacher/manual/other question types as a single-choice test.
  const autoQuiz=quiz?.questions.length&&quiz.questions.every(q=>q.gradingMode!=="manual"&&(!q.questionType||["single"].includes(q.questionType)));
  async function action(fn:()=>Promise<void>){
    if(busy)return;
    setBusy(true);setError(null);setNotice(null);
    try{await fn();}catch(e){setError(friendlyErrorMessage(e));}finally{setBusy(false);}
  }
  if(!course.hasAccess)return null;
  return <section className="space-y-3 rounded-2xl border border-[var(--border-faint)] p-3 text-ink">
    <h3 className="text-sm font-black">Your study plan</h3>
    {syncWarning&&<p role="alert" className="text-xs text-ink-500">{syncWarning}</p>}
    {!plan&&<p className="text-xs text-ink-500">Loading your private study plan…</p>}
    {plan&&<>
      <div className="rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-xs">
        <p className="font-bold">{plan.completedLessons} of {plan.totalLessons} available lessons studied · {plan.progressPct}%</p>
        <div className="my-2 h-2 rounded-full bg-[var(--border-faint)] overflow-hidden"><div className="h-full rounded-full bg-gold" style={{width:`${plan.progressPct}%`}}/></div>
        <p className="text-ink-500">This is progress through currently available lessons, not full course completion or a formal grade. The last recorded quiz is separate.</p>
        {plan.resume&&<button type="button" onClick={()=>onOpenBlock(plan.resume!)} className="mt-2 rounded-xl bg-gold px-3 py-2 text-xs font-bold text-ink-gold">Resume saved block</button>}
        {!plan.storageReady&&<p className="mt-1 text-ink-500">Synced notes and bookmarks are awaiting setup. Progress and guided review still work.</p>}
      </div>
      <div className="max-h-52 overflow-y-auto space-y-1">{plan.lessons.map(l=><button key={l.lessonId} type="button" aria-pressed={selected===l.lessonId} onClick={()=>setSelected(l.lessonId)} className={`w-full rounded-xl border border-[var(--border-faint)] p-2 text-left text-xs ${selected===l.lessonId?"bg-gold/15":"bg-[rgb(var(--surface-muted))]"}`}>
        <span className="block font-bold">{l.title}</span><span className="text-ink-500">{statusLabel[l.status]} · {l.estimatedMinutes} min{l.lastScore!=null?` · last check ${l.lastScore}%`:""}</span>
      </button>)}</div>
      {line&&lesson&&<div className="space-y-3 border-t border-[var(--border-faint)] pt-3">
        <p className="text-xs font-bold">{line.title}</p>
        {line.reviewDueAt&&<p className="text-xs text-ink-500">Revision date: {new Date(line.reviewDueAt).toLocaleDateString()}</p>}
        {!!line.weakAreas.length&&<p className="text-xs text-ink-500">Review: {line.weakAreas.join(", ")}</p>}
        <div className="flex flex-wrap gap-2">{line.blocks.map(b=><button key={b.id} onClick={()=>onOpenBlock({lessonId:line.lessonId,blockId:b.id})} className="rounded-xl border border-[var(--border-faint)] px-2 py-1.5 text-xs" type="button">{b.heading}</button>)}</div>
        <button type="button" disabled={busy||line.completed} onClick={()=>void action(async()=>{await api.learnStudioCompleteLesson(line.lessonId,{completed:true});await load();await onUpdated();setNotice("Lesson marked studied.");})} className="rounded-xl bg-gold px-3 py-2 text-xs font-bold text-ink-gold disabled:opacity-50">{line.completed?"Studied":"Mark lesson studied"}</button>
        {autoQuiz&&quiz&&<details className="rounded-xl border border-[var(--border-faint)] p-3"><summary className="text-xs font-bold">Practice check ({quiz.questions.length} questions)</summary><div className="space-y-3 pt-3">
          {quiz.questions.map((q,i)=><fieldset key={q.id}><legend className="text-xs font-bold">{i+1}. {q.prompt}</legend>{q.options.map((opt,j)=><label key={j} className="flex gap-2 py-1 text-xs"><input type="radio" name={`review-${q.id}`} checked={answers[q.id]===j} onChange={()=>setAnswers(a=>({...a,[q.id]:j}))}/>{opt}</label>)}</fieldset>)}
          <button type="button" disabled={busy||quiz.questions.some(q=>answers[q.id]===undefined)} onClick={()=>void action(async()=>{setQuizResult(await api.learnStudioSubmitAssessment(quiz.id,answers));await load();await onUpdated();})} className="rounded-xl bg-gold px-3 py-2 text-xs font-bold text-ink-gold disabled:opacity-50">Submit practice check</button>
          {quizResult&&<div role="status" className="space-y-2 text-xs"><p className="font-bold">Recorded result: {quizResult.scorePct}% · {quizResult.rating}{quizResult.weakAreas.length?` · Revisit ${quizResult.weakAreas.join(", ")}`:""}</p>{quizResult.feedback.map(f=><div key={f.questionId} className="rounded-lg bg-[rgb(var(--surface-muted))] p-2"><p className="font-bold">{f.correct?"Correct":"Revisit"}: {f.prompt}</p><p>{f.explanation}</p></div>)}</div>}
        </div></details>}
        <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
          <h4 className="text-xs font-bold">{plan.aiTutorAvailable?"Ask the lesson tutor":"Guided lesson review"}</h4>
          <p className="text-[11px] text-ink-500">Ask about this lesson only. Don’t include personal information. When AI is unavailable, review uses existing lesson passages.</p>
          <textarea value={question} onChange={e=>setQuestion(e.target.value)} maxLength={400} rows={2} aria-label="Ask about this lesson" placeholder="What concept should I review?" className="w-full rounded-xl bg-[rgb(var(--surface-muted))] p-2 text-xs"/>
          <button type="button" disabled={busy||question.trim().length<3} onClick={()=>void action(async()=>setReply(await api.learnStudioStudyTutor(course.id,line.lessonId,question)))} className="rounded-xl bg-gold px-3 py-2 text-xs font-bold text-ink-gold disabled:opacity-50">Review question</button>
          {reply&&<div className="space-y-2 text-xs"><p className="font-bold">{reply.mode==="ai_tutor"?"AI explanation":"Lesson review"}:</p><p>{reply.answer}</p>{reply.sources.map(s=><div key={s.id} className="rounded-lg bg-[rgb(var(--surface-muted))] p-2"><button type="button" className="font-bold underline" onClick={()=>onOpenBlock({lessonId:line.lessonId,blockId:s.id})}>{s.heading}</button><p>{s.excerpt}</p></div>)}<p className="font-bold">{reply.followUp}</p></div>}
        </div>
        {plan.storageReady&&<div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
          <h4 className="text-xs font-bold">Private notes</h4><textarea value={note} onChange={e=>setNote(e.target.value)} rows={3} maxLength={2000} aria-label="Personal lesson notes" className="w-full rounded-xl bg-[rgb(var(--surface-muted))] p-2 text-xs"/>
          <button type="button" disabled={busy} onClick={()=>void action(async()=>{await api.learnStudioSaveStudyNote(course.id,line.lessonId,note,plan.revision);setNotice("Private note saved.");await load();})} className="rounded-xl bg-gold px-3 py-2 text-xs font-bold text-ink-gold">Save note</button>
        </div>}
      </div>}
    </>}
    {notice&&<p role="status" className="text-xs font-bold">{notice}</p>}
    {error&&<p role="alert" className="text-xs text-red-600">{error}</p>}
  </section>;
}
