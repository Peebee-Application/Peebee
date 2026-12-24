"use client";
import {useState} from "react";
import type {CourseStage} from "../ai/providers.js";
import {type StudioBlockAction} from "./studio-block-operations.js";
export {editStudioBlocks} from "./studio-block-operations.js";
export type {StudioBlockAction} from "./studio-block-operations.js";

export function StudioBlockControls({stage,currentId,disabled,onSelect,onAction,onUndo,onRedo,canUndo,canRedo}:{
  stage:CourseStage;currentId:string;disabled:boolean;onSelect:(id:string)=>void;onAction:(action:StudioBlockAction)=>void;
  onUndo:()=>void;onRedo:()=>void;canUndo:boolean;canRedo:boolean;
}){
  const selected=stage.slides.find(s=>s.id===currentId);
  const blocks=stage.slides.filter(s=>s.lessonId&&s.lessonId===selected?.lessonId&&s.template!=="scenario_quiz");
  const active=!!selected?.lessonId&&!selected.quiz?.length&&!stage.assessmentWeight&&!stage.hardFloorPercent;
  const i=blocks.findIndex(s=>s.id===currentId);
  const [drag,setDrag]=useState<string|null>(null);
  const key=()=>`blk-${crypto.randomUUID()}`;
  return <section aria-label="Teaching block editor" className="shrink-0 max-h-[32dvh] overflow-y-auto p-3 space-y-2 bg-[#FAF8F2] dark:bg-[#171612] text-ink border-b border-[var(--border-faint)]">
    <div className="flex items-center justify-between"><strong className="text-xs">Lesson blocks</strong><div className="flex gap-1">
      <button type="button" disabled={!canUndo||disabled} onClick={onUndo} className="rounded-lg border px-2 py-1 text-xs disabled:opacity-40">Undo</button>
      <button type="button" disabled={!canRedo||disabled} onClick={onRedo} className="rounded-lg border px-2 py-1 text-xs disabled:opacity-40">Redo</button>
    </div></div>
    {active?<><div className="space-y-1">
      {blocks.map(b=><button type="button" key={b.id} draggable={!disabled} onDragStart={e=>{setDrag(b.id);e.dataTransfer.setData("text/plain",b.id);}} onDragEnd={()=>setDrag(null)}
        onDragOver={e=>{if(drag)e.preventDefault();}} onDrop={e=>{e.preventDefault();if(drag)onAction({type:"move",from:drag,to:b.id});setDrag(null);}}
        aria-pressed={b.id===currentId} disabled={disabled} onClick={()=>onSelect(b.id)}
        className={`w-full text-left rounded-xl border px-2 py-1.5 text-xs truncate ${b.id===currentId?"bg-gold text-ink-gold":"bg-[rgb(var(--surface-card))] text-ink"}`}>{b.title}</button>)}
    </div><div className="flex flex-wrap gap-1 text-xs">
      <button type="button" disabled={disabled||i<=0} onClick={()=>onAction({type:"move",from:currentId,to:blocks[i-1].id})} className="rounded-lg border p-2 disabled:opacity-40">Move up</button>
      <button type="button" disabled={disabled||i<0||i>=blocks.length-1} onClick={()=>onAction({type:"move",from:currentId,to:blocks[i+1].id})} className="rounded-lg border p-2 disabled:opacity-40">Move down</button>
      <button type="button" disabled={disabled} onClick={()=>onAction({type:"add",from:currentId,newId:key()})} className="rounded-lg border p-2">Add block</button>
      <button type="button" disabled={disabled} onClick={()=>onAction({type:"duplicate",from:currentId,newId:key()})} className="rounded-lg border p-2">Duplicate</button>
      <button type="button" disabled={disabled||blocks.length<=1} onClick={()=>onAction({type:"remove",from:currentId})} className="rounded-lg border p-2 disabled:opacity-40">Remove</button>
    </div><p className="text-[10px] text-ink-500">Drag or use move buttons within this lesson. Save the draft and submit the exact edition for review.</p></>:<p className="text-xs text-ink-500">Choose a teaching slide to add or arrange blocks. Assessments use the separate review workflow.</p>}
  </section>;
}
