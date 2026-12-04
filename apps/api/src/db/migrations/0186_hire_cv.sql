-- Migration 0186: Peebee Hire CV, roles and private verification documents.
--
-- Apply once, by hand, after review (Actions → "Apply reviewed database migration"). The CREATE and INSERT statements
-- are IF NOT EXISTS / OR IGNORE; the ALTER TABLE ... ADD COLUMN lines are not repeatable, so do not run it twice.
-- The code checks for these tables and columns and keeps its previous behaviour until this is applied.
--
-- 1. The Hire catalogue: 21 categories (thc_*) and their 172 roles (thr_*) in talent_categories via parent_id.
--    The older flat Jobs categories (tcat_*) stay as they are, so open jobs keep their category.
-- 2. A worker's CV: education, experience, portfolio (photos, videos, links, optional before/after pair), certificates.
-- 3. talent_documents: PRIVATE verification documents (LC1 letter, National ID, referee, proof of residence).
--    Only the worker and staff can read them. Customer endpoints never return them; customers only see "verified".
-- 4. talent_profiles: week and month rates (rate_period), a profile photo and cover, and the Super Admin override record.
-- 5. Hire worker approval stays with staff (auto-approval off), as Sharon approved.

-- 1. Catalogue ---------------------------------------------------------------
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_home-and-domestic', NULL, 'Home & domestic', 'both', 'house', 1000, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_childcare-and-elder-care', NULL, 'Childcare & elder care', 'both', 'baby', 1100, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_construction-and-site', NULL, 'Construction & site', 'both', 'hard-hat', 1200, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_building-trades', NULL, 'Building trades', 'both', 'hammer', 1300, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_driving-and-transport', NULL, 'Driving & transport', 'both', 'car-front', 1400, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_events-and-entertainment', NULL, 'Events & entertainment', 'both', 'party-popper', 1500, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_hospitality-and-catering', NULL, 'Hospitality & catering', 'both', 'chef-hat', 1600, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_education-and-tutoring', NULL, 'Education & tutoring', 'both', 'graduation-cap', 1700, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_tourism-and-travel', NULL, 'Tourism & travel', 'both', 'compass', 1800, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_farm-and-agriculture', NULL, 'Farm & agriculture', 'both', 'tractor', 1900, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_office-and-admin', NULL, 'Office & admin', 'both', 'briefcase', 2000, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_beauty-and-wellness', NULL, 'Beauty & wellness', 'both', 'scissors', 2100, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_tech-and-creative', NULL, 'Tech & creative', 'both', 'laptop', 2200, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_health-care', NULL, 'Health care', 'both', 'heart-pulse', 2300, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_shop-and-sales', NULL, 'Shop & sales', 'both', 'store', 2400, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_auto-and-mechanics', NULL, 'Auto & mechanics', 'both', 'wrench', 2500, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_security-and-protection', NULL, 'Security & protection', 'both', 'shield', 2600, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_cleaning-and-facilities', NULL, 'Cleaning & facilities', 'both', 'spray-can', 2700, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_tailoring-and-textiles', NULL, 'Tailoring & textiles', 'both', 'shirt', 2800, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_energy-water-and-utilities', NULL, 'Energy, water & utilities', 'both', 'zap', 2900, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thc_sports-and-fitness', NULL, 'Sports & fitness', 'both', 'dumbbell', 3000, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_home-and-domestic__housekeeper-maid', 'thc_home-and-domestic', 'Housekeeper / maid', 'both', NULL, 1001, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_home-and-domestic__home-cook', 'thc_home-and-domestic', 'Home cook', 'both', NULL, 1002, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_home-and-domestic__gardener-groundskeeper', 'thc_home-and-domestic', 'Gardener / groundskeeper', 'both', NULL, 1003, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_home-and-domestic__compound-and-yard-cleaner', 'thc_home-and-domestic', 'Compound and yard cleaner', 'both', NULL, 1004, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_home-and-domestic__laundry-and-ironing-dhobi', 'thc_home-and-domestic', 'Laundry and ironing (dhobi)', 'both', NULL, 1005, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_home-and-domestic__house-manager-steward', 'thc_home-and-domestic', 'House manager / steward', 'both', NULL, 1006, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_home-and-domestic__pet-sitter-dog-walker', 'thc_home-and-domestic', 'Pet sitter / dog walker', 'both', NULL, 1007, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_home-and-domestic__home-organiser', 'thc_home-and-domestic', 'Home organiser', 'both', NULL, 1008, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_childcare-and-elder-care__nanny-babysitter', 'thc_childcare-and-elder-care', 'Nanny / babysitter', 'both', NULL, 1101, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_childcare-and-elder-care__day-care-helper', 'thc_childcare-and-elder-care', 'Day-care helper', 'both', NULL, 1102, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_childcare-and-elder-care__newborn-maternity-aide', 'thc_childcare-and-elder-care', 'Newborn / maternity aide', 'both', NULL, 1103, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_childcare-and-elder-care__elderly-caretaker-companion', 'thc_childcare-and-elder-care', 'Elderly caretaker / companion', 'both', NULL, 1104, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_childcare-and-elder-care__special-needs-carer', 'thc_childcare-and-elder-care', 'Special-needs carer', 'both', NULL, 1105, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_childcare-and-elder-care__after-school-childminder', 'thc_childcare-and-elder-care', 'After-school childminder', 'both', NULL, 1106, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_construction-and-site__mason-bricklayer', 'thc_construction-and-site', 'Mason / bricklayer', 'both', NULL, 1201, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_construction-and-site__site-porter-labourer', 'thc_construction-and-site', 'Site porter / labourer', 'both', NULL, 1202, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_construction-and-site__concrete-worker-fundi-wa-simenti', 'thc_construction-and-site', 'Concrete worker (fundi wa simenti)', 'both', NULL, 1203, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_construction-and-site__steel-fixer', 'thc_construction-and-site', 'Steel fixer', 'both', NULL, 1204, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_construction-and-site__scaffolding-rigger', 'thc_construction-and-site', 'Scaffolding rigger', 'both', NULL, 1205, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_construction-and-site__site-foreman-supervisor', 'thc_construction-and-site', 'Site foreman / supervisor', 'both', NULL, 1206, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_construction-and-site__gypsum-ceiling-installer', 'thc_construction-and-site', 'Gypsum / ceiling installer', 'both', NULL, 1207, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_construction-and-site__fence-and-gate-installer', 'thc_construction-and-site', 'Fence and gate installer', 'both', NULL, 1208, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_construction-and-site__demolition-labourer', 'thc_construction-and-site', 'Demolition labourer', 'both', NULL, 1209, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_construction-and-site__landscaper-hardscape', 'thc_construction-and-site', 'Landscaper (hardscape)', 'both', NULL, 1210, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_building-trades__carpenter', 'thc_building-trades', 'Carpenter', 'both', NULL, 1301, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_building-trades__cabinet-maker-joiner', 'thc_building-trades', 'Cabinet maker / joiner', 'both', NULL, 1302, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_building-trades__painter', 'thc_building-trades', 'Painter', 'both', NULL, 1303, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_building-trades__tiler', 'thc_building-trades', 'Tiler', 'both', NULL, 1304, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_building-trades__plumber', 'thc_building-trades', 'Plumber', 'both', NULL, 1305, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_building-trades__electrician', 'thc_building-trades', 'Electrician', 'both', NULL, 1306, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_building-trades__welder', 'thc_building-trades', 'Welder', 'both', NULL, 1307, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_building-trades__roofer', 'thc_building-trades', 'Roofer', 'both', NULL, 1308, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_building-trades__plasterer-renderer', 'thc_building-trades', 'Plasterer / renderer', 'both', NULL, 1309, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_building-trades__glazier', 'thc_building-trades', 'Glazier', 'both', NULL, 1310, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_building-trades__stone-mason', 'thc_building-trades', 'Stone mason', 'both', NULL, 1311, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_building-trades__aluminium-window-fabricator', 'thc_building-trades', 'Aluminium / window fabricator', 'both', NULL, 1312, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_building-trades__sign-writer', 'thc_building-trades', 'Sign writer', 'both', NULL, 1313, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_driving-and-transport__personal-family-driver', 'thc_driving-and-transport', 'Personal / family driver', 'both', NULL, 1401, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_driving-and-transport__boda-rider', 'thc_driving-and-transport', 'Boda rider', 'both', NULL, 1402, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_driving-and-transport__special-hire-taxi-driver', 'thc_driving-and-transport', 'Special-hire / taxi driver', 'both', NULL, 1403, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_driving-and-transport__truck-lorry-driver', 'thc_driving-and-transport', 'Truck / lorry driver', 'both', NULL, 1404, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_driving-and-transport__trailer-long-haul-driver', 'thc_driving-and-transport', 'Trailer / long-haul driver', 'both', NULL, 1405, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_driving-and-transport__school-bus-or-staff-van-driver', 'thc_driving-and-transport', 'School-bus or staff-van driver', 'both', NULL, 1406, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_driving-and-transport__ambulance-driver', 'thc_driving-and-transport', 'Ambulance driver', 'both', NULL, 1407, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_driving-and-transport__movers-and-packers', 'thc_driving-and-transport', 'Movers and packers', 'both', NULL, 1408, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_driving-and-transport__delivery-rider', 'thc_driving-and-transport', 'Delivery rider', 'both', NULL, 1409, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_driving-and-transport__forklift-operator', 'thc_driving-and-transport', 'Forklift operator', 'both', NULL, 1410, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_driving-and-transport__boat-canoe-operator', 'thc_driving-and-transport', 'Boat / canoe operator', 'both', NULL, 1411, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_events-and-entertainment__usher', 'thc_events-and-entertainment', 'Usher', 'both', NULL, 1501, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_events-and-entertainment__mc-host', 'thc_events-and-entertainment', 'MC / host', 'both', NULL, 1502, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_events-and-entertainment__dj', 'thc_events-and-entertainment', 'DJ', 'both', NULL, 1503, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_events-and-entertainment__decorator-florist', 'thc_events-and-entertainment', 'Decorator / florist', 'both', NULL, 1504, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_events-and-entertainment__photographer', 'thc_events-and-entertainment', 'Photographer', 'both', NULL, 1505, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_events-and-entertainment__videographer', 'thc_events-and-entertainment', 'Videographer', 'both', NULL, 1506, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_events-and-entertainment__sound-pa-technician', 'thc_events-and-entertainment', 'Sound / PA technician', 'both', NULL, 1507, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_events-and-entertainment__lighting-technician', 'thc_events-and-entertainment', 'Lighting technician', 'both', NULL, 1508, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_events-and-entertainment__event-coordinator', 'thc_events-and-entertainment', 'Event coordinator', 'both', NULL, 1509, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_events-and-entertainment__tent-chairs-and-staging-crew', 'thc_events-and-entertainment', 'Tent, chairs and staging crew', 'both', NULL, 1510, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_events-and-entertainment__cultural-dancer-performer', 'thc_events-and-entertainment', 'Cultural dancer / performer', 'both', NULL, 1511, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_hospitality-and-catering__caterer', 'thc_hospitality-and-catering', 'Caterer', 'both', NULL, 1601, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_hospitality-and-catering__event-or-private-chef', 'thc_hospitality-and-catering', 'Event or private chef', 'both', NULL, 1602, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_hospitality-and-catering__waiter-waitress', 'thc_hospitality-and-catering', 'Waiter / waitress', 'both', NULL, 1603, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_hospitality-and-catering__bartender', 'thc_hospitality-and-catering', 'Bartender', 'both', NULL, 1604, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_hospitality-and-catering__baker', 'thc_hospitality-and-catering', 'Baker', 'both', NULL, 1605, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_hospitality-and-catering__butcher', 'thc_hospitality-and-catering', 'Butcher', 'both', NULL, 1606, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_hospitality-and-catering__kitchen-porter', 'thc_hospitality-and-catering', 'Kitchen porter', 'both', NULL, 1607, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_hospitality-and-catering__juice-or-street-food-helper', 'thc_hospitality-and-catering', 'Juice or street-food helper', 'both', NULL, 1608, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_education-and-tutoring__academic-tutor-primary-or-secondary', 'thc_education-and-tutoring', 'Academic tutor (primary or secondary)', 'both', NULL, 1701, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_education-and-tutoring__exam-coach-ple-uce-uace-uneb', 'thc_education-and-tutoring', 'Exam coach (PLE, UCE, UACE / UNEB)', 'both', NULL, 1702, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_education-and-tutoring__nursery-ecd-assistant', 'thc_education-and-tutoring', 'Nursery / ECD assistant', 'both', NULL, 1703, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_education-and-tutoring__music-teacher', 'thc_education-and-tutoring', 'Music teacher', 'both', NULL, 1704, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_education-and-tutoring__language-teacher-english-luganda-kiswahili-french', 'thc_education-and-tutoring', 'Language teacher (English, Luganda, Kiswahili, French)', 'both', NULL, 1705, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_education-and-tutoring__computer-ict-tutor', 'thc_education-and-tutoring', 'Computer / ICT tutor', 'both', NULL, 1706, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_education-and-tutoring__driving-instructor', 'thc_education-and-tutoring', 'Driving instructor', 'both', NULL, 1707, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_education-and-tutoring__school-sports-coach', 'thc_education-and-tutoring', 'School sports coach', 'both', NULL, 1708, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_education-and-tutoring__special-needs-support-teacher', 'thc_education-and-tutoring', 'Special-needs support teacher', 'both', NULL, 1709, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tourism-and-travel__tour-guide', 'thc_tourism-and-travel', 'Tour guide', 'both', NULL, 1801, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tourism-and-travel__safari-game-guide', 'thc_tourism-and-travel', 'Safari / game guide', 'both', NULL, 1802, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tourism-and-travel__interpreter-translator', 'thc_tourism-and-travel', 'Interpreter / translator', 'both', NULL, 1803, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tourism-and-travel__mountain-hiking-porter', 'thc_tourism-and-travel', 'Mountain / hiking porter', 'both', NULL, 1804, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tourism-and-travel__travel-fixer-coordinator', 'thc_tourism-and-travel', 'Travel fixer / coordinator', 'both', NULL, 1805, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tourism-and-travel__boat-safari-captain', 'thc_tourism-and-travel', 'Boat-safari captain', 'both', NULL, 1806, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tourism-and-travel__cultural-guide', 'thc_tourism-and-travel', 'Cultural guide', 'both', NULL, 1807, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_farm-and-agriculture__farm-hand-shamba-worker', 'thc_farm-and-agriculture', 'Farm hand / shamba worker', 'both', NULL, 1901, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_farm-and-agriculture__herder-herdsman', 'thc_farm-and-agriculture', 'Herder / herdsman', 'both', NULL, 1902, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_farm-and-agriculture__harvest-worker', 'thc_farm-and-agriculture', 'Harvest worker', 'both', NULL, 1903, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_farm-and-agriculture__tractor-operator', 'thc_farm-and-agriculture', 'Tractor operator', 'both', NULL, 1904, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_farm-and-agriculture__poultry-attendant', 'thc_farm-and-agriculture', 'Poultry attendant', 'both', NULL, 1905, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_farm-and-agriculture__dairy-worker', 'thc_farm-and-agriculture', 'Dairy worker', 'both', NULL, 1906, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_farm-and-agriculture__fish-farm-worker', 'thc_farm-and-agriculture', 'Fish-farm worker', 'both', NULL, 1907, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_farm-and-agriculture__beekeeper', 'thc_farm-and-agriculture', 'Beekeeper', 'both', NULL, 1908, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_farm-and-agriculture__irrigation-technician', 'thc_farm-and-agriculture', 'Irrigation technician', 'both', NULL, 1909, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_farm-and-agriculture__veterinary-assistant', 'thc_farm-and-agriculture', 'Veterinary assistant', 'both', NULL, 1910, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_farm-and-agriculture__coffee-tea-or-cocoa-picker', 'thc_farm-and-agriculture', 'Coffee, tea or cocoa picker', 'both', NULL, 1911, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_farm-and-agriculture__greenhouse-worker', 'thc_farm-and-agriculture', 'Greenhouse worker', 'both', NULL, 1912, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_office-and-admin__receptionist', 'thc_office-and-admin', 'Receptionist', 'both', NULL, 2001, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_office-and-admin__data-entry-clerk', 'thc_office-and-admin', 'Data-entry clerk', 'both', NULL, 2002, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_office-and-admin__accountant-bookkeeper', 'thc_office-and-admin', 'Accountant / bookkeeper', 'both', NULL, 2003, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_office-and-admin__secretary-typist', 'thc_office-and-admin', 'Secretary / typist', 'both', NULL, 2004, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_office-and-admin__office-messenger', 'thc_office-and-admin', 'Office messenger', 'both', NULL, 2005, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_office-and-admin__storekeeper-inventory-clerk', 'thc_office-and-admin', 'Storekeeper / inventory clerk', 'both', NULL, 2006, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_office-and-admin__personal-assistant', 'thc_office-and-admin', 'Personal assistant', 'both', NULL, 2007, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_office-and-admin__customer-service-agent', 'thc_office-and-admin', 'Customer-service agent', 'both', NULL, 2008, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_office-and-admin__accounts-cashier', 'thc_office-and-admin', 'Accounts cashier', 'both', NULL, 2009, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_office-and-admin__legal-clerk', 'thc_office-and-admin', 'Legal clerk', 'both', NULL, 2010, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_beauty-and-wellness__hairdresser-salonist', 'thc_beauty-and-wellness', 'Hairdresser / salonist', 'both', NULL, 2101, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_beauty-and-wellness__barber', 'thc_beauty-and-wellness', 'Barber', 'both', NULL, 2102, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_beauty-and-wellness__makeup-artist', 'thc_beauty-and-wellness', 'Makeup artist', 'both', NULL, 2103, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_beauty-and-wellness__nail-technician', 'thc_beauty-and-wellness', 'Nail technician', 'both', NULL, 2104, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_beauty-and-wellness__massage-therapist', 'thc_beauty-and-wellness', 'Massage therapist', 'both', NULL, 2105, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_beauty-and-wellness__spa-attendant', 'thc_beauty-and-wellness', 'Spa attendant', 'both', NULL, 2106, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_beauty-and-wellness__bridal-stylist', 'thc_beauty-and-wellness', 'Bridal stylist', 'both', NULL, 2107, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tech-and-creative__phone-and-computer-repair-technician', 'thc_tech-and-creative', 'Phone and computer repair technician', 'both', NULL, 2201, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tech-and-creative__graphic-designer', 'thc_tech-and-creative', 'Graphic designer', 'both', NULL, 2202, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tech-and-creative__web-or-app-developer-contract', 'thc_tech-and-creative', 'Web or app developer (contract)', 'both', NULL, 2203, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tech-and-creative__video-editor', 'thc_tech-and-creative', 'Video editor', 'both', NULL, 2204, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tech-and-creative__social-media-manager', 'thc_tech-and-creative', 'Social-media manager', 'both', NULL, 2205, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tech-and-creative__studio-photographer', 'thc_tech-and-creative', 'Studio photographer', 'both', NULL, 2206, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tech-and-creative__printer-signage-maker', 'thc_tech-and-creative', 'Printer / signage maker', 'both', NULL, 2207, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tech-and-creative__cad-draughtsman', 'thc_tech-and-creative', 'CAD draughtsman', 'both', NULL, 2208, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tech-and-creative__network-cctv-technician', 'thc_tech-and-creative', 'Network / CCTV technician', 'both', NULL, 2209, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_health-care__private-home-nurse', 'thc_health-care', 'Private / home nurse', 'both', NULL, 2301, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_health-care__nursing-aide', 'thc_health-care', 'Nursing aide', 'both', NULL, 2302, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_health-care__midwife', 'thc_health-care', 'Midwife', 'both', NULL, 2303, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_health-care__physiotherapist', 'thc_health-care', 'Physiotherapist', 'both', NULL, 2304, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_health-care__community-health-worker', 'thc_health-care', 'Community health worker', 'both', NULL, 2305, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_health-care__pharmacy-assistant', 'thc_health-care', 'Pharmacy assistant', 'both', NULL, 2306, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_health-care__first-aider', 'thc_health-care', 'First aider', 'both', NULL, 2307, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_health-care__nutritionist', 'thc_health-care', 'Nutritionist', 'both', NULL, 2308, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_shop-and-sales__shop-attendant', 'thc_shop-and-sales', 'Shop attendant', 'both', NULL, 2401, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_shop-and-sales__salesperson', 'thc_shop-and-sales', 'Salesperson', 'both', NULL, 2402, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_shop-and-sales__merchandiser', 'thc_shop-and-sales', 'Merchandiser', 'both', NULL, 2403, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_shop-and-sales__market-stall-assistant', 'thc_shop-and-sales', 'Market stall assistant', 'both', NULL, 2404, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_shop-and-sales__cashier-till-operator', 'thc_shop-and-sales', 'Cashier / till operator', 'both', NULL, 2405, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_shop-and-sales__stock-taker', 'thc_shop-and-sales', 'Stock taker', 'both', NULL, 2406, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_shop-and-sales__brand-promoter', 'thc_shop-and-sales', 'Brand promoter', 'both', NULL, 2407, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_auto-and-mechanics__motor-mechanic', 'thc_auto-and-mechanics', 'Motor mechanic', 'both', NULL, 2501, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_auto-and-mechanics__panel-beater', 'thc_auto-and-mechanics', 'Panel beater', 'both', NULL, 2502, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_auto-and-mechanics__auto-electrician', 'thc_auto-and-mechanics', 'Auto electrician', 'both', NULL, 2503, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_auto-and-mechanics__tyre-fitter', 'thc_auto-and-mechanics', 'Tyre fitter', 'both', NULL, 2504, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_auto-and-mechanics__boda-mechanic', 'thc_auto-and-mechanics', 'Boda mechanic', 'both', NULL, 2505, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_auto-and-mechanics__generator-mechanic', 'thc_auto-and-mechanics', 'Generator mechanic', 'both', NULL, 2506, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_auto-and-mechanics__fleet-or-contract-car-washer', 'thc_auto-and-mechanics', 'Fleet or contract car washer', 'both', NULL, 2507, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_security-and-protection__home-askari-watchman', 'thc_security-and-protection', 'Home askari / watchman', 'both', NULL, 2601, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_security-and-protection__commercial-security-guard', 'thc_security-and-protection', 'Commercial security guard', 'both', NULL, 2602, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_security-and-protection__event-security-bouncer', 'thc_security-and-protection', 'Event security / bouncer', 'both', NULL, 2603, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_security-and-protection__cctv-operator', 'thc_security-and-protection', 'CCTV operator', 'both', NULL, 2604, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_security-and-protection__cash-in-transit-guard', 'thc_security-and-protection', 'Cash-in-transit guard', 'both', NULL, 2605, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_security-and-protection__dog-handler', 'thc_security-and-protection', 'Dog handler', 'both', NULL, 2606, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_cleaning-and-facilities__office-cleaner', 'thc_cleaning-and-facilities', 'Office cleaner', 'both', NULL, 2701, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_cleaning-and-facilities__janitor', 'thc_cleaning-and-facilities', 'Janitor', 'both', NULL, 2702, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_cleaning-and-facilities__fumigator-pest-control', 'thc_cleaning-and-facilities', 'Fumigator / pest control', 'both', NULL, 2703, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_cleaning-and-facilities__waste-collector', 'thc_cleaning-and-facilities', 'Waste collector', 'both', NULL, 2704, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_cleaning-and-facilities__window-cleaner', 'thc_cleaning-and-facilities', 'Window cleaner', 'both', NULL, 2705, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_cleaning-and-facilities__commercial-laundry-worker', 'thc_cleaning-and-facilities', 'Commercial laundry worker', 'both', NULL, 2706, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_cleaning-and-facilities__car-park-or-compound-attendant', 'thc_cleaning-and-facilities', 'Car-park or compound attendant', 'both', NULL, 2707, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tailoring-and-textiles__tailor-dressmaker', 'thc_tailoring-and-textiles', 'Tailor / dressmaker', 'both', NULL, 2801, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tailoring-and-textiles__fashion-designer-contract', 'thc_tailoring-and-textiles', 'Fashion designer (contract)', 'both', NULL, 2802, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tailoring-and-textiles__shoe-repair-cobbler', 'thc_tailoring-and-textiles', 'Shoe repair / cobbler', 'both', NULL, 2803, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tailoring-and-textiles__upholsterer', 'thc_tailoring-and-textiles', 'Upholsterer', 'both', NULL, 2804, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tailoring-and-textiles__knitter-weaver', 'thc_tailoring-and-textiles', 'Knitter / weaver', 'both', NULL, 2805, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_tailoring-and-textiles__embroidery-kitenge-artist', 'thc_tailoring-and-textiles', 'Embroidery / kitenge artist', 'both', NULL, 2806, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_energy-water-and-utilities__solar-installer', 'thc_energy-water-and-utilities', 'Solar installer', 'both', NULL, 2901, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_energy-water-and-utilities__generator-operator', 'thc_energy-water-and-utilities', 'Generator operator', 'both', NULL, 2902, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_energy-water-and-utilities__water-pump-technician', 'thc_energy-water-and-utilities', 'Water-pump technician', 'both', NULL, 2903, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_energy-water-and-utilities__gas-installer', 'thc_energy-water-and-utilities', 'Gas installer', 'both', NULL, 2904, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_energy-water-and-utilities__electric-fence-technician', 'thc_energy-water-and-utilities', 'Electric-fence technician', 'both', NULL, 2905, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_sports-and-fitness__personal-trainer', 'thc_sports-and-fitness', 'Personal trainer', 'both', NULL, 3001, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_sports-and-fitness__football-or-netball-coach', 'thc_sports-and-fitness', 'Football or netball coach', 'both', NULL, 3002, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_sports-and-fitness__gym-instructor', 'thc_sports-and-fitness', 'Gym instructor', 'both', NULL, 3003, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_sports-and-fitness__swimming-coach', 'thc_sports-and-fitness', 'Swimming coach', 'both', NULL, 3004, 1);
INSERT OR IGNORE INTO talent_categories (id, parent_id, name, segment, icon, sort_order, active) VALUES ('thr_sports-and-fitness__match-official-referee-event', 'thc_sports-and-fitness', 'Match official / referee (event)', 'both', NULL, 3005, 1);

-- 2. CV ----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS talent_education (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  school TEXT NOT NULL,
  qualification TEXT NOT NULL DEFAULT '',
  field TEXT NOT NULL DEFAULT '',
  start_year INTEGER,
  end_year INTEGER,
  ongoing INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_talent_education_user ON talent_education(user_id, sort_order);

CREATE TABLE IF NOT EXISTS talent_experience (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  organization TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  start_date TEXT,
  end_date TEXT,
  current INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_talent_experience_user ON talent_experience(user_id, sort_order);

-- Public showcase media. Files live under the public talent-media/ prefix; a before/after pair keeps the
-- "before" photo in before_key and the "after" in media_key.
CREATE TABLE IF NOT EXISTS talent_portfolio (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('photo', 'video', 'link')),
  media_key TEXT,
  poster_key TEXT,
  before_key TEXT,
  url TEXT,
  title TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  duration_seconds INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_talent_portfolio_user ON talent_portfolio(user_id, sort_order);

CREATE TABLE IF NOT EXISTS talent_certifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  issuer TEXT NOT NULL DEFAULT '',
  year INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_talent_certifications_user ON talent_certifications(user_id, sort_order);

-- 3. Private verification documents -----------------------------------------
-- One row per worker and kind. Files are under the private talent-docs/ prefix, which no public route serves.
CREATE TABLE IF NOT EXISTS talent_documents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('lc1_letter', 'national_id', 'referee', 'residence')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  residence_type TEXT CHECK (residence_type IS NULL OR residence_type IN ('utility_bill', 'rental', 'host_letter')),
  file_key TEXT,
  back_key TEXT,
  nin TEXT,
  referee_name TEXT,
  referee_phone TEXT,
  referee_relationship TEXT,
  -- Date printed on a bill or rent receipt; must be within the last 3 months.
  issued_on TEXT,
  -- Where a reused file came from (rider, selfdrive, car_partner), for staff.
  reused_from TEXT,
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  reject_reason TEXT,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_talent_documents_user_kind ON talent_documents(user_id, kind);
CREATE INDEX IF NOT EXISTS idx_talent_documents_status ON talent_documents(status, submitted_at);

-- 4. Profile columns --------------------------------------------------------
-- rate_type keeps its old CHECK (rebuilding the live table is not worth it); rate_period holds the exact period,
-- including week and month, and wins when set.
ALTER TABLE talent_profiles ADD COLUMN rate_period TEXT CHECK (rate_period IS NULL OR rate_period IN ('hour', 'day', 'week', 'month', 'job', 'negotiable'));
ALTER TABLE talent_profiles ADD COLUMN photo_key TEXT;
ALTER TABLE talent_profiles ADD COLUMN cover_key TEXT;
ALTER TABLE talent_profiles ADD COLUMN submitted_at TEXT;
ALTER TABLE talent_profiles ADD COLUMN approved_override INTEGER NOT NULL DEFAULT 0;
ALTER TABLE talent_profiles ADD COLUMN override_by TEXT;
ALTER TABLE talent_profiles ADD COLUMN override_reason TEXT;
ALTER TABLE talent_profiles ADD COLUMN override_at TEXT;

-- 5. Staff approve every Hire worker -----------------------------------------
INSERT INTO settings (key, value, updated_at) VALUES ('talent_worker_approval', 'review', datetime('now'))
  ON CONFLICT(key) DO UPDATE SET value = 'review', updated_at = datetime('now');
