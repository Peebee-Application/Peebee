-- Migration 0207: Peebee Learn AI Course Studio & Marketplace isolated schema.
-- Apply by hand to D1 before enabling Learn Studio features in Admin.
-- Endpoints check table readiness via learnStudioReady() and fail cleanly with 503 migration_pending until applied.

CREATE TABLE IF NOT EXISTS learn_users (
  id TEXT PRIMARY KEY REFERENCES users(id),
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'learner' CHECK (role IN ('learner', 'creator', 'admin')),
  avatar_url TEXT,
  voice_sample_url TEXT,
  voice_sample_transcript TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_courses (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL REFERENCES learn_users(id),
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  prompt_topic TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  difficulty TEXT NOT NULL DEFAULT 'Beginner',
  language TEXT NOT NULL DEFAULT 'English',
  audience TEXT NOT NULL DEFAULT 'Everyday learners',
  module_length TEXT NOT NULL DEFAULT 'standard' CHECK (module_length IN ('short', 'standard', 'deep')),
  cover_image_url TEXT,
  cover_provider TEXT,
  safety_disclaimer TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'generating', 'ready', 'published', 'failed')),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'unlisted', 'public')),
  price_amount INTEGER NOT NULL DEFAULT 0,
  certificate_price_amount INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'UGX',
  monetization_type TEXT NOT NULL DEFAULT 'free' CHECK (monetization_type IN ('free', 'paid', 'certificate_paid')),
  platform_fee_pct INTEGER NOT NULL DEFAULT 15,
  llm_provider_used TEXT NOT NULL DEFAULT 'mock',
  rating_avg REAL NOT NULL DEFAULT 0,
  rating_count INTEGER NOT NULL DEFAULT 0,
  enroll_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_modules (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  order_index INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS learn_lessons (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL REFERENCES learn_modules(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  order_index INTEGER NOT NULL DEFAULT 0,
  lesson_type TEXT NOT NULL DEFAULT 'slides' CHECK (lesson_type IN ('slides', 'audio', 'poll', 'video', 'notes')),
  content_json TEXT NOT NULL DEFAULT '{}',
  audio_script TEXT NOT NULL DEFAULT '',
  audio_url TEXT,
  audio_provider TEXT,
  transcript_text TEXT NOT NULL DEFAULT '',
  transcript_provider TEXT,
  media_url TEXT,
  media_provider TEXT,
  video_url TEXT,
  video_provider TEXT,
  estimated_minutes INTEGER NOT NULL DEFAULT 5
);

CREATE TABLE IF NOT EXISTS learn_assessments (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  lesson_id TEXT REFERENCES learn_lessons(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('lesson_quiz', 'final_exam')),
  title TEXT NOT NULL DEFAULT '',
  time_limit_minutes INTEGER NOT NULL DEFAULT 0,
  pass_score_pct INTEGER NOT NULL DEFAULT 60
);

CREATE TABLE IF NOT EXISTS learn_questions (
  id TEXT PRIMARY KEY,
  assessment_id TEXT NOT NULL REFERENCES learn_assessments(id) ON DELETE CASCADE,
  topic_tag TEXT NOT NULL DEFAULT 'Core concepts',
  prompt TEXT NOT NULL,
  options_json TEXT NOT NULL,
  correct_index INTEGER NOT NULL,
  explanation TEXT NOT NULL DEFAULT '',
  order_index INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS learn_enrollments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES learn_users(id),
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  progress_pct INTEGER NOT NULL DEFAULT 0,
  has_paid_course INTEGER NOT NULL DEFAULT 0,
  has_paid_certificate INTEGER NOT NULL DEFAULT 0,
  enrolled_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  UNIQUE (user_id, course_id)
);

CREATE TABLE IF NOT EXISTS learn_lesson_progress (
  id TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL REFERENCES learn_enrollments(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL REFERENCES learn_lessons(id) ON DELETE CASCADE,
  is_completed INTEGER NOT NULL DEFAULT 0,
  poll_response TEXT,
  reflection_response TEXT,
  completed_at TEXT,
  UNIQUE (enrollment_id, lesson_id)
);

CREATE TABLE IF NOT EXISTS learn_assessment_attempts (
  id TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL REFERENCES learn_enrollments(id) ON DELETE CASCADE,
  assessment_id TEXT NOT NULL REFERENCES learn_assessments(id) ON DELETE CASCADE,
  score_pct INTEGER NOT NULL,
  rating TEXT NOT NULL CHECK (rating IN ('Fail', 'Pass', 'Merit', 'Distinction')),
  weak_areas_json TEXT NOT NULL DEFAULT '[]',
  answers_json TEXT NOT NULL,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_certificates (
  id TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL UNIQUE REFERENCES learn_enrollments(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES learn_users(id),
  verification_code TEXT NOT NULL UNIQUE,
  learner_name TEXT NOT NULL,
  course_title TEXT NOT NULL,
  creator_name TEXT NOT NULL DEFAULT 'Peebee Learn Creator',
  score_pct INTEGER NOT NULL,
  rating TEXT NOT NULL CHECK (rating IN ('Pass', 'Merit', 'Distinction')),
  issued_at TEXT NOT NULL DEFAULT (datetime('now')),
  pdf_url TEXT
);

CREATE TABLE IF NOT EXISTS learn_transactions (
  id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL REFERENCES learn_users(id),
  creator_id TEXT NOT NULL REFERENCES learn_users(id),
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  purchase_kind TEXT NOT NULL DEFAULT 'course' CHECK (purchase_kind IN ('course', 'certificate')),
  gross_amount INTEGER NOT NULL,
  platform_fee INTEGER NOT NULL,
  creator_net INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'UGX',
  payment_method TEXT NOT NULL DEFAULT 'wallet',
  payment_rail TEXT NOT NULL DEFAULT 'escrow',
  mobile_network TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'refunded')),
  payment_ref TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_creator_wallets (
  user_id TEXT PRIMARY KEY REFERENCES learn_users(id),
  available_balance INTEGER NOT NULL DEFAULT 0,
  pending_balance INTEGER NOT NULL DEFAULT 0,
  total_earned INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'UGX',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_generation_jobs (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES learn_users(id),
  stage TEXT NOT NULL DEFAULT 'research',
  progress_pct INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  stage_log_json TEXT NOT NULL DEFAULT '[]',
  error_message TEXT,
  providers_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_payout_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES learn_users(id),
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'UGX',
  destination_type TEXT NOT NULL DEFAULT 'mobile_money',
  destination_account TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'paid', 'rejected')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_course_ratings (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES learn_users(id),
  stars INTEGER NOT NULL CHECK (stars >= 1 AND stars <= 5),
  comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (course_id, user_id)
);

CREATE TABLE IF NOT EXISTS learn_media_assets (
  id TEXT PRIMARY KEY,
  cache_key TEXT NOT NULL UNIQUE,
  course_id TEXT,
  owner_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('audio', 'image', 'video', 'voice_sample')),
  mime_type TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  provider_used TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_learn_courses_creator ON learn_courses(creator_id);
CREATE INDEX IF NOT EXISTS idx_learn_courses_marketplace ON learn_courses(visibility, status, category);
CREATE INDEX IF NOT EXISTS idx_learn_modules_course ON learn_modules(course_id, order_index);
CREATE INDEX IF NOT EXISTS idx_learn_lessons_module ON learn_lessons(module_id, order_index);
CREATE INDEX IF NOT EXISTS idx_learn_enrollments_user ON learn_enrollments(user_id);
CREATE INDEX IF NOT EXISTS idx_learn_transactions_creator ON learn_transactions(creator_id);
CREATE INDEX IF NOT EXISTS idx_learn_certificates_code ON learn_certificates(verification_code);
CREATE INDEX IF NOT EXISTS idx_learn_media_cache_key ON learn_media_assets(cache_key);
