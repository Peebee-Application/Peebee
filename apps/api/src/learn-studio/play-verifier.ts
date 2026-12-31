/**
 * Google Play Developer API verification for the fixed-term Deep Learn product.
 * Official contract: https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.productsv2
 * No external requests run unless an explicit gated receipt handler calls this
 * client. No user-provided URL, product, price, account ID or purchase state is
 * trusted. Never log tokens, service-account secrets, or Google response bodies.
 */
import {importPKCS8,SignJWT} from "jose";
export const PEEBEE_PLAY_PACKAGE="online.peebee.customer";
export type PlayProduct={productId:string;durationDays:number};
export type VerifiedPlayPurchase={orderId:string;accountBinding:string;productId:string;completedAt:string;startsAt:string;expiresAt:string;durationDays:number;consumed:boolean;acknowledged:boolean};
export type PlayVerification={state:"purchased";receipt:VerifiedPlayPurchase}|{state:"pending"|"canceled"|"invalid"|"unavailable"};
export type VerifiedPlayCoursePurchase={orderId:string;accountBinding:string;productId:string;completedAt:string;consumed:boolean;acknowledged:boolean};
export type PlayCourseVerification={state:"purchased";receipt:VerifiedPlayCoursePurchase}|{state:"pending"|"canceled"|"invalid"|"unavailable"};
type Obj=Record<string,unknown>;
const asObj=(v:unknown):Obj|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Obj:null;
export function configuredPlayProduct():PlayProduct|null{
 const productId=process.env.LEARN_PLAY_DEEP_PRODUCT_ID?.trim()??"";
 const durationDays=Number(process.env.LEARN_PLAY_DEEP_DURATION_DAYS??0);
 return /^[a-z0-9][a-z0-9._-]{0,119}$/.test(productId)&&Number.isInteger(durationDays)&&durationDays>=1&&durationDays<=365?{productId,durationDays}:null;
}
const credentials=()=>({email:process.env.LEARN_PLAY_SERVICE_ACCOUNT_EMAIL?.trim()??"",privateKey:(process.env.LEARN_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY??"").replace(/\\n/g,"\n"),bindingSecret:process.env.LEARN_PLAY_ACCOUNT_BINDING_SECRET??""});
export function playPublisherCredentialsConfigured(){
 const c=credentials();return /^[^\s@]+@[^\s@]+\.gserviceaccount\.com$/.test(c.email)&&c.privateKey.includes("BEGIN PRIVATE KEY")&&c.bindingSecret.length>=32;
}
export function playPublisherConfigured(){
 return playPublisherCredentialsConfigured()&&!!configuredPlayProduct();
}
const hex=(data:ArrayBuffer)=>Array.from(new Uint8Array(data),b=>b.toString(16).padStart(2,"0")).join("");
export async function playAccountBinding(userId:string,bindingSecret=credentials().bindingSecret){
 if(bindingSecret.length<32||!userId)throw Error("Play account binding is unavailable.");
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(bindingSecret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return hex(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode("peebee-learn-play-account:v1:"+userId)));
}
export function validPurchaseToken(token:unknown):token is string{
 return typeof token==="string"&&token.length>=8&&token.length<=4096&&!/[\s\u0000-\u001F\u007F]/.test(token);
}
export async function hashPlayToken(token:string){return hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)));}
/** Accept only the exact one-item, account-bound purchased product.
 * Rejects test purchases unless allowTestPurchases is explicitly enabled by admin.
 * Fail closed on absent or unfamiliar fields.
 */
export function parsePlayCoursePurchase(raw:unknown,productId:string,expectedBinding:string,now=Date.now(),options?:{allowTestPurchases?:boolean}):PlayCourseVerification{
 const data=asObj(raw),state=asObj(data?.purchaseStateContext)?.purchaseState;
 if(!data||(!options?.allowTestPurchases&&data.testPurchaseContext!==undefined)||!expectedBinding||data.obfuscatedExternalAccountId!==expectedBinding||!Array.isArray(data.productLineItem)||data.productLineItem.length!==1)return {state:"invalid"};
 const line=asObj(data.productLineItem[0]),offer=asObj(line?.productOfferDetails);
 if(line?.productId!==productId||offer?.rentOfferDetails!==undefined||offer?.preorderOfferDetails!==undefined||offer?.quantity!==1)return {state:"invalid"};
 if(state==="PENDING")return {state:"pending"};
 if(state==="CANCELLED"||offer?.refundableQuantity===0)return {state:"canceled"};
 if(state!=="PURCHASED"||offer?.refundableQuantity!==1||typeof data.orderId!=="string"||!data.orderId.trim()||data.orderId.length>200||typeof data.purchaseCompletionTime!=="string")return {state:"invalid"};
 const consumed=offer.consumptionState==="CONSUMPTION_STATE_CONSUMED";
 if(!consumed&&offer.consumptionState!=="CONSUMPTION_STATE_YET_TO_BE_CONSUMED")return {state:"invalid"};
 const acknowledged=data.acknowledgementState==="ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";
 if(!acknowledged&&data.acknowledgementState!=="ACKNOWLEDGEMENT_STATE_PENDING")return {state:"invalid"};
 const completed=Date.parse(data.purchaseCompletionTime);
 if(!Number.isFinite(completed)||completed<=0||completed>now+120_000)return {state:"invalid"};
 return {state:"purchased",receipt:{orderId:data.orderId,accountBinding:expectedBinding,productId,completedAt:new Date(completed).toISOString(),consumed,acknowledged}};
}
export function parsePlayPurchase(raw:unknown,product:PlayProduct,expectedBinding:string,now=Date.now(),options?:{allowTestPurchases?:boolean}):PlayVerification{
 if(!Number.isInteger(product.durationDays)||product.durationDays<1||product.durationDays>365)return {state:"invalid"};
 const base=parsePlayCoursePurchase(raw,product.productId,expectedBinding,now,options);
 if(base.state!=="purchased")return base;
 const completed=Date.parse(base.receipt.completedAt);
 return {state:"purchased",receipt:{...base.receipt,startsAt:base.receipt.completedAt,expiresAt:new Date(completed+product.durationDays*86_400_000).toISOString(),durationDays:product.durationDays}};
}
type Fetcher=typeof fetch;
export type PlayPublisherClient={
 verify:(purchaseToken:string,product:PlayProduct,binding:string,options?:{allowTestPurchases?:boolean})=>Promise<PlayVerification>;
 consume:(purchaseToken:string,product:PlayProduct)=>Promise<boolean>;
 verifyProduct?:(purchaseToken:string,productId:string,binding:string,options?:{allowTestPurchases?:boolean})=>Promise<PlayCourseVerification>;
 consumeProduct?:(purchaseToken:string,productId:string)=>Promise<boolean>;
};
async function oauthAccess(request:Fetcher){
 const c=credentials();if(!playPublisherCredentialsConfigured())throw Error("Play publisher unavailable");
 const signing=await importPKCS8(c.privateKey,"RS256");
 const assertion=await new SignJWT({scope:"https://www.googleapis.com/auth/androidpublisher"}).setProtectedHeader({alg:"RS256",typ:"JWT"}).setIssuer(c.email).setAudience("https://oauth2.googleapis.com/token").setIssuedAt().setExpirationTime("10m").sign(signing);
 const resp=await request("https://oauth2.googleapis.com/token",{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
   headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion})});
 if(!resp.ok)throw Error("Play publisher authorization unavailable");
 const response=asObj(await resp.json());if(typeof response?.access_token!=="string"||!response.access_token||response.access_token.length>10000)throw Error("Play publisher authorization unavailable");
 return response.access_token;
}
export function createPlayPublisherClient(request:Fetcher=fetch):PlayPublisherClient{
 const api="https://androidpublisher.googleapis.com/androidpublisher/v3/applications/"+PEEBEE_PLAY_PACKAGE+"/purchases/";
 async function fetchRaw(token:string){
   const access=await oauthAccess(request);
   const response=await request(api+"productsv2/tokens/"+encodeURIComponent(token),{headers:{Authorization:`Bearer ${access}`},redirect:"error",signal:AbortSignal.timeout(12000)});
   if(response.status===404||response.status===410)return {kind:"invalid" as const};
   if(!response.ok)return {kind:"unavailable" as const};
   return {kind:"ok" as const,raw:await response.json()};
 }
 async function consumeBySku(token:string,productId:string){
   if(!validPurchaseToken(token)||!/^[a-z0-9][a-z0-9._-]{0,119}$/.test(productId))return false;
   try{
     const access=await oauthAccess(request);
     const response=await request(api+"products/"+encodeURIComponent(productId)+"/tokens/"+encodeURIComponent(token)+":consume",{method:"POST",headers:{Authorization:`Bearer ${access}`},redirect:"error",signal:AbortSignal.timeout(12000)});
     return response.ok;
   }catch{return false;}
 }
 return {
   async verify(token,product,binding,options){
     if(!validPurchaseToken(token)||!product||!binding)return {state:"invalid"};
     try{
       const r=await fetchRaw(token);
       if(r.kind!=="ok")return {state:r.kind};
       return parsePlayPurchase(r.raw,product,binding,Date.now(),options);
     }catch{return {state:"unavailable"};}
   },
   async consume(token,product){
     if(!validPurchaseToken(token)||configuredPlayProduct()?.productId!==product.productId)return false;
     return consumeBySku(token,product.productId);
   },
   async verifyProduct(token,productId,binding,options){
     if(!validPurchaseToken(token)||!/^[a-z0-9][a-z0-9._-]{0,119}$/.test(productId)||!binding)return {state:"invalid"};
     try{
       const r=await fetchRaw(token);
       if(r.kind!=="ok")return {state:r.kind};
       return parsePlayCoursePurchase(r.raw,productId,binding,Date.now(),options);
     }catch{return {state:"unavailable"};}
   },
   consumeProduct:consumeBySku,
 };
}
