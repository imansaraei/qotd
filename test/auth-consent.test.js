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
