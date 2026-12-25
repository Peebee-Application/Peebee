-- Migration 0347: Widen Schools & Sprouts tables from sandbox-only CHECK(environment='sandbox')
-- to CHECK(environment IN ('sandbox','live')) while preserving all columns, indexes, triggers, and existing rows.
PRAGMA foreign_keys=OFF;

-- 1. Temporarily drop triggers referencing rebuilt tables
DROP TRIGGER IF EXISTS academic_attendance_create;
DROP TRIGGER IF EXISTS academic_attendance_immutable_scope;
DROP TRIGGER IF EXISTS academic_attendance_update;
DROP TRIGGER IF EXISTS campus_research_final_gate;
DROP TRIGGER IF EXISTS campus_research_final_record;
DROP TRIGGER IF EXISTS campus_research_plan_audit;
DROP TRIGGER IF EXISTS campus_research_plan_create;
DROP TRIGGER IF EXISTS campus_research_plan_initial;
DROP TRIGGER IF EXISTS campus_research_plan_no_delete;
DROP TRIGGER IF EXISTS campus_research_plan_scope;
DROP TRIGGER IF EXISTS campus_research_plan_transition;
DROP TRIGGER IF EXISTS campus_research_submission_audit;
DROP TRIGGER IF EXISTS campus_research_submission_create;
DROP TRIGGER IF EXISTS campus_research_submission_initial;
DROP TRIGGER IF EXISTS campus_research_submission_no_delete;
DROP TRIGGER IF EXISTS campus_research_submission_review;
DROP TRIGGER IF EXISTS campus_research_submission_scope;
DROP TRIGGER IF EXISTS classroom_commissioning_audit_no_delete;
DROP TRIGGER IF EXISTS classroom_commissioning_audit_no_update;
DROP TRIGGER IF EXISTS classroom_commissioning_changed;
DROP TRIGGER IF EXISTS classroom_commissioning_created;
DROP TRIGGER IF EXISTS classroom_commissioning_no_delete;
DROP TRIGGER IF EXISTS classroom_commissioning_scope;
DROP TRIGGER IF EXISTS classroom_commissioning_transition;
DROP TRIGGER IF EXISTS school_academic_account_binding_immutable;
DROP TRIGGER IF EXISTS school_academic_account_invited;
DROP TRIGGER IF EXISTS school_academic_account_transition;
DROP TRIGGER IF EXISTS school_admission_created;
DROP TRIGGER IF EXISTS school_admission_transition;
DROP TRIGGER IF EXISTS school_calendar_consistent_period;
DROP TRIGGER IF EXISTS school_calendar_immutable_intake;
DROP TRIGGER IF EXISTS school_calendar_intake_created;
DROP TRIGGER IF EXISTS school_calendar_intake_status;
DROP TRIGGER IF EXISTS school_campus_admission_guard;
DROP TRIGGER IF EXISTS school_campus_cohort_subject_guard;
DROP TRIGGER IF EXISTS school_campus_programme_change;
DROP TRIGGER IF EXISTS school_campus_programme_create;
DROP TRIGGER IF EXISTS school_campus_programme_first;
DROP TRIGGER IF EXISTS school_campus_programme_no_delete;
DROP TRIGGER IF EXISTS school_campus_programme_review;
DROP TRIGGER IF EXISTS school_campus_programme_scope;
DROP TRIGGER IF EXISTS school_campus_progression_match;
DROP TRIGGER IF EXISTS school_campus_registration_change;
DROP TRIGGER IF EXISTS school_campus_registration_create;
DROP TRIGGER IF EXISTS school_campus_registration_first;
DROP TRIGGER IF EXISTS school_campus_registration_no_delete;
DROP TRIGGER IF EXISTS school_campus_registration_review;
DROP TRIGGER IF EXISTS school_campus_registration_scope;
DROP TRIGGER IF EXISTS school_classroom_readiness_changed;
DROP TRIGGER IF EXISTS school_classroom_readiness_created;
DROP TRIGGER IF EXISTS school_classroom_readiness_scope;
DROP TRIGGER IF EXISTS school_contract_preview_cancel;
DROP TRIGGER IF EXISTS school_contract_preview_change;
DROP TRIGGER IF EXISTS school_contract_preview_fixed_terms;
DROP TRIGGER IF EXISTS school_contract_preview_start;
DROP TRIGGER IF EXISTS school_cycle_preview_advance;
DROP TRIGGER IF EXISTS school_cycle_preview_decision;
DROP TRIGGER IF EXISTS school_cycle_preview_fixed_snapshot;
DROP TRIGGER IF EXISTS school_cycle_preview_quote;
DROP TRIGGER IF EXISTS school_exam_result_changed;
DROP TRIGGER IF EXISTS school_exam_result_created;
DROP TRIGGER IF EXISTS school_exam_result_scope;
DROP TRIGGER IF EXISTS school_exam_rules_immutable;
DROP TRIGGER IF EXISTS school_guardian_invited;
DROP TRIGGER IF EXISTS school_guardian_not_self;
DROP TRIGGER IF EXISTS school_guardian_scope;
DROP TRIGGER IF EXISTS school_guardian_transition;
DROP TRIGGER IF EXISTS school_interim_report_immutable;
DROP TRIGGER IF EXISTS school_interim_report_no_delete;
DROP TRIGGER IF EXISTS school_lesson_plan_changed;
DROP TRIGGER IF EXISTS school_lesson_plan_created;
DROP TRIGGER IF EXISTS school_lesson_plan_scope;
DROP TRIGGER IF EXISTS school_lesson_response_immutable;
DROP TRIGGER IF EXISTS school_lesson_version_immutable;
DROP TRIGGER IF EXISTS school_lesson_version_no_delete;
DROP TRIGGER IF EXISTS school_private_participant_immutable;
DROP TRIGGER IF EXISTS school_private_room_closed;
DROP TRIGGER IF EXISTS school_private_room_commissioning_scope;
DROP TRIGGER IF EXISTS school_private_room_no_delete;
DROP TRIGGER IF EXISTS school_private_room_opened;
DROP TRIGGER IF EXISTS school_private_room_scope;
DROP TRIGGER IF EXISTS school_private_room_transition;
DROP TRIGGER IF EXISTS school_progression_audit_change;
DROP TRIGGER IF EXISTS school_progression_audit_create;
DROP TRIGGER IF EXISTS school_progression_decision_first;
DROP TRIGGER IF EXISTS school_progression_decision_scope;
DROP TRIGGER IF EXISTS school_progression_decision_transition;
DROP TRIGGER IF EXISTS school_progression_policy_immutable;
DROP TRIGGER IF EXISTS school_progression_policy_no_delete;
DROP TRIGGER IF EXISTS school_progression_required_for_completion;
DROP TRIGGER IF EXISTS school_staff_appointment_changed;
DROP TRIGGER IF EXISTS school_staff_appointment_created;
DROP TRIGGER IF EXISTS school_staff_appointment_initial;
DROP TRIGGER IF EXISTS school_staff_appointment_transition;
DROP TRIGGER IF EXISTS school_staff_binding_immutable;
DROP TRIGGER IF EXISTS school_statement_audit_change;
DROP TRIGGER IF EXISTS school_statement_audit_create;
DROP TRIGGER IF EXISTS school_statement_first;
DROP TRIGGER IF EXISTS school_statement_no_delete;
DROP TRIGGER IF EXISTS school_statement_scope;
DROP TRIGGER IF EXISTS school_statement_transition;
DROP TRIGGER IF EXISTS school_student_continuity;
DROP TRIGGER IF EXISTS school_subscription_settlement_exact_scope;
DROP TRIGGER IF EXISTS school_subscription_settlement_immutable_delete;
DROP TRIGGER IF EXISTS school_subscription_settlement_immutable_update;
DROP TRIGGER IF EXISTS school_timetable_capacity_created;
DROP TRIGGER IF EXISTS school_timetable_capacity_updated;
DROP TRIGGER IF EXISTS school_timetable_cohort_created;
DROP TRIGGER IF EXISTS school_timetable_member_added;
DROP TRIGGER IF EXISTS school_timetable_member_removed;
DROP TRIGGER IF EXISTS school_timetable_room_created;
DROP TRIGGER IF EXISTS school_timetable_room_updated;
DROP TRIGGER IF EXISTS school_timetable_session_cancelled;
DROP TRIGGER IF EXISTS school_timetable_session_created;
DROP TRIGGER IF EXISTS school_timetable_session_frozen;
DROP TRIGGER IF EXISTS school_tuition_audit_change;
DROP TRIGGER IF EXISTS school_tuition_audit_create;
DROP TRIGGER IF EXISTS school_tuition_block_paid_void;
DROP TRIGGER IF EXISTS school_tuition_immutable;
DROP TRIGGER IF EXISTS school_tuition_initial;
DROP TRIGGER IF EXISTS school_tuition_no_delete;
DROP TRIGGER IF EXISTS school_tuition_receipt_immutable_delete;
DROP TRIGGER IF EXISTS school_tuition_receipt_immutable_update;
DROP TRIGGER IF EXISTS school_tuition_receipt_scope;
DROP TRIGGER IF EXISTS school_tuition_refund_immutable;
DROP TRIGGER IF EXISTS school_tuition_refund_no_delete;
DROP TRIGGER IF EXISTS school_tuition_refund_scope;
DROP TRIGGER IF EXISTS school_tuition_refund_transition;
DROP TRIGGER IF EXISTS school_tuition_transition;
DROP TRIGGER IF EXISTS sprouts_care_plan_ack_immutable;
DROP TRIGGER IF EXISTS sprouts_care_plan_ack_no_delete;
DROP TRIGGER IF EXISTS sprouts_care_plan_no_delete;
DROP TRIGGER IF EXISTS sprouts_care_plan_review_once;
DROP TRIGGER IF EXISTS sprouts_care_plan_scope;
DROP TRIGGER IF EXISTS sprouts_custody_block_pass;
DROP TRIGGER IF EXISTS sprouts_custody_block_release;
DROP TRIGGER IF EXISTS sprouts_custody_open;
DROP TRIGGER IF EXISTS sprouts_custody_review_audit;
DROP TRIGGER IF EXISTS sprouts_custom_change_audit;
DROP TRIGGER IF EXISTS sprouts_custom_create_audit;
DROP TRIGGER IF EXISTS sprouts_custom_immutable;
DROP TRIGGER IF EXISTS sprouts_custom_initial;
DROP TRIGGER IF EXISTS sprouts_custom_no_delete;
DROP TRIGGER IF EXISTS sprouts_custom_transition;
DROP TRIGGER IF EXISTS sprouts_diary_correction_immutable;
DROP TRIGGER IF EXISTS sprouts_diary_correction_no_delete;
DROP TRIGGER IF EXISTS sprouts_diary_immutable;
DROP TRIGGER IF EXISTS sprouts_diary_no_delete;
DROP TRIGGER IF EXISTS sprouts_drill_no_delete;
DROP TRIGGER IF EXISTS sprouts_drill_snapshot;
DROP TRIGGER IF EXISTS sprouts_drill_transition;
DROP TRIGGER IF EXISTS sprouts_home_child_audit;
DROP TRIGGER IF EXISTS sprouts_home_child_no_delete;
DROP TRIGGER IF EXISTS sprouts_home_child_scope;
DROP TRIGGER IF EXISTS sprouts_home_child_transition;
DROP TRIGGER IF EXISTS sprouts_home_drill_block;
DROP TRIGGER IF EXISTS sprouts_home_no_crew_new_visit;
DROP TRIGGER IF EXISTS sprouts_home_no_crew_reassignment;
DROP TRIGGER IF EXISTS sprouts_home_no_outing;
DROP TRIGGER IF EXISTS sprouts_home_no_room;
DROP TRIGGER IF EXISTS sprouts_home_no_transfer;
DROP TRIGGER IF EXISTS sprouts_home_release_gate;
DROP TRIGGER IF EXISTS sprouts_home_release_record;
DROP TRIGGER IF EXISTS sprouts_home_return_gate;
DROP TRIGGER IF EXISTS sprouts_home_return_responsibility;
DROP TRIGGER IF EXISTS sprouts_home_route_audit;
DROP TRIGGER IF EXISTS sprouts_home_route_created;
DROP TRIGGER IF EXISTS sprouts_home_route_no_delete;
DROP TRIGGER IF EXISTS sprouts_home_route_reconcile;
DROP TRIGGER IF EXISTS sprouts_home_route_scope;
DROP TRIGGER IF EXISTS sprouts_home_route_transition;
DROP TRIGGER IF EXISTS sprouts_incident_followup_delete;
DROP TRIGGER IF EXISTS sprouts_incident_followup_immutable;
DROP TRIGGER IF EXISTS sprouts_incident_no_public_safeguarding;
DROP TRIGGER IF EXISTS sprouts_incident_report_delete;
DROP TRIGGER IF EXISTS sprouts_incident_report_immutable;
DROP TRIGGER IF EXISTS sprouts_incident_review_delete;
DROP TRIGGER IF EXISTS sprouts_incident_review_immutable;
DROP TRIGGER IF EXISTS sprouts_learning_observation_change;
DROP TRIGGER IF EXISTS sprouts_learning_observation_create;
DROP TRIGGER IF EXISTS sprouts_learning_observation_first;
DROP TRIGGER IF EXISTS sprouts_learning_observation_no_delete;
DROP TRIGGER IF EXISTS sprouts_learning_observation_review;
DROP TRIGGER IF EXISTS sprouts_learning_observation_scope;
DROP TRIGGER IF EXISTS sprouts_learning_plan_change;
DROP TRIGGER IF EXISTS sprouts_learning_plan_create;
DROP TRIGGER IF EXISTS sprouts_learning_plan_first;
DROP TRIGGER IF EXISTS sprouts_learning_plan_no_delete;
DROP TRIGGER IF EXISTS sprouts_learning_plan_scope;
DROP TRIGGER IF EXISTS sprouts_learning_plan_transition;
DROP TRIGGER IF EXISTS sprouts_learning_profile_change;
DROP TRIGGER IF EXISTS sprouts_learning_profile_create;
DROP TRIGGER IF EXISTS sprouts_learning_profile_first;
DROP TRIGGER IF EXISTS sprouts_learning_profile_no_delete;
DROP TRIGGER IF EXISTS sprouts_learning_profile_review;
DROP TRIGGER IF EXISTS sprouts_learning_profile_scope;
DROP TRIGGER IF EXISTS sprouts_outing_changed;
DROP TRIGGER IF EXISTS sprouts_outing_created;
DROP TRIGGER IF EXISTS sprouts_outing_drill_block;
DROP TRIGGER IF EXISTS sprouts_outing_no_delete;
DROP TRIGGER IF EXISTS sprouts_outing_pickup_block;
DROP TRIGGER IF EXISTS sprouts_outing_scope;
DROP TRIGGER IF EXISTS sprouts_outing_transition;
DROP TRIGGER IF EXISTS sprouts_record_arrival;
DROP TRIGGER IF EXISTS sprouts_record_hold;
DROP TRIGGER IF EXISTS sprouts_record_release;
DROP TRIGGER IF EXISTS sprouts_responsibility_insert_audit;
DROP TRIGGER IF EXISTS sprouts_responsibility_update_audit;
DROP TRIGGER IF EXISTS sprouts_room_created;
DROP TRIGGER IF EXISTS sprouts_room_moved;
DROP TRIGGER IF EXISTS sprouts_room_proposed;
DROP TRIGGER IF EXISTS sprouts_room_updated;
DROP TRIGGER IF EXISTS sprouts_staff_insert_audit;
DROP TRIGGER IF EXISTS sprouts_staff_update_audit;
DROP TRIGGER IF EXISTS sprouts_transport_boarded_pickup;
DROP TRIGGER IF EXISTS sprouts_transport_boarded_roll_call;
DROP TRIGGER IF EXISTS sprouts_transport_changed;
DROP TRIGGER IF EXISTS sprouts_transport_child_audit;
DROP TRIGGER IF EXISTS sprouts_transport_child_no_delete;
DROP TRIGGER IF EXISTS sprouts_transport_child_scope;
DROP TRIGGER IF EXISTS sprouts_transport_child_transition;
DROP TRIGGER IF EXISTS sprouts_transport_created;
DROP TRIGGER IF EXISTS sprouts_transport_legacy_owner_cancel;
DROP TRIGGER IF EXISTS sprouts_transport_legacy_rails;
DROP TRIGGER IF EXISTS sprouts_transport_manifest_reconcile;
DROP TRIGGER IF EXISTS sprouts_transport_no_delete;
DROP TRIGGER IF EXISTS sprouts_transport_scope;
DROP TRIGGER IF EXISTS sprouts_transport_transition;

-- 2. Rebuild target tables with environment IN ('sandbox','live')
-- Table: school_academic_account_audit
CREATE TABLE school_academic_account_audit__live_mig (
 id TEXT PRIMARY KEY, role_id TEXT NOT NULL, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 status TEXT NOT NULL, revision INTEGER NOT NULL, actor_id TEXT NOT NULL, occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_academic_account_audit__live_mig SELECT * FROM school_academic_account_audit;
DROP TABLE school_academic_account_audit;
ALTER TABLE school_academic_account_audit__live_mig RENAME TO school_academic_account_audit;

-- Table: school_academic_account_roles
CREATE TABLE school_academic_account_roles__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 owner_id TEXT NOT NULL, account_id TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('student','teacher')),
 admission_id TEXT, class_id TEXT, status TEXT NOT NULL CHECK(status IN ('invited','accepted','verified','revoked')),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(account_id!=owner_id), CHECK((role='student' AND admission_id IS NOT NULL AND class_id IS NULL) OR (role='teacher' AND admission_id IS NULL AND class_id IS NOT NULL))
);
INSERT INTO school_academic_account_roles__live_mig SELECT * FROM school_academic_account_roles;
DROP TABLE school_academic_account_roles;
ALTER TABLE school_academic_account_roles__live_mig RENAME TO school_academic_account_roles;
CREATE INDEX IF NOT EXISTS idx_school_student_account_history ON school_academic_account_roles(school_id,environment,account_id,admission_id) WHERE role='student' AND status!='revoked';
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_student_admission_account ON school_academic_account_roles(school_id,environment,admission_id) WHERE role='student' AND status!='revoked';
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_teacher_class_account ON school_academic_account_roles(school_id,environment,account_id,class_id) WHERE role='teacher' AND status!='revoked';

-- Table: school_academic_admission_events
CREATE TABLE school_academic_admission_events__live_mig (
  admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id) ON DELETE CASCADE,
  school_id TEXT NOT NULL,
  environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
  revision INTEGER NOT NULL,
  previous_status TEXT,
  status TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(admission_id,revision)
);
INSERT INTO school_academic_admission_events__live_mig SELECT * FROM school_academic_admission_events;
DROP TABLE school_academic_admission_events;
ALTER TABLE school_academic_admission_events__live_mig RENAME TO school_academic_admission_events;

-- Table: school_academic_admissions
CREATE TABLE school_academic_admissions__live_mig (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
  learner_ref TEXT NOT NULL CHECK(length(trim(learner_ref))>0),
  stage TEXT NOT NULL CHECK(stage IN ('sprouts','foundations','academy','compass')),
  delivery_model TEXT NOT NULL CHECK(delivery_model IN ('physical','virtual','rotating_hybrid')),
  term_label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'applied' CHECK(status IN ('applied','enrolled','declined','withdrawn','completed')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
  actor_id TEXT NOT NULL,
  accepted_offer_id TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(school_id,environment,learner_ref,term_label),
  FOREIGN KEY(school_id,environment) REFERENCES school_pilot_profiles(school_id,environment) ON DELETE CASCADE
);
INSERT INTO school_academic_admissions__live_mig SELECT * FROM school_academic_admissions;
DROP TABLE school_academic_admissions;
ALTER TABLE school_academic_admissions__live_mig RENAME TO school_academic_admissions;
CREATE INDEX IF NOT EXISTS idx_school_academic_admissions_roster ON school_academic_admissions(school_id,environment,status,learner_ref);

-- Table: school_academic_attendance
CREATE TABLE school_academic_attendance__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 session_id TEXT NOT NULL REFERENCES school_academic_sessions(id), admission_id TEXT NOT NULL,
 learner_ref TEXT NOT NULL CHECK(length(trim(learner_ref))>0), planned_mode TEXT NOT NULL CHECK(planned_mode IN ('onsite','online')),
 result TEXT NOT NULL CHECK(result IN ('present','late','absent','excused')), actual_mode TEXT CHECK(actual_mode IN ('onsite','online')),
 pending_result TEXT CHECK(pending_result IN ('present','late','absent','excused')), pending_mode TEXT CHECK(pending_mode IN ('onsite','online')),
 correction_reason TEXT CHECK(correction_reason IN ('entry_error','verified_late_arrival','verified_mode_change','approved_excuse')),
 requested_by TEXT, revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, action TEXT NOT NULL CHECK(action IN ('recorded','correction_requested','correction_approved','correction_rejected')),
 changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(session_id,admission_id),
 CHECK((result IN ('present','late') AND actual_mode IS NOT NULL) OR (result IN ('absent','excused') AND actual_mode IS NULL)),
 CHECK((pending_result IS NULL AND pending_mode IS NULL AND requested_by IS NULL AND correction_reason IS NULL) OR (pending_result IN ('present','late') AND pending_mode IS NOT NULL AND requested_by IS NOT NULL AND correction_reason IS NOT NULL) OR (pending_result IN ('absent','excused') AND pending_mode IS NULL AND requested_by IS NOT NULL AND correction_reason IS NOT NULL))
);
INSERT INTO school_academic_attendance__live_mig SELECT * FROM school_academic_attendance;
DROP TABLE school_academic_attendance;
ALTER TABLE school_academic_attendance__live_mig RENAME TO school_academic_attendance;

-- Table: school_academic_attendance_audit
CREATE TABLE school_academic_attendance_audit__live_mig (
 id TEXT PRIMARY KEY, attendance_id TEXT NOT NULL, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 revision INTEGER NOT NULL, action TEXT NOT NULL, actor_id TEXT NOT NULL, result TEXT NOT NULL, actual_mode TEXT,
 pending_result TEXT, pending_mode TEXT, correction_reason TEXT, requested_by TEXT, occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_academic_attendance_audit__live_mig SELECT * FROM school_academic_attendance_audit;
DROP TABLE school_academic_attendance_audit;
ALTER TABLE school_academic_attendance_audit__live_mig RENAME TO school_academic_attendance_audit;

-- Table: school_academic_calendar_audit
CREATE TABLE school_academic_calendar_audit__live_mig (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 object_id TEXT NOT NULL,revision INTEGER NOT NULL,action TEXT NOT NULL,actor_id TEXT NOT NULL,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_academic_calendar_audit__live_mig SELECT * FROM school_academic_calendar_audit;
DROP TABLE school_academic_calendar_audit;
ALTER TABLE school_academic_calendar_audit__live_mig RENAME TO school_academic_calendar_audit;

-- Table: school_academic_calendar_intakes
CREATE TABLE school_academic_calendar_intakes__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES edu_schools(id),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 stage TEXT NOT NULL CHECK(stage IN ('sprouts','foundations','academy','compass')),
 period_kind TEXT NOT NULL CHECK(period_kind IN ('care_cycle','term','semester','custom')),
 period_ref TEXT NOT NULL, intake_label TEXT NOT NULL,
 period_start TEXT NOT NULL, period_end TEXT NOT NULL,
 application_open TEXT NOT NULL, application_close TEXT NOT NULL, reporting_date TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 changed_by TEXT NOT NULL,
 changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,intake_label),
 CHECK(period_start<=period_end AND reporting_date BETWEEN period_start AND period_end AND application_open<=application_close AND application_close<=period_end),
 CHECK((stage='sprouts' AND period_kind IN ('care_cycle','custom')) OR (stage IN ('foundations','academy') AND period_kind IN ('term','custom')) OR (stage='compass' AND period_kind IN ('semester','term','custom')))
);
INSERT INTO school_academic_calendar_intakes__live_mig SELECT * FROM school_academic_calendar_intakes;
DROP TABLE school_academic_calendar_intakes;
ALTER TABLE school_academic_calendar_intakes__live_mig RENAME TO school_academic_calendar_intakes;
CREATE INDEX IF NOT EXISTS idx_school_calendar_period ON school_academic_calendar_intakes(school_id,environment,stage,period_ref);

-- Table: school_academic_calendar_policy
CREATE TABLE school_academic_calendar_policy__live_mig (
 school_id TEXT PRIMARY KEY REFERENCES edu_schools(id),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 required INTEGER NOT NULL CHECK(required IN (0,1)),
 revision INTEGER NOT NULL CHECK(revision>=1),
 changed_by TEXT NOT NULL,
 changed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_academic_calendar_policy__live_mig SELECT * FROM school_academic_calendar_policy;
DROP TABLE school_academic_calendar_policy;
ALTER TABLE school_academic_calendar_policy__live_mig RENAME TO school_academic_calendar_policy;

-- Table: school_academic_cohort_members
CREATE TABLE school_academic_cohort_members__live_mig (
 id TEXT PRIMARY KEY, cohort_id TEXT NOT NULL REFERENCES school_academic_cohorts(id),
 school_id TEXT NOT NULL, class_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 admission_id TEXT NOT NULL, learner_ref TEXT NOT NULL CHECK(length(trim(learner_ref))>0),
 status TEXT NOT NULL CHECK(status IN ('active','removed')), revision INTEGER NOT NULL DEFAULT 1,
 changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_academic_cohort_members__live_mig SELECT * FROM school_academic_cohort_members;
DROP TABLE school_academic_cohort_members;
ALTER TABLE school_academic_cohort_members__live_mig RENAME TO school_academic_cohort_members;
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_one_active_rotation ON school_academic_cohort_members(school_id,class_id,environment,learner_ref) WHERE status='active';

-- Table: school_academic_cohorts
CREATE TABLE school_academic_cohorts__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, class_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 stage TEXT NOT NULL CHECK(stage IN ('foundations','academy','compass')), delivery_model TEXT NOT NULL CHECK(delivery_model IN ('physical','virtual','rotating_hybrid')),
 cohort_ref TEXT NOT NULL CHECK(length(trim(cohort_ref))>0), revision INTEGER NOT NULL DEFAULT 1,
 created_by TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,class_id,environment,cohort_ref)
);
INSERT INTO school_academic_cohorts__live_mig SELECT * FROM school_academic_cohorts;
DROP TABLE school_academic_cohorts;
ALTER TABLE school_academic_cohorts__live_mig RENAME TO school_academic_cohorts;

-- Table: school_academic_guardian_audit
CREATE TABLE school_academic_guardian_audit__live_mig(id TEXT PRIMARY KEY,link_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),revision INTEGER NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now')));
INSERT INTO school_academic_guardian_audit__live_mig SELECT * FROM school_academic_guardian_audit;
DROP TABLE school_academic_guardian_audit;
ALTER TABLE school_academic_guardian_audit__live_mig RENAME TO school_academic_guardian_audit;

-- Table: school_academic_guardian_links
CREATE TABLE school_academic_guardian_links__live_mig (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),owner_id TEXT NOT NULL,
 admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),account_id TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('invited','accepted','verified','revoked')),revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now')),CHECK(owner_id!=account_id)
);
INSERT INTO school_academic_guardian_links__live_mig SELECT * FROM school_academic_guardian_links;
DROP TABLE school_academic_guardian_links;
ALTER TABLE school_academic_guardian_links__live_mig RENAME TO school_academic_guardian_links;
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_academic_guardian_active ON school_academic_guardian_links(school_id,environment,owner_id,admission_id,account_id) WHERE status!='revoked';

-- Table: school_academic_sessions
CREATE TABLE school_academic_sessions__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, class_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 stage TEXT NOT NULL CHECK(stage IN ('foundations','academy','compass')), session_ref TEXT NOT NULL CHECK(length(trim(session_ref))>0),
 kind TEXT NOT NULL CHECK(kind IN ('lesson','exam','activity','practical')),
 starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
 room_id TEXT REFERENCES school_timetable_rooms(id), onsite_seats INTEGER NOT NULL CHECK(onsite_seats>=0), online_seats INTEGER NOT NULL CHECK(online_seats>=0),
 cohort_json TEXT NOT NULL, roster_json TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('scheduled','cancelled')),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(ends_at>starts_at AND onsite_seats+online_seats>0),
 CHECK((onsite_seats=0 AND room_id IS NULL) OR (onsite_seats>0 AND room_id IS NOT NULL))
);
INSERT INTO school_academic_sessions__live_mig SELECT * FROM school_academic_sessions;
DROP TABLE school_academic_sessions;
ALTER TABLE school_academic_sessions__live_mig RENAME TO school_academic_sessions;
CREATE INDEX IF NOT EXISTS idx_school_timetable_overlap ON school_academic_sessions(school_id,environment,status,starts_at,ends_at);

-- Table: school_academic_statement_audit
CREATE TABLE school_academic_statement_audit__live_mig (
 id TEXT PRIMARY KEY,statement_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 revision INTEGER NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_academic_statement_audit__live_mig SELECT * FROM school_academic_statement_audit;
DROP TABLE school_academic_statement_audit;
ALTER TABLE school_academic_statement_audit__live_mig RENAME TO school_academic_statement_audit;

-- Table: school_academic_statements
CREATE TABLE school_academic_statements__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES edu_schools(id),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),owner_id TEXT NOT NULL,
 admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),
 decision_id TEXT NOT NULL REFERENCES school_progression_decisions(id), decision_revision INTEGER NOT NULL,
 version INTEGER NOT NULL CHECK(version>=1), revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 status TEXT NOT NULL CHECK(status IN ('proposed','released','rejected','revoked')),
 proposed_by TEXT NOT NULL,proposed_at TEXT NOT NULL DEFAULT(datetime('now')),
 reviewed_by TEXT,reviewed_at TEXT,review_reason TEXT,revoked_by TEXT,revoked_at TEXT,revocation_reason TEXT,
 changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,admission_id,version), CHECK(proposed_by!=owner_id),
 CHECK(reviewed_by IS NULL OR (reviewed_by=owner_id AND reviewed_by!=proposed_by)),
 CHECK(revoked_by IS NULL OR revoked_by=owner_id)
);
INSERT INTO school_academic_statements__live_mig SELECT * FROM school_academic_statements;
DROP TABLE school_academic_statements;
ALTER TABLE school_academic_statements__live_mig RENAME TO school_academic_statements;
CREATE UNIQUE INDEX IF NOT EXISTS school_statement_one_current ON school_academic_statements(school_id,environment,admission_id) WHERE status IN ('proposed','released');

-- Table: school_campus_audit
CREATE TABLE school_campus_audit__live_mig (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),object_id TEXT NOT NULL,kind TEXT NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_campus_audit__live_mig SELECT * FROM school_campus_audit;
DROP TABLE school_campus_audit;
ALTER TABLE school_campus_audit__live_mig RENAME TO school_campus_audit;

-- Table: school_campus_programmes
CREATE TABLE school_campus_programmes__live_mig (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL REFERENCES edu_schools(id),environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),owner_id TEXT NOT NULL,
 intake_id TEXT NOT NULL REFERENCES school_academic_calendar_intakes(id),version INTEGER NOT NULL CHECK(version>=1),
 faculty TEXT NOT NULL,department TEXT NOT NULL,programme_code TEXT NOT NULL,programme_name TEXT NOT NULL,
 subjects_json TEXT NOT NULL CHECK(json_valid(subjects_json) AND json_array_length(subjects_json)>0),subject_names_json TEXT NOT NULL CHECK(json_valid(subject_names_json)),minimum_credits INTEGER NOT NULL CHECK(minimum_credits>0),
 status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected')),proposed_by TEXT NOT NULL,proposed_at TEXT NOT NULL DEFAULT(datetime('now')),
 reviewed_by TEXT,reviewed_at TEXT,UNIQUE(school_id,environment,intake_id,version),CHECK(proposed_by!=owner_id),CHECK(reviewed_by IS NULL OR reviewed_by=owner_id)
);
INSERT INTO school_campus_programmes__live_mig SELECT * FROM school_campus_programmes;
DROP TABLE school_campus_programmes;
ALTER TABLE school_campus_programmes__live_mig RENAME TO school_campus_programmes;
CREATE UNIQUE INDEX IF NOT EXISTS school_campus_programme_one ON school_campus_programmes(school_id,environment,intake_id) WHERE status IN ('proposed','approved');

-- Table: school_campus_registrations
CREATE TABLE school_campus_registrations__live_mig (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),owner_id TEXT NOT NULL,
 programme_id TEXT NOT NULL REFERENCES school_campus_programmes(id),admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),admission_revision INTEGER NOT NULL,
 version INTEGER NOT NULL CHECK(version>=1),status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected','revoked')),
 proposed_by TEXT NOT NULL,proposed_at TEXT NOT NULL DEFAULT(datetime('now')),reviewed_by TEXT,reviewed_at TEXT,revoked_at TEXT,
 UNIQUE(school_id,environment,admission_id,version),CHECK(proposed_by!=owner_id),CHECK(reviewed_by IS NULL OR reviewed_by=owner_id)
);
INSERT INTO school_campus_registrations__live_mig SELECT * FROM school_campus_registrations;
DROP TABLE school_campus_registrations;
ALTER TABLE school_campus_registrations__live_mig RENAME TO school_campus_registrations;
CREATE UNIQUE INDEX IF NOT EXISTS school_campus_registration_one ON school_campus_registrations(school_id,environment,admission_id) WHERE status IN ('proposed','approved');

-- Table: school_campus_research_plans
CREATE TABLE school_campus_research_plans__live_mig(
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL REFERENCES edu_schools(id),environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 owner_id TEXT NOT NULL,registration_id TEXT NOT NULL REFERENCES school_campus_registrations(id),programme_id TEXT NOT NULL REFERENCES school_campus_programmes(id),
 admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),intake_id TEXT NOT NULL REFERENCES school_academic_calendar_intakes(id),
 student_role_id TEXT NOT NULL REFERENCES school_academic_account_roles(id),supervisor_role_id TEXT NOT NULL REFERENCES school_academic_account_roles(id),
 examiner_appointment_id TEXT NOT NULL REFERENCES school_staff_appointments(id),student_id TEXT NOT NULL,supervisor_id TEXT NOT NULL,examiner_id TEXT NOT NULL,
 coordinator_id TEXT NOT NULL,title TEXT NOT NULL CHECK(length(trim(title))>0),milestones_json TEXT NOT NULL CHECK(json_valid(milestones_json) AND json_array_length(milestones_json) BETWEEN 1 AND 20),
 status TEXT NOT NULL CHECK(status IN('proposed','approved','rejected','withdrawn','completed')),revision INTEGER NOT NULL DEFAULT 1,
 changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(student_id!=supervisor_id AND student_id!=examiner_id AND student_id!=coordinator_id AND student_id!=owner_id AND supervisor_id!=examiner_id AND supervisor_id!=coordinator_id AND supervisor_id!=owner_id AND examiner_id!=coordinator_id AND examiner_id!=owner_id AND coordinator_id!=owner_id)
);
INSERT INTO school_campus_research_plans__live_mig SELECT * FROM school_campus_research_plans;
DROP TABLE school_campus_research_plans;
ALTER TABLE school_campus_research_plans__live_mig RENAME TO school_campus_research_plans;
CREATE UNIQUE INDEX IF NOT EXISTS school_campus_research_one ON school_campus_research_plans(registration_id) WHERE status IN('proposed','approved','completed');

-- Table: school_campus_research_submissions
CREATE TABLE school_campus_research_submissions__live_mig(
 id TEXT PRIMARY KEY,plan_id TEXT NOT NULL REFERENCES school_campus_research_plans(id),milestone_id TEXT NOT NULL REFERENCES school_campus_research_milestones(id),
 student_id TEXT NOT NULL,request_id TEXT NOT NULL,attempt INTEGER NOT NULL CHECK(attempt>0),evidence_ref TEXT NOT NULL CHECK(length(trim(evidence_ref))>0),
 reflection TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN('submitted','accepted','revision_requested')),
 revision INTEGER NOT NULL DEFAULT 1,submitted_at TEXT NOT NULL DEFAULT(datetime('now')),
 feedback TEXT,reviewed_by TEXT,reviewed_at TEXT,
 UNIQUE(plan_id,request_id),UNIQUE(milestone_id,attempt)
);
INSERT INTO school_campus_research_submissions__live_mig SELECT * FROM school_campus_research_submissions;
DROP TABLE school_campus_research_submissions;
ALTER TABLE school_campus_research_submissions__live_mig RENAME TO school_campus_research_submissions;
CREATE UNIQUE INDEX IF NOT EXISTS school_campus_research_pending ON school_campus_research_submissions(milestone_id) WHERE status='submitted';

-- Table: school_classroom_commissioning
CREATE TABLE school_classroom_commissioning__live_mig (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL REFERENCES edu_schools(id),environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),owner_id TEXT NOT NULL REFERENCES users(id),
 version INTEGER NOT NULL CHECK(version>=1),revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),profile_revision INTEGER NOT NULL,offer_id TEXT NOT NULL REFERENCES school_subscription_offers(id),
 pathway TEXT NOT NULL CHECK(pathway IN ('existing_equipment','targeted_upgrade','full_transformation')),
 service_ref TEXT CHECK(service_ref IS NULL OR length(trim(service_ref))>0),site_ref TEXT NOT NULL CHECK(length(trim(site_ref))>0),
 delivery_provider TEXT NOT NULL CHECK(delivery_provider IN ('interactive_only','private_cloudflare','licensed_education_player','private_conference')),
 capture_modes_json TEXT NOT NULL CHECK(json_valid(capture_modes_json) AND json_array_length(capture_modes_json) BETWEEN 1 AND 3),
 checks_json TEXT NOT NULL CHECK(json_valid(checks_json)),status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected','revoked')),
 proposed_at TEXT NOT NULL DEFAULT(datetime('now')),changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now')),reviewed_by TEXT,reviewed_at TEXT,expires_at TEXT,
 UNIQUE(school_id,environment,owner_id,version),CHECK(pathway='existing_equipment' OR service_ref IS NOT NULL),
 CHECK((status='proposed' AND reviewed_by IS NULL AND reviewed_at IS NULL AND expires_at IS NULL) OR (status='rejected' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND expires_at IS NULL) OR (status IN ('approved','revoked') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND expires_at IS NOT NULL)),CHECK(reviewed_by IS NULL OR reviewed_by!=owner_id)
);
INSERT INTO school_classroom_commissioning__live_mig SELECT * FROM school_classroom_commissioning;
DROP TABLE school_classroom_commissioning;
ALTER TABLE school_classroom_commissioning__live_mig RENAME TO school_classroom_commissioning;
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_classroom_pending_commissioning ON school_classroom_commissioning(school_id,environment,owner_id) WHERE status='proposed';

-- Table: school_classroom_commissioning_audit
CREATE TABLE school_classroom_commissioning_audit__live_mig(id TEXT PRIMARY KEY,commissioning_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),revision INTEGER NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now')));
INSERT INTO school_classroom_commissioning_audit__live_mig SELECT * FROM school_classroom_commissioning_audit;
DROP TABLE school_classroom_commissioning_audit;
ALTER TABLE school_classroom_commissioning_audit__live_mig RENAME TO school_classroom_commissioning_audit;

-- Table: school_classroom_readiness
CREATE TABLE school_classroom_readiness__live_mig (
 session_id TEXT PRIMARY KEY REFERENCES school_academic_sessions(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 owner_id TEXT NOT NULL, teacher_role_id TEXT NOT NULL REFERENCES school_academic_account_roles(id),
 teacher_role_revision INTEGER NOT NULL, session_revision INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('proposed','checked','approved','withdrawn')),
 capture_mode TEXT NOT NULL CHECK(capture_mode IN ('fixed_indoor','portable_indoor','portable_outdoor')),
 audio_checked INTEGER NOT NULL DEFAULT 0 CHECK(audio_checked IN (0,1)),
 video_checked INTEGER NOT NULL DEFAULT 0 CHECK(video_checked IN (0,1)),
 backup_checked INTEGER NOT NULL DEFAULT 0 CHECK(backup_checked IN (0,1)),
 safeguarding_checked INTEGER NOT NULL DEFAULT 0 CHECK(safeguarding_checked IN (0,1)),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL,
 changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(status NOT IN ('checked','approved') OR (audio_checked=1 AND video_checked=1 AND backup_checked=1 AND safeguarding_checked=1))
);
INSERT INTO school_classroom_readiness__live_mig SELECT * FROM school_classroom_readiness;
DROP TABLE school_classroom_readiness;
ALTER TABLE school_classroom_readiness__live_mig RENAME TO school_classroom_readiness;

-- Table: school_classroom_readiness_audit
CREATE TABLE school_classroom_readiness_audit__live_mig (
 id TEXT PRIMARY KEY, session_id TEXT NOT NULL, school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')), revision INTEGER NOT NULL,
 status TEXT NOT NULL, capture_mode TEXT NOT NULL, actor_id TEXT NOT NULL,
 teacher_role_id TEXT NOT NULL, occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_classroom_readiness_audit__live_mig SELECT * FROM school_classroom_readiness_audit;
DROP TABLE school_classroom_readiness_audit;
ALTER TABLE school_classroom_readiness_audit__live_mig RENAME TO school_classroom_readiness_audit;

-- Table: school_exam_result_audit
CREATE TABLE school_exam_result_audit__live_mig (
 id TEXT PRIMARY KEY,result_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 revision INTEGER NOT NULL,action TEXT NOT NULL,actor_id TEXT NOT NULL,
 approved_points INTEGER,pending_points INTEGER,pending_reason TEXT,submitted_by TEXT,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_exam_result_audit__live_mig SELECT * FROM school_exam_result_audit;
DROP TABLE school_exam_result_audit;
ALTER TABLE school_exam_result_audit__live_mig RENAME TO school_exam_result_audit;

-- Table: school_exam_results
CREATE TABLE school_exam_results__live_mig (
 id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES school_exam_rules(session_id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')), admission_id TEXT NOT NULL,
 learner_ref TEXT NOT NULL CHECK(length(trim(learner_ref))>0), max_points INTEGER NOT NULL CHECK(max_points>0),
 approved_points INTEGER CHECK(approved_points BETWEEN 0 AND max_points),
 pending_points INTEGER CHECK(pending_points BETWEEN 0 AND max_points),
 pending_reason TEXT CHECK(pending_reason IN ('initial_mark','entry_error','moderated_mark','appeal_review')),
 submitted_by TEXT, submitted_role_id TEXT, submitted_role_revision INTEGER,
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('submitted','released','rejected')),
 changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(session_id,admission_id),
 CHECK((pending_points IS NULL AND pending_reason IS NULL AND submitted_by IS NULL AND submitted_role_id IS NULL AND submitted_role_revision IS NULL) OR
 (pending_points IS NOT NULL AND pending_reason IS NOT NULL AND submitted_by IS NOT NULL AND submitted_role_id IS NOT NULL AND submitted_role_revision IS NOT NULL))
);
INSERT INTO school_exam_results__live_mig SELECT * FROM school_exam_results;
DROP TABLE school_exam_results;
ALTER TABLE school_exam_results__live_mig RENAME TO school_exam_results;

-- Table: school_exam_rules
CREATE TABLE school_exam_rules__live_mig (
 session_id TEXT PRIMARY KEY REFERENCES school_academic_sessions(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 session_revision INTEGER NOT NULL, owner_id TEXT NOT NULL,
 max_points INTEGER NOT NULL CHECK(max_points>0), pass_points INTEGER CHECK(pass_points IS NULL OR pass_points BETWEEN 0 AND max_points),
 created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_exam_rules__live_mig SELECT * FROM school_exam_rules;
DROP TABLE school_exam_rules;
ALTER TABLE school_exam_rules__live_mig RENAME TO school_exam_rules;

-- Table: school_interim_reports
CREATE TABLE school_interim_reports__live_mig(
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),
 stage TEXT NOT NULL CHECK(stage IN ('foundations','academy','compass')),
 term_label TEXT NOT NULL,admission_revision INTEGER NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 issued_by TEXT NOT NULL,issued_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,admission_id,version),
 UNIQUE(school_id,environment,admission_id,admission_revision,snapshot_json)
);
INSERT INTO school_interim_reports__live_mig SELECT * FROM school_interim_reports;
DROP TABLE school_interim_reports;
ALTER TABLE school_interim_reports__live_mig RENAME TO school_interim_reports;

-- Table: school_pilot_profiles
CREATE TABLE school_pilot_profiles__live_mig (
  school_id TEXT NOT NULL REFERENCES edu_schools(id) ON DELETE CASCADE,
  environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
  revision INTEGER NOT NULL CHECK(revision > 0),
  country_code TEXT NOT NULL CHECK(length(country_code)=2),
  campus_label TEXT NOT NULL,
  stages TEXT NOT NULL,
  delivery_models TEXT NOT NULL,
  enrolment_limit INTEGER NOT NULL CHECK(enrolment_limit BETWEEN 1 AND 1000000),
  status TEXT NOT NULL CHECK(status IN ('candidate','pilot_approved','paused')),
  reviewed_by TEXT NOT NULL,
  reviewed_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(school_id,environment)
);
INSERT INTO school_pilot_profiles__live_mig SELECT * FROM school_pilot_profiles;
DROP TABLE school_pilot_profiles;
ALTER TABLE school_pilot_profiles__live_mig RENAME TO school_pilot_profiles;

-- Table: school_private_classroom_participants
CREATE TABLE school_private_classroom_participants__live_mig (
 id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES school_private_classrooms(id),school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 student_role_id TEXT NOT NULL REFERENCES school_academic_account_roles(id),student_role_revision INTEGER NOT NULL,admission_id TEXT NOT NULL,account_id TEXT NOT NULL,
 joined_at TEXT NOT NULL DEFAULT(datetime('now')),UNIQUE(room_id,admission_id),UNIQUE(room_id,account_id)
);
INSERT INTO school_private_classroom_participants__live_mig SELECT * FROM school_private_classroom_participants;
DROP TABLE school_private_classroom_participants;
ALTER TABLE school_private_classroom_participants__live_mig RENAME TO school_private_classroom_participants;

-- Table: school_private_classrooms
CREATE TABLE school_private_classrooms__live_mig (
 id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES school_academic_sessions(id),school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 owner_id TEXT NOT NULL,teacher_role_id TEXT NOT NULL REFERENCES school_academic_account_roles(id),teacher_role_revision INTEGER NOT NULL,
 session_revision INTEGER NOT NULL,readiness_revision INTEGER NOT NULL,offer_id TEXT NOT NULL REFERENCES school_subscription_offers(id),
 delivery_provider TEXT NOT NULL CHECK(delivery_provider IN ('interactive_only','private_cloudflare','licensed_education_player','private_conference')),
 recording_retention_days INTEGER CHECK(recording_retention_days IS NULL OR recording_retention_days BETWEEN 30 AND 1096),
 online_capacity INTEGER NOT NULL CHECK(online_capacity>0),question_limit INTEGER NOT NULL CHECK(question_limit>0),poll_limit INTEGER NOT NULL CHECK(poll_limit>0),
 status TEXT NOT NULL CHECK(status IN ('open','closed')),revision INTEGER NOT NULL DEFAULT 1,opened_by TEXT NOT NULL,opened_at TEXT NOT NULL DEFAULT(datetime('now')),closed_by TEXT,closed_at TEXT, commissioning_id TEXT REFERENCES school_classroom_commissioning(id),
 UNIQUE(session_id,readiness_revision),CHECK(delivery_provider!='private_cloudflare' OR recording_retention_days IS NOT NULL),CHECK((status='open' AND closed_by IS NULL AND closed_at IS NULL) OR (status='closed' AND closed_by IS NOT NULL AND closed_at IS NOT NULL))
);
INSERT INTO school_private_classrooms__live_mig SELECT * FROM school_private_classrooms;
DROP TABLE school_private_classrooms;
ALTER TABLE school_private_classrooms__live_mig RENAME TO school_private_classrooms;
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_one_private_room ON school_private_classrooms(session_id) WHERE status='open';

-- Table: school_progression_audit
CREATE TABLE school_progression_audit__live_mig (
 id TEXT PRIMARY KEY,decision_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 revision INTEGER NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_progression_audit__live_mig SELECT * FROM school_progression_audit;
DROP TABLE school_progression_audit;
ALTER TABLE school_progression_audit__live_mig RENAME TO school_progression_audit;

-- Table: school_progression_decisions
CREATE TABLE school_progression_decisions__live_mig (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),
 policy_id TEXT NOT NULL REFERENCES school_progression_policies(id),admission_revision INTEGER NOT NULL,
 version INTEGER NOT NULL CHECK(version>=1),revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 evidence_json TEXT NOT NULL CHECK(json_valid(evidence_json)),
 outcome TEXT NOT NULL CHECK(outcome IN ('progression_approved','support_required','credit_requirements_met','credit_review_required')),
 rationale TEXT NOT NULL CHECK(length(rationale) BETWEEN 1 AND 2000),
 status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected','finalized')),
 proposed_by TEXT NOT NULL,reviewed_by TEXT,reviewed_at TEXT,finalized_at TEXT,
 changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,admission_id,version),
 CHECK(reviewed_by IS NULL OR reviewed_by!=proposed_by)
);
INSERT INTO school_progression_decisions__live_mig SELECT * FROM school_progression_decisions;
DROP TABLE school_progression_decisions;
ALTER TABLE school_progression_decisions__live_mig RENAME TO school_progression_decisions;
CREATE UNIQUE INDEX IF NOT EXISTS school_progression_one_pending ON school_progression_decisions(school_id,environment,admission_id) WHERE status='proposed';

-- Table: school_progression_policies
CREATE TABLE school_progression_policies__live_mig (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL REFERENCES edu_schools(id),environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 intake_id TEXT NOT NULL REFERENCES school_academic_calendar_intakes(id),stage TEXT NOT NULL CHECK(stage IN ('foundations','academy','compass')),
 owner_id TEXT NOT NULL REFERENCES users(id),minimum_percent INTEGER NOT NULL CHECK(minimum_percent BETWEEN 0 AND 100),
 require_exam_pass INTEGER NOT NULL CHECK(require_exam_pass IN (0,1)),minimum_credits INTEGER NOT NULL CHECK(minimum_credits>=0),
 subjects_json TEXT NOT NULL CHECK(json_valid(subjects_json) AND json_array_length(subjects_json)>0),
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,intake_id,owner_id),
 CHECK((stage='compass' AND minimum_credits>0) OR (stage!='compass' AND minimum_credits=0))
);
INSERT INTO school_progression_policies__live_mig SELECT * FROM school_progression_policies;
DROP TABLE school_progression_policies;
ALTER TABLE school_progression_policies__live_mig RENAME TO school_progression_policies;

-- Table: school_session_lesson_audit
CREATE TABLE school_session_lesson_audit__live_mig (
 id TEXT PRIMARY KEY,session_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 revision INTEGER NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_session_lesson_audit__live_mig SELECT * FROM school_session_lesson_audit;
DROP TABLE school_session_lesson_audit;
ALTER TABLE school_session_lesson_audit__live_mig RENAME TO school_session_lesson_audit;

-- Table: school_session_lesson_plans
CREATE TABLE school_session_lesson_plans__live_mig (
 session_id TEXT PRIMARY KEY REFERENCES school_academic_sessions(id),
 school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 session_revision INTEGER NOT NULL,owner_id TEXT NOT NULL,teacher_role_id TEXT NOT NULL,teacher_role_revision INTEGER NOT NULL,
 draft_json TEXT NOT NULL CHECK(json_valid(draft_json)),
 status TEXT NOT NULL CHECK(status IN ('draft','submitted','rejected','published','withdrawn')),
 revision INTEGER NOT NULL CHECK(revision>=1),active_version INTEGER,
 changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_session_lesson_plans__live_mig SELECT * FROM school_session_lesson_plans;
DROP TABLE school_session_lesson_plans;
ALTER TABLE school_session_lesson_plans__live_mig RENAME TO school_session_lesson_plans;

-- Table: school_session_lesson_responses
CREATE TABLE school_session_lesson_responses__live_mig (
 id TEXT PRIMARY KEY,session_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 version INTEGER NOT NULL,admission_id TEXT NOT NULL,student_role_id TEXT NOT NULL,student_role_revision INTEGER NOT NULL,
 response TEXT NOT NULL CHECK(length(response) BETWEEN 1 AND 4000),feedback TEXT,feedback_by TEXT,
 revision INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(session_id,version,admission_id),FOREIGN KEY(session_id,version) REFERENCES school_session_lesson_versions(session_id,version)
);
INSERT INTO school_session_lesson_responses__live_mig SELECT * FROM school_session_lesson_responses;
DROP TABLE school_session_lesson_responses;
ALTER TABLE school_session_lesson_responses__live_mig RENAME TO school_session_lesson_responses;

-- Table: school_session_lesson_versions
CREATE TABLE school_session_lesson_versions__live_mig (
 session_id TEXT NOT NULL REFERENCES school_session_lesson_plans(session_id),
 school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 version INTEGER NOT NULL,owner_id TEXT NOT NULL,session_revision INTEGER NOT NULL,
 content_json TEXT NOT NULL CHECK(json_valid(content_json) AND json_type(content_json,'$.teacherNotes') IS NULL),
 approved_by TEXT NOT NULL,published_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(session_id,version)
);
INSERT INTO school_session_lesson_versions__live_mig SELECT * FROM school_session_lesson_versions;
DROP TABLE school_session_lesson_versions;
ALTER TABLE school_session_lesson_versions__live_mig RENAME TO school_session_lesson_versions;

-- Table: school_staff_appointment_audit
CREATE TABLE school_staff_appointment_audit__live_mig (
 id TEXT PRIMARY KEY,appointment_id TEXT NOT NULL,school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),revision INTEGER NOT NULL,
 status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_staff_appointment_audit__live_mig SELECT * FROM school_staff_appointment_audit;
DROP TABLE school_staff_appointment_audit;
ALTER TABLE school_staff_appointment_audit__live_mig RENAME TO school_staff_appointment_audit;

-- Table: school_staff_appointments
CREATE TABLE school_staff_appointments__live_mig (
 id TEXT PRIMARY KEY,
 school_id TEXT NOT NULL REFERENCES edu_schools(id),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 owner_id TEXT NOT NULL REFERENCES users(id),
 account_id TEXT NOT NULL REFERENCES users(id),
 
 role TEXT NOT NULL CHECK(role IN ('registrar','bursar','academic_coordinator','examiner')),
 status TEXT NOT NULL CHECK(status IN ('invited','accepted','verified','revoked')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 changed_by TEXT NOT NULL,
 changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(owner_id!=account_id)
);
INSERT INTO school_staff_appointments__live_mig SELECT * FROM school_staff_appointments;
DROP TABLE school_staff_appointments;
ALTER TABLE school_staff_appointments__live_mig RENAME TO school_staff_appointments;
CREATE INDEX IF NOT EXISTS school_staff_account_scope ON school_staff_appointments(account_id,environment,status);
CREATE UNIQUE INDEX IF NOT EXISTS school_staff_one_active_appointment ON school_staff_appointments(school_id,environment,owner_id,account_id) WHERE status!='revoked';

-- Table: school_subscription_contract_previews
CREATE TABLE school_subscription_contract_previews__live_mig (
 id TEXT PRIMARY KEY,
 school_id TEXT NOT NULL REFERENCES edu_schools(id) ON DELETE CASCADE,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 offer_id TEXT NOT NULL REFERENCES school_subscription_offers(id) ON DELETE CASCADE,
 owner_id TEXT NOT NULL REFERENCES users(id),
 offer_revision INTEGER NOT NULL,
 stage TEXT NOT NULL CHECK(stage IN ('sprouts','foundations','academy','compass')),
 delivery_model TEXT NOT NULL CHECK(delivery_model IN ('physical','virtual','rotating_hybrid')),
 plan_json TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('scheduled_preview','cancelled')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 next_cycle INTEGER NOT NULL DEFAULT 1 CHECK(next_cycle>=1),
 trial_ends_at TEXT NOT NULL,
 next_due_at TEXT NOT NULL,
 started_at TEXT NOT NULL DEFAULT(datetime('now')),
 cancelled_at TEXT,
 changed_by TEXT NOT NULL,
 UNIQUE(offer_id),
 CHECK((status='cancelled' AND cancelled_at IS NOT NULL) OR (status='scheduled_preview' AND cancelled_at IS NULL))
);
INSERT INTO school_subscription_contract_previews__live_mig SELECT * FROM school_subscription_contract_previews;
DROP TABLE school_subscription_contract_previews;
ALTER TABLE school_subscription_contract_previews__live_mig RENAME TO school_subscription_contract_previews;
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_one_contract_preview ON school_subscription_contract_previews(school_id,environment) WHERE status='scheduled_preview';

-- Table: school_subscription_cycle_previews
CREATE TABLE school_subscription_cycle_previews__live_mig (
 id TEXT PRIMARY KEY,
 contract_id TEXT NOT NULL REFERENCES school_subscription_contract_previews(id) ON DELETE CASCADE,
 school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 cycle_number INTEGER NOT NULL CHECK(cycle_number>=1),
 measured_students INTEGER NOT NULL CHECK(measured_students>=0),
 estimate_json TEXT NOT NULL,
 measured_at TEXT NOT NULL DEFAULT(datetime('now')),
 period_start TEXT NOT NULL,
 period_end TEXT NOT NULL,
 grace_until TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('quoted','acknowledged','cancelled')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 changed_by TEXT NOT NULL,
 changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(contract_id,cycle_number),
 CHECK(period_end>period_start AND grace_until>=period_end)
);
INSERT INTO school_subscription_cycle_previews__live_mig SELECT * FROM school_subscription_cycle_previews;
DROP TABLE school_subscription_cycle_previews;
ALTER TABLE school_subscription_cycle_previews__live_mig RENAME TO school_subscription_cycle_previews;

-- Table: school_subscription_offers
CREATE TABLE school_subscription_offers__live_mig (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES edu_schools(id) ON DELETE CASCADE,
  environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
  revision INTEGER NOT NULL CHECK (revision > 0),
  policy_revision INTEGER NOT NULL CHECK (policy_revision >= 0),
  stage TEXT NOT NULL CHECK (stage IN ('sprouts','foundations','academy','compass')),
  delivery_model TEXT NOT NULL CHECK (delivery_model IN ('physical','virtual','rotating_hybrid')),
  plan_json TEXT NOT NULL,
  estimate_json TEXT NOT NULL,
  customized INTEGER NOT NULL DEFAULT 0 CHECK(customized IN (0,1)),
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','accepted','withdrawn')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  accepted_by TEXT REFERENCES users(id),
  accepted_at TEXT, count_basis TEXT NOT NULL DEFAULT 'planned' CHECK(count_basis IN ('planned','sandbox_roster')),
  UNIQUE(school_id,environment,revision),
  CHECK((status = 'accepted' AND accepted_by IS NOT NULL AND accepted_at IS NOT NULL) OR
        (status != 'accepted' AND accepted_by IS NULL AND accepted_at IS NULL))
);
INSERT INTO school_subscription_offers__live_mig SELECT * FROM school_subscription_offers;
DROP TABLE school_subscription_offers;
ALTER TABLE school_subscription_offers__live_mig RENAME TO school_subscription_offers;
CREATE INDEX IF NOT EXISTS idx_school_subscription_offers_environment ON school_subscription_offers(environment,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_school_subscription_offers_school ON school_subscription_offers(school_id,environment,revision DESC);

-- Table: school_subscription_preview_audit
CREATE TABLE school_subscription_preview_audit__live_mig (
 id TEXT PRIMARY KEY,
 school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 object_kind TEXT NOT NULL CHECK(object_kind IN ('contract','cycle')),
 object_id TEXT NOT NULL,
 revision INTEGER NOT NULL,
 action TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_subscription_preview_audit__live_mig SELECT * FROM school_subscription_preview_audit;
DROP TABLE school_subscription_preview_audit;
ALTER TABLE school_subscription_preview_audit__live_mig RENAME TO school_subscription_preview_audit;

-- Table: school_subscription_sandbox_settlements
CREATE TABLE school_subscription_sandbox_settlements__live_mig (
 id TEXT PRIMARY KEY,
 cycle_id TEXT NOT NULL UNIQUE REFERENCES school_subscription_cycle_previews(id),
 contract_id TEXT NOT NULL REFERENCES school_subscription_contract_previews(id),
 school_id TEXT NOT NULL REFERENCES edu_schools(id),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 owner_id TEXT NOT NULL REFERENCES users(id),
 cycle_revision INTEGER NOT NULL CHECK(cycle_revision>=2),
 amount_ugx INTEGER NOT NULL CHECK(amount_ugx>=0),
 method TEXT NOT NULL CHECK(method IN ('sandbox_wallet','zero_charge')),
 ledger_key TEXT UNIQUE,
 settled_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK((amount_ugx=0 AND method='zero_charge' AND ledger_key IS NULL) OR
       (amount_ugx>0 AND method='sandbox_wallet' AND ledger_key IS NOT NULL))
);
INSERT INTO school_subscription_sandbox_settlements__live_mig SELECT * FROM school_subscription_sandbox_settlements;
DROP TABLE school_subscription_sandbox_settlements;
ALTER TABLE school_subscription_sandbox_settlements__live_mig RENAME TO school_subscription_sandbox_settlements;
CREATE INDEX IF NOT EXISTS idx_school_sandbox_settlement_school ON school_subscription_sandbox_settlements(school_id,environment,settled_at);

-- Table: school_timetable_audit
CREATE TABLE school_timetable_audit__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 kind TEXT NOT NULL CHECK(kind IN ('capacity','room','cohort','membership','session')),
 object_id TEXT NOT NULL, revision INTEGER NOT NULL, action TEXT NOT NULL, actor_id TEXT NOT NULL,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_timetable_audit__live_mig SELECT * FROM school_timetable_audit;
DROP TABLE school_timetable_audit;
ALTER TABLE school_timetable_audit__live_mig RENAME TO school_timetable_audit;

-- Table: school_timetable_capacity
CREATE TABLE school_timetable_capacity__live_mig (
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 onsite_limit INTEGER NOT NULL CHECK(onsite_limit>=0),
 revision INTEGER NOT NULL DEFAULT 1,
 changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(school_id,environment)
);
INSERT INTO school_timetable_capacity__live_mig SELECT * FROM school_timetable_capacity;
DROP TABLE school_timetable_capacity;
ALTER TABLE school_timetable_capacity__live_mig RENAME TO school_timetable_capacity;

-- Table: school_timetable_rooms
CREATE TABLE school_timetable_rooms__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 room_ref TEXT NOT NULL CHECK(length(trim(room_ref))>0), capacity INTEGER NOT NULL CHECK(capacity>0),
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')), revision INTEGER NOT NULL DEFAULT 1,
 created_by TEXT NOT NULL, changed_by TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,room_ref)
);
INSERT INTO school_timetable_rooms__live_mig SELECT * FROM school_timetable_rooms;
DROP TABLE school_timetable_rooms;
ALTER TABLE school_timetable_rooms__live_mig RENAME TO school_timetable_rooms;

-- Table: school_tuition_obligation_audit
CREATE TABLE school_tuition_obligation_audit__live_mig (
 id TEXT PRIMARY KEY, obligation_id TEXT NOT NULL, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 revision INTEGER NOT NULL, status TEXT NOT NULL, actor_id TEXT NOT NULL, occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO school_tuition_obligation_audit__live_mig SELECT * FROM school_tuition_obligation_audit;
DROP TABLE school_tuition_obligation_audit;
ALTER TABLE school_tuition_obligation_audit__live_mig RENAME TO school_tuition_obligation_audit;

-- Table: school_tuition_obligations
CREATE TABLE school_tuition_obligations__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES edu_schools(id), environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 owner_id TEXT NOT NULL, admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),
 payer_id TEXT NOT NULL, payer_kind TEXT NOT NULL CHECK(payer_kind IN ('student','academic_guardian','sprouts_guardian')),
 payer_link_id TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('tuition','meals','transport','materials','activities','examination')),
 label TEXT NOT NULL, gross_ugx INTEGER NOT NULL CHECK(gross_ugx>0), waiver_ugx INTEGER NOT NULL CHECK(waiver_ugx>=0 AND waiver_ugx<=gross_ugx),
 waiver_reason TEXT NOT NULL, due_day TEXT NOT NULL, learner_ref TEXT NOT NULL, term_label TEXT NOT NULL,
 stage TEXT NOT NULL, delivery_model TEXT NOT NULL, school_name TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('proposed','issued','rejected','void')), revision INTEGER NOT NULL DEFAULT 1,
 proposed_by TEXT NOT NULL, proposed_at TEXT NOT NULL DEFAULT(datetime('now')), reviewed_by TEXT, reviewed_at TEXT, review_reason TEXT,
 voided_by TEXT, voided_at TEXT, void_reason TEXT, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(proposed_by!=owner_id), CHECK(reviewed_by IS NULL OR reviewed_by=owner_id),
 CHECK(waiver_ugx=0 OR length(waiver_reason)>0)
);
INSERT INTO school_tuition_obligations__live_mig SELECT * FROM school_tuition_obligations;
DROP TABLE school_tuition_obligations;
ALTER TABLE school_tuition_obligations__live_mig RENAME TO school_tuition_obligations;
CREATE UNIQUE INDEX IF NOT EXISTS school_tuition_current_item ON school_tuition_obligations(school_id,environment,admission_id,category,label COLLATE NOCASE) WHERE status IN ('proposed','issued');
CREATE UNIQUE INDEX IF NOT EXISTS school_tuition_one_term_charge ON school_tuition_obligations(school_id,environment,admission_id) WHERE category='tuition' AND status IN ('proposed','issued');

-- Table: school_tuition_sandbox_receipts
CREATE TABLE school_tuition_sandbox_receipts__live_mig (
 id TEXT PRIMARY KEY, obligation_id TEXT NOT NULL REFERENCES school_tuition_obligations(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 owner_id TEXT NOT NULL, payer_id TEXT NOT NULL, obligation_revision INTEGER NOT NULL CHECK(obligation_revision>=2),
 amount_ugx INTEGER NOT NULL CHECK(amount_ugx>0), expected_balance_ugx INTEGER NOT NULL CHECK(expected_balance_ugx>=amount_ugx),
 request_id TEXT NOT NULL, ledger_key TEXT NOT NULL UNIQUE, paid_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(payer_id,environment,request_id)
);
INSERT INTO school_tuition_sandbox_receipts__live_mig SELECT * FROM school_tuition_sandbox_receipts;
DROP TABLE school_tuition_sandbox_receipts;
ALTER TABLE school_tuition_sandbox_receipts__live_mig RENAME TO school_tuition_sandbox_receipts;
CREATE INDEX IF NOT EXISTS school_tuition_receipts_obligation ON school_tuition_sandbox_receipts(obligation_id,environment);

-- Table: school_tuition_sandbox_refunds
CREATE TABLE school_tuition_sandbox_refunds__live_mig (
 id TEXT PRIMARY KEY, receipt_id TEXT NOT NULL REFERENCES school_tuition_sandbox_receipts(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')), owner_id TEXT NOT NULL,
 proposed_by TEXT NOT NULL, reason TEXT NOT NULL CHECK(length(reason)>0), proposed_at TEXT NOT NULL DEFAULT(datetime('now')),
 status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected')), revision INTEGER NOT NULL DEFAULT 1,
 reviewed_by TEXT, reviewed_at TEXT, review_reason TEXT, ledger_key TEXT UNIQUE,
 CHECK(proposed_by!=owner_id), CHECK(reviewed_by IS NULL OR reviewed_by=owner_id),
 CHECK((status='approved' AND ledger_key IS NOT NULL) OR (status!='approved' AND ledger_key IS NULL))
);
INSERT INTO school_tuition_sandbox_refunds__live_mig SELECT * FROM school_tuition_sandbox_refunds;
DROP TABLE school_tuition_sandbox_refunds;
ALTER TABLE school_tuition_sandbox_refunds__live_mig RENAME TO school_tuition_sandbox_refunds;
CREATE UNIQUE INDEX IF NOT EXISTS school_tuition_current_refund ON school_tuition_sandbox_refunds(receipt_id) WHERE status IN ('proposed','approved');

-- Table: sprouts_care_events
CREATE TABLE sprouts_care_events__live_mig (
 id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 kind TEXT NOT NULL CHECK(kind IN ('arrival','hold','release','meal','nap','hydration','hygiene','activity','observation')),
 actor_id TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_care_events__live_mig SELECT * FROM sprouts_care_events;
DROP TABLE sprouts_care_events;
ALTER TABLE sprouts_care_events__live_mig RENAME TO sprouts_care_events;
CREATE INDEX IF NOT EXISTS idx_sprouts_events_visit ON sprouts_care_events(visit_id,occurred_at);

-- Table: sprouts_care_plan_acknowledgments
CREATE TABLE sprouts_care_plan_acknowledgments__live_mig (
 id TEXT PRIMARY KEY,plan_id TEXT NOT NULL REFERENCES sprouts_individual_care_plans(id),visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id),
 school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),member_id TEXT NOT NULL,responsibility_revision INTEGER NOT NULL,
 acknowledged_by TEXT NOT NULL,acknowledged_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(plan_id,visit_id,member_id,responsibility_revision)
);
INSERT INTO sprouts_care_plan_acknowledgments__live_mig SELECT * FROM sprouts_care_plan_acknowledgments;
DROP TABLE sprouts_care_plan_acknowledgments;
ALTER TABLE sprouts_care_plan_acknowledgments__live_mig RENAME TO sprouts_care_plan_acknowledgments;

-- Table: sprouts_care_visits
CREATE TABLE sprouts_care_visits__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, learner_ref TEXT NOT NULL CHECK(length(trim(learner_ref))>0),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')), care_day TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('in_care','held','released')),
 dropoff_ref TEXT NOT NULL CHECK(length(trim(dropoff_ref))>0), received_by TEXT NOT NULL,
 received_at TEXT NOT NULL DEFAULT(datetime('now')), held_by TEXT, held_at TEXT, hold_reason TEXT, pickup_authorization_id TEXT, released_by TEXT, released_at TEXT,
 UNIQUE(school_id,learner_ref,environment,care_day),
 CHECK((state='released' AND pickup_authorization_id IS NOT NULL AND released_by IS NOT NULL AND released_at IS NOT NULL) OR state!='released')
);
INSERT INTO sprouts_care_visits__live_mig SELECT * FROM sprouts_care_visits;
DROP TABLE sprouts_care_visits;
ALTER TABLE sprouts_care_visits__live_mig RENAME TO sprouts_care_visits;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_open_care ON sprouts_care_visits(school_id,learner_ref,environment) WHERE state IN ('in_care','held');

-- Table: sprouts_collectors
CREATE TABLE sprouts_collectors__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, learner_ref TEXT NOT NULL CHECK(length(trim(learner_ref))>0),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')), guardian_link_id TEXT NOT NULL REFERENCES sprouts_guardians(id),
 collector_ref TEXT NOT NULL CHECK(length(trim(collector_ref))>0),
 status TEXT NOT NULL CHECK(status IN ('proposed','approved','revoked')),
 proposed_at TEXT NOT NULL DEFAULT(datetime('now')), approved_by TEXT, approved_at TEXT, approved_day TEXT,
 UNIQUE(school_id,learner_ref,environment,collector_ref)
);
INSERT INTO sprouts_collectors__live_mig SELECT * FROM sprouts_collectors;
DROP TABLE sprouts_collectors;
ALTER TABLE sprouts_collectors__live_mig RENAME TO sprouts_collectors;

-- Table: sprouts_custody_audit
CREATE TABLE sprouts_custody_audit__live_mig (
 id TEXT PRIMARY KEY,
 case_id TEXT NOT NULL REFERENCES sprouts_custody_cases(id),
 school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 status TEXT NOT NULL CHECK(status IN ('open','review_requested','cleared')),
 revision INTEGER NOT NULL,
 actor_id TEXT NOT NULL,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_custody_audit__live_mig SELECT * FROM sprouts_custody_audit;
DROP TABLE sprouts_custody_audit;
ALTER TABLE sprouts_custody_audit__live_mig RENAME TO sprouts_custody_audit;

-- Table: sprouts_custody_cases
CREATE TABLE sprouts_custody_cases__live_mig (
 id TEXT PRIMARY KEY,
 school_id TEXT NOT NULL,
 learner_ref TEXT NOT NULL CHECK(length(trim(learner_ref))>0),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 reason TEXT NOT NULL CHECK(reason IN ('custody_conflict','suspected_coercion','authority_uncertain')),
 status TEXT NOT NULL CHECK(status IN ('open','review_requested','cleared')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 opened_by TEXT NOT NULL,
 opened_at TEXT NOT NULL DEFAULT(datetime('now')),
 requested_by TEXT,
 requested_at TEXT,
 reviewed_by TEXT,
 reviewed_at TEXT,
 decision_by TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_custody_cases__live_mig SELECT * FROM sprouts_custody_cases;
DROP TABLE sprouts_custody_cases;
ALTER TABLE sprouts_custody_cases__live_mig RENAME TO sprouts_custody_cases;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_one_custody_case ON sprouts_custody_cases(school_id,learner_ref,environment) WHERE status IN ('open','review_requested');

-- Table: sprouts_custom_template_audit
CREATE TABLE sprouts_custom_template_audit__live_mig(
 id TEXT PRIMARY KEY,template_id TEXT NOT NULL REFERENCES sprouts_custom_templates(id),school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),status TEXT NOT NULL,actor_id TEXT NOT NULL,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_custom_template_audit__live_mig SELECT * FROM sprouts_custom_template_audit;
DROP TABLE sprouts_custom_template_audit;
ALTER TABLE sprouts_custom_template_audit__live_mig RENAME TO sprouts_custom_template_audit;

-- Table: sprouts_custom_templates
CREATE TABLE sprouts_custom_templates__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 owner_id TEXT NOT NULL, author_member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id),
 author_id TEXT NOT NULL, request_id TEXT NOT NULL, previous_id TEXT REFERENCES sprouts_custom_templates(id),
 version INTEGER NOT NULL CHECK(version>=1), content_json TEXT NOT NULL CHECK(json_valid(content_json) AND json_type(content_json)='object'),
 status TEXT NOT NULL CHECK(status IN('proposed','approved','rejected','archived')), changed_by TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(author_id!=owner_id), UNIQUE(school_id,environment,author_id,request_id), UNIQUE(previous_id)
);
INSERT INTO sprouts_custom_templates__live_mig SELECT * FROM sprouts_custom_templates;
DROP TABLE sprouts_custom_templates;
ALTER TABLE sprouts_custom_templates__live_mig RENAME TO sprouts_custom_templates;
CREATE INDEX IF NOT EXISTS sprouts_custom_school_status ON sprouts_custom_templates(school_id,environment,status);

-- Table: sprouts_daily_diary
CREATE TABLE sprouts_daily_diary__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id),
 request_id TEXT NOT NULL, member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id),
 responsibility_revision INTEGER NOT NULL, room_id TEXT NOT NULL REFERENCES sprouts_rooms(id),
 category TEXT NOT NULL, outcome TEXT NOT NULL, recorded_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,request_id),
 CHECK((category='meal' AND outcome IN ('all','some','declined')) OR
       (category='hydration' AND outcome IN ('offered','drank','declined')) OR
       (category='nap' AND outcome IN ('started','ended','rested')) OR
       (category='hygiene' AND outcome IN ('completed','assisted')) OR
       (category='activity' AND outcome IN ('participated','observed','adapted')))
);
INSERT INTO sprouts_daily_diary__live_mig SELECT * FROM sprouts_daily_diary;
DROP TABLE sprouts_daily_diary;
ALTER TABLE sprouts_daily_diary__live_mig RENAME TO sprouts_daily_diary;
CREATE INDEX IF NOT EXISTS idx_sprouts_daily_diary_visit ON sprouts_daily_diary(visit_id,recorded_at);

-- Table: sprouts_daily_diary_corrections
CREATE TABLE sprouts_daily_diary_corrections__live_mig (
 entry_id TEXT PRIMARY KEY REFERENCES sprouts_daily_diary(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 owner_id TEXT NOT NULL, reason TEXT NOT NULL CHECK(reason IN ('entry_error','duplicate','wrong_routine')),
 corrected_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_daily_diary_corrections__live_mig SELECT * FROM sprouts_daily_diary_corrections;
DROP TABLE sprouts_daily_diary_corrections;
ALTER TABLE sprouts_daily_diary_corrections__live_mig RENAME TO sprouts_daily_diary_corrections;

-- Table: sprouts_guardians
CREATE TABLE sprouts_guardians__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, learner_ref TEXT NOT NULL CHECK(length(trim(learner_ref))>0),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')), guardian_id TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('invited','accepted','verified','revoked')),
 invited_by TEXT NOT NULL, invited_at TEXT NOT NULL DEFAULT(datetime('now')),
 accepted_at TEXT, verified_by TEXT, verified_at TEXT,
 UNIQUE(school_id,environment,learner_ref,guardian_id)
);
INSERT INTO sprouts_guardians__live_mig SELECT * FROM sprouts_guardians;
DROP TABLE sprouts_guardians;
ALTER TABLE sprouts_guardians__live_mig RENAME TO sprouts_guardians;
CREATE INDEX IF NOT EXISTS idx_sprouts_guardian_account ON sprouts_guardians(guardian_id,environment,status);

-- Table: sprouts_home_children
CREATE TABLE sprouts_home_children__live_mig (
 id TEXT PRIMARY KEY, route_id TEXT NOT NULL REFERENCES sprouts_home_routes(id), school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')), visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id),
 responsibility_revision INTEGER NOT NULL, stop_ref TEXT NOT NULL CHECK(length(trim(stop_ref))>0),
 state TEXT NOT NULL CHECK(state IN('expected','boarded','released','returned','cancelled')),
 guardian_link_id TEXT REFERENCES sprouts_guardians(id), consent TEXT NOT NULL DEFAULT 'pending' CHECK(consent IN('pending','consented','revoked')),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(route_id,visit_id)
);
INSERT INTO sprouts_home_children__live_mig SELECT * FROM sprouts_home_children;
DROP TABLE sprouts_home_children;
ALTER TABLE sprouts_home_children__live_mig RENAME TO sprouts_home_children;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_home_active_visit ON sprouts_home_children(visit_id) WHERE state IN('expected','boarded');

-- Table: sprouts_home_routes
CREATE TABLE sprouts_home_routes__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 owner_id TEXT NOT NULL, vehicle_ref TEXT NOT NULL CHECK(length(trim(vehicle_ref))>0), care_day TEXT NOT NULL,
 driver_member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id),
 attendant_member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id),
 capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 40),
 roster_json TEXT NOT NULL CHECK(json_valid(roster_json) AND json_array_length(roster_json) BETWEEN 1 AND capacity),
 driver_accepted INTEGER NOT NULL DEFAULT 0 CHECK(driver_accepted IN(0,1)),
 attendant_accepted INTEGER NOT NULL DEFAULT 0 CHECK(attendant_accepted IN(0,1)),
 status TEXT NOT NULL CHECK(status IN('planned','moving','stopped','campus_pending','campus','completed','cancelled')),
 stop_child_id TEXT, recovery_member_id TEXT REFERENCES sprouts_staff_memberships(id),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(driver_member_id!=attendant_member_id),
 CHECK((status='stopped')=(stop_child_id IS NOT NULL))
);
INSERT INTO sprouts_home_routes__live_mig SELECT * FROM sprouts_home_routes;
DROP TABLE sprouts_home_routes;
ALTER TABLE sprouts_home_routes__live_mig RENAME TO sprouts_home_routes;

-- Table: sprouts_incident_followups
CREATE TABLE sprouts_incident_followups__live_mig (
 report_id TEXT PRIMARY KEY REFERENCES sprouts_incident_reviews(report_id),school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),completed_by TEXT NOT NULL,
 outcome TEXT NOT NULL CHECK(outcome IN ('followup_documented','school_procedure_completed')),
 completed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_incident_followups__live_mig SELECT * FROM sprouts_incident_followups;
DROP TABLE sprouts_incident_followups;
ALTER TABLE sprouts_incident_followups__live_mig RENAME TO sprouts_incident_followups;

-- Table: sprouts_incident_reports
CREATE TABLE sprouts_incident_reports__live_mig (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id), request_id TEXT NOT NULL,
 member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id), responsibility_revision INTEGER NOT NULL,
 room_id TEXT NOT NULL REFERENCES sprouts_rooms(id), reported_by TEXT NOT NULL,
 category TEXT NOT NULL CHECK(category IN ('injury_observed','unwell_observed','environment_concern','confidential_safeguarding')),
 priority TEXT NOT NULL CHECK(priority IN ('attention','immediate_attention')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,request_id)
);
INSERT INTO sprouts_incident_reports__live_mig SELECT * FROM sprouts_incident_reports;
DROP TABLE sprouts_incident_reports;
ALTER TABLE sprouts_incident_reports__live_mig RENAME TO sprouts_incident_reports;
CREATE INDEX IF NOT EXISTS idx_sprouts_incident_school ON sprouts_incident_reports(school_id,created_at);

-- Table: sprouts_incident_reviews
CREATE TABLE sprouts_incident_reviews__live_mig (
 report_id TEXT PRIMARY KEY REFERENCES sprouts_incident_reports(id), school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),reviewed_by TEXT NOT NULL,
 family_notice INTEGER NOT NULL CHECK(family_notice IN (0,1)), reviewed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_incident_reviews__live_mig SELECT * FROM sprouts_incident_reviews;
DROP TABLE sprouts_incident_reviews;
ALTER TABLE sprouts_incident_reviews__live_mig RENAME TO sprouts_incident_reviews;

-- Table: sprouts_individual_care_plans
CREATE TABLE sprouts_individual_care_plans__live_mig (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),learner_ref TEXT NOT NULL CHECK(length(trim(learner_ref))>0),
 owner_id TEXT NOT NULL,guardian_link_id TEXT NOT NULL REFERENCES sprouts_guardians(id),version INTEGER NOT NULL CHECK(version>=1),
 request_id TEXT NOT NULL,content_json TEXT NOT NULL CHECK(json_valid(content_json)),status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected')),
 proposed_by TEXT NOT NULL,proposed_at TEXT NOT NULL DEFAULT(datetime('now')),reviewed_by TEXT,reviewed_at TEXT,
 CHECK((status='proposed' AND reviewed_by IS NULL AND reviewed_at IS NULL) OR (status IN ('approved','rejected') AND reviewed_by IS NOT NULL AND reviewed_by!=proposed_by AND reviewed_at IS NOT NULL)),
 UNIQUE(school_id,environment,owner_id,learner_ref,version),UNIQUE(school_id,environment,guardian_link_id,request_id)
);
INSERT INTO sprouts_individual_care_plans__live_mig SELECT * FROM sprouts_individual_care_plans;
DROP TABLE sprouts_individual_care_plans;
ALTER TABLE sprouts_individual_care_plans__live_mig RENAME TO sprouts_individual_care_plans;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_care_plan_pending ON sprouts_individual_care_plans(school_id,environment,owner_id,learner_ref) WHERE status='proposed';

-- Table: sprouts_learning_audit
CREATE TABLE sprouts_learning_audit__live_mig (
 id TEXT PRIMARY KEY,object_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),kind TEXT NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_learning_audit__live_mig SELECT * FROM sprouts_learning_audit;
DROP TABLE sprouts_learning_audit;
ALTER TABLE sprouts_learning_audit__live_mig RENAME TO sprouts_learning_audit;

-- Table: sprouts_learning_observations
CREATE TABLE sprouts_learning_observations__live_mig (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),plan_id TEXT NOT NULL REFERENCES sprouts_learning_plans(id),
 template_id TEXT NOT NULL,source TEXT NOT NULL CHECK(source IN ('home','onsite')),request_id TEXT NOT NULL,reporter_id TEXT NOT NULL,
 visit_id TEXT,responsibility_revision INTEGER,room_id TEXT,guardian_link_id TEXT,
 outcome TEXT NOT NULL CHECK(outcome IN ('participated','observed','adapted','declined')),
 status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected')),recorded_at TEXT NOT NULL DEFAULT(datetime('now')),reviewed_by TEXT,reviewed_at TEXT,
 UNIQUE(school_id,environment,reporter_id,request_id),
 CHECK((source='onsite' AND visit_id IS NOT NULL AND responsibility_revision IS NOT NULL AND room_id IS NOT NULL AND guardian_link_id IS NULL) OR (source='home' AND visit_id IS NULL AND responsibility_revision IS NULL AND room_id IS NULL AND guardian_link_id IS NOT NULL)),
 CHECK(reviewed_by IS NULL OR reviewed_by!=reporter_id)
);
INSERT INTO sprouts_learning_observations__live_mig SELECT * FROM sprouts_learning_observations;
DROP TABLE sprouts_learning_observations;
ALTER TABLE sprouts_learning_observations__live_mig RENAME TO sprouts_learning_observations;
CREATE UNIQUE INDEX IF NOT EXISTS sprouts_learning_one_observation ON sprouts_learning_observations(plan_id,template_id) WHERE status IN ('proposed','approved');

-- Table: sprouts_learning_plans
CREATE TABLE sprouts_learning_plans__live_mig (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),owner_id TEXT NOT NULL,
 admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),profile_id TEXT NOT NULL REFERENCES sprouts_learning_profiles(id),
 plan_day TEXT NOT NULL,mode TEXT NOT NULL CHECK(mode IN ('home','onsite')),
 templates_json TEXT NOT NULL CHECK(json_valid(templates_json) AND json_array_length(templates_json) BETWEEN 1 AND 4),
 request_id TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('published','withdrawn')),created_at TEXT NOT NULL DEFAULT(datetime('now')),withdrawn_at TEXT,
 UNIQUE(school_id,environment,owner_id,request_id)
);
INSERT INTO sprouts_learning_plans__live_mig SELECT * FROM sprouts_learning_plans;
DROP TABLE sprouts_learning_plans;
ALTER TABLE sprouts_learning_plans__live_mig RENAME TO sprouts_learning_plans;
CREATE UNIQUE INDEX IF NOT EXISTS sprouts_learning_one_plan ON sprouts_learning_plans(school_id,environment,admission_id,plan_day,mode) WHERE status='published';

-- Table: sprouts_learning_profiles
CREATE TABLE sprouts_learning_profiles__live_mig (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 owner_id TEXT NOT NULL,admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),guardian_link_id TEXT NOT NULL REFERENCES sprouts_guardians(id),
 band TEXT NOT NULL CHECK(band IN ('infant','younger_toddler','older_toddler','kindergarten')),version INTEGER NOT NULL CHECK(version>=1),
 status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected')),proposed_by TEXT NOT NULL,proposed_at TEXT NOT NULL DEFAULT(datetime('now')),
 reviewed_by TEXT,reviewed_at TEXT,UNIQUE(school_id,environment,admission_id,version),
 CHECK(proposed_by!=owner_id),CHECK(reviewed_by IS NULL OR reviewed_by=owner_id)
);
INSERT INTO sprouts_learning_profiles__live_mig SELECT * FROM sprouts_learning_profiles;
DROP TABLE sprouts_learning_profiles;
ALTER TABLE sprouts_learning_profiles__live_mig RENAME TO sprouts_learning_profiles;
CREATE UNIQUE INDEX IF NOT EXISTS sprouts_learning_one_pending ON sprouts_learning_profiles(school_id,environment,admission_id) WHERE status='proposed';

-- Table: sprouts_outing_rehearsals
CREATE TABLE sprouts_outing_rehearsals__live_mig(
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id),destination_ref TEXT NOT NULL CHECK(length(trim(destination_ref))>0),
 opened_by TEXT NOT NULL,escort_member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id),responsibility_revision INTEGER NOT NULL,
 guardian_link_id TEXT REFERENCES sprouts_guardians(id),
 status TEXT NOT NULL CHECK(status IN ('proposed','consented','outbound','returned','completed','cancelled')),
 revision INTEGER NOT NULL DEFAULT 1,consent_revoked INTEGER NOT NULL DEFAULT 0 CHECK(consent_revoked IN (0,1)),
 changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_outing_rehearsals__live_mig SELECT * FROM sprouts_outing_rehearsals;
DROP TABLE sprouts_outing_rehearsals;
ALTER TABLE sprouts_outing_rehearsals__live_mig RENAME TO sprouts_outing_rehearsals;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_one_open_outing ON sprouts_outing_rehearsals(visit_id) WHERE status IN ('proposed','consented','outbound','returned');

-- Table: sprouts_pickup_authorizations
CREATE TABLE sprouts_pickup_authorizations__live_mig (
 id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id), school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')), guardian_link_id TEXT NOT NULL REFERENCES sprouts_guardians(id),
 collector_id TEXT NOT NULL REFERENCES sprouts_collectors(id),
 pass_hash TEXT NOT NULL UNIQUE, authorized_at TEXT NOT NULL DEFAULT(datetime('now')), approved_day TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('authorized','revoked','consumed')),
 consumed_at TEXT
);
INSERT INTO sprouts_pickup_authorizations__live_mig SELECT * FROM sprouts_pickup_authorizations;
DROP TABLE sprouts_pickup_authorizations;
ALTER TABLE sprouts_pickup_authorizations__live_mig RENAME TO sprouts_pickup_authorizations;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_one_pickup ON sprouts_pickup_authorizations(visit_id) WHERE status='authorized';

-- Table: sprouts_responsibility
CREATE TABLE sprouts_responsibility__live_mig (
 visit_id TEXT PRIMARY KEY REFERENCES sprouts_care_visits(id),
 school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 current_member_id TEXT REFERENCES sprouts_staff_memberships(id),
 proposed_member_id TEXT REFERENCES sprouts_staff_memberships(id),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 changed_by TEXT NOT NULL,
 changed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_responsibility__live_mig SELECT * FROM sprouts_responsibility;
DROP TABLE sprouts_responsibility;
ALTER TABLE sprouts_responsibility__live_mig RENAME TO sprouts_responsibility;

-- Table: sprouts_roll_call_drills
CREATE TABLE sprouts_roll_call_drills__live_mig(
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL REFERENCES edu_schools(id),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),opened_by TEXT NOT NULL,
 request_id TEXT NOT NULL,opened_at TEXT NOT NULL DEFAULT(datetime('now')),
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','completed','abandoned')),
 closed_by TEXT,closed_at TEXT,UNIQUE(school_id,environment,request_id)
);
INSERT INTO sprouts_roll_call_drills__live_mig SELECT * FROM sprouts_roll_call_drills;
DROP TABLE sprouts_roll_call_drills;
ALTER TABLE sprouts_roll_call_drills__live_mig RENAME TO sprouts_roll_call_drills;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_open_drill ON sprouts_roll_call_drills(school_id,environment) WHERE status='open';

-- Table: sprouts_room_audit
CREATE TABLE sprouts_room_audit__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 object_kind TEXT NOT NULL CHECK(object_kind IN ('room','visit')),
 object_id TEXT NOT NULL, revision INTEGER NOT NULL, action TEXT NOT NULL, actor_id TEXT NOT NULL,
 room_id TEXT, capacity INTEGER, occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_room_audit__live_mig SELECT * FROM sprouts_room_audit;
DROP TABLE sprouts_room_audit;
ALTER TABLE sprouts_room_audit__live_mig RENAME TO sprouts_room_audit;

-- Table: sprouts_room_positions
CREATE TABLE sprouts_room_positions__live_mig (
 visit_id TEXT PRIMARY KEY REFERENCES sprouts_care_visits(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 current_room_id TEXT REFERENCES sprouts_rooms(id), proposed_room_id TEXT REFERENCES sprouts_rooms(id),
 responsibility_revision INTEGER NOT NULL, proposed_member_id TEXT REFERENCES sprouts_staff_memberships(id),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_room_positions__live_mig SELECT * FROM sprouts_room_positions;
DROP TABLE sprouts_room_positions;
ALTER TABLE sprouts_room_positions__live_mig RENAME TO sprouts_room_positions;
CREATE INDEX IF NOT EXISTS idx_sprouts_positions_room ON sprouts_room_positions(school_id,environment,current_room_id);

-- Table: sprouts_rooms
CREATE TABLE sprouts_rooms__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 room_ref TEXT NOT NULL CHECK(length(trim(room_ref))>0), kind TEXT NOT NULL CHECK(kind IN ('indoor','outdoor','activity')),
 capacity INTEGER NOT NULL CHECK(capacity>0), status TEXT NOT NULL CHECK(status IN ('active','closed')),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,room_ref)
);
INSERT INTO sprouts_rooms__live_mig SELECT * FROM sprouts_rooms;
DROP TABLE sprouts_rooms;
ALTER TABLE sprouts_rooms__live_mig RENAME TO sprouts_rooms;

-- Table: sprouts_safety_events
CREATE TABLE sprouts_safety_events__live_mig (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, learner_ref TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')), object_kind TEXT NOT NULL, object_id TEXT NOT NULL,
 kind TEXT NOT NULL, actor_id TEXT NOT NULL, occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_safety_events__live_mig SELECT * FROM sprouts_safety_events;
DROP TABLE sprouts_safety_events;
ALTER TABLE sprouts_safety_events__live_mig RENAME TO sprouts_safety_events;

-- Table: sprouts_staff_audit
CREATE TABLE sprouts_staff_audit__live_mig (
 id TEXT PRIMARY KEY,
 school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 object_id TEXT NOT NULL,
 action TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 revision INTEGER NOT NULL,
 prior_member_id TEXT,
 current_member_id TEXT,
 proposed_member_id TEXT,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
INSERT INTO sprouts_staff_audit__live_mig SELECT * FROM sprouts_staff_audit;
DROP TABLE sprouts_staff_audit;
ALTER TABLE sprouts_staff_audit__live_mig RENAME TO sprouts_staff_audit;

-- Table: sprouts_staff_memberships
CREATE TABLE sprouts_staff_memberships__live_mig (
 id TEXT PRIMARY KEY,
 school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 staff_id TEXT NOT NULL,
 owner_id TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role='caregiver'),
 status TEXT NOT NULL CHECK(status IN ('invited','accepted','verified','revoked')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 invited_at TEXT NOT NULL DEFAULT(datetime('now')),
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 decision_by TEXT NOT NULL,
 CHECK(staff_id!=owner_id),
 UNIQUE(school_id,environment,staff_id)
);
INSERT INTO sprouts_staff_memberships__live_mig SELECT * FROM sprouts_staff_memberships;
DROP TABLE sprouts_staff_memberships;
ALTER TABLE sprouts_staff_memberships__live_mig RENAME TO sprouts_staff_memberships;
CREATE INDEX IF NOT EXISTS idx_sprouts_staff_account ON sprouts_staff_memberships(staff_id,environment,status);

-- Table: sprouts_transport_children
CREATE TABLE sprouts_transport_children__live_mig(
 id TEXT PRIMARY KEY,manifest_id TEXT NOT NULL REFERENCES sprouts_transport_manifests(id),school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id),outing_id TEXT NOT NULL UNIQUE REFERENCES sprouts_outing_rehearsals(id),responsibility_revision INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('expected','boarded','returned')),revision INTEGER NOT NULL DEFAULT 1,changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now')),UNIQUE(manifest_id,visit_id)
);
INSERT INTO sprouts_transport_children__live_mig SELECT * FROM sprouts_transport_children;
DROP TABLE sprouts_transport_children;
ALTER TABLE sprouts_transport_children__live_mig RENAME TO sprouts_transport_children;
CREATE INDEX IF NOT EXISTS idx_sprouts_transport_visit ON sprouts_transport_children(visit_id,environment,school_id);

-- Table: sprouts_transport_manifests
CREATE TABLE sprouts_transport_manifests__live_mig(
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),owner_id TEXT NOT NULL,
 vehicle_ref TEXT NOT NULL CHECK(length(trim(vehicle_ref))>0),destination_ref TEXT NOT NULL CHECK(length(trim(destination_ref))>0),
 driver_member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id),attendant_member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id),
 capacity INTEGER NOT NULL CHECK(capacity>0),roster_json TEXT NOT NULL CHECK(json_valid(roster_json) AND json_array_length(roster_json)>0 AND json_array_length(roster_json)<=capacity),
 driver_accepted INTEGER NOT NULL DEFAULT 0 CHECK(driver_accepted IN (0,1)),attendant_accepted INTEGER NOT NULL DEFAULT 0 CHECK(attendant_accepted IN (0,1)),
 status TEXT NOT NULL CHECK(status IN ('planned','outbound','returned','completed','cancelled')),revision INTEGER NOT NULL DEFAULT 1,changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(driver_member_id!=attendant_member_id)
);
INSERT INTO sprouts_transport_manifests__live_mig SELECT * FROM sprouts_transport_manifests;
DROP TABLE sprouts_transport_manifests;
ALTER TABLE sprouts_transport_manifests__live_mig RENAME TO sprouts_transport_manifests;

-- 3. Recreate all triggers with live-compatible environment matching
CREATE TRIGGER IF NOT EXISTS academic_attendance_create AFTER INSERT ON school_academic_attendance BEGIN
 INSERT INTO school_academic_attendance_audit(id,attendance_id,school_id,environment,revision,action,actor_id,result,actual_mode,pending_result,pending_mode,correction_reason,requested_by) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.action,NEW.changed_by,NEW.result,NEW.actual_mode,NEW.pending_result,NEW.pending_mode,NEW.correction_reason,NEW.requested_by);
END;
CREATE TRIGGER IF NOT EXISTS academic_attendance_immutable_scope BEFORE UPDATE OF school_id,environment,session_id,admission_id,learner_ref,planned_mode ON school_academic_attendance BEGIN
 SELECT RAISE(ABORT,'immutable attendance snapshot');
END;
CREATE TRIGGER IF NOT EXISTS academic_attendance_update AFTER UPDATE OF revision ON school_academic_attendance WHEN NEW.revision!=OLD.revision BEGIN
 INSERT INTO school_academic_attendance_audit(id,attendance_id,school_id,environment,revision,action,actor_id,result,actual_mode,pending_result,pending_mode,correction_reason,requested_by) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.action,NEW.changed_by,NEW.result,NEW.actual_mode,COALESCE(NEW.pending_result,OLD.pending_result),CASE WHEN NEW.action IN ('correction_approved','correction_rejected') THEN OLD.pending_mode ELSE NEW.pending_mode END,COALESCE(NEW.correction_reason,OLD.correction_reason),COALESCE(NEW.requested_by,OLD.requested_by));
END;
CREATE TRIGGER IF NOT EXISTS campus_research_final_gate BEFORE INSERT ON school_campus_research_final_reviews WHEN NOT EXISTS(
 SELECT 1 FROM school_campus_research_plans p WHERE p.id=NEW.plan_id AND p.status='approved' AND p.revision=NEW.plan_revision AND p.examiner_id=NEW.examiner_id
 AND (SELECT COUNT(*) FROM school_campus_research_milestones m WHERE m.plan_id=p.id)=json_array_length(p.milestones_json)
 AND NOT EXISTS(SELECT 1 FROM school_campus_research_milestones m WHERE m.plan_id=p.id AND NOT EXISTS(
 SELECT 1 FROM school_campus_research_submissions s WHERE s.milestone_id=m.id AND s.plan_id=p.id AND s.status='accepted'
 AND s.attempt=(SELECT MAX(q.attempt) FROM school_campus_research_submissions q WHERE q.milestone_id=m.id)
 AND NOT EXISTS(SELECT 1 FROM school_campus_research_final_reviews f WHERE f.target_submission_id=s.id)))
 AND (NEW.outcome='completed' OR EXISTS(SELECT 1 FROM school_campus_research_submissions s WHERE s.id=NEW.target_submission_id AND s.plan_id=p.id AND s.status='accepted' AND s.attempt=(SELECT MAX(q.attempt) FROM school_campus_research_submissions q WHERE q.milestone_id=s.milestone_id)))
) BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS campus_research_final_record AFTER INSERT ON school_campus_research_final_reviews BEGIN
 UPDATE school_campus_research_plans SET status=CASE WHEN NEW.outcome='completed' THEN 'completed' ELSE 'approved' END,revision=revision+1,changed_by=NEW.examiner_id,changed_at=datetime('now') WHERE id=NEW.plan_id;
 INSERT INTO school_campus_research_audit(id,plan_id,object_id,kind,revision,action,actor_id) VALUES(NEW.id,NEW.plan_id,NEW.id,'final_review',NEW.plan_revision,NEW.outcome,NEW.examiner_id);
END;
CREATE TRIGGER IF NOT EXISTS campus_research_plan_audit AFTER UPDATE OF revision ON school_campus_research_plans BEGIN
 INSERT INTO school_campus_research_audit(id,plan_id,object_id,kind,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.id,'plan',NEW.revision,CASE WHEN OLD.status=NEW.status THEN 'examiner_revision_requested' ELSE NEW.status END,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS campus_research_plan_create AFTER INSERT ON school_campus_research_plans BEGIN
 INSERT INTO school_campus_research_milestones(id,plan_id,position,kind,label,due_day)
 SELECT json_extract(j.value,'$.id'),NEW.id,CAST(j.key AS INTEGER)+1,json_extract(j.value,'$.kind'),json_extract(j.value,'$.label'),json_extract(j.value,'$.dueDay') FROM json_each(NEW.milestones_json) j;
 INSERT INTO school_campus_research_audit(id,plan_id,object_id,kind,revision,action,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.id,'plan',1,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS campus_research_plan_initial BEFORE INSERT ON school_campus_research_plans WHEN NEW.status!='proposed' OR NEW.revision!=1 OR NEW.changed_by!=NEW.coordinator_id BEGIN SELECT RAISE(ABORT,'invalid research plan proposal'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_plan_no_delete BEFORE DELETE ON school_campus_research_plans BEGIN SELECT RAISE(ABORT,'immutable research plan'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_plan_scope BEFORE UPDATE OF school_id,environment,owner_id,registration_id,programme_id,admission_id,intake_id,student_role_id,supervisor_role_id,examiner_appointment_id,student_id,supervisor_id,examiner_id,coordinator_id,title,milestones_json ON school_campus_research_plans BEGIN SELECT RAISE(ABORT,'immutable research plan'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_plan_transition BEFORE UPDATE ON school_campus_research_plans WHEN NEW.revision!=OLD.revision+1 OR NOT(
 (OLD.status='proposed' AND NEW.status IN('approved','rejected') AND NEW.changed_by=OLD.owner_id) OR
 (OLD.status='approved' AND NEW.status='withdrawn' AND NEW.changed_by=OLD.owner_id) OR
 (OLD.status='approved' AND NEW.status IN('approved','completed') AND NEW.changed_by=OLD.examiner_id AND EXISTS(SELECT 1 FROM school_campus_research_final_reviews f WHERE f.plan_id=OLD.id AND f.plan_revision=OLD.revision AND f.examiner_id=OLD.examiner_id AND f.outcome=CASE WHEN NEW.status='completed' THEN 'completed' ELSE 'revision_requested' END))
) BEGIN SELECT RAISE(ABORT,'invalid research plan transition'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_submission_audit AFTER UPDATE ON school_campus_research_submissions BEGIN
 INSERT INTO school_campus_research_audit(id,plan_id,object_id,kind,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.plan_id,NEW.id,'submission',NEW.revision,NEW.status,NEW.reviewed_by);
END;
CREATE TRIGGER IF NOT EXISTS campus_research_submission_create AFTER INSERT ON school_campus_research_submissions BEGIN
 INSERT INTO school_campus_research_audit(id,plan_id,object_id,kind,revision,action,actor_id) VALUES(NEW.id||'-1',NEW.plan_id,NEW.id,'submission',1,'submitted',NEW.student_id);
END;
CREATE TRIGGER IF NOT EXISTS campus_research_submission_initial BEFORE INSERT ON school_campus_research_submissions WHEN NEW.status!='submitted' OR NEW.revision!=1 OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL OR NEW.attempt!=COALESCE((SELECT MAX(q.attempt) FROM school_campus_research_submissions q WHERE q.milestone_id=NEW.milestone_id),0)+1 OR EXISTS(SELECT 1 FROM school_campus_research_submissions x WHERE x.milestone_id=NEW.milestone_id AND x.attempt=(SELECT MAX(y.attempt) FROM school_campus_research_submissions y WHERE y.milestone_id=NEW.milestone_id) AND (x.status='submitted' OR (x.status='accepted' AND NOT EXISTS(SELECT 1 FROM school_campus_research_final_reviews f WHERE f.target_submission_id=x.id)))) OR NOT EXISTS(SELECT 1 FROM school_campus_research_plans p JOIN school_campus_research_milestones m ON m.plan_id=p.id WHERE p.id=NEW.plan_id AND p.status='approved' AND p.student_id=NEW.student_id AND m.id=NEW.milestone_id) BEGIN SELECT RAISE(ABORT,'invalid research submission'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_submission_no_delete BEFORE DELETE ON school_campus_research_submissions BEGIN SELECT RAISE(ABORT,'immutable research evidence'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_submission_review BEFORE UPDATE ON school_campus_research_submissions WHEN OLD.status!='submitted' OR NEW.status NOT IN('accepted','revision_requested') OR NEW.revision!=OLD.revision+1 OR NEW.reviewed_at IS NULL OR NEW.feedback IS NULL OR NOT EXISTS(SELECT 1 FROM school_campus_research_plans p WHERE p.id=OLD.plan_id AND p.status='approved' AND p.supervisor_id=NEW.reviewed_by) BEGIN SELECT RAISE(ABORT,'invalid independent supervision review'); END;
CREATE TRIGGER IF NOT EXISTS campus_research_submission_scope BEFORE UPDATE OF plan_id,milestone_id,student_id,request_id,attempt,evidence_ref,reflection,submitted_at ON school_campus_research_submissions BEGIN SELECT RAISE(ABORT,'immutable submission evidence'); END;
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_audit_no_delete BEFORE DELETE ON school_classroom_commissioning_audit BEGIN SELECT RAISE(ABORT,'immutable school commissioning audit'); END;
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_audit_no_update BEFORE UPDATE ON school_classroom_commissioning_audit BEGIN SELECT RAISE(ABORT,'immutable school commissioning audit'); END;
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_changed AFTER UPDATE OF status ON school_classroom_commissioning BEGIN INSERT INTO school_classroom_commissioning_audit(id,commissioning_id,school_id,environment,revision,status,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_created AFTER INSERT ON school_classroom_commissioning BEGIN INSERT INTO school_classroom_commissioning_audit(id,commissioning_id,school_id,environment,revision,status,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_no_delete BEFORE DELETE ON school_classroom_commissioning BEGIN SELECT RAISE(ABORT,'immutable school commissioning history'); END;
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_scope BEFORE UPDATE OF school_id,environment,owner_id,version,profile_revision,offer_id,pathway,service_ref,site_ref,delivery_provider,capture_modes_json,checks_json,proposed_at ON school_classroom_commissioning BEGIN SELECT RAISE(ABORT,'immutable school commissioning proposal'); END;
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_transition BEFORE UPDATE ON school_classroom_commissioning WHEN NEW.revision!=OLD.revision+1 OR NOT ((OLD.status='proposed' AND NEW.status IN ('approved','rejected')) OR (OLD.status='approved' AND NEW.status='revoked' AND NEW.reviewed_by=OLD.reviewed_by AND NEW.reviewed_at=OLD.reviewed_at AND NEW.expires_at=OLD.expires_at)) BEGIN SELECT RAISE(ABORT,'invalid school commissioning decision'); END;
CREATE TRIGGER IF NOT EXISTS school_academic_account_binding_immutable BEFORE UPDATE OF school_id,environment,owner_id,account_id,role,admission_id,class_id ON school_academic_account_roles BEGIN
 SELECT RAISE(ABORT,'academic identity link is immutable');
END;
CREATE TRIGGER IF NOT EXISTS school_academic_account_invited AFTER INSERT ON school_academic_account_roles BEGIN
 INSERT INTO school_academic_account_audit(id,role_id,school_id,environment,status,revision,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.school_id,NEW.environment,NEW.status,NEW.revision,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_academic_account_transition AFTER UPDATE OF revision ON school_academic_account_roles WHEN NEW.revision!=OLD.revision BEGIN
 INSERT INTO school_academic_account_audit(id,role_id,school_id,environment,status,revision,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.status,NEW.revision,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_admission_created AFTER INSERT ON school_academic_admissions
BEGIN
  INSERT INTO school_academic_admission_events(admission_id,school_id,environment,revision,previous_status,status,actor_id)
  VALUES(NEW.id,NEW.school_id,NEW.environment,NEW.revision,NULL,NEW.status,NEW.actor_id);
END;
CREATE TRIGGER IF NOT EXISTS school_admission_transition AFTER UPDATE OF status ON school_academic_admissions
WHEN NEW.status != OLD.status
BEGIN
  INSERT INTO school_academic_admission_events(admission_id,school_id,environment,revision,previous_status,status,actor_id)
  VALUES(NEW.id,NEW.school_id,NEW.environment,NEW.revision,OLD.status,NEW.status,NEW.actor_id);
END;
CREATE TRIGGER IF NOT EXISTS school_calendar_consistent_period
 BEFORE INSERT ON school_academic_calendar_intakes
WHEN EXISTS(SELECT 1 FROM school_academic_calendar_intakes i WHERE i.school_id=NEW.school_id AND i.environment=NEW.environment AND i.stage=NEW.stage AND i.period_ref=NEW.period_ref AND (i.period_kind!=NEW.period_kind OR i.period_start!=NEW.period_start OR i.period_end!=NEW.period_end))
BEGIN
 SELECT RAISE(ABORT,'academic intake period dates conflict');
END;
CREATE TRIGGER IF NOT EXISTS school_calendar_immutable_intake
 BEFORE UPDATE OF school_id,environment,stage,period_kind,period_ref,intake_label,period_start,period_end,application_open,application_close,reporting_date ON school_academic_calendar_intakes
BEGIN
 SELECT RAISE(ABORT,'immutable academic intake dates');
END;
CREATE TRIGGER IF NOT EXISTS school_calendar_intake_created AFTER INSERT ON school_academic_calendar_intakes
BEGIN
 INSERT INTO school_academic_calendar_audit(id,school_id,environment,object_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,NEW.id,NEW.revision,'created',NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_calendar_intake_status AFTER UPDATE OF revision ON school_academic_calendar_intakes WHEN OLD.revision!=NEW.revision
BEGIN
 INSERT INTO school_academic_calendar_audit(id,school_id,environment,object_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_campus_admission_guard BEFORE UPDATE OF status ON school_academic_admissions
WHEN NEW.stage='compass' AND NEW.environment=NEW.environment AND NEW.status IN ('enrolled','completed') AND NEW.status!=OLD.status
 AND COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.requireCampusProgramme') ELSE 0 END FROM settings WHERE key='school_subscription_sandbox_policy'),0)=1
 AND NOT EXISTS(SELECT 1 FROM school_campus_registrations r JOIN school_campus_programmes c ON c.id=r.programme_id AND c.school_id=r.school_id AND c.environment=r.environment AND c.owner_id=r.owner_id AND c.status='approved'
 JOIN school_academic_calendar_intakes i ON i.id=c.intake_id AND i.school_id=c.school_id AND i.environment=c.environment AND i.stage='compass' AND i.intake_label=NEW.term_label
 JOIN edu_schools s ON s.id=r.school_id AND s.owner_id=r.owner_id AND s.status='active'
 WHERE r.admission_id=NEW.id AND r.school_id=NEW.school_id AND r.environment=NEW.environment AND r.status='approved'
 AND (NEW.status!='enrolled' OR r.admission_revision=OLD.revision)
 AND (NEW.status!='completed' OR EXISTS(SELECT 1 FROM school_progression_policies k JOIN school_progression_decisions d ON d.policy_id=k.id AND d.admission_id=NEW.id AND d.school_id=k.school_id AND d.environment=k.environment AND d.status='finalized' AND d.admission_revision=OLD.revision WHERE k.school_id=c.school_id AND k.environment=c.environment AND k.owner_id=c.owner_id AND k.intake_id=c.intake_id AND k.subjects_json=c.subjects_json AND k.minimum_credits=c.minimum_credits)))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS school_campus_cohort_subject_guard BEFORE INSERT ON school_academic_cohort_members
WHEN NEW.environment=NEW.environment AND NEW.status='active' AND EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.id=NEW.admission_id AND a.school_id=NEW.school_id AND a.environment=NEW.environment AND a.stage='compass')
 AND (COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.requireCampusProgramme') ELSE 0 END FROM settings WHERE key='school_subscription_sandbox_policy'),0)=1 OR EXISTS(SELECT 1 FROM school_campus_registrations r WHERE r.admission_id=NEW.admission_id AND r.school_id=NEW.school_id AND r.environment=NEW.environment AND r.status='approved'))
 AND NOT EXISTS(SELECT 1 FROM school_campus_registrations r JOIN school_campus_programmes c ON c.id=r.programme_id AND c.school_id=r.school_id AND c.environment=r.environment AND c.owner_id=r.owner_id AND c.status='approved' JOIN edu_schools s ON s.id=r.school_id AND s.owner_id=r.owner_id JOIN json_each(c.subjects_json) j WHERE r.admission_id=NEW.admission_id AND r.school_id=NEW.school_id AND r.environment=NEW.environment AND r.status='approved' AND json_extract(j.value,'$.classId')=NEW.class_id)
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS school_campus_programme_change AFTER UPDATE ON school_campus_programmes BEGIN INSERT INTO school_campus_audit(id,school_id,environment,object_id,kind,status,actor_id) VALUES(NEW.id||'-'||NEW.status,NEW.school_id,NEW.environment,NEW.id,'programme',NEW.status,NEW.reviewed_by); END;
CREATE TRIGGER IF NOT EXISTS school_campus_programme_create AFTER INSERT ON school_campus_programmes BEGIN INSERT INTO school_campus_audit(id,school_id,environment,object_id,kind,status,actor_id) VALUES(NEW.id||'-'||NEW.status,NEW.school_id,NEW.environment,NEW.id,'programme',NEW.status,NEW.proposed_by); END;
CREATE TRIGGER IF NOT EXISTS school_campus_programme_first BEFORE INSERT ON school_campus_programmes WHEN NEW.status!='proposed' OR NEW.reviewed_by IS NOT NULL BEGIN SELECT RAISE(ABORT,'invalid Campus proposal'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_programme_no_delete BEFORE DELETE ON school_campus_programmes BEGIN SELECT RAISE(ABORT,'immutable Campus programme history'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_programme_review BEFORE UPDATE ON school_campus_programmes WHEN OLD.status!='proposed' OR NEW.status NOT IN ('approved','rejected') OR NEW.reviewed_by IS NOT NEW.owner_id OR NEW.reviewed_at IS NULL BEGIN SELECT RAISE(ABORT,'invalid Campus curriculum review'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_programme_scope BEFORE UPDATE OF school_id,environment,owner_id,intake_id,version,faculty,department,programme_code,programme_name,subjects_json,subject_names_json,minimum_credits,proposed_by,proposed_at ON school_campus_programmes BEGIN SELECT RAISE(ABORT,'immutable Campus curriculum'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_progression_match BEFORE INSERT ON school_progression_policies
WHEN NEW.stage='compass' AND EXISTS(SELECT 1 FROM school_campus_programmes c WHERE c.school_id=NEW.school_id AND c.environment=NEW.environment AND c.intake_id=NEW.intake_id AND c.owner_id=NEW.owner_id AND c.status='approved' AND (c.subjects_json!=NEW.subjects_json OR c.minimum_credits!=NEW.minimum_credits))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS school_campus_registration_change AFTER UPDATE ON school_campus_registrations BEGIN INSERT INTO school_campus_audit(id,school_id,environment,object_id,kind,status,actor_id) VALUES(NEW.id||'-'||NEW.status,NEW.school_id,NEW.environment,NEW.id,'registration',NEW.status,NEW.owner_id); END;
CREATE TRIGGER IF NOT EXISTS school_campus_registration_create AFTER INSERT ON school_campus_registrations BEGIN INSERT INTO school_campus_audit(id,school_id,environment,object_id,kind,status,actor_id) VALUES(NEW.id||'-'||NEW.status,NEW.school_id,NEW.environment,NEW.id,'registration',NEW.status,NEW.proposed_by); END;
CREATE TRIGGER IF NOT EXISTS school_campus_registration_first BEFORE INSERT ON school_campus_registrations WHEN NEW.status!='proposed' OR NEW.reviewed_by IS NOT NULL BEGIN SELECT RAISE(ABORT,'invalid Campus registration proposal'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_registration_no_delete BEFORE DELETE ON school_campus_registrations BEGIN SELECT RAISE(ABORT,'immutable Campus registration history'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_registration_review BEFORE UPDATE ON school_campus_registrations WHEN NOT (
 (OLD.status='proposed' AND NEW.status IN ('approved','rejected') AND NEW.reviewed_by IS NEW.owner_id AND NEW.reviewed_at IS NOT NULL AND NEW.revoked_at IS NULL)
 OR (OLD.status='approved' AND NEW.status='revoked' AND NEW.revoked_at IS NOT NULL AND NEW.reviewed_by IS OLD.reviewed_by AND NEW.reviewed_at IS OLD.reviewed_at))
BEGIN SELECT RAISE(ABORT,'invalid Campus registration review'); END;
CREATE TRIGGER IF NOT EXISTS school_campus_registration_scope BEFORE UPDATE OF school_id,environment,owner_id,programme_id,admission_id,admission_revision,version,proposed_by,proposed_at ON school_campus_registrations BEGIN SELECT RAISE(ABORT,'immutable programme registration'); END;
CREATE TRIGGER IF NOT EXISTS school_classroom_readiness_changed AFTER UPDATE OF revision ON school_classroom_readiness WHEN NEW.revision!=OLD.revision BEGIN
 INSERT INTO school_classroom_readiness_audit(id,session_id,school_id,environment,revision,status,capture_mode,actor_id,teacher_role_id)
 VALUES(NEW.session_id||'-'||NEW.revision,NEW.session_id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.capture_mode,NEW.changed_by,NEW.teacher_role_id);
END;
CREATE TRIGGER IF NOT EXISTS school_classroom_readiness_created AFTER INSERT ON school_classroom_readiness BEGIN
 INSERT INTO school_classroom_readiness_audit(id,session_id,school_id,environment,revision,status,capture_mode,actor_id,teacher_role_id)
 VALUES(NEW.session_id||'-'||NEW.revision,NEW.session_id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.capture_mode,NEW.changed_by,NEW.teacher_role_id);
END;
CREATE TRIGGER IF NOT EXISTS school_classroom_readiness_scope BEFORE UPDATE OF session_id,school_id,environment ON school_classroom_readiness BEGIN
 SELECT RAISE(ABORT,'immutable classroom readiness scope');
END;
CREATE TRIGGER IF NOT EXISTS school_contract_preview_cancel AFTER UPDATE OF status ON school_subscription_contract_previews
WHEN OLD.status='scheduled_preview' AND NEW.status='cancelled'
BEGIN
 UPDATE school_subscription_cycle_previews SET status='cancelled',revision=revision+1,changed_by=NEW.changed_by,changed_at=datetime('now')
 WHERE contract_id=NEW.id AND school_id=NEW.school_id AND environment=NEW.environment AND status='quoted';
END;
CREATE TRIGGER IF NOT EXISTS school_contract_preview_change AFTER UPDATE OF revision ON school_subscription_contract_previews WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO school_subscription_preview_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'contract',NEW.id,NEW.revision,
 CASE WHEN NEW.status='cancelled' THEN 'cancelled' ELSE 'next_cycle_scheduled' END,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_contract_preview_fixed_terms BEFORE UPDATE OF school_id,environment,offer_id,owner_id,offer_revision,stage,delivery_model,plan_json,trial_ends_at,started_at ON school_subscription_contract_previews
BEGIN
 SELECT RAISE(ABORT,'immutable school contract preview');
END;
CREATE TRIGGER IF NOT EXISTS school_contract_preview_start AFTER INSERT ON school_subscription_contract_previews
BEGIN
 INSERT INTO school_subscription_preview_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'contract',NEW.id,NEW.revision,'started',NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_cycle_preview_advance AFTER UPDATE OF status ON school_subscription_cycle_previews
WHEN OLD.status='quoted' AND NEW.status='acknowledged'
BEGIN
 UPDATE school_subscription_contract_previews SET next_cycle=next_cycle+1,next_due_at=NEW.period_end,revision=revision+1,changed_by=NEW.changed_by
 WHERE id=NEW.contract_id AND school_id=NEW.school_id AND environment=NEW.environment AND status='scheduled_preview' AND next_cycle=NEW.cycle_number;
END;
CREATE TRIGGER IF NOT EXISTS school_cycle_preview_decision AFTER UPDATE OF revision ON school_subscription_cycle_previews WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO school_subscription_preview_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'cycle',NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_cycle_preview_fixed_snapshot BEFORE UPDATE OF contract_id,school_id,environment,cycle_number,measured_students,estimate_json,measured_at,period_start,period_end,grace_until ON school_subscription_cycle_previews
BEGIN
 SELECT RAISE(ABORT,'immutable school cycle preview');
END;
CREATE TRIGGER IF NOT EXISTS school_cycle_preview_quote AFTER INSERT ON school_subscription_cycle_previews
BEGIN
 INSERT INTO school_subscription_preview_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'cycle',NEW.id,NEW.revision,'quoted',NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_exam_result_changed AFTER UPDATE OF revision ON school_exam_results WHEN NEW.revision!=OLD.revision BEGIN
 INSERT INTO school_exam_result_audit(id,result_id,school_id,environment,revision,action,actor_id,approved_points,pending_points,pending_reason,submitted_by)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.action,NEW.changed_by,NEW.approved_points,COALESCE(NEW.pending_points,OLD.pending_points),COALESCE(NEW.pending_reason,OLD.pending_reason),COALESCE(NEW.submitted_by,OLD.submitted_by));
END;
CREATE TRIGGER IF NOT EXISTS school_exam_result_created AFTER INSERT ON school_exam_results BEGIN
 INSERT INTO school_exam_result_audit(id,result_id,school_id,environment,revision,action,actor_id,approved_points,pending_points,pending_reason,submitted_by)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.action,NEW.changed_by,NEW.approved_points,NEW.pending_points,NEW.pending_reason,NEW.submitted_by);
END;
CREATE TRIGGER IF NOT EXISTS school_exam_result_scope BEFORE UPDATE OF session_id,school_id,environment,admission_id,learner_ref,max_points ON school_exam_results BEGIN
 SELECT RAISE(ABORT,'immutable formal result scope');
END;
CREATE TRIGGER IF NOT EXISTS school_exam_rules_immutable BEFORE UPDATE ON school_exam_rules BEGIN
 SELECT RAISE(ABORT,'immutable exam grading rules');
END;
CREATE TRIGGER IF NOT EXISTS school_guardian_invited AFTER INSERT ON school_academic_guardian_links BEGIN
 INSERT INTO school_academic_guardian_audit(id,link_id,school_id,environment,revision,status,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_guardian_not_self BEFORE INSERT ON school_academic_guardian_links BEGIN
 SELECT RAISE(ABORT,'student cannot be own guardian') WHERE EXISTS(SELECT 1 FROM school_academic_account_roles m JOIN school_academic_admissions prior ON prior.id=m.admission_id JOIN school_academic_admissions next ON next.id=NEW.admission_id WHERE m.school_id=NEW.school_id AND m.environment=NEW.environment AND m.owner_id=NEW.owner_id AND m.status!='revoked' AND m.role='student' AND m.account_id=NEW.account_id AND prior.learner_ref=next.learner_ref);
END;
CREATE TRIGGER IF NOT EXISTS school_guardian_scope BEFORE UPDATE OF school_id,environment,owner_id,admission_id,account_id ON school_academic_guardian_links BEGIN
 SELECT RAISE(ABORT,'immutable academic guardian scope');
END;
CREATE TRIGGER IF NOT EXISTS school_guardian_transition AFTER UPDATE OF revision ON school_academic_guardian_links WHEN OLD.revision!=NEW.revision BEGIN
 INSERT INTO school_academic_guardian_audit(id,link_id,school_id,environment,revision,status,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_interim_report_immutable BEFORE UPDATE ON school_interim_reports BEGIN SELECT RAISE(ABORT,'immutable interim report'); END;
CREATE TRIGGER IF NOT EXISTS school_interim_report_no_delete BEFORE DELETE ON school_interim_reports BEGIN SELECT RAISE(ABORT,'immutable interim report'); END;
CREATE TRIGGER IF NOT EXISTS school_lesson_plan_changed AFTER UPDATE OF revision ON school_session_lesson_plans WHEN OLD.revision!=NEW.revision
BEGIN
 INSERT INTO school_session_lesson_audit(id,session_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.session_id||'-'||NEW.revision,NEW.session_id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by);
 INSERT INTO school_session_lesson_versions(session_id,school_id,environment,version,owner_id,session_revision,content_json,approved_by)
 SELECT NEW.session_id,NEW.school_id,NEW.environment,NEW.revision,NEW.owner_id,NEW.session_revision,json_remove(NEW.draft_json,'$.teacherNotes'),NEW.changed_by
 WHERE NEW.status='published' AND OLD.status='submitted' AND NEW.active_version=NEW.revision;
END;
CREATE TRIGGER IF NOT EXISTS school_lesson_plan_created AFTER INSERT ON school_session_lesson_plans
BEGIN INSERT INTO school_session_lesson_audit(id,session_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.session_id||'-'||NEW.revision,NEW.session_id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_lesson_plan_scope BEFORE UPDATE OF session_id,school_id,environment ON school_session_lesson_plans
BEGIN SELECT RAISE(ABORT,'immutable school lesson scope'); END;
CREATE TRIGGER IF NOT EXISTS school_lesson_response_immutable BEFORE UPDATE OF session_id,school_id,environment,version,admission_id,student_role_id,student_role_revision,response ON school_session_lesson_responses
BEGIN SELECT RAISE(ABORT,'immutable school lesson response'); END;
CREATE TRIGGER IF NOT EXISTS school_lesson_version_immutable BEFORE UPDATE ON school_session_lesson_versions
BEGIN SELECT RAISE(ABORT,'immutable school lesson publication'); END;
CREATE TRIGGER IF NOT EXISTS school_lesson_version_no_delete BEFORE DELETE ON school_session_lesson_versions
BEGIN SELECT RAISE(ABORT,'immutable school lesson publication'); END;
CREATE TRIGGER IF NOT EXISTS school_private_participant_immutable BEFORE UPDATE ON school_private_classroom_participants BEGIN SELECT RAISE(ABORT,'immutable private classroom join'); END;
CREATE TRIGGER IF NOT EXISTS school_private_room_closed AFTER UPDATE OF status ON school_private_classrooms BEGIN
 INSERT INTO school_private_classroom_audit(id,room_id,object_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.id,NEW.revision,'closed',NEW.closed_by);
 UPDATE school_private_classroom_polls SET status='closed',revision=revision+1,closed_by=NEW.closed_by,closed_at=NEW.closed_at WHERE room_id=NEW.id AND status='open';
END;
CREATE TRIGGER IF NOT EXISTS school_private_room_commissioning_scope BEFORE UPDATE OF commissioning_id ON school_private_classrooms BEGIN SELECT RAISE(ABORT,'immutable school classroom commissioning binding'); END;
CREATE TRIGGER IF NOT EXISTS school_private_room_no_delete BEFORE DELETE ON school_private_classrooms BEGIN SELECT RAISE(ABORT,'immutable room history'); END;
CREATE TRIGGER IF NOT EXISTS school_private_room_opened AFTER INSERT ON school_private_classrooms BEGIN
 INSERT INTO school_private_classroom_audit(id,room_id,object_id,revision,action,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.id,NEW.revision,'opened',NEW.opened_by);
END;
CREATE TRIGGER IF NOT EXISTS school_private_room_scope BEFORE UPDATE OF session_id,school_id,environment,owner_id,teacher_role_id,teacher_role_revision,session_revision,readiness_revision,offer_id,delivery_provider,recording_retention_days,online_capacity,question_limit,poll_limit,opened_by,opened_at ON school_private_classrooms BEGIN SELECT RAISE(ABORT,'immutable private room scope'); END;
CREATE TRIGGER IF NOT EXISTS school_private_room_transition BEFORE UPDATE ON school_private_classrooms WHEN OLD.status!='open' OR NEW.status!='closed' OR NEW.revision!=OLD.revision+1 BEGIN SELECT RAISE(ABORT,'invalid room transition'); END;
CREATE TRIGGER IF NOT EXISTS school_progression_audit_change AFTER UPDATE OF revision ON school_progression_decisions WHEN NEW.revision!=OLD.revision
BEGIN INSERT INTO school_progression_audit(id,decision_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_progression_audit_create AFTER INSERT ON school_progression_decisions
BEGIN INSERT INTO school_progression_audit(id,decision_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_progression_decision_first BEFORE INSERT ON school_progression_decisions
WHEN NEW.status!='proposed' OR NEW.revision!=1 OR NEW.changed_by!=NEW.proposed_by OR NEW.reviewed_by IS NOT NULL OR NEW.finalized_at IS NOT NULL
BEGIN SELECT RAISE(ABORT,'invalid progression proposal'); END;
CREATE TRIGGER IF NOT EXISTS school_progression_decision_scope BEFORE UPDATE OF school_id,environment,admission_id,policy_id,admission_revision,version,evidence_json,outcome,rationale,proposed_by ON school_progression_decisions
BEGIN SELECT RAISE(ABORT,'immutable school progression proposal'); END;
CREATE TRIGGER IF NOT EXISTS school_progression_decision_transition BEFORE UPDATE OF status ON school_progression_decisions
WHEN NEW.revision!=OLD.revision+1 OR NOT (
 (OLD.status='proposed' AND NEW.status IN ('approved','rejected') AND NEW.reviewed_by=NEW.changed_by AND NEW.reviewed_by!=NEW.proposed_by AND NEW.reviewed_at IS NOT NULL)
 OR (OLD.status='approved' AND NEW.status='finalized' AND NEW.changed_by=NEW.proposed_by AND NEW.finalized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT,'invalid progression review transition'); END;
CREATE TRIGGER IF NOT EXISTS school_progression_policy_immutable BEFORE UPDATE ON school_progression_policies
BEGIN SELECT RAISE(ABORT,'immutable school progression criteria'); END;
CREATE TRIGGER IF NOT EXISTS school_progression_policy_no_delete BEFORE DELETE ON school_progression_policies
BEGIN SELECT RAISE(ABORT,'immutable school progression criteria'); END;
CREATE TRIGGER IF NOT EXISTS school_progression_required_for_completion
 BEFORE UPDATE OF status ON school_academic_admissions
WHEN OLD.status!='completed' AND NEW.status='completed'
 AND EXISTS(SELECT 1 FROM school_progression_policies p JOIN school_academic_calendar_intakes i ON i.id=p.intake_id AND i.school_id=p.school_id AND i.environment=p.environment
 WHERE p.school_id=OLD.school_id AND p.environment=OLD.environment AND i.stage=OLD.stage AND i.intake_label=OLD.term_label)
 AND NOT EXISTS(SELECT 1 FROM school_progression_decisions d JOIN school_progression_policies p ON p.id=d.policy_id
 WHERE d.admission_id=OLD.id AND d.school_id=OLD.school_id AND d.environment=OLD.environment AND d.status='finalized' AND d.admission_revision=OLD.revision
 AND d.changed_by=NEW.actor_id AND p.owner_id=(SELECT owner_id FROM edu_schools WHERE id=OLD.school_id))
BEGIN SELECT RAISE(ABORT,'formal progression decision required'); END;
CREATE TRIGGER IF NOT EXISTS school_staff_appointment_changed AFTER UPDATE OF revision ON school_staff_appointments WHEN OLD.revision!=NEW.revision
BEGIN INSERT INTO school_staff_appointment_audit(id,appointment_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_staff_appointment_created AFTER INSERT ON school_staff_appointments
BEGIN INSERT INTO school_staff_appointment_audit(id,appointment_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_staff_appointment_initial BEFORE INSERT ON school_staff_appointments
WHEN NEW.status!='invited' OR NEW.revision!=1 OR NEW.changed_by!=NEW.owner_id
BEGIN SELECT RAISE(ABORT,'invalid initial staff appointment'); END;
CREATE TRIGGER IF NOT EXISTS school_staff_appointment_transition BEFORE UPDATE OF status ON school_staff_appointments
WHEN NOT ((OLD.status='invited' AND NEW.status IN ('accepted','revoked')) OR (OLD.status='accepted' AND NEW.status IN ('verified','revoked')) OR (OLD.status='verified' AND NEW.status='revoked')) OR NEW.revision!=OLD.revision+1 OR (NEW.status='accepted' AND NEW.changed_by!=NEW.account_id) OR (NEW.status IN ('verified','revoked') AND NEW.changed_by!=NEW.owner_id)
BEGIN SELECT RAISE(ABORT,'invalid school staff appointment transition'); END;
CREATE TRIGGER IF NOT EXISTS school_staff_binding_immutable BEFORE UPDATE OF school_id,environment,owner_id,account_id,role ON school_staff_appointments
BEGIN SELECT RAISE(ABORT,'immutable school staff appointment'); END;
CREATE TRIGGER IF NOT EXISTS school_statement_audit_change AFTER UPDATE OF revision ON school_academic_statements
BEGIN INSERT INTO school_academic_statement_audit(id,statement_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_statement_audit_create AFTER INSERT ON school_academic_statements
BEGIN INSERT INTO school_academic_statement_audit(id,statement_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_statement_first BEFORE INSERT ON school_academic_statements
WHEN NEW.status!='proposed' OR NEW.revision!=1 OR NEW.changed_by!=NEW.proposed_by OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL OR NEW.revoked_by IS NOT NULL
BEGIN SELECT RAISE(ABORT,'invalid statement proposal'); END;
CREATE TRIGGER IF NOT EXISTS school_statement_no_delete BEFORE DELETE ON school_academic_statements
BEGIN SELECT RAISE(ABORT,'immutable statement history'); END;
CREATE TRIGGER IF NOT EXISTS school_statement_scope BEFORE UPDATE OF school_id,environment,owner_id,admission_id,decision_id,decision_revision,version,snapshot_json,proposed_by,proposed_at ON school_academic_statements
BEGIN SELECT RAISE(ABORT,'immutable statement snapshot'); END;
CREATE TRIGGER IF NOT EXISTS school_statement_transition BEFORE UPDATE ON school_academic_statements
WHEN NEW.revision!=OLD.revision+1 OR NOT (
 (OLD.status='proposed' AND NEW.status IN ('released','rejected') AND NEW.reviewed_by IS NEW.owner_id AND NEW.changed_by=NEW.owner_id AND NEW.reviewed_at IS NOT NULL AND NEW.revoked_by IS NULL AND COALESCE(length(NEW.review_reason),0)>0)
 OR (OLD.status='released' AND NEW.status='revoked' AND NEW.changed_by=NEW.owner_id AND NEW.revoked_by IS NEW.owner_id AND NEW.revoked_at IS NOT NULL AND COALESCE(length(NEW.revocation_reason),0)>0 AND NEW.reviewed_by IS OLD.reviewed_by AND NEW.reviewed_at IS OLD.reviewed_at AND NEW.review_reason IS OLD.review_reason))
BEGIN SELECT RAISE(ABORT,'invalid statement transition'); END;
CREATE TRIGGER IF NOT EXISTS school_student_continuity BEFORE INSERT ON school_academic_account_roles WHEN NEW.role='student' AND NEW.status!='revoked' BEGIN
 SELECT RAISE(ABORT,'student identity continuity conflict') WHERE EXISTS(SELECT 1 FROM school_academic_account_roles m JOIN school_academic_admissions prior ON prior.id=m.admission_id JOIN school_academic_admissions next ON next.id=NEW.admission_id WHERE m.school_id=NEW.school_id AND m.environment=NEW.environment AND m.owner_id=NEW.owner_id AND m.role='student' AND m.status!='revoked' AND ((m.account_id=NEW.account_id AND prior.learner_ref!=next.learner_ref) OR (m.account_id!=NEW.account_id AND prior.learner_ref=next.learner_ref)));
 SELECT RAISE(ABORT,'student cannot be own guardian') WHERE EXISTS(SELECT 1 FROM school_academic_guardian_links g JOIN school_academic_admissions prior ON prior.id=g.admission_id JOIN school_academic_admissions next ON next.id=NEW.admission_id WHERE g.school_id=NEW.school_id AND g.environment=NEW.environment AND g.owner_id=NEW.owner_id AND g.status!='revoked' AND g.account_id=NEW.account_id AND prior.learner_ref=next.learner_ref);
END;
CREATE TRIGGER IF NOT EXISTS school_subscription_settlement_exact_scope
 BEFORE INSERT ON school_subscription_sandbox_settlements
WHEN NOT EXISTS(SELECT 1 FROM school_subscription_cycle_previews q
 JOIN school_subscription_contract_previews c ON c.id=q.contract_id AND c.school_id=q.school_id AND c.environment=q.environment
 WHERE q.id=NEW.cycle_id AND q.contract_id=NEW.contract_id AND q.school_id=NEW.school_id AND q.environment=NEW.environment
 AND c.owner_id=NEW.owner_id AND q.status='acknowledged' AND q.revision=NEW.cycle_revision
 AND json_extract(q.estimate_json,'$.totalUgx')=NEW.amount_ugx)
BEGIN
 SELECT RAISE(ABORT,'invalid school subscription settlement scope');
END;
CREATE TRIGGER IF NOT EXISTS school_subscription_settlement_immutable_delete
 BEFORE DELETE ON school_subscription_sandbox_settlements
BEGIN
 SELECT RAISE(ABORT,'immutable school subscription settlement');
END;
CREATE TRIGGER IF NOT EXISTS school_subscription_settlement_immutable_update
 BEFORE UPDATE ON school_subscription_sandbox_settlements
BEGIN
 SELECT RAISE(ABORT,'immutable school subscription settlement');
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_capacity_created AFTER INSERT ON school_timetable_capacity
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.school_id||'-capacity-'||NEW.revision,NEW.school_id,NEW.environment,'capacity',NEW.school_id,NEW.revision,'configured',NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_capacity_updated AFTER UPDATE OF revision ON school_timetable_capacity WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.school_id||'-capacity-'||NEW.revision,NEW.school_id,NEW.environment,'capacity',NEW.school_id,NEW.revision,'configured',NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_cohort_created AFTER INSERT ON school_academic_cohorts
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-1',NEW.school_id,NEW.environment,'cohort',NEW.id,NEW.revision,'created',NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_member_added AFTER INSERT ON school_academic_cohort_members
BEGIN
 UPDATE school_academic_cohorts SET revision=revision+1 WHERE id=NEW.cohort_id AND school_id=NEW.school_id AND environment=NEW.environment;
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'membership',NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_member_removed AFTER UPDATE OF status ON school_academic_cohort_members WHEN NEW.status!=OLD.status
BEGIN
 UPDATE school_academic_cohorts SET revision=revision+1 WHERE id=NEW.cohort_id AND school_id=NEW.school_id AND environment=NEW.environment;
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'membership',NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_room_created AFTER INSERT ON school_timetable_rooms
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-1',NEW.school_id,NEW.environment,'room',NEW.id,1,'created',NEW.created_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_room_updated AFTER UPDATE OF revision ON school_timetable_rooms WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'room',NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_session_cancelled AFTER UPDATE OF status ON school_academic_sessions WHEN NEW.status!=OLD.status
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'session',NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_session_created AFTER INSERT ON school_academic_sessions
BEGIN
 INSERT INTO school_timetable_audit(id,school_id,environment,kind,object_id,revision,action,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'session',NEW.id,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_timetable_session_frozen BEFORE UPDATE OF school_id,class_id,environment,stage,session_ref,kind,starts_at,ends_at,room_id,onsite_seats,online_seats,cohort_json,roster_json ON school_academic_sessions
BEGIN
 SELECT RAISE(ABORT,'immutable timetable session snapshot');
END;
CREATE TRIGGER IF NOT EXISTS school_tuition_audit_change AFTER UPDATE OF revision ON school_tuition_obligations BEGIN
 INSERT INTO school_tuition_obligation_audit(id,obligation_id,school_id,environment,revision,status,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_audit_create AFTER INSERT ON school_tuition_obligations BEGIN
 INSERT INTO school_tuition_obligation_audit(id,obligation_id,school_id,environment,revision,status,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_block_paid_void BEFORE UPDATE OF status ON school_tuition_obligations
WHEN NEW.status='void' AND EXISTS(SELECT 1 FROM school_tuition_sandbox_receipts r WHERE r.obligation_id=OLD.id AND r.environment=OLD.environment AND NOT EXISTS(SELECT 1 FROM school_tuition_sandbox_refunds f WHERE f.receipt_id=r.id AND f.status='approved'))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_immutable BEFORE UPDATE OF school_id,environment,owner_id,admission_id,payer_id,payer_kind,payer_link_id,category,label,gross_ugx,waiver_ugx,waiver_reason,due_day,learner_ref,term_label,stage,delivery_model,school_name,proposed_by,proposed_at ON school_tuition_obligations
BEGIN SELECT RAISE(ABORT,'immutable tuition obligation'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_initial BEFORE INSERT ON school_tuition_obligations
WHEN NEW.status!='proposed' OR NEW.revision!=1 OR NEW.changed_by!=NEW.proposed_by OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL OR NEW.voided_by IS NOT NULL
BEGIN SELECT RAISE(ABORT,'invalid tuition draft'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_no_delete BEFORE DELETE ON school_tuition_obligations BEGIN SELECT RAISE(ABORT,'immutable tuition history'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_receipt_immutable_delete BEFORE DELETE ON school_tuition_sandbox_receipts BEGIN SELECT RAISE(ABORT,'immutable tuition receipt'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_receipt_immutable_update BEFORE UPDATE ON school_tuition_sandbox_receipts BEGIN SELECT RAISE(ABORT,'immutable tuition receipt'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_receipt_scope BEFORE INSERT ON school_tuition_sandbox_receipts
WHEN NOT EXISTS(SELECT 1 FROM school_tuition_obligations t WHERE t.id=NEW.obligation_id AND t.school_id=NEW.school_id AND t.environment=NEW.environment AND t.owner_id=NEW.owner_id AND t.payer_id=NEW.payer_id AND t.status='issued' AND t.revision=NEW.obligation_revision
 AND t.gross_ugx-t.waiver_ugx-COALESCE((SELECT SUM(r.amount_ugx) FROM school_tuition_sandbox_receipts r WHERE r.obligation_id=t.id AND r.environment=t.environment AND NOT EXISTS(SELECT 1 FROM school_tuition_sandbox_refunds f WHERE f.receipt_id=r.id AND f.status='approved')),0)=NEW.expected_balance_ugx)
BEGIN SELECT RAISE(ABORT,'invalid tuition settlement scope'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_refund_immutable BEFORE UPDATE OF receipt_id,school_id,environment,owner_id,proposed_by,reason,proposed_at ON school_tuition_sandbox_refunds BEGIN SELECT RAISE(ABORT,'immutable tuition refund scope'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_refund_no_delete BEFORE DELETE ON school_tuition_sandbox_refunds BEGIN SELECT RAISE(ABORT,'immutable tuition refund history'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_refund_scope BEFORE INSERT ON school_tuition_sandbox_refunds
WHEN NEW.status!='proposed' OR NEW.revision!=1 OR NEW.reviewed_by IS NOT NULL OR NEW.ledger_key IS NOT NULL OR NOT EXISTS(SELECT 1 FROM school_tuition_sandbox_receipts r WHERE r.id=NEW.receipt_id AND r.school_id=NEW.school_id AND r.environment=NEW.environment AND r.owner_id=NEW.owner_id)
BEGIN SELECT RAISE(ABORT,'invalid tuition refund proposal'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_refund_transition BEFORE UPDATE ON school_tuition_sandbox_refunds
WHEN OLD.status!='proposed' OR NEW.status NOT IN ('approved','rejected') OR NEW.revision!=OLD.revision+1 OR NEW.reviewed_by IS NOT NEW.owner_id OR NEW.reviewed_at IS NULL OR length(COALESCE(NEW.review_reason,''))=0
BEGIN SELECT RAISE(ABORT,'invalid tuition refund review'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_transition BEFORE UPDATE ON school_tuition_obligations
WHEN NEW.revision!=OLD.revision+1 OR NOT (
 (OLD.status='proposed' AND NEW.status IN ('issued','rejected') AND NEW.reviewed_by IS NEW.owner_id AND NEW.changed_by=NEW.owner_id AND NEW.reviewed_at IS NOT NULL AND length(COALESCE(NEW.review_reason,''))>0 AND NEW.voided_by IS NULL)
 OR (OLD.status='issued' AND NEW.status='void' AND NEW.voided_by IS NEW.owner_id AND NEW.changed_by=NEW.owner_id AND NEW.voided_at IS NOT NULL AND length(COALESCE(NEW.void_reason,''))>0 AND NEW.reviewed_by IS OLD.reviewed_by AND NEW.reviewed_at IS OLD.reviewed_at AND NEW.review_reason IS OLD.review_reason))
BEGIN SELECT RAISE(ABORT,'invalid tuition transition'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_care_plan_ack_immutable BEFORE UPDATE ON sprouts_care_plan_acknowledgments BEGIN SELECT RAISE(ABORT,'immutable care plan acknowledgement'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_care_plan_ack_no_delete BEFORE DELETE ON sprouts_care_plan_acknowledgments BEGIN SELECT RAISE(ABORT,'immutable care plan acknowledgement'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_care_plan_no_delete BEFORE DELETE ON sprouts_individual_care_plans BEGIN SELECT RAISE(ABORT,'immutable care plan audit'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_care_plan_review_once BEFORE UPDATE OF status,reviewed_by,reviewed_at ON sprouts_individual_care_plans WHEN OLD.status!='proposed' OR NEW.status='proposed' BEGIN SELECT RAISE(ABORT,'care plan already reviewed'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_care_plan_scope BEFORE UPDATE OF school_id,environment,learner_ref,owner_id,guardian_link_id,version,request_id,content_json,proposed_by,proposed_at ON sprouts_individual_care_plans BEGIN SELECT RAISE(ABORT,'immutable care plan proposal'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_custody_block_pass BEFORE INSERT ON sprouts_pickup_authorizations
WHEN NEW.environment=NEW.environment AND NEW.status='authorized'
AND EXISTS(SELECT 1 FROM sprouts_care_visits v JOIN sprouts_custody_cases k
 ON k.school_id=v.school_id AND k.learner_ref=v.learner_ref AND k.environment=v.environment
 WHERE v.id=NEW.visit_id AND v.school_id=NEW.school_id AND v.environment=NEW.environment AND k.status IN ('open','review_requested'))
BEGIN
 SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_custody_block_release BEFORE UPDATE OF state ON sprouts_care_visits
WHEN NEW.environment=NEW.environment AND NEW.state='released' AND OLD.state!='released'
AND EXISTS(SELECT 1 FROM sprouts_custody_cases k WHERE k.school_id=NEW.school_id AND k.learner_ref=NEW.learner_ref AND k.environment=NEW.environment AND k.status IN ('open','review_requested'))
BEGIN
 SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_custody_open AFTER INSERT ON sprouts_custody_cases
BEGIN
 UPDATE sprouts_pickup_authorizations SET status='revoked'
 WHERE school_id=NEW.school_id AND environment=NEW.environment AND status='authorized'
 AND visit_id IN(SELECT id FROM sprouts_care_visits WHERE school_id=NEW.school_id AND learner_ref=NEW.learner_ref AND environment=NEW.environment);
 INSERT INTO sprouts_custody_audit(id,case_id,school_id,environment,status,revision,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.status,NEW.revision,NEW.decision_by);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_custody_review_audit AFTER UPDATE OF revision ON sprouts_custody_cases
WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO sprouts_custody_audit(id,case_id,school_id,environment,status,revision,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.status,NEW.revision,NEW.decision_by);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_custom_change_audit AFTER UPDATE ON sprouts_custom_templates
 BEGIN INSERT INTO sprouts_custom_template_audit(id,template_id,school_id,environment,status,actor_id) VALUES(NEW.id||'-'||NEW.status,NEW.id,NEW.school_id,NEW.environment,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS sprouts_custom_create_audit AFTER INSERT ON sprouts_custom_templates
 BEGIN INSERT INTO sprouts_custom_template_audit(id,template_id,school_id,environment,status,actor_id) VALUES(NEW.id||'-proposed',NEW.id,NEW.school_id,NEW.environment,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS sprouts_custom_immutable BEFORE UPDATE OF id,school_id,environment,owner_id,author_member_id,author_id,request_id,previous_id,version,content_json,created_at ON sprouts_custom_templates
 BEGIN SELECT RAISE(ABORT,'immutable custom activity content'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_custom_initial BEFORE INSERT ON sprouts_custom_templates
 WHEN NEW.status!='proposed' OR NEW.changed_by!=NEW.author_id OR (NEW.previous_id IS NULL AND NEW.version!=1) OR
 (NEW.previous_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sprouts_custom_templates p WHERE p.id=NEW.previous_id AND p.school_id=NEW.school_id AND p.environment=NEW.environment AND p.owner_id=NEW.owner_id AND p.author_id=NEW.author_id AND p.version+1=NEW.version AND p.status!='proposed'))
 BEGIN SELECT RAISE(ABORT,'invalid custom activity version'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_custom_no_delete BEFORE DELETE ON sprouts_custom_templates
 BEGIN SELECT RAISE(ABORT,'immutable custom activity history'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_custom_transition BEFORE UPDATE ON sprouts_custom_templates
 WHEN NEW.changed_by!=OLD.owner_id OR NOT ((OLD.status='proposed' AND NEW.status IN('approved','rejected')) OR (OLD.status='approved' AND NEW.status='archived'))
 BEGIN SELECT RAISE(ABORT,'invalid independent custom activity review'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_diary_correction_immutable BEFORE UPDATE ON sprouts_daily_diary_corrections BEGIN
 SELECT RAISE(ABORT,'immutable care correction');
END;
CREATE TRIGGER IF NOT EXISTS sprouts_diary_correction_no_delete BEFORE DELETE ON sprouts_daily_diary_corrections BEGIN
 SELECT RAISE(ABORT,'immutable care correction');
END;
CREATE TRIGGER IF NOT EXISTS sprouts_diary_immutable BEFORE UPDATE ON sprouts_daily_diary BEGIN
 SELECT RAISE(ABORT,'immutable care observation');
END;
CREATE TRIGGER IF NOT EXISTS sprouts_diary_no_delete BEFORE DELETE ON sprouts_daily_diary BEGIN
 SELECT RAISE(ABORT,'immutable care observation');
END;
CREATE TRIGGER IF NOT EXISTS sprouts_drill_no_delete BEFORE DELETE ON sprouts_roll_call_drills BEGIN SELECT RAISE(ABORT,'immutable drill'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_drill_snapshot AFTER INSERT ON sprouts_roll_call_drills
 BEGIN INSERT INTO sprouts_roll_call_roster(drill_id,visit_id,learner_ref)
 SELECT NEW.id,v.id,v.learner_ref FROM sprouts_care_visits v WHERE v.school_id=NEW.school_id AND v.environment=NEW.environment AND v.state IN ('in_care','held'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_drill_transition BEFORE UPDATE ON sprouts_roll_call_drills
 WHEN OLD.status!='open' OR NEW.status='open' OR NEW.id!=OLD.id OR NEW.school_id!=OLD.school_id OR NEW.environment!=OLD.environment OR NEW.opened_by!=OLD.opened_by OR NEW.request_id!=OLD.request_id OR NEW.opened_at!=OLD.opened_at OR NEW.closed_by IS NULL OR NEW.closed_at IS NULL
 BEGIN SELECT RAISE(ABORT,'invalid drill transition'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_child_audit AFTER UPDATE OF revision ON sprouts_home_children BEGIN
 INSERT INTO sprouts_home_audit(id,route_id,child_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.route_id,NEW.id,NEW.revision,CASE WHEN NEW.state!=OLD.state THEN NEW.state ELSE NEW.consent END,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_child_no_delete BEFORE DELETE ON sprouts_home_children BEGIN SELECT RAISE(ABORT,'immutable home child'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_child_scope BEFORE UPDATE OF route_id,school_id,environment,visit_id,responsibility_revision,stop_ref ON sprouts_home_children BEGIN SELECT RAISE(ABORT,'immutable home child'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_child_transition BEFORE UPDATE ON sprouts_home_children WHEN NEW.revision!=OLD.revision+1 OR NOT (
 (OLD.state='expected' AND NEW.state IN('expected','boarded','cancelled')) OR
 (OLD.state='boarded' AND NEW.state IN('boarded','expected','released','returned'))
) OR (OLD.consent='revoked' AND NEW.consent!='revoked') OR (OLD.guardian_link_id IS NOT NULL AND NEW.guardian_link_id IS NOT OLD.guardian_link_id)
BEGIN SELECT RAISE(ABORT,'invalid home child transition'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_drill_block BEFORE UPDATE OF status ON sprouts_roll_call_drills
WHEN NEW.status='completed' AND EXISTS(SELECT 1 FROM sprouts_roll_call_roster q JOIN sprouts_home_children c ON c.visit_id=q.visit_id WHERE q.drill_id=OLD.id AND c.state='boarded')
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_no_crew_new_visit BEFORE INSERT ON sprouts_responsibility
WHEN EXISTS(SELECT 1 FROM sprouts_home_routes t WHERE t.school_id=NEW.school_id AND t.environment=NEW.environment
 AND t.status IN('moving','stopped','campus_pending') AND (NEW.current_member_id IN(t.driver_member_id,t.attendant_member_id) OR NEW.proposed_member_id IN(t.driver_member_id,t.attendant_member_id)))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_no_crew_reassignment BEFORE UPDATE ON sprouts_responsibility
WHEN EXISTS(SELECT 1 FROM sprouts_home_routes t WHERE t.school_id=NEW.school_id AND t.environment=NEW.environment
 AND t.status IN('moving','stopped','campus_pending') AND (NEW.current_member_id IN(t.driver_member_id,t.attendant_member_id) OR NEW.proposed_member_id IN(t.driver_member_id,t.attendant_member_id))
 AND NOT EXISTS(SELECT 1 FROM sprouts_home_children c WHERE c.route_id=t.id AND c.visit_id=NEW.visit_id AND c.state='boarded'))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_no_outing BEFORE INSERT ON sprouts_outing_rehearsals
WHEN EXISTS(SELECT 1 FROM sprouts_home_children c WHERE c.visit_id=NEW.visit_id AND c.school_id=NEW.school_id AND c.environment=NEW.environment AND c.state IN('expected','boarded'))
BEGIN SELECT RAISE(ABORT,'home route already reserved'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_no_room BEFORE UPDATE ON sprouts_room_positions
WHEN EXISTS(SELECT 1 FROM sprouts_home_children c JOIN sprouts_home_routes t ON t.id=c.route_id WHERE c.visit_id=OLD.visit_id AND c.state='boarded' AND t.status!='completed')
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_no_transfer BEFORE UPDATE ON sprouts_responsibility
WHEN EXISTS(SELECT 1 FROM sprouts_home_children c JOIN sprouts_home_routes t ON t.id=c.route_id WHERE c.visit_id=OLD.visit_id AND c.state='boarded' AND t.status!='completed')
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_release_gate BEFORE UPDATE OF state ON sprouts_care_visits
WHEN NEW.state='released' AND OLD.state!='released' AND EXISTS(
 SELECT 1 FROM sprouts_home_children c JOIN sprouts_home_routes t ON t.id=c.route_id
 WHERE c.visit_id=OLD.id AND c.school_id=OLD.school_id AND c.environment=OLD.environment AND c.state IN('expected','boarded')
 AND NOT (c.state='boarded' AND t.status='stopped' AND t.stop_child_id=c.id AND c.consent='consented'
 AND EXISTS(SELECT 1 FROM sprouts_staff_memberships n JOIN users u ON u.id=n.staff_id
 JOIN sprouts_responsibility r ON r.visit_id=c.visit_id AND r.school_id=c.school_id AND r.environment=c.environment
 WHERE n.id=t.attendant_member_id AND n.staff_id=NEW.released_by AND n.status='verified' AND n.school_id=t.school_id AND n.environment=t.environment
 AND u.status='active' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL)
 AND r.current_member_id=n.id AND r.revision=c.responsibility_revision))
) BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_release_record AFTER UPDATE OF state ON sprouts_care_visits WHEN NEW.state='released' AND OLD.state='in_care' BEGIN
 UPDATE sprouts_home_children SET state='released',revision=revision+1,changed_by=NEW.released_by,changed_at=datetime('now')
 WHERE visit_id=NEW.id AND school_id=NEW.school_id AND environment=NEW.environment AND state='boarded'
 AND EXISTS(SELECT 1 FROM sprouts_home_routes t WHERE t.id=route_id AND t.status='stopped' AND t.stop_child_id=sprouts_home_children.id);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_return_gate BEFORE UPDATE OF state ON sprouts_home_children
WHEN OLD.state='boarded' AND NEW.state='returned' AND NOT EXISTS(
 SELECT 1 FROM sprouts_home_routes t JOIN sprouts_staff_memberships m ON m.id=t.recovery_member_id
 JOIN users u ON u.id=m.staff_id JOIN sprouts_responsibility r ON r.visit_id=OLD.visit_id AND r.school_id=OLD.school_id AND r.environment=OLD.environment
 JOIN sprouts_care_visits v ON v.id=r.visit_id AND v.school_id=r.school_id AND v.environment=r.environment
 WHERE t.id=OLD.route_id AND t.status='campus' AND m.school_id=t.school_id AND m.environment=t.environment
 AND m.status='verified' AND m.staff_id=NEW.changed_by AND u.status='active' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL)
 AND v.state IN('in_care','held'))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_return_responsibility AFTER UPDATE OF state ON sprouts_home_children
WHEN OLD.state='boarded' AND NEW.state='returned' BEGIN
 UPDATE sprouts_responsibility SET current_member_id=(SELECT recovery_member_id FROM sprouts_home_routes WHERE id=NEW.route_id),proposed_member_id=NULL,revision=revision+1,changed_by=NEW.changed_by,changed_at=datetime('now')
 WHERE visit_id=NEW.visit_id AND school_id=NEW.school_id AND environment=NEW.environment;
 
 UPDATE sprouts_room_positions SET current_room_id=NULL,proposed_room_id=NULL,proposed_member_id=NULL,responsibility_revision=(SELECT revision FROM sprouts_responsibility WHERE visit_id=NEW.visit_id),revision=revision+1,changed_by=NEW.changed_by,changed_at=datetime('now')
 WHERE visit_id=NEW.visit_id AND school_id=NEW.school_id AND environment=NEW.environment;
END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_route_audit AFTER UPDATE OF revision ON sprouts_home_routes BEGIN
 INSERT INTO sprouts_home_audit(id,route_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.revision,CASE WHEN NEW.status!=OLD.status THEN NEW.status WHEN NEW.driver_accepted>OLD.driver_accepted THEN 'driver_accepted' WHEN NEW.attendant_accepted>OLD.attendant_accepted THEN 'attendant_accepted' ELSE 'recovery_reassigned' END,NEW.changed_by);
 UPDATE sprouts_home_children SET state='cancelled',revision=revision+1,changed_by=NEW.changed_by,changed_at=datetime('now') WHERE route_id=NEW.id AND (NEW.status='cancelled' OR (OLD.status='planned' AND NEW.status='campus_pending')) AND state='expected';
END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_route_created AFTER INSERT ON sprouts_home_routes BEGIN
 INSERT INTO sprouts_home_children(id,route_id,school_id,environment,visit_id,responsibility_revision,stop_ref,state,changed_by)
 SELECT json_extract(j.value,'$.childId'),NEW.id,NEW.school_id,NEW.environment,json_extract(j.value,'$.visitId'),json_extract(j.value,'$.responsibilityRevision'),json_extract(j.value,'$.stopRef'),'expected',NEW.changed_by FROM json_each(NEW.roster_json) j;
 INSERT INTO sprouts_home_audit(id,route_id,revision,action,actor_id) VALUES(NEW.id||'-1',NEW.id,1,'planned',NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_route_no_delete BEFORE DELETE ON sprouts_home_routes BEGIN SELECT RAISE(ABORT,'immutable home route'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_route_reconcile BEFORE UPDATE OF status ON sprouts_home_routes WHEN NEW.status!=OLD.status AND (
 (SELECT COUNT(*) FROM sprouts_home_children c WHERE c.route_id=OLD.id)!=json_array_length(OLD.roster_json) OR
 (OLD.status='planned' AND NEW.status='moving' AND (NEW.driver_accepted!=1 OR NEW.attendant_accepted!=1 OR EXISTS(SELECT 1 FROM sprouts_home_children c WHERE c.route_id=OLD.id AND (c.state!='boarded' OR c.consent!='consented')))) OR
 (NEW.status='stopped' AND NOT EXISTS(SELECT 1 FROM sprouts_home_children c WHERE c.route_id=OLD.id AND c.id=NEW.stop_child_id AND c.state='boarded')) OR
 (NEW.status='campus' AND NEW.recovery_member_id IS NULL) OR
 (NEW.status='completed' AND EXISTS(SELECT 1 FROM sprouts_home_children c WHERE c.route_id=OLD.id AND c.state NOT IN('released','returned','cancelled'))) OR
 (NEW.status='cancelled' AND EXISTS(SELECT 1 FROM sprouts_home_children c WHERE c.route_id=OLD.id AND c.state!='expected'))
) BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_route_scope BEFORE UPDATE OF school_id,environment,owner_id,vehicle_ref,care_day,driver_member_id,attendant_member_id,capacity,roster_json ON sprouts_home_routes BEGIN SELECT RAISE(ABORT,'immutable home route'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_route_transition BEFORE UPDATE ON sprouts_home_routes WHEN NEW.revision!=OLD.revision+1 OR NEW.driver_accepted<OLD.driver_accepted OR NEW.attendant_accepted<OLD.attendant_accepted OR NOT (
 (OLD.status='planned' AND NEW.status IN('planned','moving','cancelled','campus_pending')) OR
 (OLD.status='moving' AND NEW.status IN('stopped','campus_pending')) OR
 (OLD.status='stopped' AND NEW.status IN('moving','campus_pending')) OR
 (OLD.status='campus_pending' AND NEW.status IN('campus_pending','campus')) OR
 (OLD.status='campus' AND NEW.status IN('completed','campus_pending'))
) BEGIN SELECT RAISE(ABORT,'invalid home route transition'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_incident_followup_delete BEFORE DELETE ON sprouts_incident_followups BEGIN SELECT RAISE(ABORT,'immutable follow-up'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_incident_followup_immutable BEFORE UPDATE ON sprouts_incident_followups BEGIN SELECT RAISE(ABORT,'immutable follow-up'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_incident_no_public_safeguarding BEFORE INSERT ON sprouts_incident_reviews
 WHEN NEW.family_notice=1 AND EXISTS(SELECT 1 FROM sprouts_incident_reports d WHERE d.id=NEW.report_id AND d.category='confidential_safeguarding')
 BEGIN SELECT RAISE(ABORT,'confidential safeguarding'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_incident_report_delete BEFORE DELETE ON sprouts_incident_reports BEGIN SELECT RAISE(ABORT,'immutable concern'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_incident_report_immutable BEFORE UPDATE ON sprouts_incident_reports BEGIN SELECT RAISE(ABORT,'immutable concern'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_incident_review_delete BEFORE DELETE ON sprouts_incident_reviews BEGIN SELECT RAISE(ABORT,'immutable review'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_incident_review_immutable BEFORE UPDATE ON sprouts_incident_reviews BEGIN SELECT RAISE(ABORT,'immutable review'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_observation_change AFTER UPDATE ON sprouts_learning_observations BEGIN INSERT INTO sprouts_learning_audit(id,object_id,school_id,environment,kind,status,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.school_id,NEW.environment,'observation',NEW.status,NEW.reviewed_by); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_observation_create AFTER INSERT ON sprouts_learning_observations BEGIN INSERT INTO sprouts_learning_audit(id,object_id,school_id,environment,kind,status,actor_id) VALUES(NEW.id||'-0',NEW.id,NEW.school_id,NEW.environment,'observation',NEW.status,NEW.reporter_id); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_observation_first BEFORE INSERT ON sprouts_learning_observations WHEN NEW.status!='proposed' OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL BEGIN SELECT RAISE(ABORT,'invalid initial developmental observation'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_observation_no_delete BEFORE DELETE ON sprouts_learning_observations BEGIN SELECT RAISE(ABORT,'immutable developmental observation history'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_observation_review BEFORE UPDATE ON sprouts_learning_observations
WHEN OLD.status!='proposed' OR NEW.status NOT IN ('approved','rejected') OR NEW.reviewed_by IS NULL OR NEW.reviewed_by=NEW.reporter_id OR NEW.reviewed_at IS NULL
BEGIN SELECT RAISE(ABORT,'invalid developmental observation review'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_observation_scope BEFORE UPDATE OF school_id,environment,plan_id,template_id,source,request_id,reporter_id,visit_id,responsibility_revision,room_id,guardian_link_id,outcome,recorded_at ON sprouts_learning_observations
BEGIN SELECT RAISE(ABORT,'immutable developmental observation'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_plan_change AFTER UPDATE ON sprouts_learning_plans BEGIN INSERT INTO sprouts_learning_audit(id,object_id,school_id,environment,kind,status,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.school_id,NEW.environment,'plan',NEW.status,NEW.owner_id); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_plan_create AFTER INSERT ON sprouts_learning_plans BEGIN INSERT INTO sprouts_learning_audit(id,object_id,school_id,environment,kind,status,actor_id) VALUES(NEW.id||'-0',NEW.id,NEW.school_id,NEW.environment,'plan',NEW.status,NEW.owner_id); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_plan_first BEFORE INSERT ON sprouts_learning_plans WHEN NEW.status!='published' OR NEW.withdrawn_at IS NOT NULL BEGIN SELECT RAISE(ABORT,'invalid initial developmental plan'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_plan_no_delete BEFORE DELETE ON sprouts_learning_plans BEGIN SELECT RAISE(ABORT,'immutable developmental plan history'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_plan_scope BEFORE UPDATE OF school_id,environment,owner_id,admission_id,profile_id,plan_day,mode,templates_json,request_id,created_at ON sprouts_learning_plans
BEGIN SELECT RAISE(ABORT,'immutable Sprouts activity plan'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_plan_transition BEFORE UPDATE ON sprouts_learning_plans
WHEN OLD.status!='published' OR NEW.status!='withdrawn' OR NEW.withdrawn_at IS NULL
BEGIN SELECT RAISE(ABORT,'invalid activity withdrawal'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_profile_change AFTER UPDATE ON sprouts_learning_profiles BEGIN INSERT INTO sprouts_learning_audit(id,object_id,school_id,environment,kind,status,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.school_id,NEW.environment,'profile',NEW.status,NEW.reviewed_by); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_profile_create AFTER INSERT ON sprouts_learning_profiles BEGIN INSERT INTO sprouts_learning_audit(id,object_id,school_id,environment,kind,status,actor_id) VALUES(NEW.id||'-0',NEW.id,NEW.school_id,NEW.environment,'profile',NEW.status,NEW.proposed_by); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_profile_first BEFORE INSERT ON sprouts_learning_profiles WHEN NEW.status!='proposed' OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL BEGIN SELECT RAISE(ABORT,'invalid initial developmental profile'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_profile_no_delete BEFORE DELETE ON sprouts_learning_profiles BEGIN SELECT RAISE(ABORT,'immutable developmental profile history'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_profile_review BEFORE UPDATE ON sprouts_learning_profiles
WHEN OLD.status!='proposed' OR NEW.status NOT IN ('approved','rejected') OR NEW.reviewed_by IS NOT NEW.owner_id OR NEW.reviewed_at IS NULL
BEGIN SELECT RAISE(ABORT,'invalid age band review'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_learning_profile_scope BEFORE UPDATE OF school_id,environment,owner_id,admission_id,guardian_link_id,band,version,proposed_by,proposed_at ON sprouts_learning_profiles
BEGIN SELECT RAISE(ABORT,'immutable Sprouts age band proposal'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_changed AFTER UPDATE OF revision ON sprouts_outing_rehearsals BEGIN
 INSERT INTO sprouts_outing_events(outing_id,revision,status,actor_id,consent_revoked) VALUES(NEW.id,NEW.revision,NEW.status,NEW.changed_by,NEW.consent_revoked);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_created AFTER INSERT ON sprouts_outing_rehearsals BEGIN
 INSERT INTO sprouts_outing_events(outing_id,revision,status,actor_id,consent_revoked) VALUES(NEW.id,NEW.revision,NEW.status,NEW.changed_by,NEW.consent_revoked);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_drill_block BEFORE UPDATE OF status ON sprouts_roll_call_drills
 WHEN NEW.status='completed' AND EXISTS(SELECT 1 FROM sprouts_roll_call_roster q JOIN sprouts_outing_rehearsals o ON o.visit_id=q.visit_id AND o.school_id=OLD.school_id AND o.environment=OLD.environment WHERE q.drill_id=OLD.id AND o.status IN ('outbound','returned'))
 BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_no_delete BEFORE DELETE ON sprouts_outing_rehearsals BEGIN SELECT RAISE(ABORT,'immutable outing history'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_pickup_block BEFORE UPDATE OF state ON sprouts_care_visits
 WHEN NEW.state='released' AND EXISTS(SELECT 1 FROM sprouts_outing_rehearsals o WHERE o.visit_id=OLD.id AND o.school_id=OLD.school_id AND o.environment=OLD.environment AND o.status IN ('outbound','returned'))
 BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_scope BEFORE UPDATE OF id,school_id,environment,visit_id,destination_ref,opened_by,escort_member_id,responsibility_revision ON sprouts_outing_rehearsals BEGIN SELECT RAISE(ABORT,'immutable outing scope'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_outing_transition BEFORE UPDATE ON sprouts_outing_rehearsals
 WHEN NEW.revision!=OLD.revision+1 OR (OLD.guardian_link_id IS NOT NULL AND NEW.guardian_link_id IS NOT OLD.guardian_link_id) OR (NEW.status IN ('consented','outbound','returned','completed') AND NEW.guardian_link_id IS NULL) OR NOT ((OLD.status='proposed' AND NEW.status IN ('consented','cancelled')) OR (OLD.status='consented' AND NEW.status IN ('outbound','cancelled')) OR (OLD.status='outbound' AND NEW.status='returned') OR (OLD.status='outbound' AND NEW.status='outbound' AND OLD.consent_revoked=0 AND NEW.consent_revoked=1) OR (OLD.status='returned' AND NEW.status='completed'))
 BEGIN SELECT RAISE(ABORT,'invalid outing transition'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_record_arrival AFTER INSERT ON sprouts_care_visits
BEGIN
 INSERT INTO sprouts_care_events(id,visit_id,school_id,environment,kind,actor_id) VALUES(NEW.id||'-arrival',NEW.id,NEW.school_id,NEW.environment,'arrival',NEW.received_by);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_record_hold AFTER UPDATE OF state ON sprouts_care_visits
WHEN NEW.state='held' AND OLD.state='in_care'
BEGIN
 INSERT INTO sprouts_care_events(id,visit_id,school_id,environment,kind,actor_id,note) VALUES(NEW.id||'-hold',NEW.id,NEW.school_id,NEW.environment,'hold',NEW.held_by,COALESCE(NEW.hold_reason,'safety_concern'));
END;
CREATE TRIGGER IF NOT EXISTS sprouts_record_release AFTER UPDATE OF state ON sprouts_care_visits
WHEN NEW.state='released' AND OLD.state='in_care'
BEGIN
 UPDATE sprouts_pickup_authorizations SET status='consumed',consumed_at=datetime('now') WHERE id=NEW.pickup_authorization_id AND status='authorized';
 INSERT INTO sprouts_care_events(id,visit_id,school_id,environment,kind,actor_id) VALUES(NEW.id||'-release',NEW.id,NEW.school_id,NEW.environment,'release',NEW.released_by);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_responsibility_insert_audit AFTER INSERT ON sprouts_responsibility
BEGIN
 INSERT INTO sprouts_staff_audit(id,school_id,environment,object_id,action,actor_id,revision,current_member_id,proposed_member_id)
 VALUES(NEW.visit_id||'-'||NEW.revision,NEW.school_id,NEW.environment,NEW.visit_id,'responsibility_proposed',NEW.changed_by,NEW.revision,NEW.current_member_id,NEW.proposed_member_id);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_responsibility_update_audit AFTER UPDATE OF revision ON sprouts_responsibility
WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO sprouts_staff_audit(id,school_id,environment,object_id,action,actor_id,revision,prior_member_id,current_member_id,proposed_member_id)
 VALUES(NEW.visit_id||'-'||NEW.revision,NEW.school_id,NEW.environment,NEW.visit_id,
 CASE WHEN NEW.proposed_member_id IS NOT NULL THEN 'responsibility_proposed'
 WHEN NEW.current_member_id IS NULL THEN 'owner_resumed' ELSE 'responsibility_accepted' END,
 NEW.changed_by,NEW.revision,OLD.current_member_id,NEW.current_member_id,NEW.proposed_member_id);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_room_created AFTER INSERT ON sprouts_rooms
BEGIN
 INSERT INTO sprouts_room_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id,room_id,capacity)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'room',NEW.id,NEW.revision,'created',NEW.changed_by,NEW.id,NEW.capacity);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_room_moved AFTER UPDATE OF revision ON sprouts_room_positions
WHEN NEW.revision!=OLD.revision BEGIN
 INSERT INTO sprouts_room_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id,room_id)
 VALUES(NEW.visit_id||'-'||NEW.revision,NEW.school_id,NEW.environment,'visit',NEW.visit_id,NEW.revision,
 CASE WHEN NEW.proposed_room_id IS NOT NULL THEN 'proposed' WHEN NEW.current_room_id IS NULL THEN 'unconfirmed' ELSE 'confirmed' END,
 NEW.changed_by,COALESCE(NEW.proposed_room_id,NEW.current_room_id));
END;
CREATE TRIGGER IF NOT EXISTS sprouts_room_proposed AFTER INSERT ON sprouts_room_positions
BEGIN
 INSERT INTO sprouts_room_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id,room_id)
 VALUES(NEW.visit_id||'-'||NEW.revision,NEW.school_id,NEW.environment,'visit',NEW.visit_id,NEW.revision,'proposed',NEW.changed_by,NEW.proposed_room_id);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_room_updated AFTER UPDATE OF revision ON sprouts_rooms
WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO sprouts_room_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id,room_id,capacity)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'room',NEW.id,NEW.revision,NEW.status,NEW.changed_by,NEW.id,NEW.capacity);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_staff_insert_audit AFTER INSERT ON sprouts_staff_memberships
BEGIN
 INSERT INTO sprouts_staff_audit(id,school_id,environment,object_id,action,actor_id,revision)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,NEW.id,NEW.status,NEW.decision_by,NEW.revision);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_staff_update_audit AFTER UPDATE OF status ON sprouts_staff_memberships
WHEN NEW.status!=OLD.status
BEGIN
 INSERT INTO sprouts_staff_audit(id,school_id,environment,object_id,action,actor_id,revision)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,NEW.id,NEW.status,NEW.decision_by,NEW.revision);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_boarded_pickup BEFORE UPDATE OF state ON sprouts_care_visits WHEN NEW.state='released' AND EXISTS(SELECT 1 FROM sprouts_transport_children c JOIN sprouts_transport_manifests t ON t.id=c.manifest_id WHERE c.visit_id=OLD.id AND c.school_id=OLD.school_id AND c.environment=OLD.environment AND c.state='boarded' AND t.status IN ('planned','outbound')) BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_boarded_roll_call BEFORE UPDATE OF status ON sprouts_roll_call_drills WHEN NEW.status='completed' AND EXISTS(SELECT 1 FROM sprouts_roll_call_roster q JOIN sprouts_transport_children c ON c.visit_id=q.visit_id JOIN sprouts_transport_manifests t ON t.id=c.manifest_id WHERE q.drill_id=OLD.id AND c.school_id=OLD.school_id AND c.environment=OLD.environment AND c.state='boarded' AND t.status IN ('planned','outbound')) BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_changed AFTER UPDATE OF revision ON sprouts_transport_manifests BEGIN
 INSERT INTO sprouts_transport_audit(id,manifest_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.revision,CASE WHEN OLD.status!=NEW.status THEN NEW.status WHEN OLD.driver_accepted!=NEW.driver_accepted THEN 'driver_accepted' ELSE 'attendant_accepted' END,NEW.changed_by);
 UPDATE sprouts_outing_rehearsals SET status='outbound',revision=revision+1,changed_by=NEW.changed_by,changed_at=datetime('now') WHERE OLD.status='planned' AND NEW.status='outbound' AND id IN (SELECT outing_id FROM sprouts_transport_children WHERE manifest_id=NEW.id) AND status='consented';
 UPDATE sprouts_outing_rehearsals SET status='returned',revision=revision+1,changed_by=NEW.changed_by,changed_at=datetime('now') WHERE OLD.status='outbound' AND NEW.status='returned' AND id IN (SELECT outing_id FROM sprouts_transport_children WHERE manifest_id=NEW.id) AND status='outbound';
 UPDATE sprouts_outing_rehearsals SET status='completed',revision=revision+1,changed_by=NEW.changed_by,changed_at=datetime('now') WHERE OLD.status='returned' AND NEW.status='completed' AND id IN (SELECT outing_id FROM sprouts_transport_children WHERE manifest_id=NEW.id) AND status='returned';
 UPDATE sprouts_outing_rehearsals SET status='cancelled',revision=revision+1,changed_by=NEW.changed_by,changed_at=datetime('now') WHERE OLD.status='planned' AND NEW.status='cancelled' AND id IN (SELECT outing_id FROM sprouts_transport_children WHERE manifest_id=NEW.id) AND status IN ('proposed','consented');
END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_child_audit AFTER UPDATE OF revision ON sprouts_transport_children BEGIN INSERT INTO sprouts_transport_audit(id,manifest_id,child_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.manifest_id,NEW.id,NEW.revision,NEW.state,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_child_no_delete BEFORE DELETE ON sprouts_transport_children BEGIN SELECT RAISE(ABORT,'immutable transport child history'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_child_scope BEFORE UPDATE OF manifest_id,school_id,environment,visit_id,outing_id,responsibility_revision ON sprouts_transport_children BEGIN SELECT RAISE(ABORT,'immutable transport child scope'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_child_transition BEFORE UPDATE ON sprouts_transport_children WHEN NEW.revision!=OLD.revision+1 OR NOT ((OLD.state='expected' AND NEW.state='boarded') OR (OLD.state='boarded' AND NEW.state IN ('expected','returned'))) BEGIN SELECT RAISE(ABORT,'invalid transport child transition'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_created AFTER INSERT ON sprouts_transport_manifests BEGIN
 INSERT INTO sprouts_outing_rehearsals(id,school_id,environment,visit_id,destination_ref,opened_by,escort_member_id,responsibility_revision,status,changed_by)
 SELECT json_extract(j.value,'$.outingId'),NEW.school_id,NEW.environment,json_extract(j.value,'$.visitId'),NEW.destination_ref,NEW.owner_id,NEW.attendant_member_id,json_extract(j.value,'$.responsibilityRevision'),'proposed',NEW.changed_by FROM json_each(NEW.roster_json) j;
 INSERT INTO sprouts_transport_children(id,manifest_id,school_id,environment,visit_id,outing_id,responsibility_revision,state,changed_by)
 SELECT json_extract(j.value,'$.childId'),NEW.id,NEW.school_id,NEW.environment,json_extract(j.value,'$.visitId'),json_extract(j.value,'$.outingId'),json_extract(j.value,'$.responsibilityRevision'),'expected',NEW.changed_by FROM json_each(NEW.roster_json) j;
 INSERT INTO sprouts_transport_audit(id,manifest_id,revision,action,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.revision,'planned',NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_legacy_owner_cancel BEFORE UPDATE OF status ON sprouts_outing_rehearsals WHEN NEW.status='cancelled' AND OLD.status!='cancelled' AND EXISTS(SELECT 1 FROM sprouts_transport_children c JOIN sprouts_transport_manifests t ON t.id=c.manifest_id JOIN edu_schools s ON s.id=t.school_id WHERE c.outing_id=OLD.id AND t.status!='cancelled' AND NEW.changed_by=s.owner_id) BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_legacy_rails BEFORE UPDATE OF status ON sprouts_outing_rehearsals WHEN NEW.status IN ('outbound','returned','completed') AND OLD.status!=NEW.status AND EXISTS(SELECT 1 FROM sprouts_transport_children c JOIN sprouts_transport_manifests t ON t.id=c.manifest_id WHERE c.outing_id=OLD.id AND t.status!=NEW.status) BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_manifest_reconcile BEFORE UPDATE OF status ON sprouts_transport_manifests WHEN NEW.status!=OLD.status AND ((SELECT COUNT(*) FROM sprouts_transport_children c WHERE c.manifest_id=OLD.id)!=json_array_length(OLD.roster_json) OR (NEW.status='outbound' AND (NEW.driver_accepted!=1 OR NEW.attendant_accepted!=1 OR EXISTS(SELECT 1 FROM sprouts_transport_children c JOIN sprouts_outing_rehearsals o ON o.id=c.outing_id WHERE c.manifest_id=OLD.id AND (c.state!='boarded' OR o.status!='consented' OR o.consent_revoked!=0)))) OR (NEW.status='returned' AND EXISTS(SELECT 1 FROM sprouts_transport_children c JOIN sprouts_outing_rehearsals o ON o.id=c.outing_id WHERE c.manifest_id=OLD.id AND (c.state!='returned' OR o.status!='outbound'))) OR (NEW.status='completed' AND EXISTS(SELECT 1 FROM sprouts_transport_children c JOIN sprouts_outing_rehearsals o ON o.id=c.outing_id WHERE c.manifest_id=OLD.id AND (c.state!='returned' OR o.status!='returned'))) OR (NEW.status='cancelled' AND EXISTS(SELECT 1 FROM sprouts_transport_children c WHERE c.manifest_id=OLD.id AND c.state!='expected'))) BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_no_delete BEFORE DELETE ON sprouts_transport_manifests BEGIN SELECT RAISE(ABORT,'immutable transport history'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_scope BEFORE UPDATE OF school_id,environment,owner_id,vehicle_ref,destination_ref,driver_member_id,attendant_member_id,capacity,roster_json ON sprouts_transport_manifests BEGIN SELECT RAISE(ABORT,'immutable transport manifest'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_transport_transition BEFORE UPDATE ON sprouts_transport_manifests WHEN NEW.revision!=OLD.revision+1 OR NOT ((OLD.status='planned' AND NEW.status IN ('planned','outbound','cancelled')) OR (OLD.status='outbound' AND NEW.status='returned') OR (OLD.status='returned' AND NEW.status='completed')) OR NEW.driver_accepted<OLD.driver_accepted OR NEW.attendant_accepted<OLD.attendant_accepted BEGIN SELECT RAISE(ABORT,'invalid transport transition'); END;

PRAGMA foreign_keys=ON;
