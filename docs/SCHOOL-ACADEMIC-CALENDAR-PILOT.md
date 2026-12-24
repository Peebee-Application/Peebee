# Academic calendar and staggered school intakes

A school's own calendar brings together its institutional admissions and hybrid/onsite timetable. Sprouts can use ongoing care cycles; Foundations and Academy can use terms; Campus can use semesters or terms. Every stage also permits a custom period. The institution supplies the dates (UTC civil dates in this pilot); no national or partner calendar is assumed. Multiple reporting groups can share one stage and period label while keeping distinct, immutable intake labels, application windows and reporting dates. For example, an Academy could separate general opening, Senior One and Senior Five reporting without creating three unrelated academic calendars.

## Institutional flow
- A school owner creates the calendar for approved stages. A repeated identical request returns the same intake; contradictory dates for the same period or intake label are rejected. Close/reopen the application window with revision checks, keeping previously enrolled students and immutable dates.
- Admin may require the structured calendar per institution. Existing active applications, enrolments and future scheduled sessions must match an intake before activation. This setting is default off; existing legacy admissions and timetable routes remain compatible before migration.
- Applications and enrolment require the selected intake to be open within its registration window. Calendar-bound students cannot be timetabled before their reporting day or after the academic period ends. Repeating sessions use the same all-or-none checks for every occurrence. Removing the optional requirement does not change dates on already mapped intakes.
- Completion of a mapped term is blocked before its end. This is a status transition, not an automatic pass, promotion, transcript or credential. Formal progression and graduation have separate approval requirements.
- Billing still counts distinct formal enrolled learner references per institution, not attendance. Accepted roster quotes remain frozen; calendar reporting dates govern scheduled teaching sessions, not a change to the agreed billing basis. Adaptable reporting-date billing is a separate policy decision.
- No live school calendar, real student data, tuition, payments, accreditation or credential is created.

Manual D1 migration: `0319_school_academic_calendar.sql`. Do not apply live or enable school operations without authorization.
