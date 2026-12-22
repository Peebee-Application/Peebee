# Circle physical cash records

This follow-on preserves the original #847 cash record history while separating physical cash from the digital SACCO finance ledger. No cash entry credits a wallet, creates a digital holding, funds a loan or participates in a digital share-out. It records claimed cash handovers, independently reviewed corrections and physical count snapshots, not custody, payment or settlement.

## Release controls

- Apply and verify 0229 (original cash), 0232 (digital finance and officer governance), and 0254 (cash environment and reconciliation) through the reviewed migration procedure. 0254 is an additive one-time migration; do not blindly reapply the ALTER statements.
- Existing unscoped cash records are quarantined as legacy_review. Admin can see their count, not silently attribute them to sandbox/live. Resolve any genuine historical records under a separately reviewed migration and evidence process.
- Admin → Settings → Clarion → Circle cash records enables persistent Sandbox only, with per-entry limit and correction option. Live cash is independently off by default and activation is not offered by this endpoint. Server Practice is denied. UI/local Practice stays simulated.
- Disable the sandbox flag to halt access without deleting records. Production activation requires explicit operating, privacy and accounting review, physical Android/TalkBack and multi-client tests. No production settings or data are touched by this change.

## Permissions and retry

- Active members see only their own records. Former members retain private historical statements and may request independently reviewed corrections, but may not submit new cash handovers.
- A Circle meeting admin is not automatically a finance officer: only current finance mandates (or eligible founder bootstrap) can see the review queue or reconcile. Own submissions cannot be reviewed by the same member. Review records are append-only, with a required evidence note.
- One canonical receipt/handover reference is unique per Circle and environment. Exact retry returns the original receipt, including after browser reload with a new request key; conflicting reuse returns 409. A private sessionStorage pending intent retains the original request before sending; exact correction retry is similarly deduplicated. This does not establish that a receipt is genuine.
- Member statement totals distinguish confirmed and pending amounts. Individual records are private. Corrections append a signed delta instead of replacing the original; review atomically prevents a negative confirmed total. Physical count snapshots separately record counted cash, reported confirmed/pending totals and discrepancy. They do not close digital financial cycles and are not claims of actual custody or proof.
- Cash recording and review remain outside live meeting discussion/agenda/minutes.

## Verified in disposable tests

Combined test: UGX 10,000 physical handover and UGX 500 pending remain separate from UGX 1,000 digital shares; digital loans cannot spend physical records; a UGX 500 digital loan blocks digital close until repaid, then digital share-out credits UGX 1,000 only; physical records remain unchanged. Record/review/correction/statement tests cover independent approval, replay, append-only and negative-floor races, former member access, reconciliation, and environment/Practice isolation. No real transactions, funds, contacts, provider requests or production database are used.

## Remaining scope

Physical cash accounting beyond handover records (cash disbursement, physical loans and share-outs, cash-in/out reconciliation to trusted external statements and custody evidence) is not enabled by these routes. A future operating model must establish responsible custodian, valid approved rules, evidence and exception handling before claiming a complete physical-cash SACCO ledger. The digital cycle remains distinct.
