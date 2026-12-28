import type { LearnStudioCourseDetail, LearnStudioLesson } from "./ai/providers.js";

export function studyRevision(course: LearnStudioCourseDetail): number {
  return Number((course.isOwner ? course.currentRevision : course.publishedRevision) || 1);
}
/** Reserve 100% for an actual complete set, not a rounded near-complete value. */
export function lessonProgressPct(completed:number,total:number):number {
  return total<=0?0:completed>=total?100:Math.min(99,Math.round(completed*100/total));
}
export function visibleStudyLessons(course: LearnStudioCourseDetail) {
  const stages=course.modules.flatMap(m=>m.lessons).find(l=>Array.isArray(l.content.stageData))?.content.stageData;
  return course.modules.flatMap(m=>m.lessons.filter(l=>!l.isLocked).map(l=>{
    const blocks=stages?.flatMap(st=>st.slides).filter(sl=>sl.lessonId===l.id&&sl.template!=="scenario_quiz"&&!sl.quiz?.length)??[];
    const lesson=blocks.length?{...l,content:{...l.content,slides:blocks.map(sl=>({
      id:sl.id,heading:sl.title,bullets:(sl.items??[]).map(item=>[item.title,item.subtitle].filter(Boolean).join(" — ")),takeaway:sl.subtitle??"",
    }))}}:l;
    return {lesson,moduleTitle:m.title};
  }));
}
export function studyBlocks(lesson: LearnStudioLesson) {
  return lesson.content.slides.length?lesson.content.slides.map((s,i)=>({
    id:s.id||`${lesson.id}-sl-${i}`,heading:s.heading||lesson.title,
    excerpt:[...s.bullets, s.takeaway||""].filter(Boolean).join(" ").slice(0,1000),
  })):[{id:`${lesson.id}-auto`,heading:lesson.title,excerpt:lesson.audioScript.slice(0,1000)}];
}
function time(value:string|null|undefined) {
  if(!value)return NaN;
  return Date.parse(value.includes("T")?value:value.replace(" ","T")+"Z");
}
export function buildStudyPlan(course:LearnStudioCourseDetail,now=Date.now()) {
  const visible=visibleStudyLessons(course);
  const entries=visible.map(({lesson:l,moduleTitle},index)=>{
    const q=l.quiz;
    const last=q?.latestAttempt;
    const attemptTime=time(last?.submittedAt);
    const reviewTime=time(course.reviewedAt);
    // Older assessments remain recorded, but are not evidence of mastery of
    // a newly reviewed edition. Never claim accreditation or invent a score.
    const stale=!!last&&Number.isFinite(reviewTime)&&attemptTime<reviewTime;
    const days=!last||stale?0:last.rating==="Fail"?0:last.rating==="Pass"?3:last.rating==="Merit"?7:14;
    const due=last&&Number.isFinite(attemptTime)?(stale?now:attemptTime+days*86400000):null;
    const state=stale?"review_revision":last&&last.rating==="Fail"?"needs_review":last&&due!==null&&due<=now?"revision_due":!l.isCompleted?"not_studied":!last&&q?"practice_needed":"studied";
    return {
      lessonId:l.id,moduleTitle,title:l.title,estimatedMinutes:Math.max(1,Math.min(180,l.estimatedMinutes||5)),
      completed:l.isCompleted,status:state as "review_revision"|"needs_review"|"revision_due"|"not_studied"|"practice_needed"|"studied",
      lastScore:last?.scorePct??null,lastRating:last?.rating??null,attemptedAt:last?.submittedAt??null,
      weakAreas:stale?[]:(last?.weakAreas??[]).slice(0,8),reviewDueAt:due===null?null:new Date(due).toISOString(),
      blocks:studyBlocks(l).map(({id,heading})=>({id,heading})), quizId:q?.id??null,index
    };
  });
  const priority={review_revision:0,needs_review:1,revision_due:2,not_studied:3,practice_needed:4,studied:5};
  const next=[...entries].sort((a,b)=>priority[a.status]-priority[b.status]||a.index-b.index)[0];
  const completed=entries.filter(l=>l.completed).length;
  return {revision:studyRevision(course),totalLessons:entries.length,completedLessons:completed,progressPct:lessonProgressPct(completed,entries.length),
    nextLessonId:next?.lessonId??null,lessons:entries.map(({index:_index,...l})=>l)};
}

export function groundedReview(lesson:LearnStudioLesson, question:string) {
  const terms=new Set(question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)?.filter(w=>!["what","when","which","explain","tell","about","does","please","how","why","the","this","that","and","with","show"].includes(w))??[]);
  const blocks=studyBlocks(lesson);
  const ranked=blocks.map((block,index)=>({block,index,score:[...terms].filter(t=>(block.heading+" "+block.excerpt).toLowerCase().includes(t)).length}))
    .sort((a,b)=>b.score-a.score||a.index-b.index);
  const matches=ranked.filter(r=>r.score>0).slice(0,3).map(r=>r.block);
  return {mode:"lesson_review" as const, answer:matches.length?"Here are the most relevant passages from your lesson. Read them, then explain the idea in your own words.":"I could not find a matching passage in this lesson. Try a narrower term, or choose another lesson. No outside facts have been generated.",
    sources:matches,followUp:matches.length?`Without rereading, explain “${matches[0].heading}” in your own words, then compare it with the passage.`:"Select a lesson heading to review its content."};
}
