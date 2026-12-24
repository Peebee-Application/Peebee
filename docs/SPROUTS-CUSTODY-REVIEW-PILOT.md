# Sprouts custody concern review — synthetic pilot

Scope: Uganda pilot using fictional DEMO references. This is a safety restriction workflow, not a legal custody determination, identity verification, actual emergency procedure or authorization to release a real child.

- A currently verified guardian or current school owner may open a concern for an enrolled child (custody conflict, suspected coercion, or uncertain authority).
- An open or review-requested concern blocks all new pickup passes and all release attempts for that specific school and learner. Opening it revokes every outstanding pass atomically, without changing the historical guardian or collector roster. Database triggers also reject issuance/release from an older pilot worker during schema-cache rollout.
- The school owner reviews evidence and requests an independent Admin review of that exact case revision. An Admin with settings.manage must independently attest to the synthetic evidence; cannot clear alone or review their own request. Retaining the concern returns it to open. School and Admin decisions are auditable.
- Clearance of the restriction does not change legal authority, restore any old pass, remove an existing safeguarding hold, or release a child. Current prior-day verified collector approval, guardian's new occasion-specific consent and staff identity checks remain mandatory.
- Parents only see whether their own child's school pickup is restricted, not another guardian's identity, allegation or private evidence. Caregiver role does not access custody case records.
- New functionality is schema guarded, operates only in sandbox, and is not callable from Customer or Provider Practice. Real release is disabled independently.

Apply migration 0300_sprouts_custody_review.sql only in a disposable sandbox after 0296–0299. Confirm current migration numbering before release. No actual identity documents, custody disputes, law enforcement, school organizations, external alerts or payments are accessed. A real pilot requires local safeguarding and privacy review, separately verified authority, documented offline/emergency escalation and human oversight.
