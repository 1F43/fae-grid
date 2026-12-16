/** Checks that data grid filtering compares finite numeric strings and supports open, reversed and invalid ranges. */

import { describe, expect, it } from 'vitest';
import { matchesComparison, matchesExternalFilter, toComparable } from '../DataGrid.filtering';

describe('grid comparison semantics', () => {
  it.each([null, undefined, '', ' ', false, true, {}, NaN, Infinity])('excludes missing/invalid numeric value %j from zero comparisons', value => {
    expect(matchesComparison(value, { operator: 'eq', value: '0' }, 'number')).toBe(false);
    expect(matchesComparison(value, { operator: 'lte', value: '0' }, 'number')).toBe(false);
  });
  it('compares finite numeric strings and supports open, reversed and invalid ranges', () => {
    expect(matchesComparison('0', { operator: 'eq', value: '0' }, 'number')).toBe(true);
    expect(matchesComparison(5, { operator: 'between', value: '', valueTo: '10' }, 'number')).toBe(true);
    expect(matchesComparison(5, { operator: 'between', value: '10', valueTo: '0' }, 'number')).toBe(true);
    expect(matchesComparison(5, { operator: 'between', value: 'invalid', valueTo: '10' }, 'number')).toBe(false);
  });
  it('matches calendar dates regardless of time of day and uses the displayed epoch convention', () => {
    const day = new Date(2026, 8, 14, 18, 30);
    expect(matchesComparison(day, { operator: 'eq', value: '2026-09-14' }, 'date')).toBe(true);
    expect(matchesComparison(day, { operator: 'between', value: '2026-09-14', valueTo: '2026-09-14' }, 'date')).toBe(true);
    expect(toComparable(day.getTime() / 1000, 'datetime')).toBe(day.getTime());
    expect(toComparable(day.toISOString(), 'datetime')).toBe(day.getTime());
    expect(toComparable('2026-02-31', 'date')).toBeNull();
    expect(toComparable('2026-02-31T12:00:00Z', 'datetime')).toBeNull();
    expect(toComparable('2026-02-31T12:00:00.123', 'datetime')).toBeNull();
  });
  it('treats minute- and day-precision upper bounds as covering the whole minute or day', () => {
    const late = new Date(2024, 0, 31, 23, 59, 30);
    expect(matchesComparison(late, { operator: 'between', value: '2024-01-01T00:00', valueTo: '2024-01-31T23:59' }, 'datetime')).toBe(true);
    expect(matchesComparison(late, { operator: 'between', value: '2024-01-01', valueTo: '2024-01-31' }, 'datetime')).toBe(true);
    expect(matchesComparison(new Date(2024, 1, 1), { operator: 'between', value: '2024-01-01', valueTo: '2024-01-31' }, 'datetime')).toBe(false);
    expect(matchesComparison(late, { operator: 'lte', value: '2024-01-31T23:59' }, 'datetime')).toBe(true);
    expect(matchesComparison('17:30:45', { operator: 'between', value: '09:00', valueTo: '17:30' }, 'time')).toBe(true);
    expect(matchesComparison('17:31:00', { operator: 'between', value: '09:00', valueTo: '17:30' }, 'time')).toBe(false);
    expect(matchesComparison('17:30:45', { operator: 'between', value: '17:30', valueTo: '09:00' }, 'time')).toBe(true);
    // Bounds with explicit seconds stay exact.
    expect(matchesComparison('17:30:45', { operator: 'lte', value: '17:30:00' }, 'time')).toBe(false);
  });
  it('matches Date-backed clock values and rejects malformed clock strings', () => {
    expect(toComparable(new Date(2026, 8, 14, 12, 15, 30), 'time')).toBe(toComparable('12:15:30', 'time'));
    expect(toComparable('12:15:30.125', 'time')).toBe(44130.125);
    for (const value of ['25:00', '12:99', '12:15garbage', '12:15:99']) expect(toComparable(value, 'time')).toBeNull();
  });
  it('normalizes public local filters without silently accepting unsupported objects', () => {
    expect(matchesExternalFilter('BTC', 'bt', 'text', 'en')).toBe(true);
    expect(matchesExternalFilter('ETH', 'BTC', 'text', 'en')).toBe(false);
    expect(matchesExternalFilter(5, [4, 5], 'number', 'en')).toBe(true);
    expect(matchesExternalFilter(5, { min: 4, max: 6 }, 'number', 'en')).toBe(true);
    expect(matchesExternalFilter(5, { operator: 'gt', value: '6' }, 'number', 'en')).toBe(false);
    expect(matchesExternalFilter(false, false, 'text', 'en')).toBe(true);
    expect(matchesExternalFilter(5, { unsupported: true }, 'number', 'en')).toBe(false);
  });
  it('preserves milliseconds and epoch units in external temporal bounds', () => {
    const timestamp = new Date('2026-09-14T12:15:30.125Z');
    expect(matchesExternalFilter(timestamp, { operator: 'eq', value: timestamp }, 'datetime', 'en')).toBe(true);
    expect(matchesExternalFilter(timestamp, { min: timestamp.getTime(), max: timestamp.getTime() }, 'datetime', 'en')).toBe(true);
    expect(matchesExternalFilter(timestamp, { min: new Date('invalid') }, 'datetime', 'en')).toBe(false);
  });
});
