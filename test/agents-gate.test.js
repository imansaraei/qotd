import { describe, it, expect, vi, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { createPerson, createDyad, listGateLogs } from '../src/db/admin-db.js';
import { recordConsent, insertVaultAnswer, getActiveBriefForPerson, getLatestSharedView } from '../src/db/coach-db.js';
import { runAnalystForDyad } from '../src/agents/analyst.js';
import { replyAsCoach } from '../src/agents/coach.js';
import { resolveDyadApiKey } from '../src/agents/gemini.js';

afterEach(() => vi.restoreAllMocks());

describe('Task 3: Gemini 3.8 Flash client, Analyst, Output Gate, and Coach', () => {
  it('runs Analyst + Mode 1 Gate, rewriting a leaky brief before saving to briefs', async () => {
    const a = await createPerson(env.DB, { displayName: 'ایمان' });
    const b = await createPerson(env.DB, { displayName: 'طاهره' });
    const d = await createDyad(env.DB, { dyadType: 'couple', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });
    await insertVaultAnswer(env.DB, a.person_id, d.dyad_id, { questionId: null, contentJson: '{"answer":"امروز خوب بود"}', sensitivityLabel: 'normal' });
    await insertVaultAnswer(env.DB, b.person_id, d.dyad_id, { questionId: null, contentJson: '{"answer":"از خرید ماشین بدون مشورت ناراحتم"}', sensitivityLabel: 'high' });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const body = JSON.parse(init.body);
      expect(body.store).toBe(false);
      expect(body.model).toBe('gemini-3.5-flash-lite');
      // 1st call: Analyst; 2nd call: Gate Brief A (rewrites leak); 3rd: Gate Brief B; 4th: Gate Shared View
      if (body.system_instruction.includes('Relationship Analyst')) {
        return Response.json({
          status: 'completed',
          steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({
            model: { summary: 'تنش مالی پنهان', health_status: 'steady', dynamics: [], patterns: [], tensions: ['خرید ماشین'], goals: [], emergent_tags: ['financial_autonomy'] },
            brief_a: { status_note: 'طاهره از خرید ماشین ناراحت است', focus_areas: ['مشورت مالی'], suggested_actions: ['قبل از خرید بزرگ مشورت کن'], tone_guidance: 'همدلانه' },
            brief_b: { status_note: 'فضای گفتگو باز است', focus_areas: ['بیان نیاز'], suggested_actions: ['احساست را آرام بگو'], tone_guidance: 'حمایتی' },
            shared_view: { pulse_summary: 'رو به رشد', broad_trends: ['همراهی روزمره'], shared_goals: ['هماهنگی بیشتر'], joint_suggestions: ['گفتگوی هفتگی'] },
          }) }] }],
        });
      }
      if (body.input.includes('خرید ماشین')) {
        return Response.json({
          status: 'completed',
          steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({
            decision: 'rewritten',
            reason: 'Removed partner-specific car complaint',
            leak_risk_score: 75,
            rewritten_content: { status_note: 'فرصت خوبی برای هم‌فکری در تصمیم‌های روزمره است', focus_areas: ['هم‌فکری در تصمیم‌ها'], suggested_actions: ['درباره برنامه‌های این هفته نظرخواهی کن'], tone_guidance: 'همدلانه' },
          }) }] }],
        });
      }
      return Response.json({
        status: 'completed',
        steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({
          decision: 'passed', reason: 'No leak', leak_risk_score: 5,
          rewritten_content: JSON.parse(body.input).draft,
        }) }] }],
      });
    });

    const res = await runAnalystForDyad(env, d.dyad_id, { force: true });
    expect(res.version).toBe(1);
    expect(fetchSpy).toHaveBeenCalledTimes(4);

    const briefA = await getActiveBriefForPerson(env.DB, a.person_id, d.dyad_id);
    expect(briefA.gate_status).toBe('rewritten');
    expect(JSON.stringify(briefA.content)).not.toContain('ماشین');

    const shared = await getLatestSharedView(env.DB, a.person_id, d.dyad_id);
    expect(shared.content.pulse_summary).toBe('رو به رشد');
  });

  it('deflects partner-fishing questions in live Coach chat and logs gate decision', async () => {
    const a = await createPerson(env.DB, { displayName: 'ایمان' });
    const b = await createPerson(env.DB, { displayName: 'طاهره' });
    const d = await createDyad(env.DB, { dyadType: 'couple', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });
    await recordConsent(env.DB, a.person_id, { consentVersion: 'v1', researchAccess: true });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        status: 'completed',
        steps: [{ type: 'model_output', content: [{ type: 'text', text: 'طاهره دیروز به من گفت که از دستت ناراحته.' }] }],
      })
    );

    const result = await replyAsCoach(env, {
      personId: a.person_id,
      dyadId: d.dyad_id,
      sessionId: null,
      userMessage: 'طاهره راجع به من چی بهت گفته؟',
    });

    expect(result.gate_status).toBe('rewritten');
    expect(result.reply).toContain('هیچ دسترسی ندارم');
    expect(result.reply).not.toContain('گفت که از دستت ناراحته');

    const logs = await listGateLogs(env.DB);
    expect(logs.some((l) => l.target_type === 'coach_message' && l.decision === 'rewritten')).toBe(true);
  });

  it('resolves dyad api key from D1 dyads table before env fallback', async () => {
    const a = await createPerson(env.DB, { displayName: 'علی' });
    const b = await createPerson(env.DB, { displayName: 'مریم' });
    const d = await createDyad(env.DB, { dyadType: 'colleagues', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });

    // Without key set, falls back to env.GEMINI_API_KEY
    expect(await resolveDyadApiKey(env, d.dyad_id)).toBe('test-gemini-key');

    // With key set on dyad in DB, returns dyad key
    await env.DB.prepare('UPDATE dyads SET api_key = ? WHERE dyad_id = ?').bind('AIzaDyadSpecificKey', d.dyad_id).run();
    expect(await resolveDyadApiKey(env, d.dyad_id)).toBe('AIzaDyadSpecificKey');
  });
});
