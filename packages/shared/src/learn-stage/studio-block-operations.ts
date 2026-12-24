import type {CourseData,CourseSlideV2} from "../ai/providers.js";

export type StudioBlockAction =
  | {type:"move";from:string;to:string}
  | {type:"add"|"duplicate";from:string;newId:string}
  | {type:"remove";from:string};

/** Work on teaching slides only, within the same lesson; formal assessments
 * remain in their server-managed editor. Never remove the last teaching block. */
export function editStudioBlocks(course:CourseData,stageNumber:number,action:StudioBlockAction):{course:CourseData;selectedId:string}|null{
  const stage=course.stages.find(s=>s.stageNumber===stageNumber);
  if(!stage||stage.assessmentWeight||stage.hardFloorPercent)return null;
  const index=stage.slides.findIndex(s=>s.id===action.from), original=stage.slides[index];
  if(!original?.lessonId||original.template==="scenario_quiz"||original.quiz?.length)return null;
  const slides=[...stage.slides];
  let selectedId=original.id;
  if(action.type==="move"){
    const to=slides.findIndex(s=>s.id===action.to);
    if(to<0||to===index||slides[to].lessonId!==original.lessonId||slides[to].quiz?.length)return null;
    slides.splice(index,1);slides.splice(to,0,original);
  }else if(action.type==="remove"){
    if(slides.filter(s=>s.lessonId===original.lessonId).length<=1)return null;
    slides.splice(index,1);
    selectedId=slides.find(s=>s.lessonId===original.lessonId)!.id;
  }else{
    if(!action.newId||course.stages.some(s=>s.slides.some(x=>x.id===action.newId))||slides.length>=60)return null;
    const copy:CourseSlideV2=action.type==="duplicate"?{
      ...structuredClone(original),id:action.newId,
      audioUrl:null,narrationRequired:false,narrationPlayable:false,narrationStatus:"not_required",
      captions:original.captions.map(({audioCueUrl:_audio,...cue})=>({...cue})),
    }:{
      id:action.newId,lessonId:original.lessonId,title:"New teaching block",template:"pointers_grid",
      tag:original.tag,theme:original.theme,subtitle:"Add your explanation and example.",
      items:[],captions:[],audioScript:"",audioUrl:null,narrationRequired:false,narrationPlayable:false,narrationStatus:"not_required"
    };
    slides.splice(index+1,0,copy);selectedId=copy.id;
  }
  return {course:{...course,stages:course.stages.map(s=>s.stageNumber===stageNumber?{...s,slides}:s)},selectedId};
}
