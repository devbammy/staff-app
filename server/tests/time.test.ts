import { describe, expect, it } from 'vitest';
import {
  isWeekendWorkDate,
  lagosTimeOn,
  monthBounds,
  parseMonthKey,
  parseWorkDate,
  workDateOf,
} from '../lib/time.js';

describe('lib/time', () => {
  it('maps an instant to the Lagos calendar day', () => {
    // 23:30 UTC on Jan 6 is 00:30 on Jan 7 in Lagos
    expect(workDateOf(new Date('2030-01-06T23:30:00Z')).toISOString()).toBe(
      '2030-01-07T00:00:00.000Z',
    );
    // 22:59 UTC is still Jan 6 in Lagos
    expect(workDateOf(new Date('2030-01-06T22:59:00Z')).toISOString()).toBe(
      '2030-01-06T00:00:00.000Z',
    );
  });

  it('converts Lagos wall-clock to the right instant', () => {
    const d = parseWorkDate('2030-01-07');
    expect(lagosTimeOn(d, 9, 15).toISOString()).toBe('2030-01-07T08:15:00.000Z');
  });

  it('detects weekends on work dates', () => {
    expect(isWeekendWorkDate(parseWorkDate('2030-01-05'))).toBe(true); // Sat
    expect(isWeekendWorkDate(parseWorkDate('2030-01-07'))).toBe(false); // Mon
  });

  it('rejects invalid dates and months', () => {
    expect(parseWorkDate('2030-02-30')).toBeNull();
    expect(parseWorkDate('nope')).toBeNull();
    expect(parseWorkDate(undefined)).toBeNull();
    expect(parseMonthKey('2030-13')).toBeNull();
  });

  it('builds month bounds', () => {
    const { start, end } = monthBounds(2030, 2);
    expect(start.toISOString()).toBe('2030-02-01T00:00:00.000Z');
    expect(end.toISOString()).toBe('2030-02-28T23:59:59.999Z');
  });
});
