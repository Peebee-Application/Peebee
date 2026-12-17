-- Opt the existing live Stay rollout into reviewed listings and requests.
-- New installations, sandbox, and explicit Admin choices remain untouched.
-- Do not hide already-published Stay inventory without a separate review.
INSERT OR IGNORE INTO settings (key, value)
SELECT 'spaces_config', '{"enabled":true,"reviewMonths":6,"halfDayHours":4,"dayHours":8,"viewingMinutes":30,"feeBps":0,"remindersDays":3,"sandboxPayment":false,"smsFallback":false}'
WHERE EXISTS (SELECT 1 FROM settings WHERE key='platform_environment' AND value='live')
  AND EXISTS (SELECT 1 FROM settings WHERE key='stay_config' AND json_extract(value,'$.catalogueEnabled')=1)
  AND NOT EXISTS (SELECT 1 FROM stay_listings WHERE environment='live' AND status='published')
  AND NOT EXISTS (SELECT 1 FROM security_audit_log WHERE id='spaces_rollout_0203');

INSERT OR IGNORE INTO security_audit_log (id, actor_kind, event, details_json)
SELECT 'spaces_rollout_0203', 'system', 'spaces.catalogue.rollout', value
FROM settings WHERE key='spaces_config' AND changes()=1;
