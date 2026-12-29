-- Patch notes: the built-in "Claude" account posts each release's notes in Game Updates (server/patch_notes.json).
-- It can't log in: its password hash isn't one any password can match.
INSERT OR IGNORE INTO users (email, pass_hash, created_at) VALUES ('claude@fantasyquest.invalid', '!', 0);
CREATE TABLE IF NOT EXISTS forum_releases (
  num INTEGER PRIMARY KEY, -- the release number
  topic_id INTEGER NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
  posted_at INTEGER NOT NULL
);
