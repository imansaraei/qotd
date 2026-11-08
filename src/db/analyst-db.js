export async function pickNextDyadForAnalysis(db, excludeDyadIds = []) {
  let query = `
      SELECT d.dyad_id, d.dyad_type,
             MAX(rm.last_entry_seen_at) AS last_seen,
             MAX(rm.created_at) AS last_analyzed_at
      FROM dyads d
      JOIN vault_entries ve ON ve.dyad_id = d.dyad_id
      LEFT JOIN relationship_models rm ON rm.dyad_id = d.dyad_id
      WHERE d.status = 'active'
  `;
  const binds = [];
  if (Array.isArray(excludeDyadIds) && excludeDyadIds.length > 0) {
    query += ` AND d.dyad_id NOT IN (${excludeDyadIds.map(() => '?').join(',')})`;
    binds.push(...excludeDyadIds);
  }
  query += `
      GROUP BY d.dyad_id
      HAVING COUNT(DISTINCT ve.entry_id) >= 2 AND (last_seen IS NULL OR MAX(ve.created_at) > last_seen)
      ORDER BY last_analyzed_at IS NOT NULL ASC, last_analyzed_at ASC, d.dyad_id ASC
      LIMIT 1
  `;
  const row = binds.length > 0
    ? await db.prepare(query).bind(...binds).first()
    : await db.prepare(query).first();

  if (!row) return null;

  const { results: members } = await db
    .prepare(`
      SELECT p.person_id, p.display_name, dm.role
      FROM dyad_members dm
      JOIN people p ON p.person_id = dm.person_id
      WHERE dm.dyad_id = ?
      ORDER BY dm.role DESC, p.person_id ASC
    `)
    .bind(row.dyad_id)
    .all();

  return {
    dyad_id: row.dyad_id,
    dyad_type: row.dyad_type,
    members,
  };
}

export async function getDyadAnalysisContext(db, dyadId) {
  const dyad = await db
    .prepare('SELECT dyad_id, dyad_type, status, created_at FROM dyads WHERE dyad_id = ?')
    .bind(dyadId)
    .first();
  if (!dyad) return null;

  const { results: members } = await db
    .prepare(`
      SELECT p.person_id, p.display_name, dm.role
      FROM dyad_members dm
      JOIN people p ON p.person_id = dm.person_id
      WHERE dm.dyad_id = ?
      ORDER BY dm.role DESC, p.person_id ASC
    `)
    .bind(dyadId)
    .all();

  const { results: entries } = await db
    .prepare(`
      SELECT entry_id, person_id, dyad_id, source, question_id, session_id, content, sensitivity_label, created_at
      FROM vault_entries
      WHERE dyad_id = ?
      ORDER BY created_at ASC, entry_id ASC
    `)
    .bind(dyadId)
    .all();

  const entriesByPerson = {};
  for (const m of members) {
    entriesByPerson[m.person_id] = [];
  }
  for (const e of entries) {
    if (!entriesByPerson[e.person_id]) entriesByPerson[e.person_id] = [];
    entriesByPerson[e.person_id].push(e);
  }

  const latestModelRow = await db
    .prepare(`
      SELECT model_id, dyad_id, version, content, last_entry_seen_at, created_at
      FROM relationship_models
      WHERE dyad_id = ?
      ORDER BY version DESC, model_id DESC
      LIMIT 1
    `)
    .bind(dyadId)
    .first();

  const latestModel = latestModelRow
    ? { ...latestModelRow, content: JSON.parse(latestModelRow.content) }
    : null;

  return {
    dyad,
    members,
    entriesByPerson,
    latestModel,
  };
}

export async function insertRelationshipModel(db, dyadId, contentObj, lastEntrySeenAt) {
  const maxRow = await db
    .prepare('SELECT COALESCE(MAX(version), 0) AS max_version FROM relationship_models WHERE dyad_id = ?')
    .bind(dyadId)
    .first();
  const nextVersion = (maxRow?.max_version ?? 0) + 1;

  const row = await db
    .prepare(`
      INSERT INTO relationship_models (dyad_id, version, content, last_entry_seen_at, created_at)
      VALUES (?, ?, ?, ?, ?)
      RETURNING model_id, version
    `)
    .bind(dyadId, nextVersion, JSON.stringify(contentObj), lastEntrySeenAt ?? null, new Date().toISOString())
    .first();

  return { model_id: row.model_id, version: row.version };
}
