# Migrations to apply by hand

The deploy does not run migrations. Apply these to the live D1 database, in this order, before turning the matching
options on in Admin → Settings → Commerce options. The code keeps working without them (it falls back or answers
`503 migration_pending`), but the new behaviour stays unavailable until they are applied.

| File | What it enables |
| --- | --- |
| `apps/api/src/db/migrations/0137_storefront_hardening.sql` | Web storefront: custom-domain ownership, loyalty, section content, SMS log, ad-pixel settings |
| `apps/api/src/db/migrations/0138_digital_fulfillment.sql` | Digital products: hashed access tokens, licence-key pool, file links, refunds |
| `apps/api/src/db/migrations/0139_lms_hardening.sql` | LMS: enrolment rules, course listing, certificates, email log |
| `apps/api/src/db/migrations/0140_services_hardening.sql` | Services: opening hours, days off, booking codes and seats, online payments and refunds |
| `apps/api/src/db/migrations/0141_merchant_portal.sql` | Merchant sign-up website: per-store "listed in the app" and "web store" switches, and where a merchant registered |
| `apps/api/src/db/migrations/0143_merchant_plans.sql` | Merchant plans: marks every existing store as keeping its current access, and records which plan a subscription bought |
| `apps/api/src/db/migrations/0147_offers_incentives_credit.sql` | Offers (promo codes, discounts, ride packs, cashback), invitations, the rider discount wallet, rider incentives and online-time tracking, long-pickup distance, and customer wallet credit (bonus money). Admin → Offers shows "needs migration 0147" until it is applied; nothing in it takes effect before then |
| `apps/api/src/db/migrations/0148_costing.sql` | The costing mechanism: each order's fare breakdown, the payment-splits report (Admin → Money flow), top-up fee/bonus columns, and customer withdrawals. Fares, quotes and settlement all keep working without it; the report stays empty and withdrawals answer 503 until it is applied |
| `apps/api/src/db/migrations/0149_demo_accounts.sql` | Test accounts that live only in the sandbox and practice: `users.is_demo`. A marked account is left out of live matching and live lists and stays available in the sandbox and in practice. Nothing changes until an account is marked (see below); without the migration, accounts are told apart by id prefix only |
| `apps/api/src/db/migrations/0150_support_chat.sql` | Website support chat: chats and messages for the AI assistant and the hand-over to the support team (Admin → Support chat). Until it is applied the website chat keeps its built-in demo replies and the inbox shows "migration pending" |
| `apps/api/src/db/migrations/0160_product_options.sql` | Product options: a third option per product, swatch colours and images for option values, and per-variant barcode and order. Until it is applied merchants can build products with up to two options and swatch colours come from named colours only |
| `apps/api/src/db/migrations/0193_transaction_receipts.sql` | Automated transaction receipts (Admin → Settings → Transaction receipts): the once-per-status receipt log plus small updated_at indexes for the receipt sweep. Until applied, no receipt email is sent and every payment, order and subscription flow works exactly as before |
| `apps/api/src/db/migrations/0195_website_maintenance.sql` | Website maintenance (Admin → Settings → Website maintenance): the "notify me when it's back" sign-up list for the maintenance page on peebee.online. Until applied the maintenance switch cannot be turned on and the website is unchanged |
| `apps/api/src/db/migrations/0206_clarion_updates_milestones.sql` | Clarion updates: the Updates timeline on a call (photo, video and gallery updates with a caption per photo, announcements, meeting notes), emoji reactions on updates and gallery photos, and creator milestones (`causes.milestones_json`) shown as achievement cards. Until applied, the live cause page keeps its plain updates list and the updates endpoints answer 503 |
| `apps/api/src/db/migrations/0210_learn_explorer_and_provider_studio.sql` | Peebee Learn Explorer vs Professional Provider/Admin Studio: `origin_mode`, `generation_profile`, `destination_school_id`, `teaching_brief_json`, `blueprint_json`, `about_json`, `review_status`, immutable `live_snapshot_json`, `learn_course_revisions`, `learn_provider_studio_subscriptions`, `learn_ai_credit_balances`/`ledger`, `learn_practical_tasks`/`submissions`, `learn_course_shares`, `learn_professional_jobs`, extended assessment types, and media rights/removal columns. Additive and non-colliding with in-flight `0208`/`0209`. |
| `apps/api/src/db/migrations/0211_learn_community_safeguards_and_outcomes.sql` | Peebee Learn Community & Outcomes: `learn_private_feedback` (separate from public `learn_course_ratings`), verified buyer & moderation columns, `learn_qa_questions`/`answers`, `learn_problem_reports`, `learn_course_notifications`, `learn_course_chat_messages`/`mutes`/`blocks`/`reports` (with minor safeguards), and privacy-safe `learn_outcome_events`. |

After applying 0149, mark the hand-made test accounts (check the list first, then run it):

```sql
SELECT id, name, role FROM users WHERE name LIKE 'LIVETEST %';
UPDATE users SET is_demo = 1 WHERE name LIKE 'LIVETEST %';
```
| `apps/api/src/db/migrations/0151_support_chat_identity.sql` | Support chat: records which app a chat came from and who was signed in (4 nullable columns on `support_chats`). Needs 0150 first. Until applied, chats work as before and the inbox shows "Not signed in" |
| `apps/api/src/db/migrations/0152_ai_key_features.sql` | AI features: lets a Google AI key be reserved for one AI feature (`ai_api_keys.feature`) and allows one master key per pool. Needs 0074 first. Until applied, every feature shares one pool and Admin → AI features shows "separate" as unavailable |
| `apps/api/src/db/migrations/0153_ai_key_usage.sql` | Google AI keys: records which AI feature each key has actually served (Admin → Google AI keys shows it per key). Needs 0074 first. Until applied, keys work as before and the usage lines stay empty |
| `apps/api/src/db/migrations/0154_merchant_financial_reporting.sql` | Merchant financial reporting and reconciliation tables/columns |
| `apps/api/src/db/migrations/0155_saved_number_verification.sql` | Verified withdrawal numbers: `saved_mobile_numbers.verified_at` and the SMS-code table. Riders and customers can verify a saved number; Admin → Payments → "Require a verified number to withdraw" stays unavailable (and off) until this is applied. Nothing changes for anyone until an admin turns that on |
| `apps/api/src/db/migrations/0156_support_chat_alerts.sql` | Support chat alerts and availability: reminder tracking on chats (`alerted_at`, `alert_count`), when a visitor last looked (`visitor_seen_at`), a contact line and a "left while the team was away" flag, and a table of which staff have the admin app open. Needs 0150 and 0151. Until applied, staff get one alert per waiting chat (no reminders), visitors are not pushed replies, nobody can be shown as online, and messages left while the team is away are not kept longer than a normal queued chat |
| `apps/api/src/db/migrations/0157_school_chat.sql` | Learn school-to-parent messaging threads and messages |
| `apps/api/src/db/migrations/0158_learn_creator.sql` | Learn creator platform tables (drafts, revisions, publications, reviews) |
| `apps/api/src/db/migrations/0159_rider_bio.sql` | Rider profile bio (`riders.bio`). Renumbered from a second `0158_*` file so it does not collide with `0158_learn_creator.sql`, which is already applied and recorded in `d1_migrations`. Skip this file if `riders.bio` already exists. Until applied, profiles simply have no bio |
| `apps/api/src/db/migrations/0161_wallet_accounts.sql` | Wallet accounts: secondary/shared wallets, payment requests (`wallet_requests`), freeze state, and idempotency keys |
| `apps/api/src/db/migrations/0162_financial_guest_access.sql` | Financial model guest invitation links and verification codes |
| `apps/api/src/db/migrations/0163_order_photos.sql` | Order photo uploads and attachment metadata |
| `apps/api/src/db/migrations/0164_plan_checkout_store_items.sql` | Merchant plan checkout sessions and extended store item gallery/delivery JSON columns |
| `apps/api/src/db/migrations/0165_order_attention.sql` | Order attention tracking for active rides/deliveries |
| `apps/api/src/db/migrations/0166_wallet_alerts.sql` | Wallet money-movement alerts and notification preferences |
| `apps/api/src/db/migrations/0167_list_merchant_purchases.sql` | Concierge list merchant-allocation purchases (`list_merchant_purchases`) |
| `apps/api/src/db/migrations/0168_taxipress_numbered_seats.sql` | TaxiPress numbered seat selection |
| `apps/api/src/db/migrations/0169_taxipress_return_packages.sql` | TaxiPress round-trip return packages |
| `apps/api/src/db/migrations/0170_travel_credit.sql` | Corporate travel credit accounts, vouchers, and sponsored travel charges (`travel_charges`) |
| `apps/api/src/db/migrations/0171_customer_account_tools.sql` | Customer account tools: saved places, sessions, contact-change verification |
| `apps/api/src/db/migrations/0172_taxipress_scheduled_departures.sql` | TaxiPress scheduled departures and advance bookings |
| `apps/api/src/db/migrations/0173_taxipress_saved_departures.sql` | TaxiPress saved departure templates |
| `apps/api/src/db/migrations/0174_taxipress_vip_highroof.sql` | TaxiPress VIP Highroof service class |
| `apps/api/src/db/migrations/0175_peebee_account_roles.sql` | Multi-role Peebee accounts (`user_roles`) |
| `apps/api/src/db/migrations/0176_provider_wallets.sql` | Separated personal wallets (`personal_wallets`) and provider work wallets |
| `apps/api/src/db/migrations/0177_mfa_and_step_up.sql` | Account security, TOTP/SMS MFA, `token_epoch`, and payment step-up grants |
| `apps/api/src/db/migrations/0178_onboarding_sweep_indexes.sql` | D1 performance indexes for onboarding sweeps |
| `apps/api/src/db/migrations/0179_d1_read_indexes.sql` | D1 hot-path read indexes across orders, payments, users, and sessions |
| `apps/api/src/db/migrations/0180_stream_imports.sql` | Video stream import jobs |
| `apps/api/src/db/migrations/0181_stream_social_platforms.sql` | Social platform metadata for stream imports |
| `apps/api/src/db/migrations/0182_laundry_bags_and_stages.sql` | Laundry bag tracking and stage progression |
| `apps/api/src/db/migrations/0183_fix_quotes.sql` | Fix service job quotes |
| `apps/api/src/db/migrations/0184_laundry_journeys.sql` | Laundry pickup/delivery journey legs |
| `apps/api/src/db/migrations/0185_fix_audit.sql` | Fix service audit trail |
| `apps/api/src/db/migrations/0186_hire_cv.sql` | Hire/Talent CV profile sections |
| `apps/api/src/db/migrations/0187_work_domain_depth_and_boosts.sql` | Work module enrichment: job boosts, urgent bonuses, callout guarantee, completion reports, itemised quote breakdowns, pre-booking quote Q&A, on-site v2 scope revisions, provider saved jobs, periodic care reminders, and new Ugandan Clean & Fix catalogue rows |
| `apps/api/src/db/migrations/0188_work_provider_onboarding_zones_verification.sql` | Structured Work provider onboarding & settings: primary field, working zones, service radius, base area, experience years, ID/trade verification fields, and admin-controlled individual category limit (`work_individual_max_categories`) |
| `apps/api/src/db/migrations/0207_learn_ai_studio.sql` | Peebee Learn AI Course Studio & Marketplace: isolated `learn_*` tables for AI-generated courses, modules, lessons, assessments, quizzes, certificates, creator wallets, transactions, payouts, ratings, and cached media assets. Until applied, Learn Studio endpoints return `503 migration_pending` |
| `apps/api/src/db/migrations/0208_peebee_course_studio.sql` | Permanent Peebee Course Studio in Peebee Admin: adds `is_peebee_authored`, `school_id`, and internal staff audit columns on `learn_courses`, marks `is_peebee_school` on `edu_schools`, backfills `seed-%` courses as Peebee-authored (`Course by Peebee`), and creates `learn_studio_batches` + `learn_studio_batch_items` |
| `apps/api/src/db/migrations/0209_peebee_course_studio_jobs.sql` | Peebee Course Studio recurring scheduled generation jobs: creates `learn_studio_scheduled_jobs`, `learn_studio_scheduled_topics`, and `learn_studio_scheduled_runs` with timezone schedules (default `Africa/Kampala`), overlap lease, daily run caps, and topic exhaustion state |
| `apps/api/src/db/migrations/0213_clarion_open_kyc.sql` | Full withdrawal verification for Clarion & creator payouts: adds `account_type` (`individual`/`company`), `phone_number`, `proof_of_address_key`, `company_name`, `company_reg_number`, and `company_doc_key` to `creator_kyc` |
| `apps/api/src/db/migrations/0322_clarion_sacco_optional_features.sql` | Optional SACCO (Clarion Circles) & Rider RSLA features: automated repayment reminder preferences/log, 2-officer loan default/restructure/write-off cases, isolated Social/Welfare/Emergency fund pots, Clarion Circles Uganda geographic & field-agent enrollment, staged offline loan approval attestations, live SMS delivery audit log, and live-cycle fine-rule trigger compatibility. Every feature defaults OFF in Admin; existing endpoints continue working safely until applied. |
| `apps/api/src/db/migrations/0323_stage_corrections.sql` | Rider RSLA corrections: formal fine disputes with compensating refunds, exceptional payout recovery/reversal. Non-custodial (no wallet or provider writes). Code fails closed until applied; live use also needs Admin switch `vsla_corrections_live_enabled` (default OFF). Apply after 0322. |
| `apps/api/src/db/migrations/0293_rideshare_routes.sql` | Rideshare regular routes: drivers' weekly routes (`rideshare_routes`), the route each scheduled trip came from (`carpool_trips.route_id`) and customers' followed routes (`rideshare_route_follows`). Until applied, the Rideshare route screens show no routes and the `/v1/car/rideshare/*` endpoints answer 503; existing carpool trips and bookings keep working |
| `apps/api/src/db/migrations/0294_clarion_projects_tasks_and_work_evidence.sql` | Clarion Projects tasks and Work evidence, formerly numbered 0293. SQL is unchanged; no reapplication is needed where the old Clarion migration was already applied. All statements are idempotent CREATE IF NOT EXISTS. |
| `apps/api/src/db/migrations/0146_orders_read_indexes.sql` | Orders hot-path read indexes |
| `apps/api/src/db/migrations/0189_product_reviews_saved.sql` | Product reviews, saved products, and `list_items.source_product_id` |
| `apps/api/src/db/migrations/0190_store_details_sheet.sql` | Store opening hours (`opening_hours_json`), delivery ETA range, store follows and reviews |
| `apps/api/src/db/migrations/0349_peebee_groceries_complete.sql` | Peebee Groceries complete concept: checkout idempotency & stock reservations, Supermarket vs Grocery Shop modes, confirm-availability, merchant order fulfillment & pickup PIN, product units/variable-weight/expiry, shared Peebee Grocery taxonomy, registered Markets & dated price guides, market outlet affiliations, shortfall top-ups & capped cash reimbursement, item-level grocery disputes, and Admin mode toggles. Additive; all hot paths guard new columns/tables with `hasColumn()`/`hasTable()`. |
| `apps/api/src/db/migrations/0353_peebee_groceries_directories_and_entebbe.sql` | Peebee Groceries v2 (renumbered from 0352 after rideshare collision; already applied to live D1 `peebee-api`): verified public discovery directory (`grocery_discovery_listings`) with Entebbe-first unclaimed candidates, deduplicated Kitoro & Entebbe Central Market provenance metadata, per-variant illustrative SVG thumbnails & unit-aware quantity steps, Market order idempotency (`grocery_market_order_requests`), and Admin directory radius / market-stage dispatch settings. |
| `apps/api/src/db/migrations/0374_buy_hardware_vertical.sql` | Buy Hardware vertical (**not yet applied**): adds nullable `stores.vertical`, `hardware_profiles` approval/profile table (mirrors `pharmacy_approvals`), admin-managed `buy_vertical_categories` (seeded with Building materials, Tools, Garden, Plumbing, Electrical, Paint, Cement & aggregates), bulky item columns on `store_products` (`vertical_category_id`, `weight_kg`, `size_class`, `requires_vehicle`), and default `settings` keys for Hardware cards, radius, Buy hero sources, and bestsellers window/type order. Additive; all hot paths guard with `hasTable()`/`hasColumn()`. |

Each file is safe to read before running: they only add tables, columns and indexes. Run them one at a time and check
the Admin → Commerce options page — an option whose migration is missing is shown as unavailable and cannot be chosen.

Known shared numbers (`0012`, `0013`, `0042`, `0043`, `0090`, `0107`, `0132`) pre-date this list and are already
applied; do not rename them. `src/db/migrations.test.ts` stops any new number being reused.

## Learn launch checks

Verify the target environment and its recorded migration history before rollout.
The deploy does not apply either Learn migration below.

- **0196, availability and enrolment:** compare `edu_schools` to
  `0196_learn_availability_and_enrolment.sql`. Confirm both
  `available_online` and `accepting_enrolment`. With one demo educator, verify
  that going offline stops new live interactions, while pausing enrolment
  separately stops new enrolments without removing existing access.
- **0212, narrated lessons:** compare the columns in `learn_courses`,
  `learn_lessons`, and `learn_generation_jobs`, and both narration indexes, to
  `0212_learn_narration_readiness.sql`. A single column per table is not enough.
  If the migration history and actual schema disagree, stop and reconcile
  through the reviewed database workflow; do not blindly rerun the whole file.
  With a synthetic English course, confirm that the ON setting blocks a new
  course until its recordings are playable, the OFF setting can open text
  while audio prepares, a failed lesson can be retried, and existing
  published or paid access is preserved. On a test Android build, repeat a
  lost-network download and confirm playback and resume in airplane mode.

For live classroom sign-off, check Jitsi configuration and signing-key
presence without viewing or logging key material. A demo educator and learner
must join the same staging class and verify two-way audio/video and host
controls. Practice Mode does not certify real classroom video.

### Customer Talent planned dates

Apply reviewed `0222_talent_planned_end.sql` only after checking `talent_jobs.planned_end_day` and the migration history. Older databases can still post without a planned end; the API refuses to silently discard an explicitly supplied planned end. The existing deadline retains its separate meaning.

### Parcels & Relay hardening (`0346_parcels_relay_hardening.sql`)

Apply reviewed `0346_parcels_relay_hardening.sql` to enable sender pickup confirmation codes, parcel recipient/metadata columns, independent relay leg settlement retry tracking, credential attempt/revocation controls, atomic late-last-mile upgrade intents (`relay_last_mile_intents`), distinct parcel incident & compensation workflows (`parcel_incidents`), multi-store bag transition reconciliation (`relay_bag_transitions`), and station parcel capacity limits. All code paths guard these columns/tables via `hasColumn()`/`hasTable()` so live traffic continues safely before and after application.

### Peebee Move freight operations (`0359_move_freight_operations.sql`)

Apply reviewed `0359_move_freight_operations.sql` (renumbered from unmerged `0351` after Self Drive/Rideshare/Groceries/Stream/Retail migrations `0351`–`0358` merged on `main`) to enable numeric cargo category limits and versioned freight tariffs (`max_payload_kg`, `max_volume_m3`, `max_length_cm`/`width`/`height`, `helpers_supported`, `helper_fee_per_helper`, `stairs_fee_per_floor`, `waiting_fee_per_hour`, `road_distance_factor`, `tariff_version`), per-vehicle verified freight capacity and maintenance windows, server-issued immutable Move quotes (`move_quotes`), dedicated freight custody state machine and agreement snapshots (`move_bookings`), customer-approved price revisions (`move_price_revisions`), privacy-scoped custody evidence (`move_evidence`), dual-control claims (`move_claims`), and freight audit events (`move_events`). All code paths guard these columns/tables via `hasColumn()`/`hasTable()` so existing Rides, Car, Parcels, and Move flows keep working safely before and after application.

**Learn private study state (0295):** `apps/api/src/db/migrations/0295_learn_private_study_state.sql` adds only learner-owned bookmarks and notes. Apply only with explicit production database approval. The study plan and guided review work without the migration; the API reports sync unavailable and refuses synced writes. No existing financial or course record is changed.

**Deep Learn fixed-term pass (0302):** `apps/api/src/db/migrations/0302_learn_deep_pass_receipts.sql` creates only the pass receipt table and indexes. Apply only with explicit production database approval. Renumbered from the unmerged 0296 candidate to preserve the school subscription migration already in main; no prior application or reapplication is intended. All paid controls and checkout readiness remain disabled until separately approved.

**Deep Learn Google Play receipt schema (0325):** `apps/api/src/db/migrations/0325_learn_play_deep_pass_receipts.sql` is additive and requires 0302. Confirm the number remains unique on main before merge. Christo authorized AI Learn migrations on 24 December 2026; apply this file only through the reviewed D1 workflow. The paid generation, Play purchase and native readiness switches remain separate and off; no purchase, refund, price or Play Console change is implied.

**Internal school academic statements (0332):** `apps/api/src/db/migrations/0332_school_academic_statements.sql` follows the Schools progression and guardian migrations (0326, 0324) and creates only sandbox immutable statement and audit tables. Keep the independent Admin switch off until approved synthetic testing; manual database application requires separate authorization. No accredited certificate, actual student record, tuition or media activation is implied.

**Institutional Sprouts learning (0333):** `apps/api/src/db/migrations/0333_sprouts_developmental_learning.sql` adds sandbox-only independently reviewed developmental age bands, immutable guided plans and private reviewed observations. Requires earlier Sprouts guardian, staff, room and admission migrations. Default-off Admin policy; no real child data, diagnosis, credential, media or operational activation. Apply manually only with separate database authorization.

**Campus programme and registrations (0334):** `apps/api/src/db/migrations/0334_school_campus_programmes.sql` adds fictional faculty/department/programme-specific immutable semester curriculum, current role-verified registration and credit policy guards. Manual additive after 0319/0320/0326, independent Admin switches default off. No actual accreditation, tuition, student data or live operation; only separately approved database application.

**VIP quote and chauffeur contracts (0361):** Apply `apps/api/src/db/migrations/0361_vip_booking_quotes.sql` through the reviewed D1 migration workflow after the PR reaches clean main. The additive tables hold reviewed quotes, fleet capabilities and blackouts, reservations, hire adjustments and replacement offers. New live VIP booking and adjustment switches remain off until signed-in operational acceptance and financial reconciliation are approved. Existing bookings continue through their legacy recovery path.
| `apps/api/src/db/migrations/0366_identity_platform_v2.sql` | Unified identity verification platform & biometric passkey wallet step-up: `identity_credentials` (encrypted vendor keys for Laboremus, Smile ID, Veriff, AWS, NITA-U UGHub, MTN/Airtel Direct), `identity_verifications`, `user_kyc_profiles` (KYC tiers 0–3), and `security_passkey_challenges`. Existing provider-identity and wallet security flows keep working without it until applied. |
| `apps/api/src/db/migrations/0367_care_family_accounts_v2.sql` | Joint Family Care Accounts: multi-contributor & multi-spender membership (`care_family_account_members`), manager-approved beneficiary leeway for Peebee wallet transfers or MTN MoMo / Airtel Money withdrawals (`care_family_account_leeway`), real-money funding records (`care_family_account_funding`), and financial-only movement audit trail (`care_family_account_movements`). Existing single-sponsor endpoints keep working until applied. |
| `apps/api/src/db/migrations/0368_care_practitioner_profession.sql` | Peebee Care Doctors & Nurses discovery: adds `care_practitioners.profession` (`doctor`, `nurse`, `midwife`, `clinical_officer`, `specialist`) and geo/profession indexes for proximity search and sort filters. Code guards with `hasColumn()` and falls back to `licensing_body` / qualifications until applied. |
| `apps/api/src/db/migrations/0369_care_family_account_requests.sql` | Family Care Accounts beneficiary withdrawal requests (`care_family_account_withdrawal_requests`): lets beneficiaries request fund withdrawals for manager approval, with payout destination (Peebee Wallet, MTN MoMo, or Airtel Money) always at the beneficiary's discretion. Guarded with `hasTable()`. |
| `apps/api/src/db/migrations/0370_purpose_accounts.sql` | System-wide Peebee Purpose Accounts (`purpose_accounts`, `purpose_account_members`, `purpose_account_transactions`, `purpose_account_receipt_items`) for category-locked or monitor-only Peebee spend with itemized non-medical receipts, plus `allow_purpose_account` on `care_family_account_leeway`. Guarded with `hasTable()`/`hasColumn()`. |
| `apps/api/src/db/migrations/0371_clearance_requests.sql` | Universal Send for Clearance / Sponsored Pay (`clearance_requests`) across Lists, Buy, Eat, Ride, Spaces, Learn, and Care (prescriptions, lab tests, appointments). Guarded with `hasTable()`. |
| `apps/api/src/db/migrations/0373_care_family_account_presets.sql` | Per-account preset operating modes on Family Care Accounts (`care_family_wallets.withdrawal_mode` & `direct_withdraw_limit_ugx`): `medical_only`, `approval_required`, `free_withdraw`, `purpose_account_only`. Guarded with `hasColumn()`. |
| `apps/api/src/db/migrations/0375_clarion_enterprise_group_workspace.sql` | Clarion Enterprise Group workspace: Circle environment sidecar (`clarion_circle_profiles`), Group enterprise metadata & readiness checklist (`clarion_group_enterprise_profiles`), opt-in privacy-safe demographic/household self-attestations (`clarion_group_member_inclusion_tags` — zero NINs/IDs), and dual-handshake environment-isolated Group–Circle links (`clarion_group_circle_links`). Guarded with `hasTable()`; Admin switches default OFF. |
| `apps/api/src/db/migrations/0376_clarion_external_loan_passbooks.sql` | Non-custodial External Loan Passbooks (`clarion_external_loan_passbooks`, append-only `clarion_external_loan_entries`, dual borrower/officer `clarion_external_loan_attestations`) supporting multi-year tenors, grace periods, pro-rated interest, and unplanned-deduction notes, plus optional Circle grace-period policy sidecar (`clarion_circle_cycle_grace_policy`). Guarded with `hasTable()`; Admin switches default OFF. |
| `apps/api/src/db/migrations/0377_clarion_enterprise_daily_cashbook.sql` | Append-only 3-button Daily Cashbook (`clarion_enterprise_cashbook_entries`) separating business spend, sales, and household draws, bridging cleanly into `clarion_project_asset_reports` without touching pooled wallet ledgers. Guarded with `hasTable()`; Admin switch default OFF. |
| `apps/api/src/db/migrations/0378_clarion_ussd_and_member_confirmations.sql` | Hardened PIN-protected USSD engine (`clarion_ussd_credentials`, `clarion_ussd_sessions`, immutable redacted `clarion_ussd_steps`) supporting both Africa's Talking (`CON`/`END`) and direct telco (`Freeflow: FC`/`FB`), plus member confirm/dispute records for officer-logged physical cash entries (`clarion_circle_cash_member_confirmations`). Guarded with `hasTable()`; Admin switches default OFF. |
| `apps/api/src/db/migrations/0379_clarion_sms_inbound_fallback.sql` | Two-way inbound SMS fallback audit/deduplication table (`clarion_sms_inbound_log`): append-only, PIN-redacted, unique `(provider, external_message_id)`. Supports configurable keyword commands (`BAL`, `SALE`, `SPEND`, `HOME`, `CONFIRM`, `DISPUTE`, `SAVE`, `REPAY`, `HELP`) and Admin-toggleable PIN requirements (`clarion_ussd_pin_required`, `clarion_sms_pin_required`). Guarded with `hasTable()`. |
| `apps/api/src/db/migrations/0380_clarion_groups_pro_and_owned_circles.sql` | Unified Groups vs Groups Pro tier sidecar (`clarion_group_tiers`), Group-owned Circles mapping (`clarion_group_owned_circles` — active Group members access the Circle directly without a second invite list), and one-tap Circle rule acceptances (`clarion_group_pro_rule_acceptances`). All payment switches default OFF (`clarion_groups_pro_payments_enabled = "0"`). Guarded with `tablesExist()`. |
| `apps/api/src/db/migrations/0381_clarion_group_topics.sql` | Telegram-style chat topics in Clarion Groups: `clarion_group_topics` (pinned General per group, leader-managed topics with posting everyone/leaders, closed, order), `clarion_group_topic_state` (per-member last read and mute, for unread counts) and `clarion_group_messages.topic_id`, backfilling every existing message into its group's General topic. Apply once (has an `ALTER TABLE ADD COLUMN`). Until applied, topic routes answer 503 `topics_unavailable` and the app keeps the single group chat. Guarded with `hasTable()`/`hasColumn()`. |
