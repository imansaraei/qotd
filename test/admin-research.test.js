import { describe, it, expect, vi, afterEach } from 'vitest';
import { call, loginCookie } from './helpers.js';

afterEach(() => vi.restoreAllMocks());

describe('Task 5: Admin & Research 5-tab routes', () => {
  it('creates people & dyads, triggers analyst, reads pseudonymous vault, and saves annotations', async () => {
    const cookie = await loginCookie();

    const p1 = await call('/api/admin/people', { method: 'POST', cookie, body: { display_name: 'ایمان' } });
    const p2 = await call('/api/admin/people', { method: 'POST', cookie, body: { display_name: 'طاهره' } });
    expect(p1.status).toBe(201);
    expect(p1.data.invite_code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    const dyad = await call('/api/admin/dyads', {
      method: 'POST', cookie,
      body: { dyad_type: 'couple', person_a_id: p1.data.person_id, role_a: 'user', person_b_id: p2.data.person_id, role_b: 'partner', assigned_admin_id: 1 },
    });
    expect(dyad.status).toBe(201);

    const overview = await call('/api/admin/overview', { cookie });
    expect(overview.status).toBe(200);
    expect(overview.data.dyads[0].has_api_key).toBe(true);

    // Seed consent and a vault entry via user API, then trigger analyst and inspect models & gate logs
    const loginA = await call('/api/auth/invite', { method: 'POST', body: { invite_code: p1.data.invite_code } });
    const userCookieA = loginA.headers.get('set-cookie').split(';')[0];
    await call('/api/me/consent', { method: 'POST', cookie: userCookieA, body: { consent_version: 'v1', research_access: true } });

    const q = await call('/api/admin/questions', {
      method: 'POST', cookie,
      body: { text: 'سوال پژوهشی زوج', category: 'conflict', dyad_type: 'couple', answer_type: 'text', active: true, follow_ups: [] },
    });
    expect(q.status).toBe(201);

    await call('/api/me/answers', {
      method: 'POST', cookie: userCookieA,
      body: { dyad_id: dyad.data.dyad_id, question_id: q.data.id, answer: 'ترجیح میدم درباره پول حرف نزنیم', follow_ups: [] },
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      output_text: JSON.stringify({
        model: {
          summary: 'الگوی احتیاط در گفتگوی مالی',
          health_status: 'steady',
          dynamics: ['همدلی بالا'],
          patterns: ['اجتناب از موضوع مالی'],
          tensions: ['عدم قطعیت بودجه'],
          goals: ['گفتگوی آرام هفتگی'],
          emergent_tags: ['financial_avoidance'],
        },
        brief_a: { status_note: 'آرام', focus_areas: ['شفافیت'], suggested_actions: ['گام کوچک'], tone_guidance: 'گرم' },
        brief_b: { status_note: 'آرام', focus_areas: ['گوش دادن'], suggested_actions: ['سوال باز'], tone_guidance: 'حمایت‌گر' },
        shared_view: { pulse_summary: 'رو به رشد', broad_trends: ['همراهی'], shared_goals: ['آرامش'], joint_suggestions: ['قدم زدن'] },
        decision: 'passed',
        reason: 'ایمن و بدون نشت',
        leak_risk_score: 0,
      }),
    }), { status: 200 }));

    const analyzed = await call(`/api/admin/dyads/${dyad.data.dyad_id}/analyze`, { method: 'POST', cookie });
    expect(analyzed.status).toBe(200);
    expect(analyzed.data.version).toBe(1);

    const models = await call(`/api/admin/models?dyad_id=${dyad.data.dyad_id}`, { cookie });
    expect(models.status).toBe(200);
    expect(models.data.models).toHaveLength(1);
    expect(models.data.models[0].dyad_pseudonym).toBe(`D-${dyad.data.dyad_id}`);
    expect(models.data.briefs).toHaveLength(2);
    expect(models.data.shared_views).toHaveLength(1);

    const gateLogs = await call('/api/admin/gate-logs', { cookie });
    expect(gateLogs.status).toBe(200);
    expect(gateLogs.data.logs.length).toBeGreaterThanOrEqual(3);

    const ann = await call('/api/admin/research/annotations', {
      method: 'POST', cookie,
      body: { dyad_id: dyad.data.dyad_id, note: 'الگوی اجتناب از تعارض مالی', tags: ['financial_avoidance', 'soft_startup'] },
    });
    expect(ann.status).toBe(201);

    await call('/api/chat/messages', {
      method: 'POST', cookie: userCookieA,
      body: { dyad_id: dyad.data.dyad_id, message: 'درباره بودجه کمی مضطربم' },
    });

    const vault = await call(`/api/admin/research/vault?dyad_id=${dyad.data.dyad_id}`, { cookie });
    expect(vault.status).toBe(200);
    expect(vault.data.entries).toHaveLength(2);
    expect(vault.data.entries[0].pseudonym).toBe(`P-${p1.data.person_id}`);
    expect(vault.data.entries[0].person_label).toBe(`P-${p1.data.person_id}`);
    expect(vault.data.entries[0].dyad_label).toBe(`D-${dyad.data.dyad_id}`);
    expect(Array.isArray(vault.data.coach_messages)).toBe(true);
    expect(vault.data.coach_messages).toHaveLength(1);
    expect(vault.data.coach_messages[0].person_label).toBe(`P-${p1.data.person_id}`);
    expect(vault.data.coach_messages[0].dyad_label).toBe(`D-${dyad.data.dyad_id}`);
    expect(vault.data.annotations).toHaveLength(1);
  });

  it('updates and clears custom per-dyad Gemini API key via admin API', async () => {
    const cookie = await loginCookie();
    const p1 = await call('/api/admin/people', { method: 'POST', cookie, body: { display_name: 'رضا' } });
    const p2 = await call('/api/admin/people', { method: 'POST', cookie, body: { display_name: 'مینا' } });
    const dyad = await call('/api/admin/dyads', {
      method: 'POST', cookie,
      body: { dyad_type: 'friends', person_a_id: p1.data.person_id, role_a: 'user', person_b_id: p2.data.person_id, role_b: 'partner' },
    });

    const setRes = await call(`/api/admin/dyads/${dyad.data.dyad_id}/api-key`, {
      method: 'POST',
      cookie,
      body: { api_key: 'AIzaSyDyadSecret12345' },
    });
    expect(setRes.status).toBe(200);
    expect(setRes.data.has_custom_api_key).toBe(true);
    expect(setRes.data.api_key_masked).toBe('AIza••••2345');

    const overview = await call('/api/admin/overview', { cookie });
    const found = overview.data.dyads.find((d) => d.dyad_id === dyad.data.dyad_id);
    expect(found.has_custom_api_key).toBe(true);
    expect(found.api_key_masked).toBe('AIza••••2345');

    const clearRes = await call(`/api/admin/dyads/${dyad.data.dyad_id}/api-key`, {
      method: 'POST',
      cookie,
      body: { api_key: '' },
    });
    expect(clearRes.status).toBe(200);
    expect(clearRes.data.has_custom_api_key).toBe(false);
    expect(clearRes.data.api_key_masked).toBeNull();
  });
});
