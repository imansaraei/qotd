import { json, fail, readJson } from '../http.js';
import { pickQuestion } from '../../public/shared/questions.js';
import { buildAnswer, buildVaultAnswer } from '../validate.js';
import { listQuestions, getQuestion, insertAnswer, listAnswers } from '../db.js';
import { createUserToken, createUserCookie, clearUserCookie, verifyUserRequest } from '../auth.js';
import {
  getPersonByInviteCode,
  getPersonProfile,
  verifyDyadMembership,
  recordConsent,
  listActiveQuestionsForDyad,
  getQuestionForAnswer,
  insertVaultAnswer,
  listMyVaultEntries,
  getOrCreateChatSession,
  getChatThread,
  getActiveBriefForPerson,
  getLatestSharedView,
} from '../db/coach-db.js';
import { replyAsCoach } from '../agents/coach.js';

async function requireUser(ctx) {
  const personId = await verifyUserRequest(ctx.request, ctx.env.SESSION_SECRET);
  if (!personId) return fail(401, 'اول با کد دعوت وارد شو.');
  ctx.personId = personId;
  return null;
}

async function requireConsent(db, personId) {
  const profile = await getPersonProfile(db, personId);
  if (!profile || profile.consent === null) {
    return fail(403, 'اول باید فرم رضایت‌نامه رو تایید کنی.');
  }
  return null;
}

async function requireDyadMember(db, personId, dyadId) {
  const membership = await verifyDyadMembership(db, personId, Number(dyadId));
  if (!membership) {
    return { error: fail(403, 'به این رابطه دسترسی نداری.') };
  }
  return { membership };
}

export const publicRoutes = [
  // Legacy routes
  { method: 'GET', pattern: /^\/api\/question$/, handler: randomQuestion },
  { method: 'POST', pattern: /^\/api\/answers$/, handler: createAnswer },
  { method: 'GET', pattern: /^\/api\/answers\/mine$/, handler: myAnswers },

  // Authenticated User & Dyad Coach routes
  { method: 'POST', pattern: /^\/api\/auth\/invite$/, handler: loginInvite },
  { method: 'POST', pattern: /^\/api\/auth\/logout$/, handler: logoutUser },
  { method: 'GET', pattern: /^\/api\/me$/, guard: requireUser, handler: getMe },
  { method: 'POST', pattern: /^\/api\/me\/consent$/, guard: requireUser, handler: postConsent },
  { method: 'GET', pattern: /^\/api\/me\/question$/, guard: requireUser, handler: getMeQuestion },
  { method: 'POST', pattern: /^\/api\/me\/answers$/, guard: requireUser, handler: postMeAnswer },
  { method: 'GET', pattern: /^\/api\/me\/vault$/, guard: requireUser, handler: getMeVault },
  { method: 'GET', pattern: /^\/api\/chat\/messages$/, guard: requireUser, handler: getChatMessages },
  { method: 'POST', pattern: /^\/api\/chat\/messages$/, guard: requireUser, handler: postChatMessage },
  { method: 'GET', pattern: /^\/api\/dashboard$/, guard: requireUser, handler: getDashboard },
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

async function loginInvite({ request, env }) {
  const body = await readJson(request);
  const person = await getPersonByInviteCode(env.DB, body?.invite_code);
  if (!person) return fail(401, 'کد دعوت نامعتبره.');
  const token = await createUserToken(person.person_id, env.SESSION_SECRET);
  const profile = await getPersonProfile(env.DB, person.person_id);
  return json({ token, profile }, 200, { 'set-cookie': createUserCookie(token) });
}

async function logoutUser() {
  return json({ ok: true }, 200, { 'set-cookie': clearUserCookie });
}

async function getMe({ env, personId }) {
  const profile = await getPersonProfile(env.DB, personId);
  if (!profile) return fail(404, 'کاربر پیدا نشد.');
  return json(profile);
}

async function postConsent({ request, env, personId }) {
  const body = await readJson(request);
  if (!body) return fail(400, 'درخواست نامعتبره.');
  const { consent_id } = await recordConsent(env.DB, personId, {
    consentVersion: body.consent_version || 'v1',
    researchAccess: Boolean(body.research_access),
  });
  return json({ consent_id }, 201);
}

async function getMeQuestion({ env, url, personId }) {
  const consentErr = await requireConsent(env.DB, personId);
  if (consentErr) return consentErr;

  const dyadId = url.searchParams.get('dyad_id');
  const { error, membership } = await requireDyadMember(env.DB, personId, dyadId);
  if (error) return error;

  const exclude = Number(url.searchParams.get('exclude')) || null;
  const questions = await listActiveQuestionsForDyad(env.DB, membership.dyad_type);
  const question = pickQuestion(questions, exclude, membership.dyad_type);
  if (!question) return fail(404, 'هنوز سوالی اضافه نشده.');
  return json({ question, membership });
}

async function postMeAnswer({ request, env, personId }) {
  const consentErr = await requireConsent(env.DB, personId);
  if (consentErr) return consentErr;

  const body = await readJson(request);
  if (!body) return fail(400, 'درخواست نامعتبره.');

  const { error, membership } = await requireDyadMember(env.DB, personId, body.dyad_id);
  if (error) return error;

  const question = await getQuestionForAnswer(env.DB, Number(body.question_id));
  if (!question) return fail(404, 'این سوال دیگه وجود نداره.');

  const result = buildVaultAnswer(question, body, membership);
  if (result.stale) return fail(409, 'این سوال همین الان عوض شد. یه سوال دیگه جواب بده.');
  if (result.error) return fail(400, result.error);

  const sensitivityLabel = ['normal', 'sensitive', 'high'].includes(body.sensitivity_label) ? body.sensitivity_label : 'normal';
  const { entry_id } = await insertVaultAnswer(env.DB, personId, membership.dyad_id, {
    questionId: question.question_id,
    contentJson: result.contentJson,
    sensitivityLabel,
  });
  return json({ entry_id }, 201);
}

async function getMeVault({ env, url, personId }) {
  const consentErr = await requireConsent(env.DB, personId);
  if (consentErr) return consentErr;

  const dyadId = url.searchParams.get('dyad_id');
  const { error, membership } = await requireDyadMember(env.DB, personId, dyadId);
  if (error) return error;

  const entries = await listMyVaultEntries(env.DB, personId, membership.dyad_id);
  return json({ entries });
}

async function getChatMessages({ env, url, personId }) {
  const consentErr = await requireConsent(env.DB, personId);
  if (consentErr) return consentErr;

  const dyadId = url.searchParams.get('dyad_id');
  const { error, membership } = await requireDyadMember(env.DB, personId, dyadId);
  if (error) return error;

  const sessionIdParam = url.searchParams.get('session_id');
  const session = await getOrCreateChatSession(env.DB, personId, membership.dyad_id, sessionIdParam ? Number(sessionIdParam) : null);
  const messages = await getChatThread(env.DB, personId, membership.dyad_id, session.session_id);
  return json({ session_id: session.session_id, messages });
}

async function postChatMessage({ request, env, personId }) {
  const consentErr = await requireConsent(env.DB, personId);
  if (consentErr) return consentErr;

  const body = await readJson(request);
  if (!body) return fail(400, 'درخواست نامعتبره.');

  const { error, membership } = await requireDyadMember(env.DB, personId, body.dyad_id);
  if (error) return error;

  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message || message.length > 2000) return fail(400, 'پیام خالیه یا خیلی طولانیه.');

  const sensitivityLabel = ['normal', 'sensitive', 'high'].includes(body.sensitivity_label) ? body.sensitivity_label : 'normal';
  const result = await replyAsCoach(env, {
    personId,
    dyadId: membership.dyad_id,
    sessionId: body.session_id ? Number(body.session_id) : null,
    userMessage: message,
    sensitivityLabel,
  });
  return json(result, 201);
}

async function getDashboard({ env, url, personId }) {
  const consentErr = await requireConsent(env.DB, personId);
  if (consentErr) return consentErr;

  const dyadId = url.searchParams.get('dyad_id');
  const { error, membership } = await requireDyadMember(env.DB, personId, dyadId);
  if (error) return error;

  const [brief, shared_view] = await Promise.all([
    getActiveBriefForPerson(env.DB, personId, membership.dyad_id),
    getLatestSharedView(env.DB, personId, membership.dyad_id),
  ]);
  return json({ brief, shared_view });
}
