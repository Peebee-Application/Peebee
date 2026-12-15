-- Learn provider: two separate owner-controlled switches per school (migration 0196).
-- available_online: the shared Provider Online / Offline toggle. Offline means the school admin, teacher or independent
--   tutor is not available for interaction: learners see the school as unavailable to chat, and new live classes can't be
--   started. It never affects enrolment or pre-recorded courses.
-- accepting_enrolment: a separate "Accepting enrolment" switch (Learn Business settings). Off refuses new enrolments,
--   bundles and school passes. Current students keep their access.
-- Separate from status, which only Peebee staff change (active / suspended).
-- Hand-applied: the API treats missing columns as "online" and "accepting".
ALTER TABLE edu_schools ADD COLUMN available_online INTEGER NOT NULL DEFAULT 1;
ALTER TABLE edu_schools ADD COLUMN accepting_enrolment INTEGER NOT NULL DEFAULT 1;
