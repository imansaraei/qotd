const QUESTION_COLUMNS = 'id, text, answer_type, active, created_at';

export async function listQuestions(db, { activeOnly = false } = {}) {
  const where = activeOnly ? ' WHERE active = 1' : '';
  const { results } = await db.prepare(`SELECT ${QUESTION_COLUMNS} FROM questions${where} ORDER BY id`).all();
  return attachFollowUps(db, results);
}

export async function getQuestion(db, id) {
  if (!Number.isInteger(id)) return null;
  const row = await db.prepare(`SELECT ${QUESTION_COLUMNS} FROM questions WHERE id = ?`).bind(id).first();
  return row ? (await attachFollowUps(db, [row]))[0] : null;
}

// The question bank is small, so loading every follow-up is simpler than a join.
async function attachFollowUps(db, rows) {
  if (rows.length === 0) return [];
  const { results } = await db
    .prepare('SELECT id, question_id, text, position, max_score FROM follow_ups ORDER BY question_id, position')
    .all();
  const byQuestion = Map.groupBy(results, (f) => f.question_id);
  return rows.map((q) => ({ ...q, active: q.active === 1, follow_ups: byQuestion.get(q.id) ?? [] }));
}

export async function insertAnswer(db, r) {
  return db
    .prepare(`INSERT INTO answers (device_id, user_name, partner_name, question_id, question_text, answer, follow_ups, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
    .bind(r.device_id, r.user_name, r.partner_name, r.question_id, r.question_text, r.answer,
      JSON.stringify(r.follow_ups), new Date().toISOString())
    .first();
}

export async function listAnswers(db, { deviceId, person, sort = 'desc' } = {}) {
  const where = [];
  const args = [];
  if (deviceId) {
    where.push('device_id = ?');
    args.push(deviceId);
  }
  if (person) {
    where.push('(user_name = ? OR partner_name = ?)');
    args.push(person, person);
  }
  const order = sort === 'asc' ? 'ASC' : 'DESC';
  const sql = `SELECT * FROM answers ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
               ORDER BY created_at ${order}, id ${order}`;
  const { results } = await db.prepare(sql).bind(...args).all();
  return results.map((a) => ({ ...a, follow_ups: JSON.parse(a.follow_ups) }));
}

function followUpStatements(db, questionId, followUps) {
  return [
    db.prepare('DELETE FROM follow_ups WHERE question_id = ?').bind(questionId),
    ...followUps.map((f, position) =>
      db.prepare('INSERT INTO follow_ups (question_id, text, position, max_score) VALUES (?, ?, ?, ?)')
        .bind(questionId, f.text, position, f.max_score)),
  ];
}

export async function createQuestion(db, input) {
  const { id } = await db
    .prepare('INSERT INTO questions (text, answer_type, active, created_at) VALUES (?, ?, ?, ?) RETURNING id')
    .bind(input.text, input.answer_type, input.active ? 1 : 0, new Date().toISOString())
    .first();
  await db.batch(followUpStatements(db, id, input.follow_ups));
  return id;
}

export async function updateQuestion(db, id, input) {
  const exists = await db.prepare('SELECT 1 FROM questions WHERE id = ?').bind(id).first();
  if (!exists) return false;
  await db.batch([
    db.prepare('UPDATE questions SET text = ?, answer_type = ?, active = ? WHERE id = ?')
      .bind(input.text, input.answer_type, input.active ? 1 : 0, id),
    ...followUpStatements(db, id, input.follow_ups),
  ]);
  return true;
}

export async function deleteQuestion(db, id) {
  const { meta } = await db.prepare('DELETE FROM questions WHERE id = ?').bind(id).run();
  return meta.changes > 0;
}

export async function listPeople(db) {
  const { results } = await db
    .prepare('SELECT user_name AS name FROM answers UNION SELECT partner_name FROM answers ORDER BY name')
    .all();
  return results.map((r) => r.name);
}

const SUBSCRIPTION_COLUMNS = 'endpoint, device_id, p256dh, auth, timezone, last_sent, created_at';

export async function listSubscriptions(db, { deviceId } = {}) {
  const statement = deviceId
    ? db.prepare(`SELECT ${SUBSCRIPTION_COLUMNS} FROM push_subscriptions WHERE device_id = ? ORDER BY created_at, endpoint`).bind(deviceId)
    : db.prepare(`SELECT ${SUBSCRIPTION_COLUMNS} FROM push_subscriptions ORDER BY created_at, endpoint`);
  return (await statement.all()).results;
}

export async function markSubscriptionSent(db, endpoint, slotKey) {
  await db.prepare('UPDATE push_subscriptions SET last_sent = ? WHERE endpoint = ?').bind(slotKey, endpoint).run();
}

export async function deleteSubscription(db, endpoint) {
  const { meta } = await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
  return meta.changes > 0;
}

// Insert, or update an endpoint seen before. last_sent and created_at are kept, so a re-subscribe never repeats a reminder.
export async function upsertSubscription(db, s) {
  await db
    .prepare(`INSERT INTO push_subscriptions (endpoint, device_id, p256dh, auth, timezone, last_sent, created_at)
              VALUES (?, ?, ?, ?, ?, NULL, ?)
              ON CONFLICT (endpoint) DO UPDATE SET
                device_id = excluded.device_id, p256dh = excluded.p256dh, auth = excluded.auth, timezone = excluded.timezone`)
    .bind(s.endpoint, s.device_id, s.p256dh, s.auth, s.timezone, new Date().toISOString())
    .run();
}

export async function subscriptionExists(db, endpoint) {
  return (await db.prepare('SELECT 1 FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).first()) !== null;
}

export async function countSubscriptions(db) {
  return (await db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first()).n;
}
