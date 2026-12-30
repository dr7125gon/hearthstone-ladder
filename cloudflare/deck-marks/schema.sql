CREATE TABLE IF NOT EXISTS deck_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  season INTEGER NOT NULL,
  player TEXT NOT NULL,
  class TEXT NOT NULL,
  note TEXT NOT NULL,
  note_key TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('mark','revoke')),
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS deck_latest ON deck_events(season, player, class, note_key, id DESC);
CREATE INDEX IF NOT EXISTS deck_history ON deck_events(season, player, id DESC);
CREATE INDEX IF NOT EXISTS deck_rate ON deck_events(season, player, at);
