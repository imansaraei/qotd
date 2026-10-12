import { fill, visibleFollowUps } from '../public/shared/questions.js';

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

const MAX_QUESTION = 500;

// Validates the admin's question form. max_score only makes sense for scale questions.
export function parseQuestionInput(body) {
  if (!body) return { error: 'درخواست نامعتبره.' };
  const text = clean(body.text);
  if (!text || text.length > MAX_QUESTION) return { error: `متن سوال لازمه (حداکثر ${MAX_QUESTION} حرف).` };
  if (!['text', 'scale'].includes(body.answer_type)) return { error: 'نوع جواب نامعتبره.' };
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

  return { value: { text, answer_type: body.answer_type, active: body.active !== false, follow_ups: followUps } };
}
