-- Sandbox sales only. A catalog entry records explicit approval for a publication.
CREATE TABLE edu_offers (
 publication TEXT PRIMARY KEY, product TEXT UNIQUE, gross INTEGER NOT NULL CHECK(gross>0),
 educator TEXT NOT NULL
);
CREATE TABLE edu_intents (
 id TEXT PRIMARY KEY, buyer TEXT NOT NULL, course TEXT NOT NULL, publication TEXT NOT NULL,
 educator TEXT NOT NULL, channel TEXT NOT NULL CHECK(channel IN ('google_play','web_momo')),
 product TEXT, account TEXT NOT NULL, gross INTEGER NOT NULL CHECK(gross>0),
 share INTEGER NOT NULL CHECK(share BETWEEN 0 AND 100), payer TEXT,
 created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER edu_intent_fixed BEFORE UPDATE ON edu_intents BEGIN SELECT RAISE(ABORT,'immutable offer'); END;
CREATE TABLE edu_checks (
 id TEXT PRIMARY KEY REFERENCES edu_intents(id), buyer TEXT NOT NULL, course TEXT NOT NULL,
 channel TEXT NOT NULL, token TEXT UNIQUE, checked INTEGER NOT NULL DEFAULT 0,
 pending INTEGER NOT NULL DEFAULT 1, acknowledged INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX edu_pending ON edu_checks(buyer,course,channel) WHERE pending=1;
CREATE TABLE edu_receipts (
 id TEXT PRIMARY KEY REFERENCES edu_intents(id), proof TEXT UNIQUE NOT NULL,
 verified TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE edu_adjustments (
 id TEXT PRIMARY KEY REFERENCES edu_intents(id), reason TEXT NOT NULL,
 recorded TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE edu_statements (
 id TEXT PRIMARY KEY REFERENCES edu_receipts(id), reference TEXT UNIQUE NOT NULL,
 fee INTEGER NOT NULL CHECK(fee>=0), tax INTEGER NOT NULL CHECK(tax>=0),
 recorded TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE VIEW edu_verified AS SELECT i.*,r.verified FROM edu_intents i JOIN edu_receipts r USING(id)
 WHERE NOT EXISTS(SELECT 1 FROM edu_adjustments a WHERE a.id=i.id);
CREATE VIEW edu_sale_report AS
 SELECT i.id,i.educator,i.course,i.channel,i.gross,i.share,
 (i.gross*i.share)/100 AS earnings,s.fee,s.tax,
 i.gross-(i.gross*i.share)/100-s.fee-s.tax AS platform_net,
 CASE WHEN a.id IS NOT NULL THEN -(i.gross*i.share)/100 ELSE 0 END AS adjustment,
 CASE WHEN a.id IS NOT NULL THEN 'reversed' WHEN s.id IS NULL THEN 'held' ELSE 'reconciled' END AS state
 FROM edu_intents i JOIN edu_receipts r USING(id) LEFT JOIN edu_statements s USING(id) LEFT JOIN edu_adjustments a USING(id);

CREATE TABLE edu_void_cursor(id INTEGER PRIMARY KEY, page TEXT);
INSERT INTO edu_void_cursor(id) VALUES(1);
