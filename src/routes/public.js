import { json, fail, readJson } from '../http.js';
import { pickQuestion } from '../../public/shared/questions.js';
import { buildAnswer } from '../validate.js';
import { listQuestions, getQuestion, insertAnswer, listAnswers } from '../db.js';

export const publicRoutes = [
  { method: 'GET', pattern: /^\/api\/question$/, handler: randomQuestion },
  { method: 'POST', pattern: /^\/api\/answers$/, handler: createAnswer },
  { method: 'GET', pattern: /^\/api\/answers\/mine$/, handler: myAnswers },
];

async function randomQuestion({ env, url }) {
  const exclude = Number(url.searchParams.get('exclude')) || null;
  const question = pickQuestion(await listQuestions(env.DB, { activeOnly: true }), exclude);
  if (!question) return fail(404, 'هنوز سوالی اضافه نشده.');
  const { id, text, answer_type, follow_ups } = question;
  return json({
    question: {
      id,
      text,
      answer_type,
      follow_ups: follow_ups.map((f) => ({ id: f.id, text: f.text, position: f.position, max_score: f.max_score })),
    },
  });
}

async function createAnswer({ request, env }) {
  const body = await readJson(request);
  if (!body) return fail(400, 'درخواست نامعتبره.');
  const question = await getQuestion(env.DB, Number(body.question_id));
  if (!question) return fail(404, 'این سوال دیگه وجود نداره.');
  const result = buildAnswer(question, body);
  if (result.stale) return fail(409, 'این سوال همین الان عوض شد. یه سوال دیگه جواب بده.');
  if (result.error) return fail(400, result.error);
  const { id } = await insertAnswer(env.DB, result.record);
  return json({ id }, 201);
}

async function myAnswers({ env, url }) {
  const deviceId = url.searchParams.get('device');
  if (!deviceId) return fail(400, 'شناسه دستگاه لازمه.');
  return json({ answers: await listAnswers(env.DB, { deviceId }) });
}
