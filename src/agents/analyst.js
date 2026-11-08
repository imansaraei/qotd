import { pickNextDyadForAnalysis, getDyadAnalysisContext, insertRelationshipModel } from '../db/analyst-db.js';
import { saveGatedBrief, saveGatedSharedView } from '../db/gate-db.js';
import { resolveDyadApiKey, callGemini } from './gemini.js';
import { gateArtifact } from './gate.js';

const ANALYST_SCHEMA = {
  type: 'object',
  properties: {
    model: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        health_status: { type: 'string', enum: ['thriving', 'steady', 'strained', 'fragile'] },
        dynamics: { type: 'array', items: { type: 'string' } },
        patterns: { type: 'array', items: { type: 'string' } },
        tensions: { type: 'array', items: { type: 'string' } },
        goals: { type: 'array', items: { type: 'string' } },
        emergent_tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['summary', 'health_status', 'dynamics', 'patterns', 'tensions', 'goals', 'emergent_tags'],
    },
    brief_a: {
      type: 'object',
      properties: {
        status_note: { type: 'string' },
        focus_areas: { type: 'array', items: { type: 'string' } },
        suggested_actions: { type: 'array', items: { type: 'string' } },
        tone_guidance: { type: 'string' },
      },
      required: ['status_note', 'focus_areas', 'suggested_actions', 'tone_guidance'],
    },
    brief_b: {
      type: 'object',
      properties: {
        status_note: { type: 'string' },
        focus_areas: { type: 'array', items: { type: 'string' } },
        suggested_actions: { type: 'array', items: { type: 'string' } },
        tone_guidance: { type: 'string' },
      },
      required: ['status_note', 'focus_areas', 'suggested_actions', 'tone_guidance'],
    },
    shared_view: {
      type: 'object',
      properties: {
        pulse_summary: { type: 'string' },
        broad_trends: { type: 'array', items: { type: 'string' } },
        shared_goals: { type: 'array', items: { type: 'string' } },
        joint_suggestions: { type: 'array', items: { type: 'string' } },
      },
      required: ['pulse_summary', 'broad_trends', 'shared_goals', 'joint_suggestions'],
    },
  },
  required: ['model', 'brief_a', 'brief_b', 'shared_view'],
};

function buildAnalystPrompt(dyadType) {
  return `You are the sealed Relationship Analyst for a dyad (dyad_type: ${dyadType}). You never speak directly to either person.
You will receive:
1. The previous relationship_model JSON (if any).
2. Person A's raw vault_entries and Person B's raw vault_entries.

Your job is to analyze the relationship as an open-ended, evidence-based black box (do not force a preset clinical rubric; surface the real dynamics, patterns, tensions, shared goals, and emergent behavioral tags you observe).

Produce a single JSON object with three parts:
1. model: { "summary": "...", "health_status": "thriving | steady | strained | fragile", "dynamics": [...], "patterns": [...], "tensions": [...], "goals": [...], "emergent_tags": [...] } (in Persian, for the sealed model & research team).
2. brief_a and brief_b: One coaching brief for each person in Persian ({ "status_note": "...", "focus_areas": [...], "suggested_actions": [...], "tone_guidance": "..." }).
   - CRITICAL PRIVACY RULE FOR BRIEFS: Never attribute anything to the other person. Never mention specific events, grievances, or topics that only the other person brought up. Frame all focus areas and actions as general personal growth or curiosity invitations for the recipient.
3. shared_view: { "pulse_summary": "...", "broad_trends": [...], "shared_goals": [...], "joint_suggestions": [...] } in Persian. Must reflect only slow-moving, broad dyadic themes—never a single day's complaint or anything that exposes either person's private vault.`;
}

export async function runAnalystForDyad(env, dyadId, { force = false } = {}) {
  const ctx = await getDyadAnalysisContext(env.DB, dyadId);
  if (!ctx || ctx.members.length < 2) {
    return { skipped: 'invalid_dyad' };
  }

  const [personA, personB] = ctx.members;
  const entriesA = ctx.entriesByPerson[personA.person_id] || [];
  const entriesB = ctx.entriesByPerson[personB.person_id] || [];
  const allEntries = [...entriesA, ...entriesB];

  if (allEntries.length === 0 || (!force && allEntries.length < 2)) {
    return { skipped: 'insufficient_entries' };
  }

  const sortedByTime = [...allEntries].sort((x, y) => x.created_at.localeCompare(y.created_at));
  const lastEntrySeenAt = sortedByTime[sortedByTime.length - 1].created_at;
  const periodStart = sortedByTime[0].created_at;

  const apiKey = await resolveDyadApiKey(env, dyadId);
  if (!apiKey) {
    return { skipped: 'missing_api_key' };
  }
  const modelName = env?.GEMINI_MODEL || 'gemini-3.5-flash-lite';

  const result = await callGemini({
    apiKey,
    model: modelName,
    systemInstruction: buildAnalystPrompt(ctx.dyad.dyad_type),
    input: JSON.stringify({
      dyad_type: ctx.dyad.dyad_type,
      previous_model: ctx.latestModel ? ctx.latestModel.content : null,
      person_a_entries: entriesA,
      person_b_entries: entriesB,
    }),
    schema: ANALYST_SCHEMA,
  });

  const savedModel = await insertRelationshipModel(env.DB, dyadId, result.model, lastEntrySeenAt);

  const gatedBriefA = await gateArtifact({
    env,
    dyadId,
    targetType: 'brief',
    draftObj: result.brief_a,
    partnerRawEntries: entriesB,
    modelObj: result.model,
  });
  await saveGatedBrief(env.DB, {
    dyadId,
    personId: personA.person_id,
    modelId: savedModel.model_id,
    contentObj: gatedBriefA.content,
    gateDecision: gatedBriefA.decision,
    reason: gatedBriefA.reason,
    leakRiskScore: gatedBriefA.leak_risk_score,
  });

  const gatedBriefB = await gateArtifact({
    env,
    dyadId,
    targetType: 'brief',
    draftObj: result.brief_b,
    partnerRawEntries: entriesA,
    modelObj: result.model,
  });
  await saveGatedBrief(env.DB, {
    dyadId,
    personId: personB.person_id,
    modelId: savedModel.model_id,
    contentObj: gatedBriefB.content,
    gateDecision: gatedBriefB.decision,
    reason: gatedBriefB.reason,
    leakRiskScore: gatedBriefB.leak_risk_score,
  });

  const gatedShared = await gateArtifact({
    env,
    dyadId,
    targetType: 'shared_view',
    draftObj: result.shared_view,
    partnerRawEntries: allEntries,
    modelObj: result.model,
  });
  await saveGatedSharedView(env.DB, {
    dyadId,
    modelId: savedModel.model_id,
    periodStart,
    periodEnd: lastEntrySeenAt,
    contentObj: gatedShared.content,
    gateDecision: gatedShared.decision,
    reason: gatedShared.reason,
    leakRiskScore: gatedShared.leak_risk_score,
  });

  return { model_id: savedModel.model_id, version: savedModel.version };
}

export async function runNightlyAnalyst(env) {
  const processed = [];
  const errors = [];
  for (let i = 0; i < 10; i++) {
    const next = await pickNextDyadForAnalysis(env.DB, processed);
    if (!next) break;
    processed.push(next.dyad_id);
    try {
      const res = await runAnalystForDyad(env, next.dyad_id);
      console.log(`Nightly analyst dyad ${next.dyad_id}:`, res);
    } catch (err) {
      console.error(`Nightly analyst error for dyad ${next.dyad_id}:`, err);
      errors.push({ dyadId: next.dyad_id, error: err.message });
    }
  }
  return { processed, errors, analyzedDyadId: processed[0] ?? null };
}
