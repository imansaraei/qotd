import { fail } from './http.js';
import { publicRoutes } from './routes/public.js';
import { pushRoutes } from './routes/push.js';
import { adminRoutes } from './routes/admin.js';
import { sendDueReminders } from './push.js';
import { runNightlyAnalyst } from './agents/analyst.js';

const routes = [...publicRoutes, ...pushRoutes, ...adminRoutes];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    for (const route of routes) {
      const match = url.pathname.match(route.pattern);
      if (!match || request.method !== route.method) continue;
      const ctx = { request, env, url, params: match.slice(1) };
      try {
        const denied = route.guard ? await route.guard(ctx) : null;
        return denied ?? (await route.handler(ctx));
      } catch (err) {
        console.error(err);
        return fail(500, 'یه مشکلی پیش اومد. دوباره امتحان کن.');
      }
    }
    return fail(404, 'پیدا نشد.');
  },

  // Cron trigger (wrangler.toml [triggers]): every 15 minutes, send the reminders that are due.
  scheduled(controller, env, ctx) {
    const now = new Date(controller.scheduledTime);
    const isNightly = now.getUTCHours() === 23 && now.getUTCMinutes() < 15;
    ctx.waitUntil(
      Promise.all([
        sendDueReminders(env, now),
        ...(isNightly ? [runNightlyAnalyst(env)] : []),
      ]),
    );
  },
};
