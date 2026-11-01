import { describe, it, expect, vi, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { call } from './helpers.js';
import { createPerson, createDyad, createQuestion } from '../src/db/admin-db.js';

afterEach(() => vi.restoreAllMocks());

describe('Task 4: User invite login, consent gate, daily answer, chat, and dashboard routes', () => {
  it('enforces invite login, consent gate, dyad membership, and saves daily answers & chat', async () => {
    const a = await createPerson(env.DB, { displayName: 'ایمان' });
    const b = await createPerson(env.DB, { displayName: 'طاهره' });
    const c = await createPerson(env.DB, { displayName: 'محمد' });
    const d1 = await createDyad(env.DB, { dyadType: 'couple', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });
    const d2 = await createDyad(env.DB, { dyadType: 'friends', personAId: b.person_id, roleA: 'user', personBId: c.person_id, roleB: 'partner' });
    const qId = await createQuestion(env.DB, {
      text: 'امروز از ۱ تا ۵ به رابطه‌ات با {پارتنر} چه امتیازی میدی؟',
      category: 'pulse', dyad_type: 'couple', answer_type: 'scale', active: true,
      follow_ups: [{ text: 'چرا؟', max_score: null }],
    });

    // 1. Login with invite_code
    const loginRes = await call('/api/auth/invite', { method: 'POST', body: { invite_code: a.invite_code } });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];

    // 2. Blocked before consent (Review Focus #1)
    const preConsent = await call('/api/me/answers', {
      method: 'POST', cookie,
      body: { dyad_id: d1.dyad_id, question_id: qId, answer: '5', follow_ups: [] },
    });
    expect(preConsent.status).toBe(403);

    // 3. Submit consent
    const consentRes = await call('/api/me/consent', {
      method: 'POST', cookie, body: { research_access: true },
    });
    expect(consentRes.status).toBe(201);

    // 4. Blocked on non-member dyad (Review Focus #2)
    const wrongDyad = await call(`/api/dashboard?dyad_id=${d2.dyad_id}`, { cookie });
    expect(wrongDyad.status).toBe(403);

    // 5. Fetch daily question & submit answer
    const qRes = await call(`/api/me/question?dyad_id=${d1.dyad_id}`, { cookie });
    expect(qRes.status).toBe(200);
    const fuId = qRes.data.question.follow_ups[0].id;

    const ansRes = await call('/api/me/answers', {
      method: 'POST', cookie,
      body: { dyad_id: d1.dyad_id, question_id: qId, answer: '4', follow_ups: [{ id: fuId, answer: 'خوب بود' }] },
    });
    expect(ansRes.status).toBe(201);

    // 6. Send chat message to Coach
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        status: 'completed',
        steps: [{ type: 'model_output', content: [{ type: 'text', text: 'خوشحالم که روز خوبی داشتی. چه چیزی بیشتر کمکت کرد؟' }] }],
      })
    );
    const chatRes = await call('/api/chat/messages', {
      method: 'POST', cookie,
      body: { dyad_id: d1.dyad_id, message: 'امروز با هم پیاده‌روی کردیم' },
    });
    expect(chatRes.status).toBe(201);
    expect(chatRes.data.reply).toContain('خوشحالم');

    // 7. Fetch chat thread, private vault, profile, dashboard, and logout
    const threadRes = await call(`/api/chat/messages?dyad_id=${d1.dyad_id}&session_id=${chatRes.data.session_id}`, { cookie });
    expect(threadRes.status).toBe(200);
    expect(threadRes.data.messages).toHaveLength(2);

    const vaultRes = await call(`/api/me/vault?dyad_id=${d1.dyad_id}`, { cookie });
    expect(vaultRes.status).toBe(200);
    expect(vaultRes.data.entries).toHaveLength(2);

    const meRes = await call('/api/me', { cookie });
    expect(meRes.status).toBe(200);
    expect(meRes.data.person.display_name).toBe('ایمان');
    expect(meRes.data.consent.research_access).toBe(true);

    const dashRes = await call(`/api/dashboard?dyad_id=${d1.dyad_id}`, { cookie });
    expect(dashRes.status).toBe(200);
    expect(dashRes.data).toEqual({ brief: null, shared_view: null });

    const logoutRes = await call('/api/auth/logout', { method: 'POST', cookie });
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('filters daily questions based on multiple dyad_types', async () => {
    const p1 = await createPerson(env.DB, { displayName: 'رضا' });
    const p2 = await createPerson(env.DB, { displayName: 'مهدی' });
    const dyadFriends = await createDyad(env.DB, { dyadType: 'friends', personAId: p1.person_id, roleA: 'user', personBId: p2.person_id, roleB: 'partner' });
    const dyadColleagues = await createDyad(env.DB, { dyadType: 'colleagues', personAId: p1.person_id, roleA: 'user', personBId: p2.person_id, roleB: 'partner' });

    // Question for friends and colleagues
    const qFriendsOnly = await createQuestion(env.DB, {
      text: 'سوال اختصاصی دوستان',
      category: 'general',
      dyad_types: 'friends',
      answer_type: 'text',
      active: true,
    });

    const loginRes = await call('/api/auth/invite', { method: 'POST', body: { invite_code: p1.invite_code } });
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];
    await call('/api/me/consent', { method: 'POST', cookie, body: { research_access: false } });

    // Friends dyad gets the friends question
    const resFriends = await call(`/api/me/question?dyad_id=${dyadFriends.dyad_id}`, { cookie });
    expect(resFriends.status).toBe(200);
    expect(resFriends.data.question.dyad_types).toBe('friends');

    // Clean up
    await env.DB.prepare('DELETE FROM daily_questions WHERE question_id = ?').bind(qFriendsOnly).run();
  });
});
