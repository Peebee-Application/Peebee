import { db,executeBatch,requireChangedRow,type DbStatement } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { getSetting } from "../lib/settings.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { hasPeebeeRole } from "../auth/roles.js";
import { requireActiveMembership,requireCircleAdmin,CircleMeetingError } from "./service.js";
import { isAtomicAbort } from "../wallet/service.js";
type Row=Record<string,unknown>;
const fail=(status:400|403|404|409|503,code:string,message:string):never=>{throw new CircleMeetingError(status,code,message);};
const first=async(sql:string,args:unknown[]) => (await db.execute({sql,args:args as never[]})).rows[0] as Row|undefined;
const query=async(sql:string,args:unknown[]) => (await db.execute({sql,args:args as never[]})).rows;
const s=(sql:string,...args:unknown[]):DbStatement=>({sql,args});
/** The founder is bootstrap officer only while an active Circle admin. Any
 * further finance officer must accept an explicitly approved mandate. */
export const officerClause=(m:string)=>`${m}.role='admin' AND ((${m}.user_id=(SELECT created_by FROM clarion_circles WHERE id=${m}.circle_id) AND NOT EXISTS(SELECT 1 FROM clarion_circle_founder_revocations fr WHERE fr.circle_id=${m}.circle_id AND fr.user_id=${m}.user_id)) OR EXISTS(SELECT 1 FROM clarion_circle_finance_officers fo WHERE fo.circle_id=${m}.circle_id AND fo.user_id=${m}.user_id AND fo.revoked_at IS NULL))`;
export async function isFinanceOfficer(circleId:string,userId:string){
 return !!await first(`SELECT 1 FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id WHERE c.status='active' AND m.circle_id=? AND m.user_id=? AND m.status='active' AND ${officerClause("m")}`,[circleId,userId]);
}
export async function requireFinanceOfficer(circleId:string,userId:string){
 await requireCircleAdmin(circleId,userId);
 if(!await isFinanceOfficer(circleId,userId))fail(403,"finance_officer_required","An accepted finance officer mandate is required.");
}
async function available(){return !inPractice()&&await getSetting("clarion_circle_invites_enabled")==="1"&&await hasTable("clarion_circle_member_invitations");}
async function gate(){if(!await available())fail(503,"invites_disabled","Private Circle invitation workflow is unavailable.");}
async function atomic(statements:DbStatement[]){try{await executeBatch(statements);}catch(err){if(isAtomicAbort(err))fail(409,"changed","Invitation or officer authorization changed. Refresh.");throw err;}}
const officerGuard=(circleId:string,userId:string)=>s(`SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id WHERE c.status='active' AND m.circle_id=? AND m.user_id=? AND m.status='active' AND ${officerClause("m")}) THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,circleId,userId);
const adminGuard=(circleId:string,userId:string)=>s("SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id WHERE c.status='active' AND m.circle_id=? AND m.user_id=? AND m.status='active' AND m.role='admin') THEN 1 ELSE json_extract('{}','abort_atomic_write') END",circleId,userId);
export async function inbox(userId:string){
 if(!await available())return {enabled:false,invitations:[]};
 const invitations=await query(`SELECT i.id,i.circle_id,i.role,i.created_at,i.status,c.name circle_name,COALESCE(u.name,'Circle member') inviter_name FROM clarion_circle_member_invitations i JOIN clarion_circles c ON c.id=i.circle_id JOIN users u ON u.id=i.inviter_id WHERE i.target_id=? AND i.status='pending' AND c.status='active' ORDER BY i.created_at DESC`,[userId]);
 return {enabled:true,invitations};
}
export async function listInvites(circleId:string,actor:string){
 await gate();await requireCircleAdmin(circleId,actor);
 return {officer:await isFinanceOfficer(circleId,actor),invitations:await query(`SELECT i.id,i.role,i.status,i.created_at,COALESCE(u.name,'Member') target_name, (SELECT COUNT(*) FROM clarion_circle_invitation_approvals a JOIN clarion_circle_members m ON m.user_id=a.officer_id AND m.circle_id=i.circle_id AND m.status='active' AND ${officerClause("m")} WHERE a.invitation_id=i.id AND a.officer_id<>i.target_id) approvals FROM clarion_circle_member_invitations i JOIN users u ON u.id=i.target_id WHERE i.circle_id=? ORDER BY i.created_at DESC LIMIT 100`,[circleId])};
}
export async function invite(circleId:string,actor:string,code:string,role:"member"|"admin"){
 await gate();await requireCircleAdmin(circleId,actor);if(role==="admin")await requireFinanceOfficer(circleId,actor);
 // Account codes are shared intentionally by the invitee, never search phone/email or enumerate members.
 const target=await first("SELECT id FROM users WHERE account_code=? AND status='active'",[code.trim().toUpperCase()]);
 if(!target||target.id===actor||!await hasPeebeeRole(String(target.id),"customer"))fail(404,"invite_target","No eligible recipient for that account code.");
 const targetId=String(target!.id);
 const member=await first("SELECT role,status FROM clarion_circle_members WHERE circle_id=? AND user_id=?",[circleId,targetId]);
 if(member?.status==="active"&&(role==="member"||await isFinanceOfficer(circleId,targetId)))fail(409,"already_member","Recipient already has this access.");
 const previous=await first("SELECT id,role FROM clarion_circle_member_invitations WHERE circle_id=? AND target_id=? AND status='pending'",[circleId,targetId]);
 if(previous){if(previous.role!==role)fail(409,"pending_invitation","Resolve the existing invitation first.");return {id:previous.id,status:"pending"};}
 const id=newId("cfi");
 await atomic([role==="admin"?officerGuard(circleId,actor):adminGuard(circleId,actor),
 s("INSERT INTO clarion_circle_member_invitations(id,circle_id,inviter_id,target_id,role) VALUES(?,?,?,?,?)",id,circleId,actor,targetId,role),
 ...(role==="admin"?[s("INSERT INTO clarion_circle_invitation_approvals(invitation_id,officer_id) VALUES(?,?)",id,actor)]:[])]);
 return {id,status:"pending"};
}
export async function approveInvite(circleId:string,id:string,actor:string){
 await gate();await requireFinanceOfficer(circleId,actor);
 const invitation=await first("SELECT * FROM clarion_circle_member_invitations WHERE id=? AND circle_id=? AND role='admin' AND status='pending'",[id,circleId]);if(!invitation)fail(404,"invitation_missing","Pending mandate not found.");if(invitation!.target_id===actor)fail(403,"self_mandate","The recipient cannot approve their own mandate.");
 await atomic([officerGuard(circleId,actor),s("INSERT OR IGNORE INTO clarion_circle_invitation_approvals(invitation_id,officer_id) SELECT id,? FROM clarion_circle_member_invitations WHERE id=? AND circle_id=? AND role='admin' AND status='pending' AND target_id<>?",actor,id,circleId,actor)]);
 return {approved:true};
}
export async function revokeInvite(circleId:string,id:string,actor:string){
 await gate();await requireCircleAdmin(circleId,actor);
 await atomic([adminGuard(circleId,actor),s("UPDATE clarion_circle_member_invitations SET status='revoked',responded_at=datetime('now') WHERE id=? AND circle_id=? AND status='pending'",id,circleId),requireChangedRow]);
 return {status:"revoked"};
}
export async function respondInvite(id:string,userId:string,accept:boolean){
 await gate();
 const invitation=await first("SELECT * FROM clarion_circle_member_invitations WHERE id=? AND target_id=?",[id,userId]);if(!invitation)return fail(404,"invitation_missing","Invitation not found.");
 if(invitation.status==="accepted"&&accept)return {status:"accepted",circleId:invitation.circle_id};
 if(invitation.status!=="pending")fail(409,"invitation_closed","Invitation no longer pending.");
 if(!accept){await atomic([s("UPDATE clarion_circle_member_invitations SET status='declined',responded_at=datetime('now') WHERE id=? AND target_id=? AND status='pending'",id,userId),requireChangedRow]);return {status:"declined"};}
 if(!await hasPeebeeRole(userId,"customer"))fail(403,"customer_required","An active customer account is required.");
 const circleId=String(invitation.circle_id),actor=String(invitation.inviter_id),admin=invitation.role==="admin";
 // First additional officer: one active founder/officer may issue the mandate.
 // Once two or more officers exist, distinct current officers must approve.
 // Re-evaluate in the same write, preventing parallel bootstrap invitations.
 const mandate=admin?`AND (SELECT COUNT(*) FROM clarion_circle_invitation_approvals a JOIN clarion_circle_members m ON m.user_id=a.officer_id AND m.circle_id=i.circle_id AND m.status='active' AND ${officerClause("m")} WHERE a.invitation_id=i.id AND a.officer_id<>i.target_id)>=CASE WHEN (SELECT COUNT(*) FROM clarion_circle_members m WHERE m.circle_id=i.circle_id AND m.status='active' AND ${officerClause("m")})<2 THEN 1 ELSE 2 END`:"";
 await atomic([admin?officerGuard(circleId,actor):adminGuard(circleId,actor),
 s(`UPDATE clarion_circle_member_invitations AS i SET status='accepted',responded_at=datetime('now') WHERE id=? AND target_id=? AND status='pending' AND EXISTS(SELECT 1 FROM users WHERE id=? AND status='active') ${mandate}`,id,userId,userId),requireChangedRow,
 // Member invites never downgrade a pre-existing admin.
 s(`INSERT INTO clarion_circle_members(id,circle_id,user_id,role,status,joined_at,removed_at,removed_by) VALUES(?,?,?,?, 'active',datetime('now'),NULL,NULL) ON CONFLICT(circle_id,user_id) DO UPDATE SET role=CASE WHEN clarion_circle_members.role='admin' AND clarion_circle_members.status='active' THEN 'admin' ELSE excluded.role END,status='active',removed_at=NULL,removed_by=NULL`,newId("cm"),circleId,userId,admin?"admin":"member"),
 ...(admin?[s("INSERT INTO clarion_circle_finance_officers(circle_id,user_id,invitation_id) VALUES(?,?,?) ON CONFLICT(circle_id,user_id) DO UPDATE SET invitation_id=excluded.invitation_id,mandated_at=datetime('now'),revoked_at=NULL",circleId,userId,id)]:[])]);
 return {status:"accepted",circleId};
}
