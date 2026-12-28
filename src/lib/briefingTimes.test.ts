import { describe, expect, it } from 'vitest';
import { briefingIssuedDate, legArrival, legDuration } from './briefingTimes';

const RUH = 'Riyadh (OERK)';
const AUH = 'Abu Dhabi (OMAD)';
const JED = 'Jeddah (OEJN)';
const out = { date: '2026-12-07', from: RUH, to: AUH };
const back = { date: '2026-12-08', from: AUH, to: RUH };

it('dates a briefing by its approval day in KSA, or today until then', () => {
  const now = new Date('2026-12-28T12:00:00Z');
  expect(briefingIssuedDate('2026-12-05T22:30:00Z', now)).toBe('2026-12-06');
  expect(briefingIssuedDate(null, now)).toBe('2026-12-28');
});

describe('briefing leg times', () => {
  it("gives arrival in the destination's local time, both ways", () => {
    expect(legArrival(out, '16:00', '1h 25m')).toBe('18:25');
    expect(legArrival(back, '16:00', '1h 25m')).toBe('16:25');
  });
  it('is departure + duration within one timezone', () => {
    expect(legArrival({ ...out, to: JED }, '16:00', '1h 25m')).toBe('17:25');
  });
  it('marks an arrival on the next local day', () => {
    expect(legArrival(out, '22:00', '1h 25m')).toBe('00:25 (+1)');
  });
  it('falls back to departure + duration for an unknown airport', () => {
    expect(legArrival({ ...out, to: 'Somewhere' }, '16:00', '1h 25m')).toBe('17:25');
  });
  it('is blank without a departure time or duration', () => {
    expect(legArrival(out, '', '1h 25m')).toBe('');
    expect(legArrival(out, '16:00', '')).toBe('');
  });
  it('reuses the first duration only between the same two airports', () => {
    expect(legDuration(back, out, '1h 20m')).toBe('1h 20m');
    expect(legDuration({ ...back, to: 'London (EGLL)' }, out, '1h 20m')).toMatch(/^[78]h/);
  });
});
