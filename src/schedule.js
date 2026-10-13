// When to send the daily reminders. Pure functions: the cron handler passes in the current time.

export const REMINDER_HOURS = [10, 22];
const MAX_TIMEZONE = 64;

const formatters = new Map();

function formatter(timeZone) {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
    });
    formatters.set(timeZone, format);
  }
  return format;
}

// The local hour `date` falls in, as a key such as '2026-10-13 10'. Intl handles half-hour offsets and DST.
export function localSlot(date, timeZone) {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(date).map((p) => [p.type, p.value]));
  return { key: `${parts.year}-${parts.month}-${parts.day} ${parts.hour}`, hour: Number(parts.hour) };
}

// The slot key to send now, or null when this subscription is not due (wrong hour, already sent, bad zone).
export function dueSlot(sub, date) {
  let slot;
  try {
    slot = localSlot(date, sub.timezone);
  } catch {
    return null; // a zone the runtime no longer knows; never let one row stop the others
  }
  return REMINDER_HOURS.includes(slot.hour) && sub.last_sent !== slot.key ? slot.key : null;
}

export const isDue = (sub, date) => dueSlot(sub, date) !== null;

export function isValidTimeZone(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_TIMEZONE) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
