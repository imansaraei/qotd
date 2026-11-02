import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { call, addAnswer, loginCookie } from './helpers.js';
import { createSessionCookie } from '../src/auth.js';

const GUARDED = [
  ['GET', '/api/admin/overview'],
  ['GET', '/api/admin/me'],
  ['POST', '/api/admin/change-password'],
  ['POST', '/api/admin/people'],
  ['POST', '/api/admin/dyads'],
  ['DELETE', '/api/admin/dyads/1'],
  ['POST', '/api/admin/dyads/1/assign'],
  ['POST', '/api/admin/dyads/1/api-key'],
  ['POST', '/api/admin/dyads/1/analyze'],
  ['GET', '/api/admin/questions'],
  ['POST', '/api/admin/questions'],
  ['PUT', '/api/admin/questions/1'],
  ['DELETE', '/api/admin/questions/1'],
  ['GET', '/api/admin/models?dyad_id=1'],
  ['GET', '/api/admin/research/vault?dyad_id=1'],
  ['POST', '/api/admin/research/annotations'],
  ['GET', '/api/admin/gate-logs'],
  ['GET', '/api/admin/answers'],
  ['POST', '/api/admin/push/test'],
];

const scaleInput = {
  text: 'نمره به {پارتنر}؟',
  answer_type: 'scale',
  active: true,
  follow_ups: [{ text: 'چرا؟', max_score: null }, { text: 'چی کار کنه؟', max_score: 4 }],
};

describe('admin auth', () => {
  it('rejects every admin route without a session', async () => {
    for (const [method, path] of GUARDED) {
      const body = method === 'POST' || method === 'PUT' ? scaleInput : undefined;
      expect((await call(path, { method, body })).status, `${method} ${path}`).toBe(401);
    }
  });

  it('rejects forged and expired sessions', async () => {
    expect((await call('/api/admin/questions', { cookie: 'qotd_admin=9999999999.forged' })).status).toBe(401);
    const expired = await createSessionCookie(env.SESSION_SECRET, Date.now() - 31 * 24 * 3600 * 1000);
    expect((await call('/api/admin/questions', { cookie: expired.split(';')[0] })).status).toBe(401);
  });

  it('rejects a wrong password without setting a cookie', async () => {
    const r = await call('/api/admin/login', { method: 'POST', body: { password: 'nope' } });
    expect(r.status).toBe(401);
    expect(r.headers.get('set-cookie')).toBeNull();
  });

  it('sets a secure 30-day session cookie on login and clears it on logout', async () => {
    const r = await call('/api/admin/login', { method: 'POST', body: { password: 'test-password' } });
    expect(r.status).toBe(200);
    const cookie = r.headers.get('set-cookie');
    expect(cookie).toMatch(/^qotd_admin=\d+\.[\w-]+;/);
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Max-Age=2592000', 'Path=/']) expect(cookie).toContain(part);
    expect((await call('/api/admin/questions', { cookie: cookie.split(';')[0] })).status).toBe(200);

    const out = await call('/api/admin/logout', { method: 'POST' });
    expect(out.status).toBe(200);
    expect(out.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('fails closed when the secrets are not configured', async () => {
    const unconfigured = { ...env, ADMIN_PASSWORD: undefined, SESSION_SECRET: undefined, DB: env.DB };
    expect((await call('/api/admin/login', { method: 'POST', body: { password: '' }, env: unconfigured })).status).toBe(500);
    const cookie = await loginCookie();
    expect((await call('/api/admin/questions', { cookie, env: unconfigured })).status).toBe(401);
  });
});

describe('admin questions', () => {
  it('creates, lists, updates and deletes a question', async () => {
    const cookie = await loginCookie();
    const created = await call('/api/admin/questions', { method: 'POST', cookie, body: scaleInput });
    expect(created.status).toBe(201);
    const { id } = created.data;

    let [question] = (await call('/api/admin/questions', { cookie })).data.questions;
    expect(question).toMatchObject({ id, text: 'نمره به {پارتنر}؟', answer_type: 'scale', active: true });
    expect(question.follow_ups.map((f) => [f.text, f.max_score])).toEqual([['چرا؟', null], ['چی کار کنه؟', 4]]);

    const updated = await call(`/api/admin/questions/${id}`, {
      method: 'PUT',
      cookie,
      body: { text: 'سوال متنی', answer_type: 'text', active: false, follow_ups: [{ text: 'تکمیلی', max_score: 3 }] },
    });
    expect(updated.status).toBe(200);
    [question] = (await call('/api/admin/questions', { cookie })).data.questions;
    expect(question).toMatchObject({ text: 'سوال متنی', answer_type: 'text', active: false });
    // max_score only applies to scale questions, so it is dropped for a text question.
    expect(question.follow_ups.map((f) => [f.text, f.max_score])).toEqual([['تکمیلی', null]]);

    expect((await call(`/api/admin/questions/${id}`, { method: 'DELETE', cookie })).status).toBe(200);
    expect((await call('/api/admin/questions', { cookie })).data.questions).toEqual([]);
  });

  it('returns 404 when updating or deleting an unknown question', async () => {
    const cookie = await loginCookie();
    expect((await call('/api/admin/questions/9999', { method: 'PUT', cookie, body: scaleInput })).status).toBe(404);
    expect((await call('/api/admin/questions/9999', { method: 'DELETE', cookie })).status).toBe(404);
  });

  it('validates question input', async () => {
    const cookie = await loginCookie();
    const cases = [
      { text: '  ' },
      { text: 'x'.repeat(501) },
      { answer_type: 'choice' },
      { follow_ups: 'nope' },
      { follow_ups: [{ text: ' ' }] },
      { follow_ups: [{ text: 'چرا؟', max_score: 7 }] },
    ];
    for (const override of cases) {
      const r = await call('/api/admin/questions', { method: 'POST', cookie, body: { ...scaleInput, ...override } });
      expect(r.status, JSON.stringify(override)).toBe(400);
      expect(r.data.error).toBeTypeOf('string');
    }
    expect((await call('/api/admin/questions', { cookie })).data.questions).toEqual([]);
  });

  it('supports questions targeting specific dyad_types via checkboxes', async () => {
    const cookie = await loginCookie();
    const created = await call('/api/admin/questions', {
      method: 'POST',
      cookie,
      body: {
        text: 'سوال اختصاصی زوج و دوستان',
        answer_type: 'text',
        dyad_types: ['couple', 'friends'],
      },
    });
    expect(created.status).toBe(201);
    const { id } = created.data;

    const listRes = await call('/api/admin/questions', { cookie });
    const q = listRes.data.questions.find((item) => item.id === id);
    expect(q.dyad_types).toBe('couple,friends');
    expect(q.dyad_types_list).toEqual(['couple', 'friends']);

    // Clean up
    await call(`/api/admin/questions/${id}`, { method: 'DELETE', cookie });
  });
});

describe('admin dyads', () => {
  it('creates and deletes a dyad', async () => {
    const cookie = await loginCookie();
    const pA = (await call('/api/admin/people', { method: 'POST', cookie, body: { display_name: 'آلیس' } })).data;
    const pB = (await call('/api/admin/people', { method: 'POST', cookie, body: { display_name: 'باب' } })).data;

    const dyadRes = await call('/api/admin/dyads', {
      method: 'POST',
      cookie,
      body: { dyad_type: 'friends', person_a_id: pA.person_id, person_b_id: pB.person_id },
    });
    expect(dyadRes.status).toBe(201);
    const { dyad_id: dyadId } = dyadRes.data;

    const overviewBefore = (await call('/api/admin/overview', { cookie })).data;
    expect(overviewBefore.dyads.some((d) => d.dyad_id === dyadId)).toBe(true);

    const delRes = await call(`/api/admin/dyads/${dyadId}`, { method: 'DELETE', cookie });
    expect(delRes.status).toBe(200);
    expect(delRes.data.ok).toBe(true);

    const overviewAfter = (await call('/api/admin/overview', { cookie })).data;
    expect(overviewAfter.dyads.some((d) => d.dyad_id === dyadId)).toBe(false);
  });

  it('supports 3 admin users (Iman, Fatemeh, Mohammad), first-time password change, dyad assignment permissions, and vault isolation', async () => {
    // 1. Log in with initial credentials for Iman, Fatemeh, Mohammad
    const loginIman = await call('/api/admin/login', { method: 'POST', body: { username: 'iman', password: 'Iman' } });
    expect(loginIman.status).toBe(200);
    expect(loginIman.data.admin).toMatchObject({ username: 'iman', display_name: 'Iman', must_change_password: true });
    const cookieIman = loginIman.headers.get('set-cookie').split(';')[0];

    const loginFatemeh = await call('/api/admin/login', { method: 'POST', body: { username: 'Fatemeh', password: 'Fatemeh' } });
    expect(loginFatemeh.status).toBe(200);
    expect(loginFatemeh.data.admin).toMatchObject({ username: 'fatemeh', display_name: 'Fatemeh', must_change_password: true });
    const cookieFatemeh = loginFatemeh.headers.get('set-cookie').split(';')[0];

    const loginMohammad = await call('/api/admin/login', { method: 'POST', body: { username: 'mohammad', password: 'Mohammad' } });
    expect(loginMohammad.status).toBe(200);
    expect(loginMohammad.data.admin).toMatchObject({ username: 'mohammad', display_name: 'Mohammad', must_change_password: true });
    const cookieMohammad = loginMohammad.headers.get('set-cookie').split(';')[0];

    // Invalid login
    expect((await call('/api/admin/login', { method: 'POST', body: { username: 'iman', password: 'wrong' } })).status).toBe(401);
    expect((await call('/api/admin/login', { method: 'POST', body: { username: 'unknown', password: 'any' } })).status).toBe(401);

    // 2. Change password on first login for Fatemeh
    const changePassRes = await call('/api/admin/change-password', {
      method: 'POST',
      cookie: cookieFatemeh,
      body: { new_password: 'FatemehNewPass123' },
    });
    expect(changePassRes.status).toBe(200);

    // Verify Fatemeh can log in with new password and must_change_password is now false
    const loginFatemehNew = await call('/api/admin/login', { method: 'POST', body: { username: 'fatemeh', password: 'FatemehNewPass123' } });
    expect(loginFatemehNew.status).toBe(200);
    expect(loginFatemehNew.data.admin.must_change_password).toBe(false);

    // 3. Create Dyad and test assignment rules
    const pA = (await call('/api/admin/people', { method: 'POST', cookie: cookieIman, body: { display_name: 'سارا' } })).data;
    const pB = (await call('/api/admin/people', { method: 'POST', cookie: cookieIman, body: { display_name: 'دارا' } })).data;
    const dyad = (await call('/api/admin/dyads', {
      method: 'POST',
      cookie: cookieIman,
      body: { dyad_type: 'couple', person_a_id: pA.person_id, person_b_id: pB.person_id },
    })).data;

    // Consent and an answer so vault has data
    await env.DB.prepare('INSERT INTO consents (person_id, consent_version, research_access, agreed_at) VALUES (?, ?, 1, ?)')
      .bind(pA.person_id, 'v1', new Date().toISOString()).run();
    await env.DB.prepare("INSERT INTO vault_entries (person_id, dyad_id, source, content, sensitivity_label, created_at) VALUES (?, ?, 'daily_answer', ?, 'normal', ?)")
      .bind(pA.person_id, dyad.dyad_id, JSON.stringify({ question_text: 'چطوری؟', answer: 'خوبم' }), new Date().toISOString()).run();

    // Initially unassigned: neither Fatemeh nor Mohammad sees vault entries
    const vaultUnassigned = await call(`/api/admin/research/vault?dyad_id=${dyad.dyad_id}`, { cookie: cookieFatemeh });
    expect(vaultUnassigned.data.can_view_vault).toBe(false);
    expect(vaultUnassigned.data.entries).toEqual([]);

    // Fatemeh assigns dyad to herself (allowed because unassigned)
    const assignToFatemeh = await call(`/api/admin/dyads/${dyad.dyad_id}/assign`, {
      method: 'POST',
      cookie: cookieFatemeh,
      body: { admin_user_id: 2 },
    });
    expect(assignToFatemeh.status).toBe(200);

    // Now Fatemeh CAN see the vault entries
    const vaultFatemeh = await call(`/api/admin/research/vault?dyad_id=${dyad.dyad_id}`, { cookie: cookieFatemeh });
    expect(vaultFatemeh.data.can_view_vault).toBe(true);
    expect(vaultFatemeh.data.entries).toHaveLength(1);

    // Mohammad CANNOT see the vault entries (hidden)
    const vaultMohammad = await call(`/api/admin/research/vault?dyad_id=${dyad.dyad_id}`, { cookie: cookieMohammad });
    expect(vaultMohammad.data.can_view_vault).toBe(false);
    expect(vaultMohammad.data.entries).toEqual([]);

    // Mohammad tries to steal / reassign the dyad: 403 Forbidden!
    const stealAttempt = await call(`/api/admin/dyads/${dyad.dyad_id}/assign`, {
      method: 'POST',
      cookie: cookieMohammad,
      body: { admin_user_id: 3 },
    });
    expect(stealAttempt.status).toBe(403);

    // But research annotations are visible and submittable by all admins!
    const annRes = await call('/api/admin/research/annotations', {
      method: 'POST',
      cookie: cookieMohammad,
      body: { dyad_id: dyad.dyad_id, note: 'مشاهده محمد', tags: ['tag1'] },
    });
    expect(annRes.status).toBe(201);

    const vaultNotesFatemeh = await call(`/api/admin/research/vault?dyad_id=${dyad.dyad_id}`, { cookie: cookieFatemeh });
    expect(vaultNotesFatemeh.data.annotations.some((a) => a.note === 'مشاهده محمد')).toBe(true);

    const vaultNotesMohammad = await call(`/api/admin/research/vault?dyad_id=${dyad.dyad_id}`, { cookie: cookieMohammad });
    expect(vaultNotesMohammad.data.annotations.some((a) => a.note === 'مشاهده محمد')).toBe(true);

    // Only assigned admin (Fatemeh) can reassign: Fatemeh reassigns to Mohammad
    const reassignRes = await call(`/api/admin/dyads/${dyad.dyad_id}/assign`, {
      method: 'POST',
      cookie: cookieFatemeh,
      body: { admin_user_id: 3 },
    });
    expect(reassignRes.status).toBe(200);

    // Now Mohammad CAN see vault, and Fatemeh CANNOT
    const vaultMohammadAfter = await call(`/api/admin/research/vault?dyad_id=${dyad.dyad_id}`, { cookie: cookieMohammad });
    expect(vaultMohammadAfter.data.can_view_vault).toBe(true);
    expect(vaultMohammadAfter.data.entries).toHaveLength(1);

    const vaultFatemehAfter = await call(`/api/admin/research/vault?dyad_id=${dyad.dyad_id}`, { cookie: cookieFatemeh });
    expect(vaultFatemehAfter.data.can_view_vault).toBe(false);
    expect(vaultFatemehAfter.data.entries).toEqual([]);
  });
});

describe('admin answers', () => {
  it('lists answers filtered by person and sorted by date, with the people list', async () => {
    await addAnswer({ user_name: 'مریم', partner_name: 'علی', answer: 'یک', created_at: '2026-10-01T08:00:00.000Z' });
    await addAnswer({ user_name: 'علی', partner_name: 'مریم', answer: 'دو', created_at: '2026-10-03T08:00:00.000Z' });
    await addAnswer({ user_name: 'سارا', partner_name: 'رضا', answer: 'سه', created_at: '2026-10-02T08:00:00.000Z' });
    const cookie = await loginCookie();

    const all = await call('/api/admin/answers', { cookie });
    expect(all.data.answers.map((a) => a.answer)).toEqual(['دو', 'سه', 'یک']);
    expect(all.data.people).toEqual(['رضا', 'سارا', 'علی', 'مریم'].sort());

    const ali = await call(`/api/admin/answers?person=${encodeURIComponent('علی')}&sort=asc`, { cookie });
    expect(ali.data.answers.map((a) => a.answer)).toEqual(['یک', 'دو']);
  });
});
