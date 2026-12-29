-- The forum (Menu → 💬 Forum): categories (made by admins), topics and replies (by players).
-- Each post keeps the author's name, level and title as they were when it was posted (their highest-level PC and the
-- title that party wears), so the server never shows an account's email.
CREATE TABLE IF NOT EXISTS forum_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  admin_topics INTEGER NOT NULL DEFAULT 0, -- 1: only admins start topics here (everyone can reply)
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS forum_topics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES forum_categories(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_post_at INTEGER NOT NULL,
  replies INTEGER NOT NULL DEFAULT 0,
  closed INTEGER NOT NULL DEFAULT 0,  -- no more replies
  removed INTEGER NOT NULL DEFAULT 0  -- hidden from everyone but admins
);
CREATE INDEX IF NOT EXISTS forum_topics_cat ON forum_topics (category_id, removed, last_post_at);
CREATE TABLE IF NOT EXISTS forum_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id INTEGER NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  author_name TEXT,
  author_level INTEGER,
  author_title TEXT,
  author_admin INTEGER NOT NULL DEFAULT 0,
  removed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS forum_posts_topic ON forum_posts (topic_id, id);
CREATE INDEX IF NOT EXISTS forum_posts_user ON forum_posts (user_id, created_at);

INSERT INTO forum_categories (name, description, sort, admin_topics, created_at) VALUES
  ('Game Updates', 'News from the developers: what changed, what''s coming.', 1, 1, 0),
  ('Bug Reports', 'Something broken? Say what happened, where, and what you expected.', 2, 0, 0),
  ('Feedback', 'Ideas, wishes and what you think of the game.', 3, 0, 0),
  ('Gameplay Tips & Questions', 'Ask how things work, and share what you''ve learned.', 4, 0, 0),
  ('Off Topic', 'Anything else.', 5, 0, 0);
