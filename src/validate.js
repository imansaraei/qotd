import { fill, visibleFollowUps } from '../public/shared/questions.js';
import { isValidTimeZone } from './schedule.js';

const MAX_NAME = 40;
const MAX_ANSWER = 2000;

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

// Checks a submitted answer against its question and builds the row to store,
// with placeholders filled using the submitted names.
export function buildAnswer(question, body) {
  const deviceId = clean(body.device_id);
  const userName = clean(body.user_name);
  const partnerName = clean(body.partner_name);
  const answer = clean(body.answer);

  if (!deviceId || deviceId.length > 64) return { error: 'شناسه دستگاه نامعتبره.' };
  if (!userName || !partnerName || userName.length > MAX_NAME || partnerName.length > MAX_NAME) {
    return { error: `اسم‌ها لازمن و هر کدوم حداکثر ${MAX_NAME} حرف.` };
  }
  if (!answer || answer.length > MAX_ANSWER) return { error: 'جواب خالیه یا خیلی طولانیه.' };
  if (question.answer_type === 'scale' && !/^[1-5]$/.test(answer)) return { error: 'امتیاز باید بین ۱ تا ۵ باشه.' };

  const expected = visibleFollowUps(question.follow_ups, answer);
  const given = Array.isArray(body.follow_ups) ? body.follow_ups : null;
  if (!given) return { error: 'جواب سوال‌های تکمیلی کامل نیست.' };
  // An id that is not on the question any more means the admin edited it after this person loaded it.
  const currentIds = new Set(question.follow_ups.map((f) => f.id));
  if (given.some((g) => !currentIds.has(g?.id))) return { error: 'این سوال همین الان عوض شد.', stale: true };
  if (given.length !== expected.length) return { error: 'جواب سوال‌های تکمیلی کامل نیست.' };

  const names = { name: userName, partner: partnerName };
  const followUps = [];
  for (const [i, followUp] of expected.entries()) {
    const reply = clean(given[i]?.answer);
    if (given[i]?.id !== followUp.id || !reply || reply.length > MAX_ANSWER) {
      return { error: 'جواب سوال‌های تکمیلی کامل نیست.' };
    }
    followUps.push({ question: fill(followUp.text, names), answer: reply });
  }

  return {
    record: {
      device_id: deviceId,
      user_name: userName,
      partner_name: partnerName,
      question_id: question.id,
      question_text: fill(question.text, names),
      answer,
      follow_ups: followUps,
    },
  };
}

export function buildVaultAnswer(question, body, membership) {
  const answer = clean(body?.answer);
  if (!answer || answer.length > MAX_ANSWER) return { error: 'جواب خالیه یا خیلی طولانیه.' };
  if (question.answer_type === 'scale' && !/^[1-5]$/.test(answer)) return { error: 'امتیاز باید بین ۱ تا ۵ باشه.' };

  const expected = visibleFollowUps(question.follow_ups, answer);
  const given = Array.isArray(body?.follow_ups) ? body.follow_ups : null;
  if (!given) return { error: 'جواب سوال‌های تکمیلی کامل نیست.' };
  const currentIds = new Set(question.follow_ups.map((f) => f.id));
  if (given.some((g) => !currentIds.has(g?.id))) return { error: 'این سوال همین الان عوض شد.', stale: true };
  if (given.length !== expected.length) return { error: 'جواب سوال‌های تکمیلی کامل نیست.' };

  const names = { name: membership.user_name, partner: membership.partner_name };
  const followUps = [];
  for (const [i, followUp] of expected.entries()) {
    const reply = clean(given[i]?.answer);
    if (given[i]?.id !== followUp.id || !reply || reply.length > MAX_ANSWER) {
      return { error: 'جواب سوال‌های تکمیلی کامل نیست.' };
    }
    followUps.push({ question: fill(followUp.text, names), answer: reply });
  }

  return {
    contentJson: {
      question_text: fill(question.text, names),
      answer_type: question.answer_type,
      answer,
      follow_ups: followUps,
    },
  };
}

const VALID_DYAD_TYPES = ['all', 'couple', 'manager_employee', 'colleagues', 'friends'];
const BASE_DYAD_TYPES = ['couple', 'manager_employee', 'colleagues', 'friends'];
const MAX_QUESTION = 500;

// Validates the admin's question form. max_score only makes sense for scale questions.
export function parseQuestionInput(body) {
  if (!body) return { error: 'درخواست نامعتبره.' };
  const text = clean(body.text);
  if (!text || text.length > MAX_QUESTION) return { error: `متن سوال لازمه (حداکثر ${MAX_QUESTION} حرف).` };
  if (!['text', 'scale'].includes(body.answer_type)) return { error: 'نوع جواب نامعتبره.' };
  const category = clean(body.category) || 'general';

  let dyadTypesStr = 'all';
  let dyadType = 'all';

  if (body.dyad_types) {
    const rawList = Array.isArray(body.dyad_types)
      ? body.dyad_types
      : String(body.dyad_types).split(',').map((s) => s.trim()).filter(Boolean);
    if (rawList.includes('all') || rawList.length === 0 || rawList.length >= BASE_DYAD_TYPES.length) {
      dyadTypesStr = 'all';
      dyadType = 'all';
    } else {
      const filtered = rawList.filter((t) => BASE_DYAD_TYPES.includes(t));
      if (filtered.length === 0) return { error: 'نوع رابطه نامعتبره.' };
      dyadTypesStr = filtered.join(',');
      dyadType = filtered.length === 1 ? filtered[0] : 'all';
    }
  } else {
    dyadType = body.dyad_type ?? 'all';
    if (!VALID_DYAD_TYPES.includes(dyadType)) return { error: 'نوع رابطه نامعتبره.' };
    dyadTypesStr = dyadType === 'all' ? 'all' : dyadType;
  }

  const rawFollowUps = body.follow_ups ?? [];
  if (!Array.isArray(rawFollowUps)) return { error: 'سوال‌های تکمیلی نامعتبرن.' };

  const followUps = [];
  for (const f of rawFollowUps) {
    const followUpText = clean(f?.text);
    if (!followUpText || followUpText.length > MAX_QUESTION) return { error: 'متن همه‌ی سوال‌های تکمیلی لازمه.' };
    let maxScore = f.max_score ?? null;
    if (body.answer_type !== 'scale') maxScore = null;
    else if (maxScore !== null && !(Number.isInteger(maxScore) && maxScore >= 1 && maxScore <= 4)) {
      return { error: 'شرط امتیاز باید بین ۱ تا ۴ باشه.' };
    }
    followUps.push({ text: followUpText, max_score: maxScore });
  }

  return {
    value: {
      text,
      category,
      dyad_type: dyadType,
      dyad_types: dyadTypesStr,
      answer_type: body.answer_type,
      active: body.active !== false,
      follow_ups: followUps,
    },
  };
}

// The cron POSTs to every stored endpoint, so only the browsers' real push services are accepted.
const PUSH_HOSTS = ['fcm.googleapis.com', 'updates.push.services.mozilla.com'];
const PUSH_HOST_SUFFIXES = ['.push.apple.com', '.notify.windows.com'];
const MAX_ENDPOINT = 1000;
const MAX_KEY = 200;

export function isPushEndpoint(value) {
  if (typeof value !== 'string' || value.length > MAX_ENDPOINT) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  return PUSH_HOSTS.includes(url.hostname) || PUSH_HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix));
}

const isKey = (value) => typeof value === 'string' && value.length <= MAX_KEY && /^[\w-]+={0,2}$/.test(value);

// Validates POST /api/push/subscribe: { device_id, timezone, subscription: { endpoint, keys: { p256dh, auth } } }.
export function parseSubscription(body) {
  if (!body) return { error: 'درخواست نامعتبره.' };
  const deviceId = clean(body.device_id);
  if (!deviceId || deviceId.length > 64) return { error: 'شناسه دستگاه نامعتبره.' };
  if (!isValidTimeZone(body.timezone)) return { error: 'منطقه‌ی زمانی نامعتبره.' };
  const subscription = body.subscription;
  if (!isPushEndpoint(subscription?.endpoint)) return { error: 'آدرس اعلان نامعتبره.' };
  const { p256dh, auth } = subscription.keys ?? {};
  if (!isKey(p256dh) || !isKey(auth)) return { error: 'کلیدهای اعلان نامعتبرن.' };
  return { value: { endpoint: subscription.endpoint, device_id: deviceId, timezone: body.timezone, p256dh, auth } };
}
