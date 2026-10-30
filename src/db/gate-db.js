export async function getPartnerRawEntries(db, dyadId, excludePersonId, limit = 30) {
  const { results } = await db
    .prepare(`
      SELECT entry_id, person_id, dyad_id, source, question_id, session_id, content, sensitivity_label, created_at
      FROM vault_entries
      WHERE dyad_id = ? AND person_id != ?
      ORDER BY created_at DESC, entry_id DESC
      LIMIT ?
    `)
    .bind(dyadId, excludePersonId, limit)
    .all();
  return results;
}

export async function saveGatedBrief(db, { dyadId, personId, modelId, contentObj, gateDecision, reason, leakRiskScore }) {
  const now = new Date().toISOString();
  const isBlocked = gateDecision === 'blocked';
  if (!isBlocked) {
    await db
      .prepare('UPDATE briefs SET active = 0 WHERE person_id = ? AND dyad_id = ?')
      .bind(personId, dyadId)
      .run();
  }

  const briefRow = await db
    .prepare(`
      INSERT INTO briefs (dyad_id, person_id, model_id, content, gate_status, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      RETURNING brief_id
    `)
    .bind(
      dyadId,
      personId,
      modelId,
      JSON.stringify(contentObj),
      gateDecision,
      isBlocked ? 0 : 1,
      now,
    )
    .first();

  const logRow = await db
    .prepare(`
      INSERT INTO gate_logs (target_type, target_id, decision, reason, leak_risk_score, created_at)
      VALUES ('brief', ?, ?, ?, ?, ?)
      RETURNING gate_log_id
    `)
    .bind(briefRow.brief_id, gateDecision, reason, leakRiskScore, now)
    .first();

  return { brief_id: briefRow.brief_id, gate_log_id: logRow.gate_log_id };
}

export async function saveGatedSharedView(db, { dyadId, modelId, periodStart, periodEnd, contentObj, gateDecision, reason, leakRiskScore }) {
  const now = new Date().toISOString();
  const viewRow = await db
    .prepare(`
      INSERT INTO shared_views (dyad_id, model_id, period_start, period_end, content, gate_status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      RETURNING view_id
    `)
    .bind(
      dyadId,
      modelId,
      periodStart,
      periodEnd,
      JSON.stringify(contentObj),
      gateDecision,
      now,
    )
    .first();

  const logRow = await db
    .prepare(`
      INSERT INTO gate_logs (target_type, target_id, decision, reason, leak_risk_score, created_at)
      VALUES ('shared_view', ?, ?, ?, ?, ?)
      RETURNING gate_log_id
    `)
    .bind(viewRow.view_id, gateDecision, reason, leakRiskScore, now)
    .first();

  return { view_id: viewRow.view_id, gate_log_id: logRow.gate_log_id };
}

export async function saveGatedCoachMessage(db, { sessionId, content, gateDecision, reason, leakRiskScore }) {
  const now = new Date().toISOString();
  const msgRow = await db
    .prepare(`
      INSERT INTO coach_messages (session_id, content, gate_status, created_at)
      VALUES (?, ?, ?, ?)
      RETURNING message_id
    `)
    .bind(sessionId, content, gateDecision, now)
    .first();

  const logRow = await db
    .prepare(`
      INSERT INTO gate_logs (target_type, target_id, decision, reason, leak_risk_score, created_at)
      VALUES ('coach_message', ?, ?, ?, ?, ?)
      RETURNING gate_log_id
    `)
    .bind(msgRow.message_id, gateDecision, reason, leakRiskScore, now)
    .first();

  return { message_id: msgRow.message_id, gate_log_id: logRow.gate_log_id };
}
