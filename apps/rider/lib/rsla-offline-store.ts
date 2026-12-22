import type { StageOfflineBootstrap,StageOfflineIntent,StageOfflineKind } from "@peebee/shared";
export type StageOfflineDraft={uuid:string;kind:StageOfflineKind;ownerUserId:string;stageId:string;state:"queued"|"syncing"|"rejected"|"received";intent?:StageOfflineIntent;remoteId?:string;remoteState?:string;message?:string;createdAt:string};
const prefix=(owner:string,stage:string)=>`peebee:rsla:offline:v1:sandbox:${encodeURIComponent(owner)}:${encodeURIComponent(stage)}:`;
export function cachedRslaBootstrap(storage:Storage,owner:string,stage:string):StageOfflineBootstrap|null{
 try{const v=JSON.parse(storage.getItem(prefix(owner,stage)+"bootstrap")??"null") as StageOfflineBootstrap|null;if(v?.ownerUserId===owner&&v.stageId===stage&&v.environment==="sandbox")return {...v,prospects:[]};}catch{}return null;
}
export function saveRslaBootstrap(storage:Storage,value:StageOfflineBootstrap){storage.setItem(prefix(value.ownerUserId,value.stageId)+"bootstrap",JSON.stringify({...value,prospects:[]}));}
export function readRslaOutbox(storage:Storage,owner:string,stage:string):StageOfflineDraft[]{
 try{const values=JSON.parse(storage.getItem(prefix(owner,stage)+"queue")??"[]") as unknown;if(!Array.isArray(values))return [];
 return values.filter((v):v is StageOfflineDraft=>!!v&&v.stageId===stage&&v.ownerUserId===owner&&typeof v.uuid==="string"&&["cash_contribution","cash_repayment","enrollment"].includes(v.kind)&&["queued","syncing","rejected","received"].includes(v.state)&&(!v.intent||(v.intent.ownerUserId===owner&&v.intent.stageId===stage&&v.intent.uuid===v.uuid&&v.intent.kind===v.kind)));
 }catch{return [];}
}
export function writeRslaOutbox(storage:Storage,owner:string,stage:string,drafts:StageOfflineDraft[]){storage.setItem(prefix(owner,stage)+"queue",JSON.stringify(drafts));}
export function enqueueRslaIntent(storage:Storage,input:StageOfflineIntent):StageOfflineDraft[]{
 const drafts=readRslaOutbox(storage,input.ownerUserId,input.stageId);
 if(drafts.some(d=>d.uuid===input.uuid))return drafts;
 const next=[...drafts,{uuid:input.uuid,kind:input.kind,ownerUserId:input.ownerUserId,stageId:input.stageId,state:"queued" as const,intent:input,createdAt:new Date().toISOString()}];
 writeRslaOutbox(storage,input.ownerUserId,input.stageId,next);return next;
}
export function patchRslaDraft(storage:Storage,owner:string,stage:string,uuid:string,patch:Partial<StageOfflineDraft>):StageOfflineDraft[]{
 const next=readRslaOutbox(storage,owner,stage).map(d=>d.uuid===uuid?{...d,...patch,uuid:d.uuid,ownerUserId:d.ownerUserId,stageId:d.stageId,kind:d.kind}:d);
 writeRslaOutbox(storage,owner,stage,next);return next;
}
export function discardRejectedRslaDraft(storage:Storage,owner:string,stage:string,uuid:string):StageOfflineDraft[]{
 const next=readRslaOutbox(storage,owner,stage).filter(d=>d.uuid!==uuid||d.state!=="rejected");writeRslaOutbox(storage,owner,stage,next);return next;
}
