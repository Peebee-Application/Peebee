import { getPaymentAdapter, type DbPaymentStatus } from "../payments/service.js";
import type { PlatformEnvironment } from "../lib/settings.js";

// The existing real-provider verification shape does not prove the collection
// beneficiary or provider environment. No live external SACCO rail is ready.
// Preserve pending records for independent reconciliation, rather than
// converting ambiguous receipts to money or allowing a second collection.
export function externalSaccoRailReady(environment:PlatformEnvironment,provider?:string):boolean {
  return environment==="sandbox"&&(!provider||provider.endsWith("_mock"));
}
export async function checkSaccoCollectionStatus(input:{
  environment:PlatformEnvironment;provider:string;providerRef:string|null;createdAt:string;amount:number;
}):Promise<DbPaymentStatus> {
  if(!externalSaccoRailReady(input.environment,input.provider))return "unknown";
  if(!input.providerRef)return "unknown";
  const adapter=getPaymentAdapter(input.provider);
  if(!adapter)return "unknown";
  // The same shared Peebee payment adapter, restricted to explicit simulation.
  // Mock references can demonstrate state recovery, never real provider proof.
  const result=await adapter.checkStatus(input.providerRef,input.createdAt,"collection");
  if(result.status==="PENDING")return "pending";
  if(result.status==="INDETERMINATE")return "unknown";
  if(result.transactionReference!==input.providerRef)return "unknown";
  if(result.verification){
    if(result.verification.reference!==input.providerRef)return "unknown";
    if(result.status==="SUCCEEDED"&&
      (result.verification.amount!==input.amount||result.verification.currency?.toUpperCase()!=="UGX"))return "unknown";
  }
  return result.status==="SUCCEEDED"?"successful":result.status==="FAILED"?"failed":"unknown";
}
