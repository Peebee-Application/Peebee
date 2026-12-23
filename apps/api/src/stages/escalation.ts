import { peebeeRolePredicate } from "../auth/roles.js";
import { db, executeBatch } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import { getPlatformEnvironment, getVslaSettings } from "../lib/settings.js";
import { notifyUser } from "../lib/webpush.js";

type Overdue = {
  id: string;
  member_id: string;
  kind: "contribution" | "repayment";
};

async function findOverdueContributions(hours: number): Promise<Overdue[]> {
  const offline=await hasTable("stage_offline_cash_intents");
  const res = await db.execute({
    sql: `SELECT c.id, c.member_id
          FROM stage_contributions c JOIN stages s ON s.id = c.stage_id
          JOIN users u ON u.id = c.member_id AND u.status = 'active'
          WHERE c.status = 'pending' AND c.escalated_at IS NULL
            AND s.status = 'active' AND s.approval_status = 'approved' AND s.id NOT GLOB 'prac_*'
            ${offline?"AND NOT EXISTS (SELECT 1 FROM stage_offline_cash_intents WHERE record_id=c.id)":""}
            AND c.created_at <= datetime('now', ?)`,
    args: [`-${hours} hours`],
  });
  return (res.rows as unknown as Omit<Overdue, "kind">[]).map((r) => ({ ...r, kind: "contribution" as const }));
}

async function findOverdueRepayments(hours: number): Promise<Overdue[]> {
  const offline=await hasTable("stage_offline_cash_intents");
  const res = await db.execute({
    sql: `SELECT r.id, l.member_id
          FROM stage_repayments r
          JOIN stage_loans l ON l.id = r.loan_id
          JOIN users u ON u.id = l.member_id AND u.status = 'active'
          JOIN stages s ON s.id = l.stage_id
          WHERE r.status = 'pending' AND r.escalated_at IS NULL
            AND s.status = 'active' AND s.approval_status = 'approved' AND s.id NOT GLOB 'prac_*'
            ${offline?"AND NOT EXISTS (SELECT 1 FROM stage_offline_cash_intents WHERE record_id=r.id)":""}
            AND r.created_at <= datetime('now', ?)`,
    args: [`-${hours} hours`],
  });
  return (res.rows as unknown as Omit<Overdue, "kind">[]).map((r) => ({ ...r, kind: "repayment" as const }));
}

/** Send a private, amount-free reminder for an unconfirmed external record. */
export async function sweepStageEscalations(): Promise<{ escalated: number }> {
  const settings = await getVslaSettings();
  if (!settings.cashRemindersEnabled || await getPlatformEnvironment() !== "live") return { escalated: 0 };
  const [contributions, repayments] = await Promise.all([
    findOverdueContributions(settings.unconfirmedIntentEscalationHours),
    findOverdueRepayments(settings.unconfirmedIntentEscalationHours),
  ]);
  const overdue = [...contributions, ...repayments];

  let escalated = 0;
  for (const item of overdue) {
    const table = item.kind === "contribution" ? "stage_contributions" : "stage_repayments";
    const claim = await db.execute({
      sql: `UPDATE ${table} SET escalated_at = datetime('now') WHERE id = ? AND status = 'pending' AND escalated_at IS NULL
              AND EXISTS (SELECT 1 FROM settings WHERE key = 'vsla_cash_reminders_enabled' AND value = '1')
              AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'platform_environment' AND value = 'sandbox')`,
      args: [item.id],
    });
    if (!claim.rowsAffected) continue;
    escalated += 1;
    await notifyUser(item.member_id, {
      title: "Still waiting on confirmation",
      body: "Open Stage Savings to review your pending confirmation.",
      url: "/savings",
      tag: `stage-intent-${item.id}`,
    }).catch(() => {});
  }

  return { escalated };
}

type OverdueLoan = { id: string; cycle_id: string; days_overdue: number };

/** Applies each cycle's configured fine types to loans still overdue on
 * repayment, catching up whatever's due since the last sweep (so a
 * "daily" fine still lands correctly even if this only ran every few
 * hours) without ever double-charging. Each application is an ordinary
 * stage_transactions row (type='fine'), same as contributions/repayments
 * — no money moves, it's a record the group's officers act on. */
export async function sweepStageFines(): Promise<{ applied: number }> {
  if (!(await getVslaSettings()).scheduledFinesEnabled || await getPlatformEnvironment() !== "live") return { applied: 0 };
  const overdueRes = await db.execute({
    sql: `SELECT l.id, l.cycle_id,
                 CAST(julianday('now') - julianday(l.due_date) AS INTEGER) AS days_overdue
          FROM stage_loans l JOIN stages s ON s.id = l.stage_id
          WHERE l.status = 'disbursed' AND l.due_date < date('now')
            AND s.status = 'active' AND s.approval_status = 'approved' AND s.id NOT GLOB 'prac_*'
          LIMIT 100`,
    args: [],
  });
  const overdueLoans = overdueRes.rows as unknown as OverdueLoan[];
  let applied = 0;

  for (const loan of overdueLoans) {
    const fineTypesRes = await db.execute({
      sql: "SELECT id, name, schedule, amount FROM stage_fine_types WHERE cycle_id = ?",
      args: [loan.cycle_id],
    });
    const fineTypes = fineTypesRes.rows as unknown as { id: string; name: string; schedule: string; amount: number }[];
    if (fineTypes.length === 0) continue;

    for (const fine of fineTypes) {
      const expectedCount =
        fine.schedule === "flat"
          ? loan.days_overdue > 0
            ? 1
            : 0
          : fine.schedule === "daily"
            ? loan.days_overdue
            : fine.schedule === "weekly"
              ? Math.floor(loan.days_overdue / 7)
              : Math.floor(loan.days_overdue / 30);
      if (expectedCount <= 0) continue;

      const narrative = `Fine: ${fine.name}`;
      const existingRes = await db.execute({
        sql: "SELECT COUNT(*) AS n FROM stage_transactions WHERE type = 'fine' AND related_id = ? AND narrative = ?",
        args: [loan.id, narrative],
      });
      const existingCount = Number((existingRes.rows[0] as unknown as { n: number } | undefined)?.n) || 0;
      const toApply = Math.min(365, expectedCount - existingCount);
      if (toApply <= 0) continue;

      const changes = await executeBatch(
        Array.from({ length: toApply }, (_, offset) => ({
          sql: `INSERT INTO stage_transactions (id, stage_id, cycle_id, member_id, type, amount, narrative, related_id)
                SELECT ?, l.stage_id, l.cycle_id, l.member_id, 'fine', f.amount, ?, l.id
                FROM stage_loans l JOIN stage_fine_types f ON f.cycle_id = l.cycle_id
                WHERE l.id = ? AND f.id = ? AND f.amount = ? AND f.schedule = ? AND f.name = ?
                  AND l.status = 'disbursed' AND l.due_date < date('now')
                  AND EXISTS (SELECT 1 FROM settings WHERE key = 'vsla_scheduled_fines_enabled' AND value = '1')
                  AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'platform_environment' AND value = 'sandbox')
                  AND ? = (SELECT COUNT(*) FROM stage_transactions
                    WHERE type = 'fine' AND related_id = l.id AND narrative = ?)`,
          args: [newId("stxn"), narrative, loan.id, fine.id, fine.amount, fine.schedule, fine.name,
            existingCount + offset, narrative],
        })),
      );
      applied += changes.reduce((total, count) => total + count, 0);
    }
  }

  return { applied };
}

/** Resolve elections and assign existing members atomically. Only ballots
 * from current eligible riders for current eligible nominees count. */
export async function sweepElectionSessions(): Promise<{ closed: number }> {
  const dueRes = await db.execute({
    sql: `SELECT id, stage_id FROM stage_election_sessions
          WHERE status = 'voting' AND voting_deadline < datetime('now')`,
    args: [],
  });
  const dueSessions = dueRes.rows as unknown as { id: string; stage_id: string }[];
  const voterRole = await peebeeRolePredicate("voter", "rider");
  const candidateRole = await peebeeRolePredicate("candidate", "rider");
  const due = `SELECT 1 FROM stage_election_sessions session
    WHERE session.id = ? AND session.status = 'voting' AND session.voting_deadline < datetime('now')`;
  let closed = 0;

  for (const session of dueSessions) {
    const counts = await executeBatch([
      {
        sql: `UPDATE stage_officer_elections AS election
              SET status = 'resolved', resolved_at = datetime('now'), winner_rider_id = (
                SELECT tally.candidate_rider_id FROM (
                  SELECT vote.candidate_rider_id, COUNT(*) AS ballots,
                         RANK() OVER (ORDER BY COUNT(*) DESC) AS position
                  FROM stage_officer_votes vote
                  JOIN stage_officer_nominations nomination
                    ON nomination.election_id = vote.election_id AND nomination.candidate_rider_id = vote.candidate_rider_id
                  JOIN stage_members vm ON vm.stage_id = election.stage_id AND vm.rider_id = vote.voter_rider_id
                    AND vm.status = 'active' AND vm.joined_at <= vote.created_at
                  JOIN stage_members cm ON cm.stage_id = election.stage_id AND cm.rider_id = vote.candidate_rider_id
                    AND cm.status = 'active' AND cm.joined_at <= nomination.created_at
                  JOIN users voter ON voter.id = vm.rider_id AND voter.status = 'active'
                  JOIN users candidate ON candidate.id = cm.rider_id AND candidate.status = 'active'
                  JOIN riders vr ON vr.user_id = voter.id AND vr.verified = 1
                    AND (vr.stage_id IS NULL OR vr.stage_id = election.stage_id)
                  JOIN riders cr ON cr.user_id = candidate.id AND cr.verified = 1
                    AND (cr.stage_id IS NULL OR cr.stage_id = election.stage_id)
                  JOIN stages stage ON stage.id = election.stage_id AND stage.status = 'active' AND stage.approval_status = 'approved'
                  WHERE vote.election_id = election.id AND ${voterRole} AND ${candidateRole}
                  GROUP BY vote.candidate_rider_id
                ) tally WHERE tally.position = 1
                GROUP BY tally.position HAVING COUNT(*) = 1
              )
              WHERE session_id = ? AND status = 'open' AND EXISTS (${due})`,
        args: [session.id, session.id],
      },
      {
        sql: `UPDATE stage_members AS member SET role = 'member'
              WHERE stage_id = ? AND status = 'active' AND EXISTS (${due})
                AND EXISTS (
                  SELECT 1 FROM stage_officer_elections election
                  WHERE election.session_id = ? AND election.stage_id = member.stage_id
                    AND election.role = member.role AND election.winner_rider_id <> member.rider_id
                )`,
        args: [session.stage_id, session.id, session.id],
      },
      {
        sql: `UPDATE stage_members AS member SET role = (
                SELECT role FROM stage_officer_elections election
                WHERE election.session_id = ? AND election.stage_id = member.stage_id
                  AND election.winner_rider_id = member.rider_id
                ORDER BY election.id LIMIT 1
              )
              WHERE stage_id = ? AND status = 'active' AND EXISTS (${due})
                AND EXISTS (
                  SELECT 1 FROM stage_officer_elections election
                  WHERE election.session_id = ? AND election.stage_id = member.stage_id
                    AND election.winner_rider_id = member.rider_id
                )`,
        args: [session.id, session.stage_id, session.id, session.id],
      },
      {
        sql: `UPDATE stage_election_sessions SET status = 'closed' WHERE id = ? AND EXISTS (${due})`,
        args: [session.id, session.id],
      },
    ]);
    if (counts[3] === 0) continue;
    closed += 1;
    const adminRes = await db.execute({ sql: "SELECT group_admin_id FROM stages WHERE id = ?", args: [session.stage_id] });
    const groupAdminId = adminRes.rows[0]?.group_admin_id;
    if (typeof groupAdminId === "string") {
      await notifyUser(groupAdminId, {
        title: "Election results ready",
        body: "Voting has closed. Open Stage Savings to review the results.",
        url: `/savings/${session.stage_id}/elections`,
        tag: `stage-election-closed-${session.id}`,
      }).catch(() => {});
    }
  }

  return { closed };
}
