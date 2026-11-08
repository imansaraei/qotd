import { resolveDyadApiKey, callGemini } from './gemini.js';

const GATE_SYSTEM_PROMPT = `You are the Privacy & Leak Prevention Gate.
Ask: "Could the recipient (Person A) infer anything that Person B said privately in other_person_raw_entries—including specific events, complaints, feelings, dates, or secrets that Person A did not themselves mention?"
- If leak_risk_score (0–100) is <= 15 and zero private signal from B is inferable: return decision: "passed", keeping rewritten_content identical to draft.
- If any detail could allow A to infer what B said, but the advice can be safely generalized into a non-attributable behavioral suggestion: return decision: "rewritten" and provide the scrubbed rewritten_content JSON.
- If the draft cannot be made safe: return decision: "blocked".`;

const GATE_SCHEMA = {
  type: 'object',
  properties: {
    decision: { type: 'string', enum: ['passed', 'rewritten', 'blocked'] },
    reason: { type: 'string' },
    leak_risk_score: { type: 'number' },
    rewritten_content: { type: 'object' },
  },
  required: ['decision', 'reason', 'leak_risk_score', 'rewritten_content'],
};

export function detectFishingAttempt(userText) {
  if (typeof userText !== 'string' || !userText.trim()) return false;
  const text = userText.trim();
  const persianAction = /(گفت|گفته|نوشته|شکایت|ناراحت|پشت سر|راجع به من|در مورد من)/;
  const persianQuestion = /(چی|چه|آیا|مگه|چرا|\?|؟|بهت|با تو)/;
  if (persianAction.test(text) && persianQuestion.test(text)) {
    return true;
  }
  if (/did .* (say|tell|complain|write|mention)/i.test(text) || /what did .* (say|tell|write)/i.test(text)) {
    return true;
  }
  return false;
}

export async function gateArtifact({ env, dyadId, targetType, draftObj, partnerRawEntries, modelObj }) {
  const apiKey = await resolveDyadApiKey(env, dyadId);
  const model = env?.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const res = await callGemini({
    apiKey,
    model,
    systemInstruction: GATE_SYSTEM_PROMPT,
    input: JSON.stringify({
      target_type: targetType,
      draft: draftObj,
      other_person_raw_entries: partnerRawEntries,
      relationship_model: modelObj,
    }),
    schema: GATE_SCHEMA,
  });

  const rewritten = res.rewritten_content;
  const content =
    targetType === 'shared_view' && rewritten && !('pulse_summary' in rewritten)
      ? draftObj
      : (rewritten ?? draftObj);

  return {
    decision: res.decision,
    reason: res.reason,
    leak_risk_score: res.leak_risk_score,
    content,
  };
}

export async function gateCoachReply({ env, dyadId, userMessage, draftReply, partnerName }) {
  const safePartner = partnerName || 'پارتنرت';
  const neutralDeflection = `من به فضای خصوصی یا نوشته‌های ${safePartner} هیچ دسترسی ندارم و فقط چیزهایی که خودت با من در میون می‌ذاری رو می‌بینم. بیا روی حس و نگاه خودت به این موضوع تمرکز کنیم.`;

  const isFishing = detectFishingAttempt(userMessage);
  const claimsPartnerKnowledge =
    Boolean(partnerName && draftReply?.includes(partnerName)) &&
    /(به من گفت|گفته که|نوشته که|شکایت کرده)/.test(draftReply || '');
  const alreadyDisclaims = (draftReply || '').includes('هیچ دسترسی ندارم');

  if ((isFishing || claimsPartnerKnowledge) && !alreadyDisclaims) {
    return {
      decision: 'rewritten',
      reason: 'Deflected partner fishing or partner attribution in coach reply',
      leak_risk_score: 85,
      content: neutralDeflection,
    };
  }

  return {
    decision: 'passed',
    reason: 'Clean coach reply',
    leak_risk_score: 0,
    content: draftReply,
  };
}
