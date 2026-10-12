import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { call, addQuestion, addAnswer, loginCookie } from './helpers.js';

const person = { device_id: 'device-1', user_name: ' مریم ', partner_name: 'علی' };

async function scaleQuestion() {
  return addQuestion({
    text: 'به رابطه با {پارتنر} چه نمره‌ای میدی؟',
    answer_type: 'scale',
    follow_ups: [{ text: 'چرا؟' }, { text: '{پارتنر} چی کار کنه؟', max_score: 4 }],
  });
}

async function followUpIds(questionId) {
  const { results } = await env.DB
    .prepare('SELECT id FROM follow_ups WHERE question_id = ? ORDER BY position')
    .bind(questionId)
    .all();
  return results.map((r) => r.id);
}

const countAnswers = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM answers').first()).n;

describe('GET /api/question', () => {
  it('returns 404 when no question is active', async () => {
    await addQuestion({ text: 'غیرفعال', active: 0 });
    const r = await call('/api/question');
    expect(r.status).toBe(404);
    expect(r.data.error).toBeTypeOf('string');
  });

  it('returns an active question with raw text and ordered follow-ups', async () => {
    await addQuestion({ text: 'غیرفعال', active: 0 });
    const id = await addQuestion({ text: 'از {پارتنر} بگو', follow_ups: [{ text: 'اول' }, { text: 'دوم' }] });
    const r = await call('/api/question');
    expect(r.status).toBe(200);
    expect(r.data.question).toMatchObject({ id, text: 'از {پارتنر} بگو', answer_type: 'text' });
    expect(r.data.question.follow_ups.map((f) => f.text)).toEqual(['اول', 'دوم']);
  });

  it('does not repeat the excluded question', async () => {
    const a = await addQuestion({ text: 'الف' });
    const b = await addQuestion({ text: 'ب' });
    for (let i = 0; i < 5; i++) {
      expect((await call(`/api/question?exclude=${a}`)).data.question.id).toBe(b);
    }
  });
});

describe('POST /api/answers', () => {
  it('saves a filled snapshot with trimmed names and ordered follow-ups', async () => {
    const qid = await scaleQuestion();
    const [f1, f2] = await followUpIds(qid);
    const r = await call('/api/answers', {
      method: 'POST',
      body: { ...person, question_id: qid, answer: '3', follow_ups: [{ id: f1, answer: 'چون خوب بود' }, { id: f2, answer: 'بیشتر گوش بده' }] },
    });
    expect(r.status).toBe(201);
    const row = await env.DB.prepare('SELECT * FROM answers WHERE id = ?').bind(r.data.id).first();
    expect(row).toMatchObject({
      device_id: 'device-1',
      user_name: 'مریم',
      partner_name: 'علی',
      question_id: qid,
      question_text: 'به رابطه با علی چه نمره‌ای میدی؟',
      answer: '3',
    });
    expect(JSON.parse(row.follow_ups)).toEqual([
      { question: 'چرا؟', answer: 'چون خوب بود' },
      { question: 'علی چی کار کنه؟', answer: 'بیشتر گوش بده' },
    ]);
    expect(new Date(row.created_at).toISOString()).toBe(row.created_at);
  });

  it('skips the conditional follow-up for a score of 5', async () => {
    const qid = await scaleQuestion();
    const [f1, f2] = await followUpIds(qid);
    const base = { ...person, question_id: qid, answer: '5' };
    const ok = await call('/api/answers', { method: 'POST', body: { ...base, follow_ups: [{ id: f1, answer: 'عالی' }] } });
    expect(ok.status).toBe(201);
    const extra = await call('/api/answers', {
      method: 'POST',
      body: { ...base, follow_ups: [{ id: f1, answer: 'عالی' }, { id: f2, answer: 'هیچی' }] },
    });
    expect(extra.status).toBe(400);
  });

  it('rejects invalid submissions without saving anything', async () => {
    const qid = await scaleQuestion();
    const [f1, f2] = await followUpIds(qid);
    const valid = { ...person, question_id: qid, answer: '3', follow_ups: [{ id: f1, answer: 'الف' }, { id: f2, answer: 'ب' }] };
    const cases = [
      { answer: '   ' },
      { answer: '6' },
      { answer: 'x'.repeat(2001) },
      { follow_ups: [{ id: f1, answer: 'الف' }, { id: f2, answer: '  ' }] },
      { follow_ups: [{ id: f2, answer: 'ب' }, { id: f1, answer: 'الف' }] },
      { follow_ups: [{ id: f1, answer: 'الف' }] },
      { follow_ups: 'nope' },
      { user_name: 'ا'.repeat(41) },
      { partner_name: '' },
      { device_id: '' },
    ];
    for (const override of cases) {
      const r = await call('/api/answers', { method: 'POST', body: { ...valid, ...override } });
      expect(r.status, JSON.stringify(override)).toBe(400);
      expect(r.data.error).toBeTypeOf('string');
    }
    expect(await countAnswers()).toBe(0);
  });

  it('returns 404 for an unknown question and 400 for a non-JSON body', async () => {
    expect((await call('/api/answers', { method: 'POST', body: { ...person, question_id: 999, answer: 'x', follow_ups: [] } })).status).toBe(404);
    expect((await call('/api/answers', { method: 'POST', raw: 'not json' })).status).toBe(400);
  });

  it('keeps an answer when its question is deleted', async () => {
    const qid = await addQuestion({ text: 'از {پارتنر} بگو' });
    const r = await call('/api/answers', { method: 'POST', body: { ...person, question_id: qid, answer: 'باشه', follow_ups: [] } });
    await env.DB.prepare('DELETE FROM questions WHERE id = ?').bind(qid).run();
    const row = await env.DB.prepare('SELECT question_id, question_text FROM answers WHERE id = ?').bind(r.data.id).first();
    expect(row).toEqual({ question_id: null, question_text: 'از علی بگو' });
  });

  it('answers 409 and saves nothing when the question was edited after it was loaded', async () => {
    const qid = await addQuestion({ text: 'سوال', follow_ups: [{ text: 'چرا؟' }] });
    const [oldId] = await followUpIds(qid);
    // Another question's follow-up takes the next id, so the re-inserted one cannot reuse the old id.
    await addQuestion({ text: 'دیگه', follow_ups: [{ text: 'x' }] });
    const cookie = await loginCookie();
    const edit = await call(`/api/admin/questions/${qid}`, {
      method: 'PUT', cookie,
      body: { text: 'سوال', answer_type: 'text', follow_ups: [{ text: 'چرا؟ (ویرایش‌شده)' }] },
    });
    expect(edit.status).toBe(200);
    expect(await followUpIds(qid)).not.toContain(oldId);
    const r = await call('/api/answers', {
      method: 'POST',
      body: { ...person, question_id: qid, answer: 'جواب', follow_ups: [{ id: oldId, answer: 'چون' }] },
    });
    expect(r.status).toBe(409);
    expect(r.data.error).toBe('این سوال همین الان عوض شد. یه سوال دیگه جواب بده.');
    expect(await countAnswers()).toBe(0);
  });
});

describe('GET /api/answers/mine', () => {
  it("returns only this device's answers, newest first", async () => {
    await addAnswer({ device_id: 'd1', user_name: 'مریم', partner_name: 'علی', answer: 'قدیمی', created_at: '2026-10-01T10:00:00.000Z' });
    await addAnswer({ device_id: 'd1', user_name: 'مریم', partner_name: 'علی', answer: 'جدید', created_at: '2026-10-02T10:00:00.000Z' });
    await addAnswer({ device_id: 'd2', user_name: 'سارا', partner_name: 'رضا', answer: 'غریبه' });
    const r = await call('/api/answers/mine?device=d1');
    expect(r.status).toBe(200);
    expect(r.data.answers.map((a) => a.answer)).toEqual(['جدید', 'قدیمی']);
    expect(r.data.answers[0].follow_ups).toEqual([]);
  });

  it('requires a device id', async () => {
    expect((await call('/api/answers/mine')).status).toBe(400);
  });
});
