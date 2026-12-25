import {hasTable} from "../../lib/schema.js";
/** Both room-based learning and diary writes must reflect the current physical location.
 * The visit remains open during transport. Safeguarding/incident routes deliberately
 * do not use this room-only guard. Optional pre-migration tables are safely omitted. */
export async function onsiteLocationGuard(){
 const checks:string[]=[];
 for(const table of ["sprouts_home_children","sprouts_transport_children"]){
  if(await hasTable(table))checks.push(`NOT EXISTS(SELECT 1 FROM ${table} tr WHERE tr.visit_id=v.id AND tr.school_id=v.school_id AND tr.environment=v.environment AND tr.state='boarded')`);
 }
 if(await hasTable("sprouts_outing_rehearsals"))checks.push("NOT EXISTS(SELECT 1 FROM sprouts_outing_rehearsals ot WHERE ot.visit_id=v.id AND ot.school_id=v.school_id AND ot.environment=v.environment AND ot.status='outbound')");
 return checks.length?checks.join(" AND "):"1=1";
}
