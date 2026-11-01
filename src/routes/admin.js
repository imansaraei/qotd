import { json, fail, readJson } from '../http.js';
import { isAdmin, checkPassword, createSessionCookie, clearSessionCookie } from '../auth.js';
import { parseQuestionInput } from '../validate.js';
import {
  listQuestions as listLegacyQuestions,
  createQuestion as createLegacyQuestion,
  updateQuestion as updateLegacyQuestion,
  deleteQuestion as deleteLegacyQuestion,
  listAnswers,
  listPeople,
} from '../db.js';
import {
  createPerson,
  listPeopleAndDyads,
  createDyad,
  deleteDyad,
  updateDyadApiKey,
  listResearchVault,
  listRelationshipModels,
  listDyadBriefsAndSharedViews,
  createResearchAnnotation,
  listResearchAnnotations,
  listGateLogs,
  listQuestions as listDailyQuestions,
  createQuestion as createDailyQuestion,
  updateQuestion as updateDailyQuestion,
  deleteQuestion as deleteDailyQuestion,
} from '../db/admin-db.js';
import { runAnalystForDyad } from '../agents/analyst.js';
import { resolveDyadApiKey } from '../agents/gemini.js';
import { pushConfigured, sendTestReminder, PUSH_UNAVAILABLE } from '../push.js';

const requireAdmin = async ({ request, env }) =>
  (await isAdmin(request, env.SESSION_SECRET)) ? null : fail(401, 'اول وارد شو.');

export const adminRoutes = [
  { method: 'POST', pattern: /^\/api\/admin\/login$/, handler: login },
  { method: 'POST', pattern: /^\/api\/admin\/logout$/, handler: logout },
  { method: 'GET', pattern: /^\/api\/admin\/overview$/, guard: requireAdmin, handler: getOverview },
  { method: 'POST', pattern: /^\/api\/admin\/people$/, guard: requireAdmin, handler: postPerson },
  { method: 'POST', pattern: /^\/api\/admin\/dyads$/, guard: requireAdmin, handler: postDyad },
  { method: 'DELETE', pattern: /^\/api\/admin\/dyads\/(\d+)$/, guard: requireAdmin, handler: removeDyad },
  { method: 'POST', pattern: /^\/api\/admin\/dyads\/(\d+)\/api-key$/, guard: requireAdmin, handler: postDyadApiKey },
  { method: 'POST', pattern: /^\/api\/admin\/dyads\/(\d+)\/analyze$/, guard: requireAdmin, handler: postAnalyzeDyad },
  { method: 'GET', pattern: /^\/api\/admin\/questions$/, guard: requireAdmin, handler: getQuestions },
  { method: 'POST', pattern: /^\/api\/admin\/questions$/, guard: requireAdmin, handler: postQuestion },
  { method: 'PUT', pattern: /^\/api\/admin\/questions\/(\d+)$/, guard: requireAdmin, handler: putQuestion },
  { method: 'DELETE', pattern: /^\/api\/admin\/questions\/(\d+)$/, guard: requireAdmin, handler: removeQuestion },
  { method: 'GET', pattern: /^\/api\/admin\/models$/, guard: requireAdmin, handler: getModels },
  { method: 'GET', pattern: /^\/api\/admin\/research\/vault$/, guard: requireAdmin, handler: getResearchVault },
  { method: 'POST', pattern: /^\/api\/admin\/research\/annotations$/, guard: requireAdmin, handler: postResearchAnnotation },
  { method: 'GET', pattern: /^\/api\/admin\/gate-logs$/, guard: requireAdmin, handler: getGateLogs },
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

async function getOverview({ env }) {
  const { people, dyads } = await listPeopleAndDyads(env.DB);
  return json({
    people,
    dyads: dyads.map((d) => {
      const hasApiKey = Boolean(d.api_key || env?.[`GEMINI_KEY_DYAD_${d.dyad_id}`] || env?.GEMINI_API_KEY);
      const isCustom = Boolean(d.api_key);
      const maskedKey = d.api_key
        ? (d.api_key.length > 8 ? `${d.api_key.slice(0, 4)}••••${d.api_key.slice(-4)}` : '••••••••')
        : null;
      return {
        ...d,
        has_api_key: hasApiKey,
        has_custom_api_key: isCustom,
        api_key_masked: maskedKey,
      };
    }),
  });
}

async function postDyadApiKey({ request, env, params }) {
  const dyadId = Number(params[0]);
  const body = await readJson(request);
  const apiKey = typeof body?.api_key === 'string' ? body.api_key.trim() : null;
  await updateDyadApiKey(env.DB, { dyadId, apiKey: apiKey || null });
  const resolved = await resolveDyadApiKey(env, dyadId);
  return json({
    ok: true,
    dyad_id: dyadId,
    has_api_key: Boolean(resolved),
    has_custom_api_key: Boolean(apiKey),
    api_key_masked: apiKey ? (apiKey.length > 8 ? `${apiKey.slice(0, 4)}••••${apiKey.slice(-4)}` : '••••••••') : null,
  });
}

async function postPerson({ request, env }) {
  const body = await readJson(request);
  const displayName = typeof body?.display_name === 'string' ? body.display_name.trim() : '';
  if (!displayName || displayName.length > 80) return fail(400, 'نام نمایشی لازمه.');
  const email = typeof body?.email === 'string' && body.email.trim() ? body.email.trim() : null;
  const created = await createPerson(env.DB, { displayName, email });
  return json(created, 201);
}

async function postDyad({ request, env }) {
  const body = await readJson(request);
  const dyadType = body?.dyad_type;
  if (!['couple', 'manager_employee', 'colleagues', 'friends'].includes(dyadType)) {
    return fail(400, 'نوع رابطه نامعتبره.');
  }
  const personAId = Number(body?.person_a_id);
  const personBId = Number(body?.person_b_id);
  if (!Number.isInteger(personAId) || !Number.isInteger(personBId) || personAId === personBId) {
    return fail(400, 'دو نفر متفاوت باید انتخاب بشن.');
  }
  const roleA = body?.role_a === 'partner' ? 'partner' : 'user';
  const roleB = body?.role_b === 'user' ? 'user' : 'partner';
  const created = await createDyad(env.DB, { dyadType, personAId, roleA, personBId, roleB });
  return json(created, 201);
}

async function removeDyad({ env, params }) {
  const dyadId = Number(params[0]);
  if (!Number.isInteger(dyadId)) return fail(400, 'شناسه رابطه نامعتبره.');
  const result = await deleteDyad(env.DB, dyadId);
  return json(result);
}

async function postAnalyzeDyad({ env, params }) {
  const dyadId = Number(params[0]);
  if (!Number.isInteger(dyadId)) return fail(400, 'شناسه رابطه نامعتبره.');
  const result = await runAnalystForDyad(env, dyadId, { force: true });
  return json(result, 200);
}

async function getQuestions({ env, url }) {
  const dyadType = url.searchParams.get('dyad_type') || undefined;
  const daily = await listDailyQuestions(env.DB, { dyadType });
  if (daily.length > 0) {
    return json({ questions: daily });
  }
  const legacy = await listLegacyQuestions(env.DB);
  return json({
    questions: legacy.map((q) => ({
      ...q,
      question_id: q.id,
      category: q.category ?? 'general',
      dyad_type: q.dyad_type ?? 'all',
    })),
  });
}

async function postQuestion({ request, env }) {
  const input = parseQuestionInput(await readJson(request));
  if (input.error) return fail(400, input.error);
  const id = await createDailyQuestion(env.DB, input.value);
  await createLegacyQuestion(env.DB, input.value).catch(() => {});
  return json({ id, question_id: id }, 201);
}

async function putQuestion({ request, env, params }) {
  const input = parseQuestionInput(await readJson(request));
  if (input.error) return fail(400, input.error);
  const id = Number(params[0]);
  const [updatedDaily, updatedLegacy] = await Promise.all([
    updateDailyQuestion(env.DB, id, input.value),
    updateLegacyQuestion(env.DB, id, input.value),
  ]);
  if (!updatedDaily && !updatedLegacy) return fail(404, 'این سوال پیدا نشد.');
  return json({ ok: true });
}

async function removeQuestion({ env, params }) {
  const id = Number(params[0]);
  const [deletedDaily, deletedLegacy] = await Promise.all([
    deleteDailyQuestion(env.DB, id),
    deleteLegacyQuestion(env.DB, id),
  ]);
  if (!deletedDaily && !deletedLegacy) return fail(404, 'این سوال پیدا نشد.');
  return json({ ok: true });
}

async function getModels({ env, url }) {
  const dyadId = Number(url.searchParams.get('dyad_id'));
  if (!Number.isInteger(dyadId) || dyadId <= 0) return fail(400, 'شناسه رابطه لازمه.');
  const [models, { briefs, shared_views }] = await Promise.all([
    listRelationshipModels(env.DB, { dyadId }),
    listDyadBriefsAndSharedViews(env.DB, { dyadId }),
  ]);
  return json({ models, briefs, shared_views });
}

async function getResearchVault({ env, url }) {
  const dyadIdParam = url.searchParams.get('dyad_id');
  const dyadId = dyadIdParam ? Number(dyadIdParam) : null;
  if (dyadIdParam && (!Number.isInteger(dyadId) || dyadId <= 0)) {
    return fail(400, 'شناسه رابطه نامعتبره.');
  }
  const [vault, annotations] = await Promise.all([
    listResearchVault(env.DB, { dyadId }),
    Number.isInteger(dyadId) ? listResearchAnnotations(env.DB, { dyadId }) : Promise.resolve([]),
  ]);
  const entries = Array.isArray(vault?.entries) ? vault.entries : vault;
  const coach_messages = vault?.coach_messages ?? [];
  return json({ entries, coach_messages, annotations });
}

async function postResearchAnnotation({ request, env }) {
  const body = await readJson(request);
  const dyadId = Number(body?.dyad_id);
  const note = typeof body?.note === 'string' ? body.note.trim() : '';
  if (!Number.isInteger(dyadId) || dyadId <= 0) return fail(400, 'شناسه رابطه لازمه.');
  if (!note) return fail(400, 'متن یادداشت پژوهشی لازمه.');
  const entryId = body?.entry_id ? Number(body.entry_id) : null;
  const modelId = body?.model_id ? Number(body.model_id) : null;
  const tags = Array.isArray(body?.tags)
    ? body.tags.map((t) => String(t).trim()).filter(Boolean)
    : [];
  const created = await createResearchAnnotation(env.DB, { dyadId, entryId, modelId, note, tags });
  return json(created, 201);
}

async function getGateLogs({ env }) {
  const logs = await listGateLogs(env.DB);
  return json({ logs });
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
