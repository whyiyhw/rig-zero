-- rig-zero-stats (D1, binding DB): one row per run, written by POST /api/runs.
-- Nothing personal: client_id is a random UUID kept in the player's localStorage;
-- no IP, user agent or account is stored.

CREATE TABLE IF NOT EXISTS runs (
  id          TEXT    PRIMARY KEY,                 -- client-made run UUID
  client_id   TEXT    NOT NULL,                    -- random per-browser UUID
  day         TEXT    NOT NULL,                    -- YYYY-MM-DD in UTC+8
  mode        TEXT    NOT NULL CHECK (mode IN ('daily', 'free')),
  run_index   INTEGER NOT NULL DEFAULT 1,          -- nth run started in this browser (second-run rate)
  status      TEXT    NOT NULL CHECK (status IN ('start', 'leave', 'end')),
  name        TEXT,                                -- sanitized nickname or UNIT_nnnn
  reached     INTEGER NOT NULL DEFAULT 1,          -- highest round entered (1..6)
  stage       INTEGER NOT NULL DEFAULT 0,          -- 1..6 reached, 7 = cleared; 0 = not verified
  score       INTEGER NOT NULL DEFAULT 0,          -- stage * 10000000 + total_j (server replay)
  total_j     INTEGER NOT NULL DEFAULT 0,          -- J of the won clashes (replay)
  max_hit_j   INTEGER NOT NULL DEFAULT 0,
  clashes     INTEGER NOT NULL DEFAULT 0,
  losses      INTEGER NOT NULL DEFAULT 0,
  mismatches  INTEGER NOT NULL DEFAULT 0,          -- replay disagreed with the shown verdict; 99 = log rejected
  rounds      TEXT    NOT NULL DEFAULT '',         -- e.g. 1W2L2W3W
  shared      INTEGER NOT NULL DEFAULT 0,
  started_at  INTEGER NOT NULL,                    -- server ms
  updated_at  INTEGER NOT NULL
);

-- Daily board read model: one row per player per day, their best ranked daily run.
-- Written by POST /api/runs (status end, replay-verified); the board reads only this table.
-- log_fp: SHA-256 of the clash log with only its encoding unified (slots and knob kept, so
-- equal fingerprints always mean equal scores). The first player to post a given log owns it.
-- dup = 1: a later copy of someone's log, or a new identity past its network's daily cap
-- (functions/api/runs.ts). Such rows count for "players" and the percentile but never appear
-- in the top list.
CREATE TABLE IF NOT EXISTS daily_best (
  day          TEXT    NOT NULL,
  client_id    TEXT    NOT NULL,
  name         TEXT,
  score        INTEGER NOT NULL,                   -- stage * 10000000 + J of won clashes
  log_fp       TEXT    NOT NULL,
  dup          INTEGER NOT NULL DEFAULT 0 CHECK (dup IN (0, 1)),
  run_id       TEXT    NOT NULL,
  achieved_at  INTEGER NOT NULL,                   -- server ms when this score was set (tie-break: earlier first)
  updated_at   INTEGER NOT NULL,
  PRIMARY KEY (day, client_id)
) WITHOUT ROWID;

-- dup is the second column of both indexes, so every board query reaches dup = 0 rows by an
-- equality seek: piling up dup rows (cheap: re-post someone's log) never lengthens a scan.
-- Top list: WHERE day = ? AND dup = 0 ORDER BY score DESC, achieved_at LIMIT n, straight off
-- the index. Small-day standings use dup IN (0, 1) to keep the score range on the index.
CREATE INDEX IF NOT EXISTS daily_best_rank ON daily_best (day, dup, score DESC, achieved_at);
-- "Who owns this log today?": day = ? AND log_fp = ? AND dup = 0, one entry. The planner,
-- without ANALYZE statistics, prefers the primary key prefix (day) over this index and would
-- read the whole day; FP_OWNER_SQL (functions/api/runs.ts) and TOP_SQL (functions/lib/board.ts)
-- therefore name their index with INDEXED BY. Renaming or dropping an index makes those
-- queries fail loudly instead of silently scanning.
CREATE INDEX IF NOT EXISTS daily_best_fp ON daily_best (day, log_fp, dup);

-- Players per day.
CREATE TABLE IF NOT EXISTS daily_count (
  day      TEXT    PRIMARY KEY,
  players  INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

-- Score histogram per day for "you beat X%": bucket = stage * 64 + min(63, J / 1000)
-- (64 buckets of 1000 J per stage, the last one open-ended; at most 7 * 64 = 448 rows a day).
-- Must match histBucket() in functions/lib/board.ts. Empty buckets are deleted.
CREATE TABLE IF NOT EXISTS daily_hist (
  day     TEXT    NOT NULL,
  bucket  INTEGER NOT NULL,
  n       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, bucket)
) WITHOUT ROWID;

-- daily_count and daily_hist follow every insert, update and delete of daily_best.
-- No INSERT OR IGNORE in trigger bodies: when the outer statement is an UPSERT, SQLite applies
-- the outer conflict handling to them and the trigger aborts. INSERT ... WHERE NOT EXISTS instead.
CREATE TRIGGER IF NOT EXISTS daily_best_ins AFTER INSERT ON daily_best
BEGIN
  INSERT INTO daily_count (day, players) SELECT NEW.day, 0 WHERE NOT EXISTS (SELECT 1 FROM daily_count WHERE day = NEW.day);
  UPDATE daily_count SET players = players + 1 WHERE day = NEW.day;
  INSERT INTO daily_hist (day, bucket, n) SELECT NEW.day, NEW.score / 10000000 * 64 + MIN(63, (NEW.score % 10000000) / 1000), 0
    WHERE NOT EXISTS (SELECT 1 FROM daily_hist WHERE day = NEW.day AND bucket = NEW.score / 10000000 * 64 + MIN(63, (NEW.score % 10000000) / 1000));
  UPDATE daily_hist SET n = n + 1 WHERE day = NEW.day AND bucket = NEW.score / 10000000 * 64 + MIN(63, (NEW.score % 10000000) / 1000);
END;

CREATE TRIGGER IF NOT EXISTS daily_best_upd AFTER UPDATE OF day, score ON daily_best
BEGIN
  UPDATE daily_hist SET n = n - 1 WHERE day = OLD.day AND bucket = OLD.score / 10000000 * 64 + MIN(63, (OLD.score % 10000000) / 1000);
  DELETE FROM daily_hist WHERE day = OLD.day AND bucket = OLD.score / 10000000 * 64 + MIN(63, (OLD.score % 10000000) / 1000) AND n <= 0;
  INSERT INTO daily_hist (day, bucket, n) SELECT NEW.day, NEW.score / 10000000 * 64 + MIN(63, (NEW.score % 10000000) / 1000), 0
    WHERE NOT EXISTS (SELECT 1 FROM daily_hist WHERE day = NEW.day AND bucket = NEW.score / 10000000 * 64 + MIN(63, (NEW.score % 10000000) / 1000));
  UPDATE daily_hist SET n = n + 1 WHERE day = NEW.day AND bucket = NEW.score / 10000000 * 64 + MIN(63, (NEW.score % 10000000) / 1000);
  UPDATE daily_count SET players = players - 1 WHERE day = OLD.day AND OLD.day != NEW.day;
  INSERT INTO daily_count (day, players) SELECT NEW.day, 0 WHERE NOT EXISTS (SELECT 1 FROM daily_count WHERE day = NEW.day);
  UPDATE daily_count SET players = players + 1 WHERE day = NEW.day AND OLD.day != NEW.day;
END;

CREATE TRIGGER IF NOT EXISTS daily_best_del AFTER DELETE ON daily_best
BEGIN
  UPDATE daily_count SET players = players - 1 WHERE day = OLD.day;
  UPDATE daily_hist SET n = n - 1 WHERE day = OLD.day AND bucket = OLD.score / 10000000 * 64 + MIN(63, (OLD.score % 10000000) / 1000);
  DELETE FROM daily_hist WHERE day = OLD.day AND bucket = OLD.score / 10000000 * 64 + MIN(63, (OLD.score % 10000000) / 1000) AND n <= 0;
END;
