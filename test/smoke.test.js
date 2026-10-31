import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { call } from './helpers.js';

describe('worker', () => {
  it('answers unknown API routes with a JSON 404', async () => {
    const r = await call('/api/nope');
    expect(r.status).toBe(404);
    expect(r.data.error).toBeTypeOf('string');
  });

  it('has the schema applied', async () => {
    const { results } = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
    expect(results.map((r) => r.name)).toEqual(expect.arrayContaining([
      'questions', 'follow_ups', 'answers', 'push_subscriptions',
      'people', 'dyads', 'dyad_members', 'consents', 'daily_questions',
      'vault_entries', 'relationship_models', 'briefs', 'shared_views',
      'gate_logs', 'research_annotations', 'research_access_logs',
    ]));
  });
});
