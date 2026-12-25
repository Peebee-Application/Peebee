# Clarion Petitions — Operational Readiness, Incident Response & Pilot Activation Runbook

> **Release status:** Software implementation complete for isolated Practice & governance testing. **Live petition publication and signature collection remain FAIL-CLOSED** (`LIVE_PETITION_OPERATIONS_APPROVED = false` in `apps/api/src/clarion-petitions/service.ts` and `liveEnabled = false`, `liveCreationEnabled = false`, `liveSigningEnabled = false` by default in `clarion_petitions_config`).

---

## 1. D1 Migration Chain & Schema Readiness

Before activating any new environment or pilot, verify the additive D1 migration chain has been applied in order (never reapply already-applied migrations):

1. `apps/api/src/db/migrations/0246_clarion_petitions.sql` — core petitions, versions, evidence, signatures, amendments, reviews, packages, submissions, timeline, audit log, saved addresses, notices, and retention tables + uniqueness/guard triggers.
2. `apps/api/src/db/migrations/0341_clarion_petitions_governance.sql` — additive governance tables:
   - `clarion_petition_export_requests` (mandatory two-person restricted-register disclosure approval & revocation)
   - `clarion_petition_post_submission_requests` (documented post-submission authority correction/withdrawal request tracking)
   - `clarion_petition_authority_requests` (staff-reviewed authority directory addition requests)
   - `clarion_petition_reports` (lawful moderation & safeguarding reports)

**Hand-applied migration safety:** Per `AGENTS.md`, `isPetitionsSchemaReady()` and `isGovernanceSchemaReady()` check table existence via `tablesExist()`. Restricted register exports fail closed until `0341_clarion_petitions_governance.sql` is applied.

---

## 2. Mandatory Two-Person Restricted-Register Control

Ordinary organizer access does **not** permit single-person restricted signer register export:

1. **Request:** Organizer or authorized preparer submits `POST /v1/clarion/petitions/:id/export-requests` specifying purpose, confirmed recipient authority/office, and the exact full consented field scope of the petition version. Arbitrary receivers, different offices, and partial-field labels are rejected until a separate projection renderer is supported. The server generates an immutable package snapshot and computes `consent_snapshot_hash`.
2. **Independent Review:** A separately authorized admin with `settings.manage` who did **not** request/prepare the package reviews and approves (`POST /v1/admin/clarion/petitions/export-requests/:reqId/decide`). Self-approval is rejected server-side (`403 self_approval_forbidden`).
3. **Binding & Invalidation:** Approval is bound to `package_hash`, `version_id`, `recipient_authority_name`, `field_scope_json`, `consent_snapshot_hash`, and short-lived `expires_at`. Any material petition amendment, pre-submission correction, or pre-submission withdrawal automatically marks pending/approved requests `invalidated`.
4. **Short-Lived Nonpublic Download:** The authorized requester requests a short-lived HMAC token (`POST /v1/clarion/petitions/:id/export-requests/:reqId/download-link`) bound to `actorId`, `exportRequestId`, and `restrictedTokenEpoch`. Unauthenticated callers, wrong accounts, public links, revoked approvals, and expired tokens all fail closed (`403`). Missing governance tables also fail closed (`503`), including old restricted-download tokens. Formal handover is blocked unless this exact register and requester have an active independent approval.
5. **Public Summary Separation:** `public_summary` PDFs remain on a separate privacy-safe workflow containing aggregate counts and public timeline only — zero signer names, addresses, or phone numbers.

---

## 3. Incident-Response & Emergency-Stop Plan (Tested)

### Roles & Escalation
- **Accountable Incident Lead:** Peebee Operations / Platform Owner (or designated on-call Platform Admin).
- **Escalation Route:** On-call Admin → Platform Owner → Legal/Privacy Counsel (within 2 hours for suspected PII exposure or unauthorized export).
- **Independent Reactivation Approver:** A separately authenticated Admin/Owner (`reactivatedBy !== emergencyStopActivatedBy`) who did not trigger the emergency stop.

### Emergency-Stop Activation Procedure
1. Open **Admin → Settings → Clarion Petitions → Policy & Stop** (or call `POST /v1/admin/clarion/petitions/emergency-stop` with `{ active: true, reason }`).
2. **Immediate server-side effects:**
   - Sets `emergencyStopActive = true` in `clarion_petitions_config`.
   - Increments `restrictedTokenEpoch` (immediately invalidating all outstanding restricted PDF download tokens).
   - Revokes all `pending_approval` and `approved` rows in `clarion_petition_export_requests`.
   - Blocks (`503 emergency_stop_active`) all new publications, phone-code OTP issuance, new signing, restricted register views, export requests/approvals/downloads, and submission handovers.
3. **Preserved evidence & safe pathways:**
   - Never deletes, truncates, or rewrites signatures, consent snapshots, submissions, or audit logs.
   - Keeps read-only petition views, private signer receipt lookup (`POST /receipts/lookup`), signer withdrawals (`POST /receipts/:ref/withdraw`), and safeguarding/abuse reports (`POST /:id/report`) operational.

### Investigation, Rollback & Reactivation
1. **Restrict & Investigate:** Inspect `clarion_petition_audit_log`, `clarion_petition_export_requests`, and `clarion_petition_reports` to identify affected petitions, packages, and parties.
2. **Schema-Compatible Rollback:** If a code/configuration regression caused the incident, roll back Workers/Pages to the last known-safe Git commit on `main`. Never roll back or drop D1 tables containing immutable signatures, consent, or submission records; apply only additive fixes.
3. **Notification & Remediation:** Follow verified Ugandan Data Protection and Privacy Act obligations for any confirmed unauthorized disclosure.
4. **Owner-Authorized Reactivation:** After independent review, reconciliation, and passing regression tests, an **independent approver** submits `POST /v1/admin/clarion/petitions/emergency-stop` with `{ active: false, reason: "<investigation summary>", ownerConfirmation: "AUTHORIZE PETITION REACTIVATION" }`.

---

## 4. Owner Pilot Activation Checklist (Required Before Flipping Live Gate)

Do **not** set `LIVE_PETITION_OPERATIONS_APPROVED = true` until every item below is explicitly signed off by the owner:

- [ ] **Pilot Jurisdiction Selected:** Single limited Ugandan local authority (e.g., one municipal council or district office) explicitly approved for pilot.
- [ ] **Receiving Authority Written Confirmation:** Responsible office, jurisdiction, approved handover channel, accepted format, and required signer fields confirmed and recorded in Admin Authorities Directory with `confirmationEvidence` and `reviewedAt`.
- [ ] **Digital Assent / Format Profile Confirmed:** Legal format profile (`acceptsDigitalAssent`, `confirmationStatus = "confirmed"`) explicitly verified against the receiving authority's rules (e.g., Parliament Rule 31 / Local Government procedure).
- [ ] **Privacy & Retention Sign-Off:** Data disclosure notice, retention period (`retentionDays`), post-submission withdrawal/correction procedure, and PDPO compliance reviewed.
- [ ] **OTP Infrastructure Verified:** Live SMS gateway (`smsIsReal()`) tested on Ugandan carrier routes with rate limits active.
- [ ] **Moderation & Support Staffing Ready:** Named on-call reviewers for two-person export approval, shared-phone/assisted verification queue, evidence privacy moderation, and abuse reports.
- [ ] **D1 Migrations Applied:** Both `0246_clarion_petitions.sql` and `0341_clarion_petitions_governance.sql` verified on production D1.
- [ ] **Monitoring & Stop Conditions Defined:**
  - Monitoring owner assigned for daily review of `audit`, `reviews`, `moderation`, and `exports` queues.
  - Automatic stop conditions: any confirmed PII leak in public endpoints/PDFs, any single-person restricted export bypass, OTP abuse spike exceeding rate limits, or authority objection to digital assent format.
  - Measurable pilot exit criteria: 0 PII leaks, 100% two-person approval compliance on restricted exports, <24h triage on safeguarding reports, and verified end-to-end handover + honest acknowledgment tracking for at least one pilot petition.
