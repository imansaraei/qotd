CREATE TABLE questions (
  id          INTEGER PRIMARY KEY,
  text        TEXT NOT NULL,
  answer_type TEXT NOT NULL DEFAULT 'text' CHECK (answer_type IN ('text', 'scale')),
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL
);

CREATE TABLE follow_ups (
  -- AUTOINCREMENT: ids are never reused, so a client holding ids from before an admin edit is detected as stale.
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  text        TEXT NOT NULL,
  position    INTEGER NOT NULL,
  -- NULL: always asked. Otherwise asked only when the main (scale) answer <= max_score.
  max_score   INTEGER
);

CREATE INDEX follow_ups_question ON follow_ups(question_id, position);

CREATE TABLE answers (
  id            INTEGER PRIMARY KEY,
  device_id     TEXT NOT NULL,
  user_name     TEXT NOT NULL,
  partner_name  TEXT NOT NULL,
  question_id   INTEGER REFERENCES questions(id) ON DELETE SET NULL,
  -- Snapshot of the question as shown, placeholders already filled.
  question_text TEXT NOT NULL,
  answer        TEXT NOT NULL,
  -- JSON array of {question, answer} in the order they were asked.
  follow_ups    TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE INDEX answers_device ON answers(device_id, created_at);
CREATE INDEX answers_created ON answers(created_at);
