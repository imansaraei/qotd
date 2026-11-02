import { generateInviteCode } from '../auth.js';

const QUESTION_COLUMNS = 'question_id, text, category, dyad_type, dyad_types, answer_type, active, created_at';

export async function createPerson(db, { displayName, email = null }) {
  const now = new Date().toISOString();
  for (let attempt = 0; attempt < 5; attempt++) {
    const inviteCode = generateInviteCode(displayName);
    const existing = await db
      .prepare('SELECT 1 FROM people WHERE invite_code = ?')
      .bind(inviteCode)
      .first();
    if (existing) continue;
    const row = await db
      .prepare('INSERT INTO people (display_name, invite_code, email, created_at) VALUES (?, ?, ?, ?) RETURNING person_id, invite_code')
      .bind(displayName, inviteCode, email ?? null, now)
      .first();
    return { person_id: row.person_id, invite_code: row.invite_code };
  }
  throw new Error('Failed to generate unique invite code');
}

export async function ensureDefaultAdmins(db) {
  try {
    const row = await db.prepare('SELECT COUNT(*) as count FROM admin_users').first();
    if (row && row.count > 0) return;
    const now = new Date().toISOString();
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO admin_users (user_id, username, display_name, password_hash, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(1, 'iman', 'Iman', 'salt_iman:/7qBT+I0txtWRtoWVeIvufCvvAYOu4WliT3JKN3jVrY=', 1, now),
      db.prepare('INSERT OR IGNORE INTO admin_users (user_id, username, display_name, password_hash, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(2, 'fatemeh', 'Fatemeh', 'salt_fatemeh:nVKDlDZSAHFPYQ6bntuRA8WXwUaaTTZBHYenmrL48JQ=', 1, now),
      db.prepare('INSERT OR IGNORE INTO admin_users (user_id, username, display_name, password_hash, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(3, 'mohammad', 'Mohammad', 'salt_mohammad:0cAWwbM+7qMtmwq8E8QpUxfd84xZ7nyI83Hco6mKhy0=', 1, now),
    ]);
  } catch {
    // Table may not exist yet
  }
}

export async function listAdminUsers(db) {
  await ensureDefaultAdmins(db);
  try {
    const { results } = await db
      .prepare('SELECT user_id, username, display_name, must_change_password, created_at FROM admin_users ORDER BY user_id ASC')
      .all();
    return results;
  } catch {
    return [];
  }
}

export async function listPeopleAndDyads(db) {
  await ensureDefaultAdmins(db);
  const { results: peopleRows } = await db
    .prepare(`
      SELECT p.person_id, p.display_name, p.invite_code, p.email, p.created_at,
             (SELECT c.research_access FROM consents c WHERE c.person_id = p.person_id ORDER BY c.agreed_at DESC, c.consent_id DESC LIMIT 1) AS research_access,
             (SELECT c.agreed_at FROM consents c WHERE c.person_id = p.person_id ORDER BY c.agreed_at DESC, c.consent_id DESC LIMIT 1) AS consent_agreed_at
      FROM people p
      ORDER BY p.person_id ASC
    `)
    .all();

  let dyadRows = [];
  try {
    const res = await db
      .prepare(`
        SELECT d.dyad_id, d.dyad_type, d.status, d.created_at, d.api_key, d.assigned_admin_id,
               u.display_name AS assigned_admin_name
        FROM dyads d
        LEFT JOIN admin_users u ON u.user_id = d.assigned_admin_id
        ORDER BY d.dyad_id ASC
      `)
      .all();
    dyadRows = res.results;
  } catch {
    const res = await db
      .prepare('SELECT dyad_id, dyad_type, status, created_at, api_key FROM dyads ORDER BY dyad_id ASC')
      .all();
    dyadRows = res.results;
  }

  const { results: memberRows } = await db
    .prepare(`
      SELECT dm.dyad_id, dm.person_id, dm.role, dm.joined_at, p.display_name
      FROM dyad_members dm
      JOIN people p ON p.person_id = dm.person_id
      ORDER BY dm.dyad_id ASC, dm.role DESC, dm.person_id ASC
    `)
    .all();

  const membersByDyad = Map.groupBy(memberRows, (m) => m.dyad_id);
  const adminUsers = await listAdminUsers(db);

  return {
    people: peopleRows.map((p) => ({
      ...p,
      research_access: p.research_access === null ? null : Boolean(p.research_access),
    })),
    dyads: dyadRows.map((d) => ({
      ...d,
      members: membersByDyad.get(d.dyad_id) ?? [],
    })),
    admin_users: adminUsers,
  };
}

export async function createDyad(db, { dyadType, personAId, roleA = 'user', personBId, roleB = 'partner', assignedAdminId = null }) {
  const now = new Date().toISOString();
  const dyadRow = await db
    .prepare('INSERT INTO dyads (dyad_type, status, assigned_admin_id, created_at) VALUES (?, \'active\', ?, ?) RETURNING dyad_id')
    .bind(dyadType, assignedAdminId, now)
    .first();

  await db.batch([
    db
      .prepare('INSERT INTO dyad_members (dyad_id, person_id, role, joined_at) VALUES (?, ?, ?, ?)')
      .bind(dyadRow.dyad_id, personAId, roleA, now),
    db
      .prepare('INSERT INTO dyad_members (dyad_id, person_id, role, joined_at) VALUES (?, ?, ?, ?)')
      .bind(dyadRow.dyad_id, personBId, roleB, now),
  ]);

  return { dyad_id: dyadRow.dyad_id };
}

export async function updateDyadApiKey(db, { dyadId, apiKey }) {
  const cleanKey = typeof apiKey === 'string' && apiKey.trim() ? apiKey.trim() : null;
  await db
    .prepare('UPDATE dyads SET api_key = ? WHERE dyad_id = ?')
    .bind(cleanKey, dyadId)
    .run();
  return { dyad_id: dyadId, api_key: cleanKey };
}

export async function assignDyad(db, dyadId, adminUserId) {
  await db
    .prepare('UPDATE dyads SET assigned_admin_id = ? WHERE dyad_id = ?')
    .bind(adminUserId ?? null, dyadId)
    .run();
  return { ok: true, dyad_id: dyadId, assigned_admin_id: adminUserId ?? null };
}

export async function listResearchVault(db, { dyadId }) {
  const now = new Date().toISOString();
  await db
    .prepare('INSERT INTO research_access_logs (action, dyad_id, person_id, created_at) VALUES (?, ?, NULL, ?)')
    .bind('list_research_vault', dyadId ?? null, now)
    .run();

  const whereDyad = Number.isInteger(dyadId) ? 'AND ve.dyad_id = ?' : '';
  const whereSessionDyad = Number.isInteger(dyadId) ? 'AND cs.dyad_id = ?' : '';
  const bindArgs = Number.isInteger(dyadId) ? [dyadId] : [];

  const [{ results }, { results: coachRows }] = await Promise.all([
    db
      .prepare(`
        SELECT ve.entry_id, ve.dyad_id, ve.person_id, ve.source, ve.content, ve.sensitivity_label, ve.created_at
        FROM vault_entries ve
        WHERE (
          SELECT c.research_access
          FROM consents c
          WHERE c.person_id = ve.person_id
          ORDER BY c.agreed_at DESC, c.consent_id DESC
          LIMIT 1
        ) = 1
        ${whereDyad}
        ORDER BY ve.created_at DESC, ve.entry_id DESC
      `)
      .bind(...bindArgs)
      .all(),
    db
      .prepare(`
        SELECT cm.message_id, cm.session_id, cs.dyad_id, cs.person_id, cm.content, cm.gate_status, cm.created_at
        FROM coach_messages cm
        JOIN chat_sessions cs ON cs.session_id = cm.session_id
        WHERE (
          SELECT c.research_access
          FROM consents c
          WHERE c.person_id = cs.person_id
          ORDER BY c.agreed_at DESC, c.consent_id DESC
          LIMIT 1
        ) = 1
        ${whereSessionDyad}
        ORDER BY cm.created_at DESC, cm.message_id DESC
      `)
      .bind(...bindArgs)
      .all(),
  ]);

  const entries = results.map((row) => ({
    entry_id: row.entry_id,
    dyad_id: row.dyad_id,
    pseudonym: `P-${row.person_id}`,
    person_label: `P-${row.person_id}`,
    dyad_pseudonym: `D-${row.dyad_id}`,
    dyad_label: `D-${row.dyad_id}`,
    source: row.source,
    source_type: row.source,
    content: row.content,
    sensitivity_label: row.sensitivity_label,
    created_at: row.created_at,
  }));

  const coach_messages = coachRows.map((row) => ({
    message_id: row.message_id,
    session_id: row.session_id,
    dyad_id: row.dyad_id,
    pseudonym: `P-${row.person_id}`,
    person_label: `P-${row.person_id}`,
    dyad_pseudonym: `D-${row.dyad_id}`,
    dyad_label: `D-${row.dyad_id}`,
    content: row.content,
    gate_status: row.gate_status,
    created_at: row.created_at,
  }));

  return Object.assign(entries, { entries, coach_messages });
}

export async function listRelationshipModels(db, { dyadId }) {
  const now = new Date().toISOString();
  await db
    .prepare('INSERT INTO research_access_logs (action, dyad_id, person_id, created_at) VALUES (?, ?, NULL, ?)')
    .bind('list_relationship_models', dyadId ?? null, now)
    .run();

  const { results: modelRows } = await db
    .prepare(`
      SELECT model_id, dyad_id, version, content, last_entry_seen_at, created_at
      FROM relationship_models
      WHERE dyad_id = ?
      ORDER BY version DESC, model_id DESC
    `)
    .bind(dyadId)
    .all();

  return modelRows.map((m) => ({
    model_id: m.model_id,
    dyad_id: m.dyad_id,
    dyad_pseudonym: `D-${m.dyad_id}`,
    version: m.version,
    content: JSON.parse(m.content),
    last_entry_seen_at: m.last_entry_seen_at,
    created_at: m.created_at,
  }));
}

export async function listDyadBriefsAndSharedViews(db, { dyadId }) {
  const { results: briefRows } = await db
    .prepare(`
      SELECT brief_id, dyad_id, person_id, model_id, content, gate_status, active, created_at
      FROM briefs
      WHERE dyad_id = ?
      ORDER BY created_at DESC, brief_id DESC
    `)
    .bind(dyadId)
    .all();

  const { results: viewRows } = await db
    .prepare(`
      SELECT view_id, dyad_id, model_id, period_start, period_end, content, gate_status, created_at
      FROM shared_views
      WHERE dyad_id = ?
      ORDER BY created_at DESC, view_id DESC
    `)
    .bind(dyadId)
    .all();

  return {
    briefs: briefRows.map((b) => ({
      brief_id: b.brief_id,
      dyad_id: b.dyad_id,
      dyad_pseudonym: `D-${b.dyad_id}`,
      pseudonym: `P-${b.person_id}`,
      model_id: b.model_id,
      content: JSON.parse(b.content),
      gate_status: b.gate_status,
      active: b.active === 1,
      created_at: b.created_at,
    })),
    shared_views: viewRows.map((v) => ({
      view_id: v.view_id,
      dyad_id: v.dyad_id,
      dyad_pseudonym: `D-${v.dyad_id}`,
      model_id: v.model_id,
      period_start: v.period_start,
      period_end: v.period_end,
      content: JSON.parse(v.content),
      gate_status: v.gate_status,
      created_at: v.created_at,
    })),
  };
}

export async function createResearchAnnotation(db, { dyadId, entryId = null, modelId = null, note, tags = [] }) {
  const row = await db
    .prepare(`
      INSERT INTO research_annotations (dyad_id, entry_id, model_id, note, tags, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
      RETURNING annotation_id
    `)
    .bind(dyadId, entryId ?? null, modelId ?? null, note, JSON.stringify(tags ?? []), new Date().toISOString())
    .first();
  return { annotation_id: row.annotation_id };
}

export async function listResearchAnnotations(db, { dyadId }) {
  const { results } = await db
    .prepare(`
      SELECT annotation_id, dyad_id, entry_id, model_id, note, tags, created_at
      FROM research_annotations
      WHERE dyad_id = ?
      ORDER BY created_at DESC, annotation_id DESC
    `)
    .bind(dyadId)
    .all();
  return results.map((a) => ({
    ...a,
    dyad_pseudonym: `D-${a.dyad_id}`,
    tags: JSON.parse(a.tags),
  }));
}

export async function listGateLogs(db, { limit = 100 } = {}) {
  const { results } = await db
    .prepare(`
      SELECT gate_log_id, target_type, target_id, decision, reason, leak_risk_score, created_at
      FROM gate_logs
      ORDER BY created_at DESC, gate_log_id DESC
      LIMIT ?
    `)
    .bind(limit)
    .all();
  return results;
}

async function attachFollowUps(db, rows) {
  if (rows.length === 0) return [];
  const { results } = await db
    .prepare('SELECT id, question_id, text, position, max_score FROM question_follow_ups ORDER BY question_id, position')
    .all();
  const byQuestion = Map.groupBy(results, (f) => f.question_id);
  return rows.map((q) => {
    const dyadTypesStr = q.dyad_types || (q.dyad_type === 'all' ? 'all' : q.dyad_type);
    const dyadTypesList = dyadTypesStr === 'all'
      ? ['couple', 'manager_employee', 'colleagues', 'friends']
      : dyadTypesStr.split(',').filter(Boolean);
    return {
      id: q.question_id,
      question_id: q.question_id,
      text: q.text,
      category: q.category,
      dyad_type: q.dyad_type,
      dyad_types: dyadTypesStr,
      dyad_types_list: dyadTypesList,
      answer_type: q.answer_type,
      active: q.active === 1,
      created_at: q.created_at,
      follow_ups: byQuestion.get(q.question_id) ?? [],
    };
  });
}

export async function listQuestions(db, { activeOnly = false, dyadType } = {}) {
  const clauses = [];
  const args = [];
  if (activeOnly) clauses.push('active = 1');
  if (dyadType && dyadType !== 'all') {
    clauses.push("(dyad_type = 'all' OR dyad_type = ? OR (dyad_types IS NOT NULL AND (dyad_types = 'all' OR (',' || dyad_types || ',') LIKE ?)))");
    args.push(dyadType, `%,${dyadType},%`);
  }
  const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
  const { results } = await db
    .prepare(`SELECT ${QUESTION_COLUMNS} FROM daily_questions${where} ORDER BY question_id`)
    .bind(...args)
    .all();
  return attachFollowUps(db, results);
}

function followUpStatements(db, questionId, followUps = []) {
  return [
    db.prepare('DELETE FROM question_follow_ups WHERE question_id = ?').bind(questionId),
    ...followUps.map((f, position) =>
      db
        .prepare('INSERT INTO question_follow_ups (question_id, text, position, max_score) VALUES (?, ?, ?, ?)')
        .bind(questionId, f.text, position, f.max_score ?? null),
    ),
  ];
}

export async function createQuestion(db, input) {
  const row = await db
    .prepare(`
      INSERT INTO daily_questions (text, category, dyad_type, dyad_types, answer_type, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      RETURNING question_id
    `)
    .bind(
      input.text,
      input.category ?? 'general',
      input.dyad_type ?? 'all',
      input.dyad_types ?? input.dyad_type ?? 'all',
      input.answer_type ?? 'text',
      input.active === false ? 0 : 1,
      new Date().toISOString(),
    )
    .first();
  await db.batch(followUpStatements(db, row.question_id, input.follow_ups ?? []));
  return row.question_id;
}

export async function updateQuestion(db, id, input) {
  const exists = await db
    .prepare('SELECT 1 FROM daily_questions WHERE question_id = ?')
    .bind(id)
    .first();
  if (!exists) return false;
  await db.batch([
    db
      .prepare('UPDATE daily_questions SET text = ?, category = ?, dyad_type = ?, dyad_types = ?, answer_type = ?, active = ? WHERE question_id = ?')
      .bind(
        input.text,
        input.category ?? 'general',
        input.dyad_type ?? 'all',
        input.dyad_types ?? input.dyad_type ?? 'all',
        input.answer_type ?? 'text',
        input.active === false ? 0 : 1,
        id,
      ),
    ...followUpStatements(db, id, input.follow_ups ?? []),
  ]);
  return true;
}

export async function deleteQuestion(db, id) {
  const { meta } = await db
    .prepare('DELETE FROM daily_questions WHERE question_id = ?')
    .bind(id)
    .run();
  return meta.changes > 0;
}

export async function deleteDyad(db, dyadId) {
  await db.batch([
    db.prepare('DELETE FROM dyad_members WHERE dyad_id = ?').bind(dyadId),
    db.prepare('DELETE FROM chat_sessions WHERE dyad_id = ?').bind(dyadId),
    db.prepare('DELETE FROM vault_entries WHERE dyad_id = ?').bind(dyadId),
    db.prepare('DELETE FROM briefs WHERE dyad_id = ?').bind(dyadId),
    db.prepare('DELETE FROM shared_views WHERE dyad_id = ?').bind(dyadId),
    db.prepare('DELETE FROM relationship_models WHERE dyad_id = ?').bind(dyadId),
    db.prepare('DELETE FROM research_annotations WHERE dyad_id = ?').bind(dyadId),
    db.prepare('DELETE FROM dyads WHERE dyad_id = ?').bind(dyadId),
  ]);
  return { ok: true, dyad_id: dyadId };
}
