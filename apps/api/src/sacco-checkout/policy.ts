import { db, type DbStatement } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";

export type SaccoProduct = "circle" | "stage";
export type CheckoutMode = "off" | "cash" | "digital" | "both";
export type CheckoutRail = "cash" | "digital";
export type CheckoutSnapshot = { mode: CheckoutMode | null; version: string };
export const GLOBAL_SCOPE = "*";

// Rider 'cash' means external, non-custodial cash OR external MoMo records.
// Never classify an external MoMo receipt as verified digital settlement.
export function supportedModes(product: SaccoProduct): readonly CheckoutMode[] {
  return product === "circle" ? ["off","cash","digital","both"] : ["off","cash"];
}
export function permits(mode: CheckoutMode | null, rail: CheckoutRail): boolean {
  return mode === null || mode === "both" || mode === rail;
}
// A group or cycle may narrow the product-wide capability but never broaden it.
export function effectiveMode(global: CheckoutMode | null, override: CheckoutMode | null): CheckoutMode | null {
  if (global === null) return override;
  if (override === null) return global;
  const cash=permits(global,"cash")&&permits(override,"cash");
  const digital=permits(global,"digital")&&permits(override,"digital");
  return cash&&digital?"both":cash?"cash":digital?"digital":"off";
}
async function schemaState():Promise<"absent"|"partial"|"ready"> {
  // Unlike optional display-only schema probes, a database outage must not
  // look like an unconfigured financial policy. Do not cache absence.
  const {rows}=await db.execute(`SELECT 'policy' AS kind,name FROM pragma_table_info('sacco_checkout_policy')
    UNION ALL SELECT 'acceptance' AS kind,name FROM pragma_table_info('sacco_checkout_acceptances')`);
  if(!rows.length)return "absent";
  return ["revision","product","scope_id","mode"].every(name=>rows.some(r=>r.kind==="policy"&&r.name===name))
    && ["record_id","policy_version","mode","rail"].every(name=>rows.some(r=>r.kind==="acceptance"&&r.name===name))?"ready":"partial";
}
export async function checkoutSchemaReady() {return await schemaState()==="ready";}
const scopeIds=(groupId:string,cycleId?:string)=>[GLOBAL_SCOPE,groupId,cycleId?"cycle:"+cycleId:""];
export async function checkoutSnapshot(product:SaccoProduct,groupId:string,cycleId?:string):Promise<CheckoutSnapshot|null>{
  if(inPractice())return null;
  const platform=await db.execute("SELECT value FROM settings WHERE key='platform_environment'");
  if(platform.rows[0]?.value!=="sandbox")return null;
  const schema=await schemaState();
  if(schema==="absent")return null; // compatible with the deployed pre-migration schema
  if(schema!=="ready")throw new Error("SACCO checkout migration incomplete; new contributions must pause");
  const scopes=scopeIds(groupId,cycleId);
  const result=await db.execute({
    sql:`SELECT p.scope_id,p.mode,p.revision FROM sacco_checkout_policy p
         WHERE p.product=? AND p.scope_id IN (?,?,?) AND p.revision=(SELECT MAX(q.revision) FROM sacco_checkout_policy q WHERE q.product=p.product AND q.scope_id=p.scope_id)`,
    args:[product,...scopes],
  });
  const scoped=scopes.map(id=>result.rows.find(r=>r.scope_id===id));
  const mode=scoped.reduce<CheckoutMode|null>((m,r)=>effectiveMode(m,(r?.mode??null) as CheckoutMode|null),null);
  return {mode,version:scoped.map(r=>Number(r?.revision??0)).join(":")};
}
export async function checkoutPolicy(product:SaccoProduct,groupId:string,cycleId?:string){
  return (await checkoutSnapshot(product,groupId,cycleId))?.mode??null;
}
export async function checkoutAllowed(product:SaccoProduct,groupId:string,rail:CheckoutRail,cycleId?:string){
  return !(product==="stage"&&rail==="digital")&&permits(await checkoutPolicy(product,groupId,cycleId),rail);
}
// A policy change, including an inherit/reset, invalidates a prepared snapshot.
// Check inside the same atomic write as the first contribution intent.
export function checkoutGuard(product:SaccoProduct,groupId:string,cycleId:string|undefined,snapshot:CheckoutSnapshot|null):DbStatement[]{
  if(!snapshot)return [];
  const scopes=scopeIds(groupId,cycleId);
  return [{sql:`SELECT CASE WHEN EXISTS(SELECT 1 FROM settings WHERE key='platform_environment' AND value='sandbox')
    AND (SELECT COALESCE(MAX(CASE WHEN scope_id=? THEN revision END),0)||':'||COALESCE(MAX(CASE WHEN scope_id=? THEN revision END),0)||':'||COALESCE(MAX(CASE WHEN scope_id=? THEN revision END),0)
    FROM sacco_checkout_policy WHERE product=?)=? THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,args:[...scopes,product,snapshot.version]}];
}
export function acceptanceStatement(product:SaccoProduct,groupId:string,cycleId:string,userId:string,recordId:string,rail:CheckoutRail,snapshot:CheckoutSnapshot|null):DbStatement[]{
  if(!snapshot?.mode)return [];
  return [{sql:"INSERT INTO sacco_checkout_acceptances(product,record_id,group_id,cycle_id,user_id,policy_version,mode,rail) VALUES(?,?,?,?,?,?,?,?)",args:[product,recordId,groupId,cycleId,userId,snapshot.version,snapshot.mode,rail]}];
}
