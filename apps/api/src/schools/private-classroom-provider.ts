/** A dedicated account/token is required; the creator-video account is not an implicit school media provider.
 * Never return ingest keys or provider responses to callers, including on error.
 */
type LiveInput = {
  uid?: string;
  enabled?: boolean;
  meta?: { name?: string };
  playback?: {hls?: string};
  recording?: {mode?: string; requireSignedURLs?: boolean; allowedOrigins?: string[]; hideLiveViewerCount?: boolean};
  deleteRecordingAfterDays?: number;
};
export type SchoolInputBinding = {inputId:string; roomId:string; customerDomain:string};
export type SchoolInputPolicy = SchoolInputBinding & {allowedOrigins:string[]; retentionDays:number};

async function requestInput(inputId:string, update?:{enabled:false}):Promise<LiveInput|null> {
  const account=process.env.SCHOOL_CLOUDFLARE_STREAM_ACCOUNT_ID;
  const token=process.env.SCHOOL_CLOUDFLARE_STREAM_API_TOKEN;
  if (!account || !/^[a-f0-9]{32}$/i.test(account) || !token || !/^[a-f0-9]{32}$/i.test(inputId)) return null;
  const abort=new AbortController();
  const timer=setTimeout(()=>abort.abort(),8000);
  try {
    const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/stream/live_inputs/${inputId}`,{
      method:update?'PUT':'GET', redirect:'manual', signal:abort.signal,
      headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
      ...(update?{body:JSON.stringify(update)}:{}),
    });
    if(!response.ok) return null;
    const envelope=await response.json() as {success?:boolean;result?:LiveInput};
    return envelope.success === true && envelope.result?.uid===inputId ? envelope.result : null;
  }catch{return null;}finally{clearTimeout(timer);}
}

function matches(input:LiveInput|null,binding:SchoolInputBinding):input is LiveInput {
  return !!input && input.uid===binding.inputId && input.meta?.name===`School classroom ${binding.roomId}`
    && /^customer-[a-z0-9]+\.cloudflarestream\.com$/.test(binding.customerDomain)
    && input.playback?.hls===`https://${binding.customerDomain}/${binding.inputId}/manifest/video.m3u8`;
}

/** Verify actual provider settings, not just an input identifier or a requester's assertion. */
export async function verifySchoolInput(policy:SchoolInputPolicy):Promise<boolean> {
  const input=await requestInput(policy.inputId);
  if(!matches(input,policy) || input.enabled!==true || input.recording?.mode!=='automatic'
    || input.recording.requireSignedURLs!==true || input.recording.hideLiveViewerCount!==true
    || input.deleteRecordingAfterDays!==policy.retentionDays) return false;
  const actual=input.recording.allowedOrigins;
  return Array.isArray(actual) && actual.length>0 && policy.allowedOrigins.length>0
    && actual.every(origin=>policy.allowedOrigins.includes(origin))
    && policy.allowedOrigins.every(origin=>actual.includes(origin));
}

/** Stop is repeatable; it only succeeds after provider read-back confirms disabled.
 * Recorded assets and existing tokens need separate retention/revocation controls.
 */
export async function stopSchoolInput(binding:SchoolInputBinding):Promise<boolean>{
  const existing=await requestInput(binding.inputId);
  if(!matches(existing,binding))return false;
  if(existing.enabled===false)return true;
  await requestInput(binding.inputId,{enabled:false});
  const fresh=await requestInput(binding.inputId);
  return matches(fresh,binding)&&fresh.enabled===false;
}
