# Internal school progression decisions

The institutional calendar defines the intake and completed teaching period. A verified owner freezes exact required academic subjects, minimum percentage and optional individual exam pass requirement before teaching starts. Campus policies also specify explicit subject credit units and minimum reviewed credits. This is a school-configured internal calculation, not an awarding-body accreditation or a national automatically assumed grading rule.

The Admin progression switch defaults off. Once criteria have been frozen, an institution cannot bypass the independent decision through the old term-completion endpoint, even if optional UI tools are disabled. Existing admissions without a frozen policy retain prior behaviour.

## Reviewed lifecycle
1. For each admitted learner, include all scheduled formal exam sessions that contained that learner in the frozen roster for every required subject, including a learner subsequently removed from a cohort. Missing exams, missing/unfinished marks, pending corrections or unreviewed attendance block the decision. Cancelled sessions are not counted, but a required subject cannot quietly become complete without at least one properly reviewed exam.
2. Compute a transparent subject evidence summary with released marks, maxima, rule/revision, attendance revision, percent requirement and calculated internal credit evidence. An incomplete or unfinished period is never promoted. The recommendation is not an automated decision.
3. Current owner records the exact desired internal outcome and rationale. A different recommendation needs explicit override confirmation and documented reasons. A Campus credit-met outcome cannot override insufficient calculated credits.
4. Verified institutional examiner independently approves or rejects the exact proposal. A changed mark, attendance, exam or admission revision blocks approval; previous reviewed records are not overwritten.
5. Only the current owner who proposed the reviewed record finalizes it. Exact approved evidence is rechecked in the same atomic transaction as the internal admission's completion. No next-term admission, payment, certificate or external credential is automatically created.
6. The verified learner's own finalized internal term record remains privately readable after an admission is completed without restoring teaching, media or class access.

Scope: Foundations and Academy internal progression/support outcomes, Campus calculated credit evidence/credit review. Further curriculum programme and recognized accreditation/credential authority remain separate. Manual migration `0326_school_formal_progression.sql`. No real school operation, data, funds or credential activation is permitted in this sandbox release.
