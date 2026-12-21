-- Route Clarion reports into the staff review queue. Keep post reports separate.
CREATE TABLE IF NOT EXISTS cause_reports (
  id TEXT PRIMARY KEY,
  cause_id TEXT NOT NULL REFERENCES causes(id),
  reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_cause_reports_queue ON cause_reports (status, created_at DESC);

-- Recover previously accepted reports, without importing IP addresses or other
-- security log metadata. Ignore malformed entries or deleted fundraisers.
INSERT OR IGNORE INTO cause_reports (id, cause_id, reporter_id, reason, details, created_at)
SELECT 'legacy_' || a.id, c.id, u.id,
       substr(trim(json_extract(a.data, '$.reason')), 1, 80),
       substr(json_extract(a.data, '$.details'), 1, 500), a.created_at
FROM (
  SELECT id, user_id, created_at, CASE WHEN json_valid(details_json) THEN details_json ELSE '{}' END AS data
  FROM security_audit_log WHERE event = 'cause.report'
) AS a
JOIN causes AS c ON c.id = json_extract(a.data, '$.causeId')
LEFT JOIN users AS u ON u.id = a.user_id
WHERE json_type(a.data, '$.reason') = 'text' AND length(trim(json_extract(a.data, '$.reason'))) >= 2;
