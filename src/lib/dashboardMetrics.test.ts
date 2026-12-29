import { describe, expect, it } from 'vitest';
import { appToday, getDateRangeBounds, lastMonths } from './dateRanges';
import { buildClosedFlights, monthlyRevenue, quoteOutcome, toUsd, totalClosed, type ClosedFlightRow } from './dashboardMetrics';

const RATES = { USD: 3.75, AED: 1.0211 };
const NOW = new Date('2026-12-29T10:00:00Z');

const flight = (over: Partial<ClosedFlightRow>): ClosedFlightRow => ({
  id: 'f', status_sales: 'confirmed', created_by: 'creator', created_at: '2026-10-01T09:00:00Z',
  updated_at: '2026-12-28T09:00:00Z', quotation_id: null, pricing_breakdown: { final_total: 1000, currency: 'USD' },
  operator_contract_signed_at: null, client_contract_signed_at: null, client_confirmed_at: null, leads: null, ...over,
});
const build = (rows: ClosedFlightRow[], history = [], quotes = []) => buildClosedFlights(rows, history, quotes, RATES);

describe('date ranges', () => {
  it('starts each period at midnight in Riyadh', () => {
    expect(getDateRangeBounds('month', NOW)).toMatchObject({ start: '2026-12-01', end: '2027-01-01', prevStart: '2026-11-01' });
    expect(getDateRangeBounds('month', NOW).startAt.toISOString()).toBe('2026-11-30T21:00:00.000Z');
    expect(getDateRangeBounds('week', NOW)).toMatchObject({ start: '2026-12-27', end: '2027-01-03', prevStart: '2026-12-20' });
    expect(getDateRangeBounds('quarter', new Date('2027-02-10T00:00:00Z'))).toMatchObject({ start: '2027-01-01', prevStart: '2026-10-01' });
  });
  it('uses the Riyadh day after midnight there', () => {
    expect(appToday(new Date('2026-12-28T22:00:00Z'))).toBe('2026-12-29');
  });
  it('never skips or repeats a month on the 31st', () => {
    expect(lastMonths(6, new Date('2026-12-31T10:00:00Z')).map((m) => m.key))
      .toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  });
});

describe('closed flights', () => {
  it('dates a sale by its confirmation and counts completed flights', () => {
    const { startAt, endAt } = getDateRangeBounds('week', NOW);
    const flights = build([
      flight({ id: 'a', operator_contract_signed_at: '2026-12-28T09:00:00Z' }),
      flight({ id: 'b', status_sales: 'completed', operator_contract_signed_at: '2026-12-27T09:00:00Z' }),
      flight({ id: 'c', operator_contract_signed_at: '2026-11-05T09:00:00Z' }),
    ]);
    expect(totalClosed(flights, 'sold', startAt, endAt)).toEqual({ count: 2, amount: 2000, unconverted: 0 });
  });
  it('only counts losses from the period, by the day they were marked lost', () => {
    const { startAt, endAt } = getDateRangeBounds('week', NOW);
    const change = (flight_id: string, created_at: string) => ({ flight_id, created_at, new_status_sales: 'lost', previous_status_sales: 'in_progress' });
    const flights = buildClosedFlights(
      [flight({ id: 'old', status_sales: 'lost' }), flight({ id: 'new', status_sales: 'lost' })],
      [change('old', '2026-11-01T06:00:00Z'), change('new', '2026-12-28T06:00:00Z')], [], RATES);
    expect(totalClosed(flights, 'lost', startAt, endAt).count).toBe(1);
  });
  it('converts currencies and reports what it cannot convert', () => {
    expect(toUsd(3750, 'SAR', RATES)).toBe(1000);
    expect(toUsd(3750, null, RATES)).toBe(1000);
    expect(toUsd(500, 'EUR', RATES)).toBeNull();
    const flights = build([flight({ operator_contract_signed_at: '2026-12-28T09:00:00Z', pricing_breakdown: { final_total: 5, currency: 'EUR' } })]);
    const { startAt, endAt } = getDateRangeBounds('week', NOW);
    expect(totalClosed(flights, 'sold', startAt, endAt)).toEqual({ count: 1, amount: 0, unconverted: 1 });
  });
  it("falls back to the quote's price and credits the lead's owner", () => {
    const [f] = buildClosedFlights([flight({ pricing_breakdown: null, quotation_id: 'q', leads: { assigned_to: 'owner' } })],
      [], [{ id: 'q', total_price: '7500', currency: 'SAR' }], RATES);
    expect(f).toMatchObject({ ownerId: 'owner', amountUsd: 2000 });
  });
  it('includes the last day of a month in that month', () => {
    const data = monthlyRevenue(build([flight({ operator_contract_signed_at: '2026-11-30T15:00:00Z' })]), NOW);
    expect(data.map((d) => d.revenue)).toEqual([0, 0, 0, 0, 1000, 0]);
  });
});

it("reads a quote's outcome from its flight first", () => {
  expect(quoteOutcome('sent', 'lost')).toBe('Lost');
  expect(quoteOutcome('sent', 'completed')).toBe('Accepted');
  expect(quoteOutcome('sent', 'in_progress')).toBe('Sent');
});
