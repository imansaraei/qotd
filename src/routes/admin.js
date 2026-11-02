import { json, fail, readJson } from '../http.js';
import {
  isAdmin,
  getAdminSession,
  checkPassword,
  hashPassword,
  verifyPassword,
  createSessionCookie,
  clearSessionCookie,
} from '../auth.js';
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
  assignDyad,
  ensureDefaultAdmins,
  listAdminUsers,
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

const requireAdmin = async (ctx) => {
  const session = await getAdminSession(ctx.request, ctx.env.SESSION_SECRET);
  if (!session) return fail(401, 'اول وارد شو.');
  await ensureDefaultAdmins(ctx.env.DB);
  let user = null;
  try {
    user = await ctx.env.DB
      .prepare('SELECT user_id, username, display_name, must_change_password FROM admin_users WHERE user_id = ?')
      .bind(session.userId)
      .first();
  } catch {
    // Before migration
  }
  ctx.admin = {
    user_id: user?.user_id ?? session.userId,
    username: user?.username ?? 'iman',
    display_name: user?.display_name ?? 'Iman',
    must_change_password: Boolean(user?.must_change_password),
  };
  return null;
};

export const adminRoutes = [
  { method: 'POST', pattern: /^\/api\/admin\/login$/, handler: login },
  { method: 'POST', pattern: /^\/api\/admin\/logout$/, handler: logout },
  { method: 'GET', pattern: /^\/api\/admin\/me$/, guard: requireAdmin, handler: getAdminMe },
  { method: 'POST', pattern: /^\/api\/admin\/change-password$/, guard: requireAdmin, handler: postChangePassword },
  { method: 'GET', pattern: /^\/api\/admin\/overview$/, guard: requireAdmin, handler: getOverview },
  { method: 'POST', pattern: /^\/api\/admin\/people$/, guard: requireAdmin, handler: postPerson },
  { method: 'POST', pattern: /^\/api\/admin\/dyads$/, guard: requireAdmin, handler: postDyad },
  { method: 'DELETE', pattern: /^\/api\/admin\/dyads\/(\d+)$/, guard: requireAdmin, handler: removeDyad },
  { method: 'POST', pattern: /^\/api\/admin\/dyads\/(\d+)\/assign$/, guard: requireAdmin, handler: postAssignDyad },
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
  if (!env.SESSION_SECRET) return fail(500, 'کلید نشست هنوز تنظیم نشده.');
  await ensureDefaultAdmins(env.DB);
  const body = await readJson(request);
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';

  // Fallback for legacy single-password login / tests without username
  if (!username && env.ADMIN_PASSWORD) {
    if (!(await checkPassword(password, env.ADMIN_PASSWORD, env.SESSION_SECRET))) {
      return fail(401, 'رمز اشتباهه.');
    }
    const adminUser = await env.DB.prepare('SELECT user_id, username, display_name, must_change_password FROM admin_users WHERE user_id = 1').first();
    const cookie = await createSessionCookie(env.SESSION_SECRET, 1);
    return json({
      ok: true,
      admin: {
        user_id: 1,
        username: adminUser?.username || 'iman',
        display_name: adminUser?.display_name || 'Iman',
        must_change_password: Boolean(adminUser?.must_change_password),
      },
    }, 200, { 'set-cookie': cookie });
  }

  if (!username || !password) return fail(400, 'نام کاربری و رمز عبور لازم است.');

  let user = null;
  try {
    user = await env.DB.prepare(
      'SELECT user_id, username, display_name, password_hash, must_change_password FROM admin_users WHERE LOWER(username) = ?'
    ).bind(username).first();
  } catch {
    // If admin_users doesn't exist
  }

  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return fail(401, 'نام کاربری یا رمز عبور اشتباه است.');
  }

  const cookie = await createSessionCookie(env.SESSION_SECRET, user.user_id);
  return json({
    ok: true,
    admin: {
      user_id: user.user_id,
      username: user.username,
      display_name: user.display_name,
      must_change_password: Boolean(user.must_change_password),
    },
  }, 200, { 'set-cookie': cookie });
}

async function getAdminMe({ admin }) {
  return json({ ok: true, admin });
}

async function postChangePassword({ request, env, admin }) {
  const body = await readJson(request);
  const newPassword = typeof body?.new_password === 'string' ? body.new_password.trim() : '';
  if (!newPassword || newPassword.length < 3 || newPassword.length > 80) {
    return fail(400, 'رمز عبور جدید باید حداقل ۳ حرف باشد.');
  }
  const newHash = await hashPassword(newPassword);
  await env.DB.prepare('UPDATE admin_users SET password_hash = ?, must_change_password = 0 WHERE user_id = ?')
    .bind(newHash, admin.user_id)
    .run();
  return json({ ok: true, message: 'رمز عبور با موفقیت به‌روزرسانی شد.' });
}

async function logout() {
  return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie });
}

async function getOverview({ env, admin }) {
  const { people, dyads, admin_users } = await listPeopleAndDyads(env.DB);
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
    admin_users: admin_users ?? [],
    current_admin: admin,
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
  const assignedAdminId = Number.isInteger(Number(body?.assigned_admin_id)) ? Number(body.assigned_admin_id) : null;
  const created = await createDyad(env.DB, { dyadType, personAId, roleA, personBId, roleB, assignedAdminId });
  return json(created, 201);
}

async function removeDyad({ env, params }) {
  const dyadId = Number(params[0]);
  if (!Number.isInteger(dyadId)) return fail(400, 'شناسه رابطه نامعتبره.');
  const result = await deleteDyad(env.DB, dyadId);
  return json(result);
}

async function postAssignDyad({ request, env, admin, params }) {
  const dyadId = Number(params[0]);
  if (!Number.isInteger(dyadId) || dyadId <= 0) return fail(400, 'شناسه رابطه نامعتبره.');
  const dyad = await env.DB.prepare('SELECT dyad_id, assigned_admin_id FROM dyads WHERE dyad_id = ?').bind(dyadId).first();
  if (!dyad) return fail(404, 'این رابطه پیدا نشد.');

  // Once assigned, only the assigned admin can reassign to another admin
  if (dyad.assigned_admin_id !== null && dyad.assigned_admin_id !== admin.user_id) {
    return fail(403, 'فقط مدیر مسئول این رابطه می‌تواند آن را به دیگری واگذار کند.');
  }

  const body = await readJson(request);
  const targetAdminId = body?.admin_user_id === null || body?.admin_user_id === '' || body?.admin_user_id === undefined
    ? null
    : Number(body.admin_user_id);

  if (targetAdminId !== null) {
    if (!Number.isInteger(targetAdminId) || targetAdminId <= 0) return fail(400, 'شناسه مدیر نامعتبره.');
    const targetUser = await env.DB.prepare('SELECT user_id FROM admin_users WHERE user_id = ?').bind(targetAdminId).first();
    if (!targetUser) return fail(400, 'این مدیر وجود ندارد.');
  }

  const result = await assignDyad(env.DB, dyadId, targetAdminId);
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

async function getResearchVault({ env, admin, url }) {
  const dyadIdParam = url.searchParams.get('dyad_id');
  const dyadId = dyadIdParam ? Number(dyadIdParam) : null;
  if (dyadIdParam && (!Number.isInteger(dyadId) || dyadId <= 0)) {
    return fail(400, 'شناسه رابطه نامعتبره.');
  }

  let isAssigned = false;
  let assignedAdminName = null;
  let assignedAdminId = null;

  if (Number.isInteger(dyadId)) {
    let dyad = null;
    try {
      dyad = await env.DB.prepare(`
        SELECT d.dyad_id, d.assigned_admin_id, u.display_name AS assigned_admin_name
        FROM dyads d
        LEFT JOIN admin_users u ON u.user_id = d.assigned_admin_id
        WHERE d.dyad_id = ?
      `).bind(dyadId).first();
    } catch {
      dyad = await env.DB.prepare('SELECT dyad_id FROM dyads WHERE dyad_id = ?').bind(dyadId).first();
    }
    if (dyad) {
      assignedAdminId = dyad.assigned_admin_id ?? null;
      assignedAdminName = dyad.assigned_admin_name ?? null;
      isAssigned = dyad.assigned_admin_id === admin.user_id;
    }
  }

  // Annotations are always visible for all admins
  const annotations = Number.isInteger(dyadId)
    ? await listResearchAnnotations(env.DB, { dyadId })
    : [];

  // Vault entries and coach messages are ONLY visible to the assigned admin
  let entries = [];
  let coach_messages = [];
  if (isAssigned) {
    const vault = await listResearchVault(env.DB, { dyadId });
    entries = Array.isArray(vault?.entries) ? vault.entries : vault;
    coach_messages = vault?.coach_messages ?? [];
  }

  return json({
    entries,
    coach_messages,
    annotations,
    can_view_vault: isAssigned,
    assigned_admin_id: assignedAdminId,
    assigned_admin_name: assignedAdminName,
  });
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
