// Local-only formative selection state. No formal answers, grades, explanations,
// learner notes or credentials are stored here. Logout/account switching clears it.
const PREFIX="peebee_learn_formative_v1:";
export type LearnFormativeState={polls:Record<string,string>;decisions:Record<string,string>;checks:Record<string,boolean>};
export const emptyFormativeState=():LearnFormativeState=>({polls:{},decisions:{},checks:{}});
export type InteractionScope={viewerId:string;courseId:string;revision:number};
export function formativeKey(scope:InteractionScope|null|undefined){
  if(!scope?.viewerId||!scope.courseId||!Number.isInteger(scope.revision)||scope.revision<1)return null;
  return PREFIX+[scope.viewerId,scope.courseId,String(scope.revision)].map(encodeURIComponent).join(":");
}
type Store=Pick<Storage,"getItem"|"setItem"|"removeItem"|"key"|"length">;
function storeDefault(){try{return typeof window!=="undefined"?window.localStorage:undefined;}catch{return undefined;}}
const validKey=(k:string)=>k.length>0&&k.length<=400&&k!=="__proto__"&&k!=="constructor"&&k!=="prototype";
function selections(raw:unknown,checkbox:boolean){
 const result:Record<string,string|boolean>={};
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return result;
 for(const [key,v] of Object.entries(raw).slice(0,600)){
   if(validKey(key)&&(checkbox?typeof v==="boolean":typeof v==="string"&&v.length<=160))result[key]=v;
 }
 return result;
}
export function cleanFormativeState(raw:unknown):LearnFormativeState{
 const data=raw&&typeof raw==="object"?raw as Partial<LearnFormativeState>:{};
 return {polls:selections(data.polls,false) as Record<string,string>,decisions:selections(data.decisions,false) as Record<string,string>,checks:selections(data.checks,true) as Record<string,boolean>};
}
export function readFormativeState(scope:InteractionScope|null|undefined,storage:Store|undefined=storeDefault()){
 const key=formativeKey(scope);if(!storage||!key)return emptyFormativeState();
 try{return cleanFormativeState(JSON.parse(storage.getItem(key)??"{}"));}catch{return emptyFormativeState();}
}
export function writeFormativeState(scope:InteractionScope|null|undefined,state:LearnFormativeState,storage:Store|undefined=storeDefault()){
 const key=formativeKey(scope);if(!storage||!key)return;
 try{storage.setItem(key,JSON.stringify(cleanFormativeState(state)));}catch{/* storage unavailable */}
}
export function clearLearnFormativeState(storage:Store|undefined=storeDefault()){
 if(storage)try{for(let i=storage.length-1;i>=0;i--){const key=storage.key(i);if(key?.startsWith(PREFIX))storage.removeItem(key);}}catch{}
 // Generation-recovery tokens are session/account scoped too. They contain
 // no plaintext learning prompt, but must not survive account switching.
 if(typeof window!=="undefined")try{
   window.sessionStorage.removeItem("peebee_learn_active_gen_course_v1");
   window.sessionStorage.removeItem("peebee_learn_pending_generation_request_v1");
   for(let i=window.sessionStorage.length-1;i>=0;i--){const key=window.sessionStorage.key(i);if(key?.startsWith("peebee_learn_original_upload_v1:"))window.sessionStorage.removeItem(key);}
 }catch{}
}
export const checklistSelectionKey=(slideId:string,itemId:string)=>JSON.stringify([slideId,itemId]);
