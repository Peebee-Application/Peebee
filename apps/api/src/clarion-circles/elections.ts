import { hasLiveAuthorization } from "../sacco-live/authorization.js";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { getPlatformEnvironment, getSetting } from "../lib/settings.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { isAtomicAbort } from "../wallet/service.js";
import { requireActiveMembership, requireCircleAdmin, CircleMeetingError } from "./service.js";
import { circleElectionOffices, type CircleElectionOffice } from "@peebee/shared";

type Row = Record<string, unknown>;
const reject = (status:400|403|404|409|503, code:string, message:string):never => { throw new CircleMeetingError(status,code,message); };
const query = async (sql:string, args:unknown[]) => (await db.execute({sql,args:args as never[]})).rows as Row[];
const first = async (sql:string,args:unknown[]) => (await query(sql,args))[0];
const stmt = (sql:string,...args:unknown[]):DbStatement => ({sql,args});
async function atomic(statements:DbStatement[]) {
  try { await executeBatch(statements); } catch(error) {
    if(isAtomicAbort(error) || String(error).includes("UNIQUE")) reject(409,"election_changed","Election or membership changed. Refresh before trying again.");
    throw error;
  }
}
async function available() {
  if (inPractice() || !(await hasTable("clarion_circle_elections"))) return false;
  const env = await getPlatformEnvironment();
  return env === "sandbox"
    ? (await getSetting("clarion_circle_finance_enabled")) === "1"
    : (await getSetting("clarion_circle_finance_live_enabled")) === "1" && await hasLiveAuthorization("circle_finance");
}
async function activeEnv(): Promise<"sandbox" | "live"> {
  return (await getPlatformEnvironment()) === "sandbox" ? "sandbox" : "live";
}
async function gate(circleId:string,userId:string,admin=false) {
  if(!await available()) reject(503,"elections_unavailable","Elections require Circle finance to be enabled in this environment.");
  return admin?requireCircleAdmin(circleId,userId):requireActiveMembership(circleId,userId);
}
const guard = (circleId:string,userId:string,admin=false) => stmt(`SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id WHERE m.circle_id=? AND m.user_id=? AND m.status='active' AND c.status='active' ${admin?"AND m.role='admin'":""}) THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,circleId,userId);
const rosterGuard = (circleId:string,id:string) => stmt(`SELECT CASE WHEN NOT EXISTS(SELECT user_id FROM clarion_circle_members WHERE circle_id=? AND status='active' EXCEPT SELECT user_id FROM clarion_circle_election_roster WHERE election_id=?) AND NOT EXISTS(SELECT user_id FROM clarion_circle_election_roster WHERE election_id=? EXCEPT SELECT user_id FROM clarion_circle_members WHERE circle_id=? AND status='active') THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,circleId,id,id,circleId);
async function election(circleId:string,id:string) {
  const env = await activeEnv();
  const row=await first("SELECT * FROM clarion_circle_elections WHERE id=? AND circle_id=? AND environment=?",[id,circleId,env]);
  if(!row) return reject(404,"election_missing","Election not found.");
  return row;
}
export async function electionView(circleId:string,userId:string) {
  await gate(circleId,userId);
  const env = await activeEnv();
  const offices=await query(`SELECT o.office,o.user_id,COALESCE(u.name,'Circle member') name,o.election_id FROM clarion_circle_elected_offices o JOIN users u ON u.id=o.user_id JOIN clarion_circle_members m ON m.circle_id=o.circle_id AND m.user_id=o.user_id AND m.status='active' WHERE o.circle_id=? AND o.environment=? AND o.revoked_at IS NULL ORDER BY o.office`,[circleId,env]);
  const history=await query(`SELECT e.id,e.office,e.status,e.created_at,e.finished_at,e.winner_id,COALESCE(u.name,'Circle member') winner_name FROM clarion_circle_elections e LEFT JOIN users u ON u.id=e.winner_id WHERE e.circle_id=? AND e.environment=? AND e.status NOT IN ('nominations','voting') ORDER BY e.finished_at DESC LIMIT 30`,[circleId,env]);
  const active=await first("SELECT id,office,status,created_at FROM clarion_circle_elections WHERE circle_id=? AND environment=? AND status IN ('nominations','voting')",[circleId,env]);
  const canStart=await getSetting("clarion_circle_elections_enabled")==="1";
  if(!active) return {offices,history,canStart,election:null};
  const id=String(active.id);
  const candidates=await query("SELECT n.user_id,COALESCE(u.name,'Circle member') name,n.statement FROM clarion_circle_election_candidates n JOIN users u ON u.id=n.user_id WHERE n.election_id=? ORDER BY n.user_id",[id]);
  const counts=await first("SELECT (SELECT COUNT(*) FROM clarion_circle_election_roster WHERE election_id=?) electorate,(SELECT COUNT(*) FROM clarion_circle_election_ballots WHERE election_id=?) cast",[id,id]);
  const voted=!!await first("SELECT 1 FROM clarion_circle_election_ballots WHERE election_id=? AND voter_id=?",[id,userId]);
  // Neither members nor administrators can see individual ballots or an
  // interim tally. Only the overall turnout and completed winner are shown.
  return {offices,history,canStart,election:{...active,candidates,electorate:Number(counts?.electorate),cast:Number(counts?.cast),voted}};
}
export async function createElection(circleId:string,userId:string,office:CircleElectionOffice) {
  await gate(circleId,userId,true);
  if(await getSetting("clarion_circle_elections_enabled")!=="1")reject(503,"elections_disabled","New elections are disabled. Existing votes and offices are retained.");
  if(!circleElectionOffices.includes(office)) reject(400,"office","Invalid elected office.");
  const id=newId("cfe"),env=await activeEnv();
  await atomic([guard(circleId,userId,true),
    stmt("SELECT CASE WHEN EXISTS(SELECT 1 FROM settings WHERE key='clarion_circle_elections_enabled' AND value='1') THEN 1 ELSE json_extract('{}','abort_atomic_write') END"),
    stmt("INSERT INTO clarion_circle_elections(id,circle_id,environment,office,created_by) VALUES(?,?,?,?,?)",id,circleId,env,office,userId),
    stmt("INSERT INTO clarion_circle_election_roster(election_id,user_id) SELECT ?,user_id FROM clarion_circle_members WHERE circle_id=? AND status='active'",id,circleId),
    stmt("SELECT CASE WHEN (SELECT COUNT(*) FROM clarion_circle_election_roster WHERE election_id=?)>=2 THEN 1 ELSE json_extract('{}','abort_atomic_write') END",id)]);
  return {id};
}
export async function nominate(circleId:string,id:string,userId:string,statement:string) {
  await gate(circleId,userId);
  const e=await election(circleId,id);
  await atomic([guard(circleId,userId),rosterGuard(circleId,id),
    stmt(`INSERT INTO clarion_circle_election_candidates(election_id,user_id,statement)
      SELECT e.id,?,? FROM clarion_circle_elections e JOIN clarion_circle_election_roster r ON r.election_id=e.id AND r.user_id=?
      WHERE e.id=? AND e.circle_id=? AND e.environment=? AND e.status='nominations'
      AND NOT EXISTS(SELECT 1 FROM clarion_circle_elected_offices o WHERE o.circle_id=e.circle_id AND o.environment=e.environment AND o.user_id=? AND o.revoked_at IS NULL AND o.office<>e.office)`,userId,statement,userId,id,circleId,e.environment,userId),requireChangedRow]);
  return {nominated:true};
}
export async function startVoting(circleId:string,id:string,userId:string) {
  await gate(circleId,userId,true);
  const e=await election(circleId,id);
  await atomic([guard(circleId,userId,true),rosterGuard(circleId,id),
    stmt("UPDATE clarion_circle_elections SET status='voting' WHERE id=? AND circle_id=? AND environment=? AND status='nominations' AND EXISTS(SELECT 1 FROM clarion_circle_election_candidates WHERE election_id=?)",id,circleId,e.environment,id),requireChangedRow]);
  return {status:"voting"};
}
export async function vote(circleId:string,id:string,userId:string,candidateId:string|null) {
  await gate(circleId,userId);
  const e=await election(circleId,id);
  const prior=await first("SELECT candidate_id FROM clarion_circle_election_ballots WHERE election_id=? AND voter_id=?",[id,userId]);
  if(prior) {
    if(prior.candidate_id===candidateId) return {voted:true};
    return reject(409,"ballot_locked","Your ballot is already recorded.");
  }
  await atomic([guard(circleId,userId),rosterGuard(circleId,id),
    stmt(`INSERT INTO clarion_circle_election_ballots(election_id,voter_id,candidate_id)
      SELECT e.id,?,? FROM clarion_circle_elections e JOIN clarion_circle_election_roster r ON r.election_id=e.id AND r.user_id=? WHERE e.id=? AND e.circle_id=? AND e.environment=? AND e.status='voting' AND (? IS NULL OR EXISTS(SELECT 1 FROM clarion_circle_election_candidates WHERE election_id=e.id AND user_id=?))`,userId,candidateId,userId,id,circleId,e.environment,candidateId,candidateId),requireChangedRow]);
  return {voted:true};
}
export async function cancel(circleId:string,id:string,userId:string) {
  await gate(circleId,userId,true);
  const e=await election(circleId,id);
  await atomic([guard(circleId,userId,true),
    stmt("UPDATE clarion_circle_elections SET status='cancelled',finished_at=datetime('now') WHERE id=? AND circle_id=? AND environment=? AND status='nominations'",id,circleId,e.environment),requireChangedRow]);
  return {status:"cancelled"};
}
export async function finish(circleId:string,id:string,userId:string) {
  // Any active member may publish the deterministic result; an admin cannot
  // suppress a majority they dislike or choose a winner manually.
  await gate(circleId,userId);
  const e=await election(circleId,id);
  if(e.status==="published") return {status:"published",winnerId:e.winner_id};
  const tallySql=`SELECT b.candidate_id FROM clarion_circle_election_ballots b WHERE b.election_id=? AND b.candidate_id IS NOT NULL GROUP BY b.candidate_id HAVING COUNT(*)>(SELECT COUNT(*) FROM clarion_circle_election_roster WHERE election_id=?)/2`;
  const result=await first(tallySql,[id,id]);
  const winner=result?.candidate_id??null;
  if(winner===null) {
    const counts=await first("SELECT (SELECT COUNT(*) FROM clarion_circle_election_roster WHERE election_id=?) electorate,(SELECT COUNT(*) FROM clarion_circle_election_ballots WHERE election_id=?) cast",[id,id]);
    if(Number(counts?.cast)!==Number(counts?.electorate)) reject(409,"ballot_open","Wait for a majority or all members to vote. Members can abstain.");
  }
  await atomic([guard(circleId,userId),rosterGuard(circleId,id),
    stmt(`UPDATE clarion_circle_elections SET status='published',winner_id=?,finished_at=datetime('now') WHERE id=? AND circle_id=? AND environment=? AND status='voting'
      AND ((? IS NOT NULL AND ?=(${tallySql})) OR (? IS NULL AND NOT EXISTS(${tallySql}) AND (SELECT COUNT(*) FROM clarion_circle_election_ballots WHERE election_id=?)=(SELECT COUNT(*) FROM clarion_circle_election_roster WHERE election_id=?)))`,winner,id,circleId,e.environment,winner,winner,id,id,winner,id,id,id,id),requireChangedRow,
    ...(winner===null?[]:[stmt(`INSERT INTO clarion_circle_elected_offices(circle_id,environment,office,election_id,user_id)
      SELECT circle_id,environment,office,id,winner_id FROM clarion_circle_elections WHERE id=? AND status='published' AND winner_id IS NOT NULL
      ON CONFLICT(circle_id,environment,office) DO UPDATE SET election_id=excluded.election_id,user_id=excluded.user_id,revoked_at=NULL`,id)])]);
  return {status:"published",winnerId:winner};
}
