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
  total_j     INTEGER NOT NULL DEFAULT 0,
  max_hit_j   INTEGER NOT NULL DEFAULT 0,
  clashes     INTEGER NOT NULL DEFAULT 0,
  losses      INTEGER NOT NULL DEFAULT 0,
  mismatches  INTEGER NOT NULL DEFAULT 0,          -- replay disagreed with the shown winner; 99 = log unverifiable
  rounds      TEXT    NOT NULL DEFAULT '',         -- e.g. 1W2L2W3W
  shared      INTEGER NOT NULL DEFAULT 0,
  started_at  INTEGER NOT NULL,                    -- server ms
  updated_at  INTEGER NOT NULL
);

-- Daily board: best score per client for one day.
CREATE INDEX IF NOT EXISTS runs_board ON runs (day, mode, client_id, score);
