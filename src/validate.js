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
  if (!given || given.length !== expected.length) return { error: 'جواب سوال‌های تکمیلی کامل نیست.' };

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
