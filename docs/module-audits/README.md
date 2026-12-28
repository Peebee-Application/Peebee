# Module audit and review register

This is the repeatable audit process for reviewing Peebee services as individual offerings. An audit records evidence and release decisions; it does not itself authorize a deployment, change production settings, or certify security.

## Register

| Module | Boundary | Baseline | Review | Report |
| --- | --- | --- | --- | --- |
| Concierge | Customer shopping list → rider shopping → delivery → settlement | `376935b1b66f29a6afcfc4dea3c110bd712fefda` | Six findings addressed in code; local retest recorded; release gates remain | [Audit](concierge/README.md), [remediation](concierge/remediation.md) |
| Peebee Care | Patient discovery & booking → facility confirmation → queue; Phase 2 clinical gated OFF | `codex/peebee-care` | Phase 1 & 2 implemented with integration tests; regulatory approvals & D1 migration pending | [Audit](care.md) |

## Procedure

1. Fetch origin, read collaboration and applicable AGENTS instructions, record the exact commit and date, and create an isolated task worktree. Preserve unrelated work.
2. Define the service promise, actors, entry points, data, completion condition, and exclusions. Identify shared foundations separately from optional product modules.
3. Trace customer, provider, merchant, and staff journeys through actual frontend → API → database → money movements. Include creation, recovery, cancellation, refunds, support, and completion.
4. Inventory every operational rule. For each, trace storage in settings, validation, Admin UI, activity logging, and safe default. Record missing links rather than assuming a setting exists because the frontend has a control.
5. Review isolation: parent/child switches, direct API access, hidden versus inactive UI, old bookmarks, ongoing jobs, module combinations, provider availability, and Live/Practice separation. Distinguish global operational switches from per-app presentation.
6. Review authorization, sensitive fields and uploads, state transitions, retry/concurrency behaviour, payment consent, funding, payouts, reversals, and reconciliation. Use local synthetic accounts and disposable databases for probes.
7. Run relevant existing tests and small reproductions. Record commands, environment, actual outcomes, limitations, and evidence files. A test name or source comment is not proof of behaviour. Do not claim a production outcome from a fixture or mock.
8. Review usability on mobile and desktop, including screenshots, errors, loading, empty/offline states, field colour rules, accessibility, and account recovery. If this has not been exercised, explicitly leave the visual review unverified.
9. Review schema rollout, background work, integration readiness, monitoring, support recovery, and clean-main/preflight deployment requirements. Check new-column fallbacks; do not apply migrations during an audit.
10. Publish a report with prioritized findings and a reproducible evidence trail. Commit and push the audit, open a PR, and record the review outcome. Remediation is tracked separately with acceptance criteria and verification evidence.

## Evidence and finding rules

- **Reproduced:** observed in a named local/runtime probe, with inputs and outputs recorded.
- **Source-confirmed:** demonstrated by a specific code path, with repository-relative file and line references pinned to the audit commit.
- **Unverified:** evidence or environment is unavailable; neither a pass nor a confirmed defect.
- **Product decision:** a choice that must be resolved by the product owner; do not invent an operating policy.
- Severity: **P0** immediate critical exposure; **P1** blocks reliable launch or threatens money/state integrity; **P2** material correctness, isolation, policy, or usability defect; **P3** minor improvement. Assign severity to the demonstrated consequence, not a hypothetical worst case.
- Each finding needs an ID, severity, evidence class, trigger, expected and actual behaviour, affected actors, impact, proposed correction, acceptance criteria, and status.
- Track stages independently: scoped → source review → local verification → visual review → operational verification → remediation → retest → release review. Completing documentation does not complete the other stages.
- Use stable IDs across follow-ups. A finding closes only when a linked change and relevant retest demonstrate its acceptance criteria. Preserve the original evidence and append review decisions.

## Required report structure

Record scope and baseline; verdict; stage status; service/dependency map; journey matrix; Admin control matrix; switch/isolation matrix; findings; test log; schema and operational checklist; prioritized remediation; and a dated review log. Use the Concierge report as the first worked example, updating the procedure when later audits expose missing checks.
