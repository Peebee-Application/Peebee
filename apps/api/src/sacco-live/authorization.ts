import { sandboxDuty } from "./sandbox-scope.js";
import { z } from "zod";
import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";

export const liveProducts=["circle_finance","circle_cash","stage_digital"] as const;
export type LiveProduct=typeof liveProducts[number];
export const evidenceKeys=["operatingAuthorization","providerSafeguards","custodySeparation","sandboxAcceptance","productionSchema","recoveryProcedure"] as const;
export type EvidenceKey=typeof evidenceKeys[number];
const reference=z.string().trim().min(5).max(300);
export const evidenceSchema=z.object({
 operatingAuthorization:reference,providerSafeguards:reference,custodySeparation:reference,
 sandboxAcceptance:reference,productionSchema:reference,recoveryProcedure:reference,
}).strict();
export async function hasLiveAuthorization(product:LiveProduct):Promise<boolean>{
  if(!await hasTable("sacco_live_authorizations"))return false;
  const row=(await db.execute({sql:"SELECT evidence,proposed_by,approved_by FROM sacco_live_authorizations WHERE product=? AND status='approved' AND approved_by IS NOT NULL AND approved_by<>proposed_by LIMIT 1",args:[product]})).rows[0];
  if(!row||sandboxDuty(String(row.proposed_by))||sandboxDuty(String(row.approved_by)))return false;
  try{return evidenceSchema.safeParse(JSON.parse(String(row.evidence))).success;}catch{return false;}
}
