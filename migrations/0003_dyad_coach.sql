CREATE TABLE people (
  person_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  display_name TEXT NOT NULL,
  invite_code  TEXT NOT NULL UNIQUE,
  email        TEXT,
  created_at   TEXT NOT NULL
);

CREATE TABLE dyads (
  dyad_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  dyad_type    TEXT NOT NULL CHECK (dyad_type IN ('couple', 'manager_employee', 'colleagues', 'friends')),
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
  created_at   TEXT NOT NULL
);

CREATE TABLE dyad_members (
  dyad_id      INTEGER NOT NULL REFERENCES dyads(dyad_id) ON DELETE CASCADE,
  person_id    INTEGER NOT NULL REFERENCES people(person_id) ON DELETE CASCADE,
  role         TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'partner')),
  joined_at    TEXT NOT NULL,
  PRIMARY KEY (dyad_id, person_id)
);
CREATE INDEX dyad_members_person ON dyad_members(person_id);

CREATE TABLE consents (
  consent_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id       INTEGER NOT NULL REFERENCES people(person_id) ON DELETE CASCADE,
  consent_version TEXT NOT NULL,
  research_access INTEGER NOT NULL CHECK (research_access IN (0, 1)),
  agreed_at       TEXT NOT NULL
);
CREATE INDEX consents_person ON consents(person_id, agreed_at);

CREATE TABLE daily_questions (
  question_id INTEGER PRIMARY KEY AUTOINCREMENT,
  text        TEXT NOT NULL,
  category    TEXT NOT NULL DEFAULT 'general',
  dyad_type   TEXT NOT NULL DEFAULT 'all' CHECK (dyad_type IN ('all', 'couple', 'manager_employee', 'colleagues', 'friends')),
  answer_type TEXT NOT NULL DEFAULT 'text' CHECK (answer_type IN ('text', 'scale')),
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL
);

CREATE TABLE question_follow_ups (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES daily_questions(question_id) ON DELETE CASCADE,
  text        TEXT NOT NULL,
  position    INTEGER NOT NULL,
  max_score   INTEGER
);
CREATE INDEX question_follow_ups_question ON question_follow_ups(question_id, position);

CREATE TABLE chat_sessions (
  session_id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id  INTEGER NOT NULL REFERENCES people(person_id) ON DELETE CASCADE,
  dyad_id    INTEGER NOT NULL REFERENCES dyads(dyad_id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  ended_at   TEXT
);
CREATE INDEX chat_sessions_person_dyad ON chat_sessions(person_id, dyad_id, started_at);

CREATE TABLE vault_entries (
  entry_id          INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id         INTEGER NOT NULL REFERENCES people(person_id) ON DELETE CASCADE,
  dyad_id           INTEGER NOT NULL REFERENCES dyads(dyad_id) ON DELETE CASCADE,
  source            TEXT NOT NULL CHECK (source IN ('daily_answer', 'chat')),
  question_id       INTEGER REFERENCES daily_questions(question_id) ON DELETE SET NULL,
  session_id        INTEGER REFERENCES chat_sessions(session_id) ON DELETE SET NULL,
  content           TEXT NOT NULL,
  sensitivity_label TEXT NOT NULL DEFAULT 'normal' CHECK (sensitivity_label IN ('normal', 'sensitive', 'high')),
  created_at        TEXT NOT NULL
);
CREATE INDEX vault_entries_person_dyad ON vault_entries(person_id, dyad_id, created_at);
CREATE INDEX vault_entries_dyad_created ON vault_entries(dyad_id, created_at);

CREATE TABLE coach_messages (
  message_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  INTEGER NOT NULL REFERENCES chat_sessions(session_id) ON DELETE CASCADE,
  content     TEXT NOT NULL,
  gate_status TEXT NOT NULL CHECK (gate_status IN ('passed', 'rewritten', 'blocked')),
  created_at  TEXT NOT NULL
);
CREATE INDEX coach_messages_session ON coach_messages(session_id, created_at);

CREATE TABLE relationship_models (
  model_id           INTEGER PRIMARY KEY AUTOINCREMENT,
  dyad_id            INTEGER NOT NULL REFERENCES dyads(dyad_id) ON DELETE CASCADE,
  version            INTEGER NOT NULL,
  content            TEXT NOT NULL, -- JSON: { summary, health_status, dynamics, patterns, tensions, goals, emergent_tags }
  last_entry_seen_at TEXT,
  created_at         TEXT NOT NULL,
  UNIQUE (dyad_id, version)
);
CREATE INDEX relationship_models_dyad ON relationship_models(dyad_id, version DESC);

CREATE TABLE briefs (
  brief_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  dyad_id     INTEGER NOT NULL REFERENCES dyads(dyad_id) ON DELETE CASCADE,
  person_id   INTEGER NOT NULL REFERENCES people(person_id) ON DELETE CASCADE,
  model_id    INTEGER NOT NULL REFERENCES relationship_models(model_id) ON DELETE CASCADE,
  content     TEXT NOT NULL, -- JSON: { status_note, focus_areas: [], suggested_actions: [], tone_guidance }
  gate_status TEXT NOT NULL CHECK (gate_status IN ('passed', 'rewritten', 'blocked')),
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL
);
CREATE INDEX briefs_person_dyad_active ON briefs(person_id, dyad_id, active, created_at DESC);

CREATE TABLE shared_views (
  view_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  dyad_id      INTEGER NOT NULL REFERENCES dyads(dyad_id) ON DELETE CASCADE,
  model_id     INTEGER NOT NULL REFERENCES relationship_models(model_id) ON DELETE CASCADE,
  period_start TEXT NOT NULL,
  period_end   TEXT NOT NULL,
  content      TEXT NOT NULL, -- JSON: { pulse_summary, broad_trends: [], shared_goals: [], joint_suggestions: [] }
  gate_status  TEXT NOT NULL DEFAULT 'passed' CHECK (gate_status IN ('passed', 'rewritten', 'blocked')),
  created_at   TEXT NOT NULL
);
CREATE INDEX shared_views_dyad ON shared_views(dyad_id, created_at DESC);

CREATE TABLE gate_logs (
  gate_log_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type     TEXT NOT NULL CHECK (target_type IN ('brief', 'shared_view', 'coach_message')),
  target_id       INTEGER NOT NULL,
  decision        TEXT NOT NULL CHECK (decision IN ('passed', 'rewritten', 'blocked')),
  reason          TEXT NOT NULL,
  leak_risk_score INTEGER NOT NULL, -- 0 to 100
  created_at      TEXT NOT NULL
);
CREATE INDEX gate_logs_target ON gate_logs(target_type, target_id);

-- Research team audit & annotations (Section 4 & 5 of MVP Data Design)
CREATE TABLE research_annotations (
  annotation_id INTEGER PRIMARY KEY AUTOINCREMENT,
  dyad_id       INTEGER NOT NULL REFERENCES dyads(dyad_id) ON DELETE CASCADE,
  entry_id      INTEGER REFERENCES vault_entries(entry_id) ON DELETE SET NULL,
  model_id      INTEGER REFERENCES relationship_models(model_id) ON DELETE SET NULL,
  note          TEXT NOT NULL,
  tags          TEXT NOT NULL DEFAULT '[]', -- JSON array of emergent tags
  created_at    TEXT NOT NULL
);

CREATE TABLE research_access_logs (
  log_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  action     TEXT NOT NULL,
  dyad_id    INTEGER,
  person_id  INTEGER,
  created_at TEXT NOT NULL
);

INSERT INTO daily_questions (question_id, text, category, dyad_type, answer_type, active, created_at)
SELECT id, text, 'general', 'all', answer_type, active, created_at FROM questions;

INSERT INTO question_follow_ups (id, question_id, text, position, max_score)
SELECT id, question_id, text, position, max_score FROM follow_ups;
