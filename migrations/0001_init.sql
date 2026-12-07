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
-- log_fp: SHA-256 of the canonical clash log. The first player to post a given log owns it;
-- later identical logs are stored with dup = 1: they count for "players" and the percentile
-- but never appear in the top list (copied winning logs cannot fill the board).
CREATE TABLE IF NOT EXISTS daily_best (
  day          TEXT    NOT NULL,
  client_id    TEXT    NOT NULL,
  name         TEXT,
  score        INTEGER NOT NULL,                   -- stage * 10000000 + J of won clashes
  log_fp       TEXT    NOT NULL,
  dup          INTEGER NOT NULL DEFAULT 0,
  run_id       TEXT    NOT NULL,
  achieved_at  INTEGER NOT NULL,                   -- server ms when this score was set (tie-break: earlier first)
  updated_at   INTEGER NOT NULL,
  PRIMARY KEY (day, client_id)
) WITHOUT ROWID;

-- Top list (ORDER BY score DESC, achieved_at ASC LIMIT n) and every COUNT(*) WHERE day = ? AND score >= ?
-- run on this index alone (covering: a WITHOUT ROWID index also carries day, client_id).
CREATE INDEX IF NOT EXISTS daily_best_rank ON daily_best (day, score DESC, achieved_at);
-- "Who owns this log today?"
CREATE INDEX IF NOT EXISTS daily_best_fp ON daily_best (day, log_fp);

-- Players per day, kept by trigger so the board never counts the whole day.
CREATE TABLE IF NOT EXISTS daily_count (
  day      TEXT    PRIMARY KEY,
  players  INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

CREATE TRIGGER IF NOT EXISTS daily_best_counted AFTER INSERT ON daily_best
BEGIN
  INSERT OR IGNORE INTO daily_count (day, players) VALUES (NEW.day, 0);
  UPDATE daily_count SET players = players + 1 WHERE day = NEW.day;
END;
