import { json, fail, readJson } from '../http.js';
import { isAdmin, checkPassword, createSessionCookie, clearSessionCookie } from '../auth.js';
import { parseQuestionInput } from '../validate.js';
import { listQuestions, createQuestion, updateQuestion, deleteQuestion, listAnswers, listPeople } from '../db.js';
import { pushConfigured, sendTestReminder, PUSH_UNAVAILABLE } from '../push.js';

const requireAdmin = async ({ request, env }) =>
  (await isAdmin(request, env.SESSION_SECRET)) ? null : fail(401, 'اول وارد شو.');

export const adminRoutes = [
  { method: 'POST', pattern: /^\/api\/admin\/login$/, handler: login },
  { method: 'POST', pattern: /^\/api\/admin\/logout$/, handler: logout },
  { method: 'GET', pattern: /^\/api\/admin\/questions$/, guard: requireAdmin, handler: getQuestions },
  { method: 'POST', pattern: /^\/api\/admin\/questions$/, guard: requireAdmin, handler: postQuestion },
  { method: 'PUT', pattern: /^\/api\/admin\/questions\/(\d+)$/, guard: requireAdmin, handler: putQuestion },
  { method: 'DELETE', pattern: /^\/api\/admin\/questions\/(\d+)$/, guard: requireAdmin, handler: removeQuestion },
  { method: 'GET', pattern: /^\/api\/admin\/answers$/, guard: requireAdmin, handler: getAnswers },
  { method: 'POST', pattern: /^\/api\/admin\/push\/test$/, guard: requireAdmin, handler: testPush },
];

async function login({ request, env }) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return fail(500, 'رمز ادمین هنوز تنظیم نشده.');
  const body = await readJson(request);
  if (!(await checkPassword(body?.password, env.ADMIN_PASSWORD, env.SESSION_SECRET))) return fail(401, 'رمز اشتباهه.');
  return json({ ok: true }, 200, { 'set-cookie': await createSessionCookie(env.SESSION_SECRET) });
}

async function logout() {
  return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie });
}

async function getQuestions({ env }) {
  return json({ questions: await listQuestions(env.DB) });
}

async function postQuestion({ request, env }) {
  const input = parseQuestionInput(await readJson(request));
  if (input.error) return fail(400, input.error);
  return json({ id: await createQuestion(env.DB, input.value) }, 201);
}

async function putQuestion({ request, env, params }) {
  const input = parseQuestionInput(await readJson(request));
  if (input.error) return fail(400, input.error);
  if (!(await updateQuestion(env.DB, Number(params[0]), input.value))) return fail(404, 'این سوال پیدا نشد.');
  return json({ ok: true });
}

async function removeQuestion({ env, params }) {
  if (!(await deleteQuestion(env.DB, Number(params[0])))) return fail(404, 'این سوال پیدا نشد.');
  return json({ ok: true });
}

async function getAnswers({ env, url }) {
  const person = url.searchParams.get('person') || undefined;
  const sort = url.searchParams.get('sort') === 'asc' ? 'asc' : 'desc';
  const [answers, people] = await Promise.all([listAnswers(env.DB, { person, sort }), listPeople(env.DB)]);
  return json({ answers, people });
}

async function testPush({ request, env }) {
  if (!pushConfigured(env)) return fail(503, PUSH_UNAVAILABLE);
  const body = await readJson(request);
  const deviceId = typeof body?.device_id === 'string' ? body.device_id.trim() : '';
  if (!deviceId || deviceId.length > 64) return fail(400, 'شناسه دستگاه نامعتبره.');
  return json(await sendTestReminder(env, deviceId));
}
