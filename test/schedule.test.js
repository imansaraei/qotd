import { describe, it, expect } from 'vitest';
import { localSlot, dueSlot, isDue, isValidTimeZone, REMINDER_HOURS } from '../src/schedule.js';

const at = (iso) => new Date(iso);
const sub = (timezone, last_sent = null) => ({ timezone, last_sent });

describe('localSlot', () => {
  it('uses half-hour offsets (Asia/Tehran is +03:30)', () => {
    expect(localSlot(at('2026-10-13T06:30:00Z'), 'Asia/Tehran')).toEqual({ key: '2026-10-13 10', hour: 10 });
    expect(localSlot(at('2026-10-13T06:15:00Z'), 'Asia/Tehran')).toEqual({ key: '2026-10-13 09', hour: 9 });
  });

  it('uses 45-minute offsets (Asia/Kathmandu is +05:45)', () => {
    expect(localSlot(at('2026-10-13T04:15:00Z'), 'Asia/Kathmandu')).toEqual({ key: '2026-10-13 10', hour: 10 });
  });

  it('writes midnight as 00, not 24', () => {
    expect(localSlot(at('2026-10-13T00:00:00Z'), 'UTC')).toEqual({ key: '2026-10-13 00', hour: 0 });
  });

  it('rolls the date over in both directions', () => {
    // 00:30 the next day in Tehran.
    expect(localSlot(at('2026-10-13T21:00:00Z'), 'Asia/Tehran').key).toBe('2026-10-14 00');
    // 22:00 the previous day in Los Angeles (PDT, -07:00).
    expect(localSlot(at('2026-10-14T05:00:00Z'), 'America/Los_Angeles')).toEqual({ key: '2026-10-13 22', hour: 22 });
  });

  it('follows DST on both sides of the change (Europe/London)', () => {
    // Spring forward on 2026-03-29 at 01:00 UTC.
    expect(localSlot(at('2026-03-28T10:00:00Z'), 'Europe/London').hour).toBe(10);
    expect(localSlot(at('2026-03-29T09:00:00Z'), 'Europe/London').hour).toBe(10);
    expect(localSlot(at('2026-03-29T10:00:00Z'), 'Europe/London').hour).toBe(11);
    // Fall back on 2026-10-25 at 01:00 UTC.
    expect(localSlot(at('2026-10-24T09:00:00Z'), 'Europe/London').hour).toBe(10);
    expect(localSlot(at('2026-10-25T09:00:00Z'), 'Europe/London').hour).toBe(9);
    expect(localSlot(at('2026-10-25T10:00:00Z'), 'Europe/London')).toEqual({ key: '2026-10-25 10', hour: 10 });
  });
});

describe('isDue / dueSlot', () => {
  it('sends at 10:00 and 22:00 local time only', () => {
    expect(REMINDER_HOURS).toEqual([10, 22]);
    expect(dueSlot(sub('Asia/Tehran'), at('2026-10-13T06:30:00Z'))).toBe('2026-10-13 10');
    expect(isDue(sub('Asia/Tehran'), at('2026-10-13T06:15:00Z'))).toBe(false);
    expect(dueSlot(sub('Asia/Tehran'), at('2026-10-13T18:30:00Z'))).toBe('2026-10-13 22');
    expect(isDue(sub('Asia/Tehran'), at('2026-10-13T12:00:00Z'))).toBe(false);
  });

  it('still sends from a late run within the same local hour', () => {
    expect(dueSlot(sub('Asia/Tehran'), at('2026-10-13T07:15:00Z'))).toBe('2026-10-13 10');
  });

  it('does not send twice for the same slot', () => {
    expect(isDue(sub('Asia/Tehran', '2026-10-13 10'), at('2026-10-13T06:45:00Z'))).toBe(false);
    expect(dueSlot(sub('Asia/Tehran', '2026-10-12 22'), at('2026-10-13T06:45:00Z'))).toBe('2026-10-13 10');
  });

  it('is due at 10:00 local on both sides of a DST change', () => {
    expect(dueSlot(sub('Europe/London'), at('2026-03-28T10:00:00Z'))).toBe('2026-03-28 10');
    expect(dueSlot(sub('Europe/London'), at('2026-03-29T09:00:00Z'))).toBe('2026-03-29 10');
    expect(isDue(sub('Europe/London'), at('2026-03-29T10:00:00Z'))).toBe(false);
  });

  it('is never due for an unknown time zone', () => {
    expect(isDue(sub('Mars/Olympus'), at('2026-10-13T10:00:00Z'))).toBe(false);
  });
});

describe('isValidTimeZone', () => {
  it('accepts IANA names and rejects everything else', () => {
    expect(isValidTimeZone('Asia/Tehran')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone(42)).toBe(false);
    expect(isValidTimeZone(`Asia/${'x'.repeat(60)}`)).toBe(false);
  });
});
