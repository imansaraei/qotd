import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { createPerson, createDyad, listResearchVault } from '../src/db/admin-db.js';
import {
  recordConsent, insertVaultAnswer, listMyVaultEntries,
  getActiveBriefForPerson, verifyDyadMembership, getPersonByInviteCode,
} from '../src/db/coach-db.js';
import { insertRelationshipModel, pickNextDyadForAnalysis } from '../src/db/analyst-db.js';
import { saveGatedBrief } from '../src/db/gate-db.js';

describe('Task 2: 4-module DB isolation & privacy invariants', () => {
  it('coach-db never returns partner vault entries or other dyad entries', async () => {
    const a = await createPerson(env.DB, { displayName: 'ایمان' });
    const b = await createPerson(env.DB, { displayName: 'طاهره' });
    const c = await createPerson(env.DB, { displayName: 'محمد' });
    const d1 = await createDyad(env.DB, { dyadType: 'couple', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });
    const d2 = await createDyad(env.DB, { dyadType: 'friends', personAId: a.person_id, roleA: 'user', personBId: c.person_id, roleB: 'partner' });

    await insertVaultAnswer(env.DB, a.person_id, d1.dyad_id, { questionId: null, contentJson: '{"answer":"A-secret"}', sensitivityLabel: 'high' });
    await insertVaultAnswer(env.DB, b.person_id, d1.dyad_id, { questionId: null, contentJson: '{"answer":"B-secret"}', sensitivityLabel: 'high' });
    await insertVaultAnswer(env.DB, a.person_id, d2.dyad_id, { questionId: null, contentJson: '{"answer":"A-d2-secret"}', sensitivityLabel: 'normal' });

    const aEntries = await listMyVaultEntries(env.DB, a.person_id, d1.dyad_id);
    expect(aEntries).toHaveLength(1);
    expect(aEntries[0].content).toContain('A-secret');

    expect(await verifyDyadMembership(env.DB, b.person_id, d2.dyad_id)).toBeNull();
  });

  it('blocked brief does not overwrite previously active passed brief', async () => {
    const a = await createPerson(env.DB, { displayName: 'ایمان' });
    const b = await createPerson(env.DB, { displayName: 'طاهره' });
    const d = await createDyad(env.DB, { dyadType: 'couple', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });
    const m1 = await insertRelationshipModel(env.DB, d.dyad_id, { summary: 'v1' }, null);

    await saveGatedBrief(env.DB, {
      dyadId: d.dyad_id, personId: a.person_id, modelId: m1.model_id,
      contentObj: { status_note: 'Safe v1' }, gateDecision: 'passed', reason: 'clean', leakRiskScore: 0,
    });
    const m2 = await insertRelationshipModel(env.DB, d.dyad_id, { summary: 'v2' }, null);
    await saveGatedBrief(env.DB, {
      dyadId: d.dyad_id, personId: a.person_id, modelId: m2.model_id,
      contentObj: { status_note: 'Leaky v2' }, gateDecision: 'blocked', reason: 'leaks B', leakRiskScore: 95,
    });

    const active = await getActiveBriefForPerson(env.DB, a.person_id, d.dyad_id);
    expect(active.content.status_note).toBe('Safe v1');
  });

  it('admin research vault filters out unconsented users, pseudonymizes names, and logs access', async () => {
    const a = await createPerson(env.DB, { displayName: 'ایمان' });
    const b = await createPerson(env.DB, { displayName: 'طاهره' });
    const d = await createDyad(env.DB, { dyadType: 'couple', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });

    await recordConsent(env.DB, a.person_id, { consentVersion: 'v1', researchAccess: true });
    await recordConsent(env.DB, b.person_id, { consentVersion: 'v1', researchAccess: false });

    await insertVaultAnswer(env.DB, a.person_id, d.dyad_id, { questionId: null, contentJson: '{"answer":"A-consented"}', sensitivityLabel: 'normal' });
    await insertVaultAnswer(env.DB, b.person_id, d.dyad_id, { questionId: null, contentJson: '{"answer":"B-private"}', sensitivityLabel: 'normal' });

    const rows = await listResearchVault(env.DB, { dyadId: d.dyad_id });
    expect(rows).toHaveLength(1);
    expect(rows[0].pseudonym).toBe(`P-${a.person_id}`);
    expect(JSON.stringify(rows)).not.toContain('ایمان');
    expect(JSON.stringify(rows)).not.toContain('B-private');

    const logs = await env.DB.prepare('SELECT * FROM research_access_logs').all();
    expect(logs.results.length).toBeGreaterThan(0);
  });

  it('pickNextDyadForAnalysis skips dyads with < 2 vault entries and getPersonByInviteCode accepts missing hyphen', async () => {
    const a = await createPerson(env.DB, { displayName: 'ایمان' });
    const b = await createPerson(env.DB, { displayName: 'طاهره' });
    const c = await createPerson(env.DB, { displayName: 'محمد' });

    const compactCode = a.invite_code.replace('-', '');
    const found = await getPersonByInviteCode(env.DB, compactCode);
    expect(found?.person_id).toBe(a.person_id);

    const lowDyad = await createDyad(env.DB, { dyadType: 'couple', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });
    const readyDyad = await createDyad(env.DB, { dyadType: 'friends', personAId: a.person_id, roleA: 'user', personBId: c.person_id, roleB: 'partner' });

    // lowDyad has only 1 entry
    await insertVaultAnswer(env.DB, a.person_id, lowDyad.dyad_id, { questionId: null, contentJson: '{"answer":"only-1"}', sensitivityLabel: 'normal' });

    // readyDyad has 2 entries
    await insertVaultAnswer(env.DB, a.person_id, readyDyad.dyad_id, { questionId: null, contentJson: '{"answer":"entry-1"}', sensitivityLabel: 'normal' });
    await insertVaultAnswer(env.DB, c.person_id, readyDyad.dyad_id, { questionId: null, contentJson: '{"answer":"entry-2"}', sensitivityLabel: 'normal' });

    const picked = await pickNextDyadForAnalysis(env.DB);
    expect(picked?.dyad_id).toBe(readyDyad.dyad_id);
  });
});
