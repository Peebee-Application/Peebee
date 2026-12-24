# Shared timetable and rotating cohorts for academic schools

This is a sandbox-only shared foundation for Foundations, Academy and Campus, with Sprouts care remaining separate. It uses the existing school and class records and synthetic academic admissions, not a second school directory or course checkout.

- Admin configures the simultaneous on-site capacity separately from total institution enrolment. A school can admit more virtual/hybrid students than can physically attend at once; physical reservations must fit the Admin-approved capacity and individual classroom seats.
- School creates fictional rooms and rotation cohorts inside an existing academic class. Each member comes from an active, stage- and model-matched academic admission; one active rotation group per learner per class. Changing cohort membership advances its revision.
- A single scheduled lesson can include one or more on-site and one or more online cohorts. On a later date the cohorts may rotate; virtual-only learners attend online lessons but can be scheduled for on-site exams, practicals or activity sessions.
- Each scheduled event freezes the current eligible cohort roster, exact attendance mode, start/end and reserved seat counts. Atomic insertion checks the current cohort revisions, class capacity, physical room exclusivity, simultaneous campus capacity at every relevant overlapping start boundary, and learner clashes across the same institution. Cancelled events free capacity without erasing the snapshot; room changes cannot strand future sessions.
- Session planning is not actual live class streaming, attendance, exam certification, educational approval or financial settlement. The learner identity remains fictional; there is no cross-school matching or external messaging/school contact. Actual teacher scheduling/permissions, recurring timetable templates, session delivery, attendance, parent views and records require the next scoped implementation and operational readiness checks.

Manual migration 0309_school_academic_timetable.sql after 0296–0308 (where present). Verify active migration reservations before release, keep sandbox and Practice isolation, preserve all existing course and AI Learn flows.

## Weekly recurring sessions (synthetic pilot)

The provider timetable can preview a weekly series for the selected class,
room and cohort attendance pattern (up to 16 occurrences per request). Each
occurrence is seven UTC days after the previous one; the preview shows exact
UTC dates, seat counts and availability, so schedules outside Uganda must
account for local clock changes. Rotating cohorts can configure a different
pattern on each weekday. One-off exams, activities and practical work remain
available independently.

Preview is read-only. Confirmation revalidates every occurrence against the
same authoritative current roster, class, room, school capacity and learner
overlap rules. A single atomic SQL statement writes all occurrences or none;
a later date conflict or stale roster cannot leave a partially booked series.
Each session has its own immutable snapshot and audit entry and can be
cancelled individually. This uses existing migration 0303; no new migration,
commercial access, streaming, child records or production enablement.
