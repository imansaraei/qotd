// Web Push plumbing for the daily reminders (browser only). The server decides when to send; see src/push.js.
import { api } from './ui.js';

// iPhone/iPad Safari has no PushManager outside a Home Screen app, so those users are told to install first.
export function reminderSupport() {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'supported';
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  return ios && !standalone ? 'ios-needs-install' : 'unsupported';
}

export const notificationPermission = () => ('Notification' in window ? Notification.permission : 'default');

function fromBase64url(text) {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

const ENABLE_FAILED = 'روشن کردن یادآوری نشد. دوباره امتحان کن.';
const READY_TIMEOUT_MS = 10 * 1000;

// navigator.serviceWorker.ready never settles if the service worker failed to install, so give up after a while.
function readyRegistration() {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error(ENABLE_FAILED)), READY_TIMEOUT_MS)),
  ]);
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

function saveSubscription(deviceId, subscription) {
  return api('/api/push/subscribe', {
    method: 'POST',
    body: { device_id: deviceId, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, subscription: subscription.toJSON() },
  });
}

export async function isSubscribed() {
  if (reminderSupport() !== 'supported') return false;
  return (await currentSubscription()) !== null;
}

// Call straight from a tap: iOS shows the permission prompt only for a user gesture, so nothing is awaited before it.
export async function enableReminders(deviceId) {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('بدون اجازه‌ی اعلان نمی‌شه یادآوری فرستاد.');
  const { publicKey } = await api('/api/push/config');
  const registration = await readyRegistration();
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64url(publicKey) });
    } catch {
      throw new Error(ENABLE_FAILED);
    }
  }
  await saveSubscription(deviceId, subscription);
}

// The browser subscription goes first; if telling the server fails, its next push gets 410 and the row is deleted then.
export async function disableReminders() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint } }).catch(() => {});
}

// Re-sends an existing subscription on start-up so the server has this device's current time zone.
export async function refreshSubscription(deviceId) {
  if (reminderSupport() !== 'supported' || notificationPermission() !== 'granted') return;
  const subscription = await currentSubscription();
  if (subscription) await saveSubscription(deviceId, subscription);
}
