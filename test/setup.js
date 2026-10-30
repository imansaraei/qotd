import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach } from 'vitest';

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM research_access_logs'),
    env.DB.prepare('DELETE FROM research_annotations'),
    env.DB.prepare('DELETE FROM gate_logs'),
    env.DB.prepare('DELETE FROM shared_views'),
    env.DB.prepare('DELETE FROM briefs'),
    env.DB.prepare('DELETE FROM relationship_models'),
    env.DB.prepare('DELETE FROM coach_messages'),
    env.DB.prepare('DELETE FROM vault_entries'),
    env.DB.prepare('DELETE FROM chat_sessions'),
    env.DB.prepare('DELETE FROM question_follow_ups'),
    env.DB.prepare('DELETE FROM daily_questions'),
    env.DB.prepare('DELETE FROM consents'),
    env.DB.prepare('DELETE FROM dyad_members'),
    env.DB.prepare('DELETE FROM dyads'),
    env.DB.prepare('DELETE FROM people'),
    env.DB.prepare('DELETE FROM answers'),
    env.DB.prepare('DELETE FROM follow_ups'),
    env.DB.prepare('DELETE FROM questions'),
    env.DB.prepare('DELETE FROM push_subscriptions'),
  ]);
});
