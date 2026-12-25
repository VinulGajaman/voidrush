-- One row for each player. A name is taken no matter how its letters are written.
CREATE TABLE IF NOT EXISTS players (
  id     INTEGER PRIMARY KEY,
  name   TEXT NOT NULL COLLATE NOCASE UNIQUE,
  code   TEXT NOT NULL,             -- a fingerprint of the player's code, never the code itself
  metres INTEGER NOT NULL DEFAULT 0,
  style  INTEGER NOT NULL DEFAULT 0,
  made   INTEGER NOT NULL,
  ran    INTEGER NOT NULL DEFAULT 0
);
-- The best first; who got there earlier stands above.
CREATE INDEX IF NOT EXISTS best ON players (metres DESC, ran);
-- How many names came from one place today, so that nobody takes them all.
CREATE TABLE IF NOT EXISTS gate (place TEXT NOT NULL, day INTEGER NOT NULL, names INTEGER NOT NULL, PRIMARY KEY (place, day));
CREATE TABLE IF NOT EXISTS secret (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL);
