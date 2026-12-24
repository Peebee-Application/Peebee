import {importJWK,SignJWT,type JWK} from 'jose';

/** Server-only provider contract; not a public route. Operational school media remains locked.
 * Cloudflare Stream live input HLS uses recording mode automatic and live-input recording
 * requireSignedURLs, not the legacy creator-stream public playback configuration.
 * https://developers.cloudflare.com/stream/stream-live/start-stream-live/
 * https://developers.cloudflare.com/stream/stream-live/watch-live-stream/
 */
export type SchoolPrivateCloudflareProvisioning={roomId:string;environment:'sandbox'|'live';operationalApproval:boolean;commissioningVerified:boolean;commissioningId:string;commissioningExpiresAt:number;recordingConsentVerified:boolean;retentionDays:number;allowedOrigins:string[]};
export function privateSchoolCloudflareInput(spec:SchoolPrivateCloudflareProvisioning,now=Math.floor(Date.now()/1000)){
 if(spec.environment!=='live'||!spec.operationalApproval||!spec.commissioningVerified||!spec.commissioningId||!Number.isSafeInteger(spec.commissioningExpiresAt)||spec.commissioningExpiresAt<=now||!spec.recordingConsentVerified||!Number.isInteger(spec.retentionDays)||spec.retentionDays<30||spec.retentionDays>1096||!spec.allowedOrigins.length||spec.allowedOrigins.some(origin=>!["peebee.online","www.peebee.online","app.peebee.online","learn.peebee.online","provider.peebee.online"].includes(origin))||!/^[a-zA-Z0-9_-]{1,100}$/.test(spec.roomId))return null;
 // Disabled creation is deliberate: separate verified commissioning must explicitly enable broadcast.
 return {enabled:false,meta:{name:`School classroom ${spec.roomId}`},recording:{mode:'automatic' as const,requireSignedURLs:true,allowedOrigins:[...new Set(spec.allowedOrigins)],hideLiveViewerCount:true},deleteRecordingAfterDays:spec.retentionDays,preferLowLatency:false};
}
export type SchoolPrivateMediaGrant={environment:'sandbox'|'live';operationalApproval:boolean;commissioningVerified:boolean;commissioningId:string;commissioningExpiresAt:number;provider:'private_cloudflare'|'licensed_education_player'|'private_conference'|'interactive_only';role:'student'|'teacher'|'owner'|'guardian';roomId:string;roomRevision:number;accountId:string;inputId:string;sessionEndsAt:number;providerInputVerified:boolean;requireSignedURLs:boolean;recordingConsentVerified:boolean;inputDomain:string};
export type SchoolPrivateCloudflareSigner={keyId:string;privateJwk:JWK;customerDomain:string;ttlSeconds:number};
const allowed=(g:SchoolPrivateMediaGrant|null,config:SchoolPrivateCloudflareSigner,now:number):g is SchoolPrivateMediaGrant=>!!g&&g.environment==='live'&&g.operationalApproval&&g.commissioningVerified&&!!g.commissioningId&&Number.isSafeInteger(g.commissioningExpiresAt)&&g.commissioningExpiresAt>now&&g.provider==='private_cloudflare'&&(g.role==='student'||g.role==='teacher')&&g.providerInputVerified&&g.requireSignedURLs&&g.recordingConsentVerified&&/^[a-f0-9]{32}$/i.test(g.inputId)&&g.inputDomain===config.customerDomain&&/^customer-[a-z0-9]+\.cloudflarestream\.com$/.test(config.customerDomain)&&/^[a-f0-9]{32}$/i.test(config.keyId)&&Number.isSafeInteger(config.ttlSeconds)&&config.ttlSeconds>=1&&config.ttlSeconds<=300&&Number.isSafeInteger(g.sessionEndsAt)&&g.sessionEndsAt>now&&Number.isSafeInteger(g.roomRevision)&&g.roomRevision>0&&!!g.roomId&&!!g.accountId;
const same=(a:SchoolPrivateMediaGrant,b:SchoolPrivateMediaGrant)=>a.roomId===b.roomId&&a.roomRevision===b.roomRevision&&a.accountId===b.accountId&&a.inputId===b.inputId&&a.role===b.role&&a.sessionEndsAt===b.sessionEndsAt&&a.inputDomain===b.inputDomain&&a.commissioningId===b.commissioningId&&a.commissioningExpiresAt===b.commissioningExpiresAt;
/** Signs an exact Cloudflare input, with a short expiry and no download grant/public fallback.
 * Caller's authorization must validate fresh roster + room + approved provider on both reads.
 * Sandbox cannot mint real playback credentials even if somebody has configured a key.
 * https://developers.cloudflare.com/stream/viewing-videos/securing-your-stream/
 */
export async function privateSchoolCloudflareViewer(authorize:()=>Promise<SchoolPrivateMediaGrant|null>,config:SchoolPrivateCloudflareSigner,now=()=>Math.floor(Date.now()/1000)){
 const initial=await authorize(),issuedAt=now();if(!allowed(initial,config,issuedAt))return null;
 const exp=Math.min(initial.sessionEndsAt,initial.commissioningExpiresAt,issuedAt+config.ttlSeconds);if(exp<=issuedAt)return null;
 try{
  const key=await importJWK(config.privateJwk,'RS256');
  const token=await new SignJWT({kid:config.keyId}).setProtectedHeader({alg:'RS256',kid:config.keyId}).setSubject(initial.inputId).setNotBefore(issuedAt-5).setExpirationTime(exp).sign(key);
  const fresh=await authorize();if(!allowed(fresh,config,now())||!same(initial,fresh)||exp<=now())return null;
  const root=`https://${config.customerDomain}/${token}`;
  return {provider:'private_cloudflare' as const,hlsUrl:`${root}/manifest/video.m3u8`,playerUrl:`${root}/iframe`,expiresAt:new Date(exp*1000).toISOString()};
 }catch{return null;}
}
