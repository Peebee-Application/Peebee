/** Native purchase is only a transport for Google Play. No entitlement is
 * granted here, and a Practice session must never invoke the bridge. */
export type PlayConfig = {purchaseAvailable:boolean;recoveryAvailable:boolean;productId:string|null;accountBinding:string|null;durationDays:number|null;packageName?:string;autoRenews:false};
export type PlayQuote = {formattedPrice:string;priceMicros:string;currency:string};
export type PlayReceipt = {state:"pending"}|{state:"purchased";purchaseToken:string};
type NativeBridge={getPlatform?:()=>string;isNativePlatform?:()=>boolean;isPluginAvailable?:(name:string)=>boolean;nativePromise?:(plugin:string,method:string,input:object)=>Promise<unknown>;nativeCallback?:(plugin:string,method:string,input:object,callback:()=>void)=>unknown};
export function getLearnPlayBridge(bridge:NativeBridge|undefined,practice:boolean){
 if(practice||bridge?.getPlatform?.()!=="android"||bridge.isNativePlatform?.()!==true||!bridge.isPluginAvailable?.("PeebeeLearnBilling")||!bridge.nativePromise)return null;
 return bridge;
}
export function validPlayConfig(config:PlayConfig|null):config is PlayConfig&{productId:string;accountBinding:string;durationDays:number}{
 return !!config?.recoveryAvailable&&config.packageName==="online.peebee.customer"&&config.autoRenews===false&&typeof config.productId==="string"&&/^[a-z0-9][a-z0-9._-]{0,119}$/.test(config.productId)&&typeof config.accountBinding==="string"&&/^[a-f0-9]{64}$/.test(config.accountBinding)&&Number.isInteger(config.durationDays)&&config.durationDays!>=1&&config.durationDays!<=365;
}
export function samePlayConfig(a:PlayConfig|null,b:PlayConfig|null){
 return validPlayConfig(a)&&validPlayConfig(b)&&a.productId===b.productId&&a.accountBinding===b.accountBinding&&a.durationDays===b.durationDays;
}
export async function playQuote(bridge:NativeBridge,config:PlayConfig):Promise<PlayQuote>{
 if(!validPlayConfig(config)||!config.purchaseAvailable)throw new Error("Play checkout is not available.");
 const result=await bridge.nativePromise!("PeebeeLearnBilling","quote",{productId:config.productId,accountBinding:config.accountBinding}) as Partial<PlayQuote>;
 if(typeof result?.formattedPrice!=="string"||!result.formattedPrice.trim()||typeof result.priceMicros!=="string"||!/^\d{1,18}$/.test(result.priceMicros)||Number(result.priceMicros)<=0||typeof result.currency!=="string"||!/^[A-Z]{3}$/.test(result.currency))throw new Error("Google Play price is unavailable.");
 return {formattedPrice:result.formattedPrice,priceMicros:result.priceMicros,currency:result.currency};
}
export async function playReceipts(bridge:NativeBridge,config:PlayConfig):Promise<PlayReceipt[]>{
 if(!validPlayConfig(config))throw new Error("Play recovery is not available.");
 const result=await bridge.nativePromise!("PeebeeLearnBilling","receipts",{productId:config.productId,accountBinding:config.accountBinding}) as {receipts?:unknown[]};
 if(!Array.isArray(result?.receipts)||result.receipts.length>20)throw new Error("Google Play receipts could not be checked.");
 return result.receipts.map(value=>{
  const r=value as Partial<{state:string;purchaseToken:string}>;
  if(r?.state==="pending")return {state:"pending"};
  if(r?.state==="purchased"&&typeof r.purchaseToken==="string"&&r.purchaseToken.length>=8&&r.purchaseToken.length<=4096)return {state:"purchased",purchaseToken:r.purchaseToken};
  throw new Error("Google Play receipt could not be checked.");
 });
}
export async function openPlayPurchase(bridge:NativeBridge,displayed:PlayConfig,current:PlayConfig,quote:PlayQuote,confirmed:boolean){
 if(!confirmed||!samePlayConfig(displayed,current)||!current.purchaseAvailable)throw new Error("Learn pass configuration changed. Review it again.");
 // A pending or completed but unverified purchase must be recovered instead
 // of launching a second purchase. Native query filters exact account and SKU.
 if((await playReceipts(bridge,current)).length)throw new Error("An existing Play purchase needs verification. Restore it instead.");
 await bridge.nativePromise!("PeebeeLearnBilling","purchase",{productId:current.productId,accountBinding:current.accountBinding,...quote,confirm:true});
}
