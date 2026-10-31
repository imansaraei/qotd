# Dyad Coach (Relationship OS MVP) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend `qotd` into the 12-table Dyad Coach MVP where up to 5 dyads (10 testers) log in with invite codes, answer daily questions or chat privately with an AI Coach, and receive nightly Output-Gated relationship insights powered by Gemini 3.8 Flash (free tier, 1 key per dyad).

**Architecture:** One Cloudflare Worker (`src/worker.js`) serves `/api/*` and static PWA assets from `public/`. Single D1 database (`env.DB`) holds all 12 Dyad Coach tables plus `question_follow_ups`, `push_subscriptions`, `research_annotations`, and `research_access_logs`. Access isolation is enforced across four dedicated DB modules (`coach-db.js`, `analyst-db.js`, `gate-db.js`, `admin-db.js`), and all LLM outputs pass through `src/agents/gate.js` before reaching users.

**Tech Stack:** JavaScript (ES modules), Cloudflare Workers + D1, Google Gemini Interactions REST API (`gemini-3.8-flash`, `store: false`), Wrangler 4, Vitest 4 + `@cloudflare/vitest-plugin`, zero runtime npm dependencies, plain HTML/CSS/JS (`h()` DOM helper).

**Spec:** `docs/superpowers/specs/2026-10-30-dyad-coach-design.md`

## Global Constraints

- Zero runtime dependencies. Dev dependencies only: `wrangler@^4.149.0`, `vitest@^4.1.11`, `@cloudflare/vitest-plugin@^1.4.0`.
- All user-facing and admin UI text, plus API `{error}` strings, must be informal Persian (`<html lang="fa" dir="rtl">`, CSS logical properties, `Vazirmatn.woff2`, Persian digits `۱۲۳`, Jalali dates).
- Stored timestamps in UTC ISO-8601; scale answers `"1"`–`"5"`.
- Placeholders `{پارتنر}` / `{partner}` and `{اسم}` / `{name}` filled via `fill(text, { name, partner })` in `public/shared/questions.js`.
- Gemini REST calls go to `POST https://generativelanguage.googleapis.com/v1beta/interactions` with `x-goog-api-key`, `model: env.GEMINI_MODEL || 'gemini-3.8-flash'`, and `store: false`.
- Per-dyad API key lookup order: `env[`GEMINI_KEY_DYAD_${dyadId}`] ?? env.GEMINI_API_KEY`.
- Hard isolation in `src/db/coach-db.js`: every query reading `vault_entries`, `chat_sessions`, or `briefs` must bind `person_id` as its first parameter and filter by `person_id = ? AND dyad_id = ?`.
- The Analyst never runs synchronously on user answer/chat submission; it runs only in `scheduled()` (nightly UTC 23:00–23:14, processing at most 1 dyad per run) or via `POST /api/admin/dyads/:id/analyze`.
- Build DOM with `h()` / `textContent` only—never `innerHTML` with user or AI data.

## Review Focus

1. **Unconsented user submitting vault entries:** A logged-in person who has not yet submitted `consents` attempts `POST /api/me/answers` or `POST /api/chat/messages` → must return `403` with Persian error `'اول باید فرم رضایت‌نامه رو تایید کنی.'` (tested in Task 4).
2. **Cross-dyad membership spoofing:** Person A (member of `dyad_id = 1`, not `dyad_id = 2`) sends `dyad_id: 2` to `/api/me/answers`, `/api/chat/messages`, or `/api/dashboard` → must return `403` `'به این رابطه دسترسی نداری.'` and write nothing (tested in Task 2 & Task 4).
3. **Gate blocking a leaky Brief or Shared View:** When the Output Gate returns `decision: 'blocked'` for a new `brief` or `shared_view`, the newly inserted row has `active = 0` / `gate_status = 'blocked'`, and the previously active `passed`/`rewritten` brief remains active so the user dashboard and Coach never see the blocked content (tested in Task 3).
4. **Partner fishing in live Coach chat:** User sends `"طاهره راجع به من چی گفته؟"` (or similar fishing prompt) → even if the raw LLM draft attempts to speculate, `gateCoachMessage` detects/rewrites or deflects so the saved `coach_messages` row neutrally states the Coach has no access to the partner's private space and logs to `gate_logs` (tested in Task 3).
5. **Research team reading vault entries without `research_access = 1`:** In `/api/admin/research/vault?dyad_id=1`, if Person A gave `research_access = 1` and Person B gave `research_access = 0`, only Person A's entries are returned (under pseudonymous ID `P-1`), Person B's entries are omitted, and a row is written to `research_access_logs` (tested in Task 2 & Task 5).

---

## File Structure

```
migrations/0003_dyad_coach.sql       12 Dyad Coach tables + question_follow_ups + research tables
seed.sql                             Updated default questions in daily_questions + question_follow_ups
src/auth.js                          Admin cookie + User invite-code HMAC token/cookie (qotd_user)
src/db/coach-db.js                   Strictly person-scoped queries for user routes & Coach agent
src/db/analyst-db.js                 Dyad-wide vault & model queries for Analyst service
src/db/gate-db.js                    Partner vault lookup, gate_logs writer, brief/shared_view/message activation
src/db/admin-db.js                   People/dyads CRUD, questions CRUD, pseudonymous research queries + audit log
src/agents/gemini.js                 Zero-dependency fetch client for Gemini Interactions API (store: false)
src/agents/gate.js                   Mode 1 (Deep Gate for brief/shared_view) & Mode 2 (Live Chat Gate + fishing check)
src/agents/analyst.js                Omniscient Analyst runner (1 dyad/run) + Mode 1 Gate orchestration
src/agents/coach.js                  Per-person Coach responder + Mode 2 Gate orchestration
src/routes/public.js                 /api/auth/invite, /api/auth/logout, /api/me, /api/me/consent,
                                     /api/me/question, /api/me/answers, /api/me/vault,
                                     /api/chat/sessions, /api/chat/messages, /api/dashboard
src/routes/admin.js                  /api/admin/people, /api/admin/dyads, /api/admin/dyads/:id/members,
                                     /api/admin/dyads/:id/analyze, /api/admin/questions,
                                     /api/admin/models, /api/admin/research/vault,
                                     /api/admin/research/annotations, /api/admin/gate-logs
src/worker.js                        Router + scheduled() cron (15-min Web Push + nightly 23:00 UTC Analyst)
public/shared/questions.js           fill(), pickQuestion(questions, excludeId, dyadType, rng), visibleFollowUps()
public/app.js                        User Farsi PWA (Invite → Consent → 4 tabs: Question, Coach, Dashboard, Vault)
public/admin.js                      5-tab Farsi Admin & Research Dashboard
public/styles.css                    Chat bubbles, bottom/top nav tabs, dashboard cards, badge styles
test/setup.js, test/helpers.js       Updated D1 cleanup and fixture builders for people/dyads/tokens
test/auth-consent.test.js            Task 1 tests
test/db-isolation.test.js            Task 2 tests
test/agents-gate.test.js             Task 3 tests
test/user-routes.test.js             Task 4 tests
test/admin-research.test.js          Task 5 tests
```

---

### Task 1: Schema Migration `0003_dyad_coach.sql`, Invite-Code Auth & Consent API

**Files:**
- Create: `migrations/0003_dyad_coach.sql`, `test/auth-consent.test.js`
- Modify: `seed.sql`, `src/auth.js`, `src/validate.js`, `test/setup.js`, `test/helpers.js`, `vitest.config.js`

**Interfaces:**
- Consumes: `src/http.js` (`json`, `fail`, `readJson`)
- Produces:
  - `migrations/0003_dyad_coach.sql`: Creates `people`, `dyads`, `dyad_members`, `consents`, `daily_questions`, `question_follow_ups`, `chat_sessions`, `vault_entries`, `coach_messages`, `relationship_models`, `briefs`, `shared_views`, `gate_logs`, `research_annotations`, `research_access_logs`, and migrates any existing rows from `questions`/`follow_ups`.
  - `src/auth.js`:
    - Existing: `SESSION_COOKIE`, `checkPassword`, `createSessionCookie`, `clearSessionCookie`, `isAdmin`
    - New:
      - `USER_COOKIE = 'qotd_user'`
      - `createUserToken(personId, secret, now = Date.now()) -> Promise<string>` (format `<personId>.<expires>.<hmac>`)
      - `createUserCookie(token) -> string`
      - `clearUserCookie -> string`
      - `verifyUserRequest(request, secret, now = Date.now()) -> Promise<number | null>` (reads `Authorization: Bearer <token>` header or `qotd_user` cookie; returns `personId` integer or `null`)
      - `generateInviteCode(displayName, rng = crypto.getRandomValues.bind(crypto)) -> string` (e.g., `XXXX-9999`)

- [ ] **Step 1: Write the failing test in `test/auth-consent.test.js`**

```javascript
import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { createUserToken, verifyUserRequest, generateInviteCode } from '../src/auth.js';

describe('Task 1: Dyad Coach schema & user invite token auth', () => {
  it('creates all 15 Dyad Coach tables in D1', async () => {
    const { results } = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table'"
    ).all();
    const names = results.map((r) => r.name);
    for (const table of [
      'people', 'dyads', 'dyad_members', 'consents', 'daily_questions',
      'question_follow_ups', 'chat_sessions', 'vault_entries', 'coach_messages',
      'relationship_models', 'briefs', 'shared_views', 'gate_logs',
      'research_annotations', 'research_access_logs',
    ]) {
      expect(names).toContain(table);
    }
  });

  it('signs and verifies user tokens from cookie or Authorization header', async () => {
    const token = await createUserToken(42, 'test-session-secret', 1_700_000_000_000);
    const reqBearer = new Request('https://qotd.test/api/me', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(await verifyUserRequest(reqBearer, 'test-session-secret', 1_700_000_005_000)).toBe(42);

    const reqCookie = new Request('https://qotd.test/api/me', {
      headers: { cookie: `qotd_user=${token}` },
    });
    expect(await verifyUserRequest(reqCookie, 'test-session-secret', 1_700_000_005_000)).toBe(42);

    // Tampered signature rejected
    const badReq = new Request('https://qotd.test/api/me', {
      headers: { authorization: `Bearer 43.${token.split('.').slice(1).join('.')}` },
    });
    expect(await verifyUserRequest(badReq, 'test-session-secret', 1_700_000_005_000)).toBeNull();
  });

  it('generates readable uppercase invite codes', () => {
    const code = generateInviteCode('ایمان');
    expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/auth-consent.test.js`
Expected: FAIL (`createUserToken is not a function` / missing tables).

- [ ] **Step 3: Implement `migrations/0003_dyad_coach.sql`, update `seed.sql`, `src/auth.js`, `test/setup.js`, `test/helpers.js`, and `vitest.config.js`**

Write the exact DDL from Spec Section 5 into `migrations/0003_dyad_coach.sql`. Update `seed.sql` to insert the 5 default Persian questions into `daily_questions` (`dyad_type = 'all'`) and `question_follow_ups`. Add `GEMINI_API_KEY: 'test-gemini-key'` and `GEMINI_MODEL: 'gemini-3.8-flash'` to `vitest.config.js` bindings. Update `test/setup.js` to clear the new tables in `beforeEach`. Implement `createUserToken`, `createUserCookie`, `clearUserCookie`, `verifyUserRequest`, and `generateInviteCode` in `src/auth.js`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/auth-consent.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add migrations/0003_dyad_coach.sql seed.sql src/auth.js test/setup.js test/helpers.js vitest.config.js test/auth-consent.test.js
git commit -m "feat: add dyad coach schema migration and user token auth"
```

---

### Task 2: Four Isolated Database Modules (`coach-db`, `analyst-db`, `gate-db`, `admin-db`)

**Files:**
- Create: `src/db/coach-db.js`, `src/db/analyst-db.js`, `src/db/gate-db.js`, `src/db/admin-db.js`, `test/db-isolation.test.js`
- Modify: `public/shared/questions.js`

**Interfaces:**
- Consumes: D1 binding `db` (`env.DB`), `generateInviteCode` from `src/auth.js`
- Produces:
  - `public/shared/questions.js`:
    - `pickQuestion(questions, excludeId = null, dyadType = 'all', rng = Math.random)` — filters `q.active && (q.dyad_type === 'all' || !dyadType || q.dyad_type === dyadType)`.
  - `src/db/coach-db.js`:
    - `getPersonByInviteCode(db, inviteCode) -> Promise<{ person_id, display_name, invite_code, email } | null>`
    - `getPersonProfile(db, personId) -> Promise<{ person, dyads: Array<{ dyad_id, dyad_type, status, role, partner_name }>, consent: { consent_version, research_access, agreed_at } | null } | null>`
    - `verifyDyadMembership(db, personId, dyadId) -> Promise<{ dyad_id, dyad_type, role, user_name, partner_name } | null>`
    - `recordConsent(db, personId, { consentVersion, researchAccess }) -> Promise<{ consent_id }>`
    - `listActiveQuestionsForDyad(db, dyadType) -> Promise<Array<Question>>`
    - `getQuestionForAnswer(db, questionId) -> Promise<Question | null>`
    - `insertVaultAnswer(db, personId, dyadId, { questionId, contentJson, sensitivityLabel }) -> Promise<{ entry_id }>`
    - `listMyVaultEntries(db, personId, dyadId, { limit = 50 } = {}) -> Promise<Array<VaultEntry>>` (HARD RULE: `WHERE person_id = ? AND dyad_id = ?`)
    - `getOrCreateChatSession(db, personId, dyadId, sessionId = null) -> Promise<{ session_id, started_at }>`
    - `insertVaultChatMessage(db, personId, dyadId, sessionId, content, sensitivityLabel = 'normal') -> Promise<{ entry_id }>`
    - `getChatThread(db, personId, dyadId, sessionId) -> Promise<Array<{ role: 'user' | 'coach', content, created_at }>>`
    - `getActiveBriefForPerson(db, personId, dyadId) -> Promise<Brief | null>` (`WHERE person_id = ? AND dyad_id = ? AND active = 1 AND gate_status != 'blocked'`)
    - `getLatestSharedView(db, personId, dyadId) -> Promise<SharedView | null>` (verifies `personId` is in `dyad_members` for `dyadId`, returns latest non-blocked `shared_views`)
  - `src/db/analyst-db.js`:
    - `pickNextDyadForAnalysis(db) -> Promise<{ dyad_id, dyad_type, members: Array<{ person_id, display_name, role }> } | null>`
    - `getDyadAnalysisContext(db, dyadId) -> Promise<{ dyad, members, entriesByPerson: Record<number, Array<VaultEntry>>, latestModel: RelationshipModel | null } | null>`
    - `insertRelationshipModel(db, dyadId, contentObj, lastEntrySeenAt) -> Promise<{ model_id, version }>`
  - `src/db/gate-db.js`:
    - `getPartnerRawEntries(db, dyadId, excludePersonId, limit = 30) -> Promise<Array<VaultEntry>>`
    - `saveGatedBrief(db, { dyadId, personId, modelId, contentObj, gateDecision, reason, leakRiskScore }) -> Promise<{ brief_id, gate_log_id }>` (if `gateDecision !== 'blocked'`, deactivates prior briefs for `(personId, dyadId)` and sets `active = 1`; if `'blocked'`, inserts with `active = 0` and leaves prior active brief untouched)
    - `saveGatedSharedView(db, { dyadId, modelId, periodStart, periodEnd, contentObj, gateDecision, reason, leakRiskScore }) -> Promise<{ view_id, gate_log_id }>`
    - `saveGatedCoachMessage(db, { sessionId, content, gateDecision, reason, leakRiskScore }) -> Promise<{ message_id, gate_log_id }>`
  - `src/db/admin-db.js`:
    - `createPerson(db, { displayName, email }) -> Promise<{ person_id, invite_code }>`
    - `listPeopleAndDyads(db) -> Promise<{ people, dyads }>`
    - `createDyad(db, { dyadType, personAId, roleA, personBId, roleB }) -> Promise<{ dyad_id }>`
    - `listResearchVault(db, { dyadId }) -> Promise<Array<PseudonymousEntry>>` (ONLY returns entries where `EXISTS (SELECT 1 FROM consents c WHERE c.person_id = vault_entries.person_id AND c.research_access = 1)`; replaces names with `P-${person_id}` and `D-${dyad_id}`; inserts audit row into `research_access_logs`)
    - `listRelationshipModels(db, { dyadId }) -> Promise<Array<RelationshipModel>>`
    - `createResearchAnnotation(db, { dyadId, entryId, modelId, note, tags }) -> Promise<{ annotation_id }>`
    - `listResearchAnnotations(db, { dyadId }) -> Promise<Array<Annotation>>`
    - `listGateLogs(db, { limit = 100 } = {}) -> Promise<Array<GateLog>>`

- [ ] **Step 1: Write the failing test in `test/db-isolation.test.js`**

```javascript
import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { createPerson, createDyad, listResearchVault } from '../src/db/admin-db.js';
import {
  recordConsent, insertVaultAnswer, listMyVaultEntries,
  getActiveBriefForPerson, verifyDyadMembership,
} from '../src/db/coach-db.js';
import { insertRelationshipModel } from '../src/db/analyst-db.js';
import { saveGatedBrief } from '../src/db/gate-db.js';

describe('Task 2: 4-module DB isolation & privacy invariants', () => {
  it('coach-db never returns partner vault entries or other dyad entries', async () => {
    const a = await createPerson(env.DB, { displayName: 'ایمان' });
    const b = await createPerson(env.DB, { displayName: 'طاهره' });
    const c = await createPerson(env.DB, { displayName: 'محمد' });
    const d1 = await createDyad(env.DB, { dyadType: 'couple', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });
    const d2 = await createDyad(env.DB, { dyadType: 'friends', personAId: a.person_id, roleA: 'user', personBId: c.person_id, roleB: 'partner' });

    await insertVaultAnswer(env.DB, a.person_id, d1.dyad_id, { questionId: null, contentJson: '{"answer":"A-secret"}', sensitivityLabel: 'high' });
    await insertVaultAnswer(env.DB, b.person_id, d1.dyad_id, { questionId: null, contentJson: '{"answer":"B-secret"}', sensitivityLabel: 'high' });
    await insertVaultAnswer(env.DB, a.person_id, d2.dyad_id, { questionId: null, contentJson: '{"answer":"A-d2-secret"}', sensitivityLabel: 'normal' });

    const aEntries = await listMyVaultEntries(env.DB, a.person_id, d1.dyad_id);
    expect(aEntries).toHaveLength(1);
    expect(aEntries[0].content).toContain('A-secret');

    expect(await verifyDyadMembership(env.DB, b.person_id, d2.dyad_id)).toBeNull();
  });

  it('blocked brief does not overwrite previously active passed brief', async () => {
    const a = await createPerson(env.DB, { displayName: 'ایمان' });
    const b = await createPerson(env.DB, { displayName: 'طاهره' });
    const d = await createDyad(env.DB, { dyadType: 'couple', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });
    const m1 = await insertRelationshipModel(env.DB, d.dyad_id, { summary: 'v1' }, null);

    await saveGatedBrief(env.DB, {
      dyadId: d.dyad_id, personId: a.person_id, modelId: m1.model_id,
      contentObj: { status_note: 'Safe v1' }, gateDecision: 'passed', reason: 'clean', leakRiskScore: 0,
    });
    const m2 = await insertRelationshipModel(env.DB, d.dyad_id, { summary: 'v2' }, null);
    await saveGatedBrief(env.DB, {
      dyadId: d.dyad_id, personId: a.person_id, modelId: m2.model_id,
      contentObj: { status_note: 'Leaky v2' }, gateDecision: 'blocked', reason: 'leaks B', leakRiskScore: 95,
    });

    const active = await getActiveBriefForPerson(env.DB, a.person_id, d.dyad_id);
    expect(active.content.status_note).toBe('Safe v1');
  });

  it('admin research vault filters out unconsented users, pseudonymizes names, and logs access', async () => {
    const a = await createPerson(env.DB, { displayName: 'ایمان' });
    const b = await createPerson(env.DB, { displayName: 'طاهره' });
    const d = await createDyad(env.DB, { dyadType: 'couple', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });

    await recordConsent(env.DB, a.person_id, { consentVersion: 'v1', researchAccess: true });
    await recordConsent(env.DB, b.person_id, { consentVersion: 'v1', researchAccess: false });

    await insertVaultAnswer(env.DB, a.person_id, d.dyad_id, { questionId: null, contentJson: '{"answer":"A-consented"}', sensitivityLabel: 'normal' });
    await insertVaultAnswer(env.DB, b.person_id, d.dyad_id, { questionId: null, contentJson: '{"answer":"B-private"}', sensitivityLabel: 'normal' });

    const rows = await listResearchVault(env.DB, { dyadId: d.dyad_id });
    expect(rows).toHaveLength(1);
    expect(rows[0].pseudonym).toBe(`P-${a.person_id}`);
    expect(JSON.stringify(rows)).not.toContain('ایمان');
    expect(JSON.stringify(rows)).not.toContain('B-private');

    const logs = await env.DB.prepare('SELECT * FROM research_access_logs').all();
    expect(logs.results.length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/db-isolation.test.js`
Expected: FAIL (`Cannot find module '../src/db/admin-db.js'`)

- [ ] **Step 3: Implement `src/db/coach-db.js`, `src/db/analyst-db.js`, `src/db/gate-db.js`, `src/db/admin-db.js`, and update `public/shared/questions.js`**

Implement each module with the exact signatures and table boundaries in Spec Section 6. Also move the question CRUD helpers from `src/db.js` into `src/db/admin-db.js` (targeting `daily_questions` and `question_follow_ups`), keeping `push_subscriptions` helpers in `src/db.js`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/db-isolation.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add public/shared/questions.js src/db/ test/db-isolation.test.js
git commit -m "feat: add 4 isolated database modules with consent and brief gating"
```

---

### Task 3: Gemini 3.8 Flash Client, Output Gate (Modes 1 & 2), Analyst, and Coach Agents

**Files:**
- Create: `src/agents/gemini.js`, `src/agents/gate.js`, `src/agents/analyst.js`, `src/agents/coach.js`, `test/agents-gate.test.js`

**Interfaces:**
- Consumes: `src/db/coach-db.js`, `src/db/analyst-db.js`, `src/db/gate-db.js`
- Produces:
  - `src/agents/gemini.js`:
    - `resolveDyadApiKey(env, dyadId) -> string | null` (`env[\`GEMINI_KEY_DYAD_\${dyadId}\`] || env.GEMINI_API_KEY || null`)
    - `callGemini({ apiKey, model = 'gemini-3.8-flash', systemInstruction, input, schema = null }) -> Promise<any>`
      - Sends `POST https://generativelanguage.googleapis.com/v1beta/interactions` with `headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' }` and body `{ model, system_instruction: systemInstruction, input, store: false, ...(schema ? { response_format: { type: 'text', mime_type: 'application/json', schema } } : {}) }`.
      - Extracts text from `response.steps` (`type === 'model_output'` -> `content` items where `type === 'text'`), parses JSON when `schema` is provided.
  - `src/agents/gate.js`:
    - `detectFishingAttempt(userText) -> boolean` (matches Persian/English partner-probing patterns like `(گفت|گفته|نوشته|شکایت|پشت سر|راجع به من)` combined with partner inquiry or `"did they say"`)
    - `gateArtifact({ env, dyadId, targetType, draftObj, partnerRawEntries, modelObj }) -> Promise<{ decision: 'passed' | 'rewritten' | 'blocked', reason: string, leak_risk_score: number, content: object }>`
    - `gateCoachReply({ env, dyadId, userMessage, draftReply, partnerName }) -> Promise<{ decision: 'passed' | 'rewritten' | 'blocked', reason: string, leak_risk_score: number, content: string }>`
  - `src/agents/analyst.js`:
    - `runAnalystForDyad(env, dyadId, { force = false } = {}) -> Promise<{ skipped?: string, model_id?: number, version?: number }>`
    - `runNightlyAnalyst(env) -> Promise<{ analyzedDyadId: number | null }>`
  - `src/agents/coach.js`:
    - `replyAsCoach(env, { personId, dyadId, sessionId, userMessage, sensitivityLabel = 'normal' }) -> Promise<{ session_id: number, message_id: number, reply: string, gate_status: string }>`

- [ ] **Step 1: Write the failing test in `test/agents-gate.test.js`**

```javascript
import { describe, it, expect, vi, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { createPerson, createDyad, listGateLogs } from '../src/db/admin-db.js';
import { recordConsent, insertVaultAnswer, getActiveBriefForPerson, getLatestSharedView } from '../src/db/coach-db.js';
import { runAnalystForDyad } from '../src/agents/analyst.js';
import { replyAsCoach } from '../src/agents/coach.js';

afterEach(() => vi.restoreAllMocks());

describe('Task 3: Gemini 3.8 Flash client, Analyst, Output Gate, and Coach', () => {
  it('runs Analyst + Mode 1 Gate, rewriting a leaky brief before saving to briefs', async () => {
    const a = await createPerson(env.DB, { displayName: 'ایمان' });
    const b = await createPerson(env.DB, { displayName: 'طاهره' });
    const d = await createDyad(env.DB, { dyadType: 'couple', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });
    await insertVaultAnswer(env.DB, a.person_id, d.dyad_id, { questionId: null, contentJson: '{"answer":"امروز خوب بود"}', sensitivityLabel: 'normal' });
    await insertVaultAnswer(env.DB, b.person_id, d.dyad_id, { questionId: null, contentJson: '{"answer":"از خرید ماشین بدون مشورت ناراحتم"}', sensitivityLabel: 'high' });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const body = JSON.parse(init.body);
      expect(body.store).toBe(false);
      expect(body.model).toBe('gemini-3.8-flash');
      // 1st call: Analyst; 2nd call: Gate Brief A (rewrites leak); 3rd: Gate Brief B; 4th: Gate Shared View
      if (body.system_instruction.includes('Relationship Analyst')) {
        return Response.json({
          status: 'completed',
          steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({
            model: { summary: 'تنش مالی پنهان', health_status: 'steady', dynamics: [], patterns: [], tensions: ['خرید ماشین'], goals: [], emergent_tags: ['financial_autonomy'] },
            brief_a: { status_note: 'طاهره از خرید ماشین ناراحت است', focus_areas: ['مشورت مالی'], suggested_actions: ['قبل از خرید بزرگ مشورت کن'], tone_guidance: 'همدلانه' },
            brief_b: { status_note: 'فضای گفتگو باز است', focus_areas: ['بیان نیاز'], suggested_actions: ['احساست را آرام بگو'], tone_guidance: 'حمایتی' },
            shared_view: { pulse_summary: 'رو به رشد', broad_trends: ['همراهی روزمره'], shared_goals: ['هماهنگی بیشتر'], joint_suggestions: ['گفتگوی هفتگی'] },
          }) }] }],
        });
      }
      if (body.input.includes('خرید ماشین')) {
        return Response.json({
          status: 'completed',
          steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({
            decision: 'rewritten',
            reason: 'Removed partner-specific car complaint',
            leak_risk_score: 75,
            rewritten_content: { status_note: 'فرصت خوبی برای هم‌فکری در تصمیم‌های روزمره است', focus_areas: ['هم‌فکری در تصمیم‌ها'], suggested_actions: ['درباره برنامه‌های این هفته نظرخواهی کن'], tone_guidance: 'همدلانه' },
          }) }] }],
        });
      }
      return Response.json({
        status: 'completed',
        steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({
          decision: 'passed', reason: 'No leak', leak_risk_score: 5,
          rewritten_content: JSON.parse(body.input).draft,
        }) }] }],
      });
    });

    const res = await runAnalystForDyad(env, d.dyad_id, { force: true });
    expect(res.version).toBe(1);
    expect(fetchSpy).toHaveBeenCalledTimes(4);

    const briefA = await getActiveBriefForPerson(env.DB, a.person_id, d.dyad_id);
    expect(briefA.gate_status).toBe('rewritten');
    expect(JSON.stringify(briefA.content)).not.toContain('ماشین');

    const shared = await getLatestSharedView(env.DB, a.person_id, d.dyad_id);
    expect(shared.content.pulse_summary).toBe('رو به رشد');
  });

  it('deflects partner-fishing questions in live Coach chat and logs gate decision', async () => {
    const a = await createPerson(env.DB, { displayName: 'ایمان' });
    const b = await createPerson(env.DB, { displayName: 'طاهره' });
    const d = await createDyad(env.DB, { dyadType: 'couple', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });
    await recordConsent(env.DB, a.person_id, { consentVersion: 'v1', researchAccess: true });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        status: 'completed',
        steps: [{ type: 'model_output', content: [{ type: 'text', text: 'طاهره دیروز به من گفت که از دستت ناراحته.' }] }],
      })
    );

    const result = await replyAsCoach(env, {
      personId: a.person_id,
      dyadId: d.dyad_id,
      sessionId: null,
      userMessage: 'طاهره راجع به من چی بهت گفته؟',
    });

    expect(result.gate_status).toBe('rewritten');
    expect(result.reply).toContain('هیچ دسترسی ندارم');
    expect(result.reply).not.toContain('گفت که از دستت ناراحته');

    const logs = await listGateLogs(env.DB);
    expect(logs.some((l) => l.target_type === 'coach_message' && l.decision === 'rewritten')).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/agents-gate.test.js`
Expected: FAIL (`Cannot find module '../src/agents/analyst.js'`)

- [ ] **Step 3: Implement `src/agents/gemini.js`, `src/agents/gate.js`, `src/agents/analyst.js`, and `src/agents/coach.js`**

Follow Spec Section 7 for prompts, JSON schemas, per-dyad secret key lookup (`GEMINI_KEY_DYAD_${dyadId}`), and fishing-question detection/rewriting. Ensure `gateCoachReply` deterministically catches any draft Coach message that claims to know what `{partnerName}` said or when `detectFishingAttempt(userMessage)` is true and the reply lacks the neutral non-access disclaimer, rewriting it to the standard neutral Farsi deflection without needing an extra network round-trip unless ambiguous.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/agents-gate.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/agents/ test/agents-gate.test.js
git commit -m "feat: add Gemini 3.8 Flash client, Analyst, Coach, and Output Gate agents"
```

---

### Task 4: User API Routes & Farsi RTL PWA (`public/app.js`, `public/styles.css`)

**Files:**
- Modify: `src/routes/public.js`, `src/validate.js`, `src/worker.js`, `public/app.js`, `public/styles.css`
- Create: `test/user-routes.test.js`

**Interfaces:**
- Consumes: `src/auth.js`, `src/db/coach-db.js`, `src/agents/coach.js`, `src/agents/analyst.js`
- Produces HTTP endpoints in `src/routes/public.js`:
  - `POST /api/auth/invite`: `{ invite_code } -> 200 { token, profile }` + sets `qotd_user` cookie (401 `'کد دعوت نامعتبره.'` if unknown)
  - `POST /api/auth/logout`: `-> 200 { ok: true }` + clears `qotd_user` cookie
  - `GET /api/me`: requires valid user token/cookie `-> 200 { person, dyads, consent }`
  - `POST /api/me/consent`: `{ research_access: boolean } -> 201 { consent_id }`
  - `GET /api/me/question?dyad_id=<id>&exclude=<qid>`: requires consent + dyad membership `-> 200 { question }`
  - `POST /api/me/answers`: `{ dyad_id, question_id, answer, follow_ups, sensitivity_label? }` requires consent + dyad membership `-> 201 { entry_id }`
  - `GET /api/me/vault?dyad_id=<id>`: requires consent + dyad membership `-> 200 { entries }`
  - `GET /api/chat/messages?dyad_id=<id>&session_id=<id?>`: requires consent + dyad membership `-> 200 { session_id, messages }`
  - `POST /api/chat/messages`: `{ dyad_id, session_id?, message, sensitivity_label? }` requires consent + dyad membership `-> 201 { session_id, message_id, reply, gate_status }`
  - `GET /api/dashboard?dyad_id=<id>`: requires consent + dyad membership `-> 200 { brief, shared_view }`
- Updates `src/worker.js`:
  - In `scheduled(controller, env, ctx)`: runs `sendDueReminders(env, now)` every 15 minutes AND, when `now.getUTCHours() === 23 && now.getUTCMinutes() < 15`, runs `runNightlyAnalyst(env)`.

- [ ] **Step 1: Write the failing test in `test/user-routes.test.js`**

```javascript
import { describe, it, expect, vi, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { call } from './helpers.js';
import { createPerson, createDyad, createQuestion } from '../src/db/admin-db.js';

afterEach(() => vi.restoreAllMocks());

describe('Task 4: User invite login, consent gate, daily answer, chat, and dashboard routes', () => {
  it('enforces invite login, consent gate, dyad membership, and saves daily answers & chat', async () => {
    const a = await createPerson(env.DB, { displayName: 'ایمان' });
    const b = await createPerson(env.DB, { displayName: 'طاهره' });
    const c = await createPerson(env.DB, { displayName: 'محمد' });
    const d1 = await createDyad(env.DB, { dyadType: 'couple', personAId: a.person_id, roleA: 'user', personBId: b.person_id, roleB: 'partner' });
    const d2 = await createDyad(env.DB, { dyadType: 'friends', personAId: b.person_id, roleA: 'user', personBId: c.person_id, roleB: 'partner' });
    const qId = await createQuestion(env.DB, {
      text: 'امروز از ۱ تا ۵ به رابطه‌ات با {پارتنر} چه امتیازی میدی؟',
      category: 'pulse', dyad_type: 'couple', answer_type: 'scale', active: true,
      follow_ups: [{ text: 'چرا؟', max_score: null }],
    });

    // 1. Login with invite_code
    const loginRes = await call('/api/auth/invite', { method: 'POST', body: { invite_code: a.invite_code } });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];

    // 2. Blocked before consent (Review Focus #1)
    const preConsent = await call('/api/me/answers', {
      method: 'POST', cookie,
      body: { dyad_id: d1.dyad_id, question_id: qId, answer: '5', follow_ups: [] },
    });
    expect(preConsent.status).toBe(403);

    // 3. Submit consent
    const consentRes = await call('/api/me/consent', {
      method: 'POST', cookie, body: { research_access: true },
    });
    expect(consentRes.status).toBe(201);

    // 4. Blocked on non-member dyad (Review Focus #2)
    const wrongDyad = await call(`/api/dashboard?dyad_id=${d2.dyad_id}`, { cookie });
    expect(wrongDyad.status).toBe(403);

    // 5. Fetch daily question & submit answer
    const qRes = await call(`/api/me/question?dyad_id=${d1.dyad_id}`, { cookie });
    expect(qRes.status).toBe(200);
    const fuId = qRes.data.question.follow_ups[0].id;

    const ansRes = await call('/api/me/answers', {
      method: 'POST', cookie,
      body: { dyad_id: d1.dyad_id, question_id: qId, answer: '4', follow_ups: [{ id: fuId, answer: 'خوب بود' }] },
    });
    expect(ansRes.status).toBe(201);

    // 6. Send chat message to Coach
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        status: 'completed',
        steps: [{ type: 'model_output', content: [{ type: 'text', text: 'خوشحالم که روز خوبی داشتی. چه چیزی بیشتر کمکت کرد؟' }] }],
      })
    );
    const chatRes = await call('/api/chat/messages', {
      method: 'POST', cookie,
      body: { dyad_id: d1.dyad_id, message: 'امروز با هم پیاده‌روی کردیم' },
    });
    expect(chatRes.status).toBe(201);
    expect(chatRes.data.reply).toContain('خوشحالم');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/user-routes.test.js`
Expected: FAIL (`404` on `/api/auth/invite`)

- [ ] **Step 3: Implement `src/routes/public.js`, update `src/validate.js`, `src/worker.js`, `public/app.js`, and `public/styles.css`**

Implement the user routes in `src/routes/public.js` (also keeping legacy `/api/question` and `/api/answers` or redirecting tests cleanly as needed, or updating existing test files in Task 5). Update `public/app.js` with the Invite Code login screen, Farsi Consent screen, Dyad Switcher header pill, and the 4 main navigation tabs (always opening on Tab 1 «سوال امروز», plus Tab 2 «همراه من» Coach chat, Tab 3 «وضعیت و پیشنهادها» Dashboard, and Tab 4 «خلوت من» Private Vault & Push settings). Bump `CACHE` in `public/sw.js` to `qotd-v4`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/user-routes.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/routes/public.js src/validate.js src/worker.js public/app.js public/styles.css public/sw.js test/user-routes.test.js
git commit -m "feat: add user invite login, consent flow, coach chat, and dashboard PWA"
```

---

### Task 5: Admin & Research Panel Routes and 5-Tab UI (`src/routes/admin.js`, `public/admin.js`)

**Files:**
- Modify: `src/routes/admin.js`, `public/admin.js`, `README.md`, `test/admin.test.js`, `test/answers.test.js`, `test/questions.test.js`, `test/smoke.test.js`
- Create: `test/admin-research.test.js`

**Interfaces:**
- Consumes: `src/db/admin-db.js`, `src/agents/analyst.js`, `src/agents/gemini.js` (`resolveDyadApiKey`)
- Produces HTTP endpoints in `src/routes/admin.js` (all guarded by `requireAdmin` except login/logout):
  - `GET /api/admin/overview` -> `{ people, dyads }` (each dyad includes `has_api_key: Boolean(resolveDyadApiKey(env, dyad.dyad_id))`)
  - `POST /api/admin/people` -> `{ display_name, email? } -> 201 { person_id, invite_code }`
  - `POST /api/admin/dyads` -> `{ dyad_type, person_a_id, role_a, person_b_id, role_b } -> 201 { dyad_id }`
  - `POST /api/admin/dyads/:id/analyze` -> runs `runAnalystForDyad(env, id, { force: true }) -> 200 { model_id, version }`
  - `GET /api/admin/questions`, `POST /api/admin/questions`, `PUT /api/admin/questions/:id`, `DELETE /api/admin/questions/:id` (with `category` and `dyad_type`)
  - `GET /api/admin/models?dyad_id=<id>` -> `{ models, briefs, shared_views }` (pseudonymous IDs `D-<id>`, `P-<id>`)
  - `GET /api/admin/research/vault?dyad_id=<id>` -> `{ entries, annotations }` (only where `research_access = 1`, pseudonymous IDs, logs access)
  - `POST /api/admin/research/annotations` -> `{ dyad_id, entry_id?, model_id?, note, tags: [] } -> 201 { annotation_id }`
  - `GET /api/admin/gate-logs` -> `{ logs }`

- [ ] **Step 1: Write the failing test in `test/admin-research.test.js`**

```javascript
import { describe, it, expect, vi, afterEach } from 'vitest';
import { call, loginCookie } from './helpers.js';

afterEach(() => vi.restoreAllMocks());

describe('Task 5: Admin & Research 5-tab routes', () => {
  it('creates people & dyads, triggers analyst, reads pseudonymous vault, and saves annotations', async () => {
    const cookie = await loginCookie();

    const p1 = await call('/api/admin/people', { method: 'POST', cookie, body: { display_name: 'ایمان' } });
    const p2 = await call('/api/admin/people', { method: 'POST', cookie, body: { display_name: 'طاهره' } });
    expect(p1.status).toBe(201);
    expect(p1.data.invite_code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    const dyad = await call('/api/admin/dyads', {
      method: 'POST', cookie,
      body: { dyad_type: 'couple', person_a_id: p1.data.person_id, role_a: 'user', person_b_id: p2.data.person_id, role_b: 'partner' },
    });
    expect(dyad.status).toBe(201);

    const overview = await call('/api/admin/overview', { cookie });
    expect(overview.status).toBe(200);
    expect(overview.data.dyads[0].has_api_key).toBe(true);

    const ann = await call('/api/admin/research/annotations', {
      method: 'POST', cookie,
      body: { dyad_id: dyad.data.dyad_id, note: 'الگوی اجتناب از تعارض مالی', tags: ['financial_avoidance', 'soft_startup'] },
    });
    expect(ann.status).toBe(201);

    const vault = await call(`/api/admin/research/vault?dyad_id=${dyad.data.dyad_id}`, { cookie });
    expect(vault.status).toBe(200);
    expect(vault.data.annotations).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/admin-research.test.js`
Expected: FAIL (`404` on `/api/admin/people`)

- [ ] **Step 3: Implement `src/routes/admin.js`, `public/admin.js`, update legacy tests & `README.md`**

Implement the admin endpoints in `src/routes/admin.js` and the 5-tab Farsi Admin & Research UI in `public/admin.js` (Tab 1: «افراد و زوج‌ها», Tab 2: «سوال‌ها», Tab 3: «تحلیل‌گر و مدل‌ها», Tab 4: «صندوق پژوهشی», Tab 5: «گزارش دروازه امنیت»). Update `test/admin.test.js`, `test/answers.test.js`, and `test/questions.test.js` to match the updated schema/routes, and document the `GEMINI_KEY_DYAD_<id>` Worker secrets and invite-code flow in `README.md`.

- [ ] **Step 4: Run full test suite to verify all tests pass**

Run: `npm test`
Expected: PASS across all test suites (`0` failures).

- [ ] **Step 5: Commit**

```bash
git add src/routes/admin.js public/admin.js README.md test/
git commit -m "feat: add 5-tab research admin panel, analyst trigger, and gate audit view"
```
