// Caches the app shell so the installed app opens offline. API calls and the admin panel always go to the network.
const CACHE = 'qotd-v5';
const SHELL = [
  '/', '/app.js', '/ui.js', '/reminders.js', '/shared/questions.js', '/styles.css', '/manifest.webmanifest',
  '/fonts/Vazirmatn.woff2', '/icons/icon-192.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return;

  // Assets requested by the admin page must match the admin page's own version, so skip the cache for them.
  if (event.request.referrer && new URL(event.request.referrer).pathname.startsWith('/admin')) return;

  // Stale-while-revalidate: answer from the cache at once, refresh it in the background.
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    const cached = await cache.match(event.request, event.request.mode === 'navigate' ? { ignoreSearch: true } : undefined);
    const fresh = fetch(event.request).then((response) => {
      if (response.ok) cache.put(event.request, response.clone());
      return response;
    });
    if (cached) {
      event.waitUntil(fresh.catch(() => {}));
      return cached;
    }
    return fresh;
  }));
});

// Daily reminder. The push carries no payload; the text is fixed here.
self.addEventListener('push', (event) => {
  event.waitUntil(self.registration.showNotification('سوال روز', {
    body: 'سوال امروز رو پاسخ دادی؟',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: 'qotd-reminder',
    renotify: true,
    lang: 'fa',
    dir: 'rtl',
    data: { url: '/?new=1' },
  }));
});

// Tapping the reminder brings the app forward with a new question: reuse an open app window, else open one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = windows.find((client) => {
      const url = new URL(client.url);
      return url.origin === location.origin && !url.pathname.startsWith('/admin');
    });
    if (app) {
      app.postMessage({ type: 'new-question' });
      await app.focus();
      return;
    }
    await self.clients.openWindow(event.notification.data?.url ?? '/?new=1');
  })());
});
