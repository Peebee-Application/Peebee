-- Multi-provider Image, Stock & Historical/Archival Media Engine for Peebee Learn Studio.
-- All reads/writes are guarded with hasColumn() in apps/api/src/lib/schema.ts so production
-- remains healthy before this manual migration is applied.

ALTER TABLE learn_generation_jobs ADD COLUMN image_mode TEXT;
ALTER TABLE learn_generation_jobs ADD COLUMN image_provider TEXT;
ALTER TABLE learn_generation_jobs ADD COLUMN image_model TEXT;

ALTER TABLE learn_courses ADD COLUMN cover_attribution_json TEXT;
ALTER TABLE learn_lessons ADD COLUMN media_attribution_json TEXT;
