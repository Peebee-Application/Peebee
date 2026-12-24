"use client";
import {useEffect,useMemo,useState} from "react";
import {checklistSelectionKey,emptyFormativeState,formativeKey,readFormativeState,writeFormativeState,type InteractionScope,type LearnFormativeState} from "../learn-interactions.js";
import type {CourseData,CourseSlideV2} from "../ai/providers.js";
export function useFormativeState(scope:InteractionScope|null|undefined,course:CourseData){
 const key=formativeKey(scope);
 const [stored,setStored]=useState<{key:string|null;state:LearnFormativeState}>({key:null,state:emptyFormativeState()});
 useEffect(()=>{setStored({key,state:key?readFormativeState(scope):emptyFormativeState()});},[key]);
 useEffect(()=>{if(key&&stored.key===key)writeFormativeState(scope,stored.state);},[key,stored]);
 const state=stored.key===key?stored.state:emptyFormativeState();
 const update=(fn:(prev:LearnFormativeState)=>LearnFormativeState)=>{
   setStored(prev=>({key,state:fn(prev.key===key?prev.state:emptyFormativeState())}));
 };
 const validSlides=useMemo(()=>new Map(course.stages.flatMap(st=>st.slides.map(sl=>[sl.id,sl] as const))),[course.stages]);
 const poll=(slide:CourseSlideV2)=>slide.poll?.options.some(o=>o.id===state.polls[slide.id])?state.polls[slide.id]:null;
 const decision=(slide:CourseSlideV2)=>slide.decision?.choices.some(o=>o.id===state.decisions[slide.id])?state.decisions[slide.id]:null;
 const checked=(slide:CourseSlideV2)=>Object.fromEntries((slide.checklist??[]).map(i=>[i.id,!!state.checks[checklistSelectionKey(slide.id,i.id)]]));
 return {poll,decision,checked,
  selectPoll:(slideId:string,optionId:string)=>{if(validSlides.get(slideId)?.poll?.options.some(o=>o.id===optionId))update(s=>({...s,polls:{...s.polls,[slideId]:optionId}}));},
  selectDecision:(slideId:string,choiceId:string)=>{if(validSlides.get(slideId)?.decision?.choices.some(o=>o.id===choiceId))update(s=>({...s,decisions:{...s.decisions,[slideId]:choiceId}}));},
  toggleCheck:(slideId:string,itemId:string)=>{if(validSlides.get(slideId)?.checklist?.some(i=>i.id===itemId)){const id=checklistSelectionKey(slideId,itemId);update(s=>({...s,checks:{...s.checks,[id]:!s.checks[id]}}));}},
  deviceSaveEnabled:!!key,
 };
}
