export const GENERATION_CANCELLED="Generation stopped by learner.";
export const GENERATION_RETRY_MESSAGE="Course generation did not finish. You can retry the same course when capacity is available.";
export type JobRow=Record<string,unknown>;
export function generationPayload(row:JobRow):Record<string,any>{
 try{const p=JSON.parse(String(row.job_payload_json??"{}"));return p&&typeof p==="object"&&!Array.isArray(p)?p:{};}catch{return {};}
}
const timestamp=(value:unknown)=>typeof value==="string"?Date.parse(value.includes("T")?value:value.replace(" ","T")+"Z"):NaN;
export function preContentLifecycle(row:JobRow,lessonCount:number,now=Date.now()){
 const payload=generationPayload(row);
 const cancelled=Boolean(payload.cancelledAt)||row.error_message===GENERATION_CANCELLED;
 const lease=timestamp(row.running_lock_until);
 const liveLease=Number.isFinite(lease)&&lease>now;
 const age=now-timestamp(row.updated_at);
 const preContent=lessonCount===0&&typeof payload.runNonce==="string";
 const active=preContent&&(row.status==="queued"||row.status==="running")&&!cancelled;
 // A worker may be spending model time after a short lease expires. Do not
 // replay automatically. Only an explicit retry after a long quiet interval.
 const stalled=active&&!liveLease&&Number.isFinite(age)&&age>=15*60_000;
 const retryEligible=preContent&&!liveLease&&!!payload.typedInput&&Number(payload.retryCount??0)<1&&(row.status==="failed"||stalled);
 return {cancelled,cancelEligible:active,retryEligible,stalled,liveLease};
}
