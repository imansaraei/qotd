const QUESTION_COLUMNS = 'question_id, text, category, dyad_type, dyad_types, answer_type, active, created_at';

async function attachQuestionFollowUps(db, rows) {
  if (rows.length === 0) return [];
  const { results } = await db
    .prepare('SELECT id, question_id, text, position, max_score FROM question_follow_ups ORDER BY question_id, position')
    .all();
  const byQuestion = Map.groupBy(results, (f) => f.question_id);
  return rows.map((row) => ({
    id: row.question_id,
    question_id: row.question_id,
    text: row.text,
    category: row.category,
    dyad_type: row.dyad_type,
    dyad_types: row.dyad_types || (row.dyad_type === 'all' ? 'all' : row.dyad_type),
    answer_type: row.answer_type,
    active: row.active === 1,
    created_at: row.created_at,
    follow_ups: byQuestion.get(row.question_id) ?? [],
  }));
}

export async function getPersonByInviteCode(db, inviteCode) {
  if (typeof inviteCode !== 'string' || !inviteCode.trim()) return null;
  const normalized = inviteCode.trim().toUpperCase();
  const compact = normalized.replace(/[\s-]+/g, '');
  const row = await db
    .prepare(
      "SELECT person_id, display_name, invite_code, email FROM people WHERE UPPER(invite_code) = ? OR REPLACE(UPPER(invite_code), '-', '') = ?",
    )
    .bind(normalized, compact)
    .first();
  return row ?? null;
}

export async function getPersonProfile(db, personId) {
  if (!Number.isInteger(personId)) return null;
  const person = await db
    .prepare('SELECT person_id, display_name, invite_code, email, created_at FROM people WHERE person_id = ?')
    .bind(personId)
    .first();
  if (!person) return null;

  const { results: dyadRows } = await db
    .prepare(`
      SELECT d.dyad_id, d.dyad_type, d.status, m1.role,
             p2.display_name AS partner_name
      FROM dyad_members m1
      JOIN dyads d ON d.dyad_id = m1.dyad_id
      LEFT JOIN dyad_members m2 ON m2.dyad_id = d.dyad_id AND m2.person_id != m1.person_id
      LEFT JOIN people p2 ON p2.person_id = m2.person_id
      WHERE m1.person_id = ?
      ORDER BY d.dyad_id
    `)
    .bind(personId)
    .all();

  const consentRow = await db
    .prepare('SELECT consent_version, research_access, agreed_at FROM consents WHERE person_id = ? ORDER BY agreed_at DESC, consent_id DESC LIMIT 1')
    .bind(personId)
    .first();

  return {
    person,
    dyads: dyadRows.map((r) => ({
      dyad_id: r.dyad_id,
      dyad_type: r.dyad_type,
      status: r.status,
      role: r.role,
      partner_name: r.partner_name ?? '',
    })),
    consent: consentRow
      ? {
          consent_version: consentRow.consent_version,
          research_access: Boolean(consentRow.research_access),
          agreed_at: consentRow.agreed_at,
        }
      : null,
  };
}

export async function verifyDyadMembership(db, personId, dyadId) {
  if (!Number.isInteger(personId) || !Number.isInteger(dyadId)) return null;
  const row = await db
    .prepare(`
      SELECT d.dyad_id, d.dyad_type, m1.role,
             p1.display_name AS user_name,
             p2.display_name AS partner_name
      FROM dyad_members m1
      JOIN dyads d ON d.dyad_id = m1.dyad_id
      JOIN people p1 ON p1.person_id = m1.person_id
      LEFT JOIN dyad_members m2 ON m2.dyad_id = d.dyad_id AND m2.person_id != m1.person_id
      LEFT JOIN people p2 ON p2.person_id = m2.person_id
      WHERE m1.person_id = ? AND m1.dyad_id = ?
    `)
    .bind(personId, dyadId)
    .first();
  if (!row) return null;
  return {
    dyad_id: row.dyad_id,
    dyad_type: row.dyad_type,
    role: row.role,
    user_name: row.user_name,
    partner_name: row.partner_name ?? '',
  };
}

export async function recordConsent(db, personId, { consentVersion = 'v1', researchAccess }) {
  const row = await db
    .prepare('INSERT INTO consents (person_id, consent_version, research_access, agreed_at) VALUES (?, ?, ?, ?) RETURNING consent_id')
    .bind(personId, consentVersion, researchAccess ? 1 : 0, new Date().toISOString())
    .first();
  return { consent_id: row.consent_id };
}

export async function listActiveQuestionsForDyad(db, dyadType = 'all') {
  let query = `SELECT ${QUESTION_COLUMNS} FROM daily_questions WHERE active = 1`;
  const args = [];
  if (dyadType && dyadType !== 'all') {
    query += " AND (dyad_type = 'all' OR dyad_type = ? OR (dyad_types IS NOT NULL AND (dyad_types = 'all' OR (',' || dyad_types || ',') LIKE ?)))";
    args.push(dyadType, `%,${dyadType},%`);
  }
  query += ' ORDER BY question_id';
  const { results } = await db.prepare(query).bind(...args).all();
  return attachQuestionFollowUps(db, results);
}

export async function getQuestionForAnswer(db, questionId) {
  if (!Number.isInteger(questionId)) return null;
  const row = await db
    .prepare(`SELECT ${QUESTION_COLUMNS} FROM daily_questions WHERE question_id = ?`)
    .bind(questionId)
    .first();
  if (!row) return null;
  return (await attachQuestionFollowUps(db, [row]))[0];
}

export async function insertVaultAnswer(db, personId, dyadId, { questionId = null, contentJson, sensitivityLabel = 'normal' }) {
  const contentStr = typeof contentJson === 'string' ? contentJson : JSON.stringify(contentJson);
  const row = await db
    .prepare(`
      INSERT INTO vault_entries (person_id, dyad_id, source, question_id, session_id, content, sensitivity_label, created_at)
      VALUES (?, ?, 'daily_answer', ?, NULL, ?, ?, ?)
      RETURNING entry_id
    `)
    .bind(personId, dyadId, questionId, contentStr, sensitivityLabel || 'normal', new Date().toISOString())
    .first();
  return { entry_id: row.entry_id };
}

export async function listMyVaultEntries(db, personId, dyadId, { limit = 50 } = {}) {
  const { results } = await db
    .prepare(`
      SELECT entry_id, person_id, dyad_id, source, question_id, session_id, content, sensitivity_label, created_at
      FROM vault_entries
      WHERE person_id = ? AND dyad_id = ?
      ORDER BY created_at DESC, entry_id DESC
      LIMIT ?
    `)
    .bind(personId, dyadId, limit)
    .all();
  return results;
}

export async function getOrCreateChatSession(db, personId, dyadId, sessionId = null) {
  if (Number.isInteger(sessionId)) {
    const existing = await db
      .prepare('SELECT session_id, started_at FROM chat_sessions WHERE person_id = ? AND dyad_id = ? AND session_id = ?')
      .bind(personId, dyadId, sessionId)
      .first();
    if (existing) return existing;
  }
  const latest = await db
    .prepare('SELECT session_id, started_at FROM chat_sessions WHERE person_id = ? AND dyad_id = ? AND ended_at IS NULL ORDER BY started_at DESC, session_id DESC LIMIT 1')
    .bind(personId, dyadId)
    .first();
  if (latest && sessionId === null) return latest;

  const startedAt = new Date().toISOString();
  const created = await db
    .prepare('INSERT INTO chat_sessions (person_id, dyad_id, started_at) VALUES (?, ?, ?) RETURNING session_id, started_at')
    .bind(personId, dyadId, startedAt)
    .first();
  return created;
}

export async function insertVaultChatMessage(db, personId, dyadId, sessionId, content, sensitivityLabel = 'normal') {
  const row = await db
    .prepare(`
      INSERT INTO vault_entries (person_id, dyad_id, source, question_id, session_id, content, sensitivity_label, created_at)
      VALUES (?, ?, 'chat', NULL, ?, ?, ?, ?)
      RETURNING entry_id
    `)
    .bind(personId, dyadId, sessionId, content, sensitivityLabel || 'normal', new Date().toISOString())
    .first();
  return { entry_id: row.entry_id };
}

export async function getChatThread(db, personId, dyadId, sessionId) {
  const session = await db
    .prepare('SELECT session_id FROM chat_sessions WHERE person_id = ? AND dyad_id = ? AND session_id = ?')
    .bind(personId, dyadId, sessionId)
    .first();
  if (!session) return [];

  const { results: userMsgs } = await db
    .prepare(`
      SELECT 'user' AS role, content, created_at, entry_id AS seq
      FROM vault_entries
      WHERE person_id = ? AND dyad_id = ? AND session_id = ? AND source = 'chat'
      ORDER BY created_at ASC, entry_id ASC
    `)
    .bind(personId, dyadId, sessionId)
    .all();

  const { results: coachMsgs } = await db
    .prepare(`
      SELECT 'coach' AS role, content, created_at, message_id AS seq
      FROM coach_messages
      WHERE session_id = ? AND gate_status != 'blocked'
      ORDER BY created_at ASC, message_id ASC
    `)
    .bind(sessionId)
    .all();

  return [...userMsgs, ...coachMsgs]
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || (a.role === 'user' ? -1 : 1))
    .map(({ role, content, created_at }) => ({ role, content, created_at }));
}

export async function getActiveBriefForPerson(db, personId, dyadId) {
  const row = await db
    .prepare(`
      SELECT brief_id, dyad_id, person_id, model_id, content, gate_status, active, created_at
      FROM briefs
      WHERE person_id = ? AND dyad_id = ? AND active = 1 AND gate_status != 'blocked'
      ORDER BY created_at DESC, brief_id DESC
      LIMIT 1
    `)
    .bind(personId, dyadId)
    .first();
  if (!row) return null;
  return {
    ...row,
    content: JSON.parse(row.content),
  };
}

export async function getLatestSharedView(db, personId, dyadId) {
  const membership = await verifyDyadMembership(db, personId, dyadId);
  if (!membership) return null;
  const row = await db
    .prepare(`
      SELECT view_id, dyad_id, model_id, period_start, period_end, content, gate_status, created_at
      FROM shared_views
      WHERE dyad_id = ? AND gate_status != 'blocked'
      ORDER BY created_at DESC, view_id DESC
      LIMIT 1
    `)
    .bind(dyadId)
    .first();
  if (!row) return null;
  return {
    ...row,
    content: JSON.parse(row.content),
  };
}
