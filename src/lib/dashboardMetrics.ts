// What the dashboard counts as a sale or a loss, when it happened and what it
// was worth. Sales follow the same rules as get_sales_by_owner() in the
// database, so the dashboard and the Sales Target page always agree:
//
//   A sale  = a flight that is confirmed (both contracts signed) or completed.
//   Owner   = the lead's assigned Sales rep, else whoever created the flight.
//   Date    = when it was confirmed, not when it was quoted.
//   Amount  = the final client price, after any discount.
import { DEFAULT_EXCHANGE_RATES } from '@/lib/salesTarget';
import { lastMonths, monthKey } from '@/lib/dateRanges';

export const SOLD_STATUSES = ['confirmed', 'completed'];

export interface ClosedFlightRow {
  id: string;
  status_sales: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  quotation_id: string | null;
  pricing_breakdown: unknown;
  operator_contract_signed_at: string | null;
  client_contract_signed_at: string | null;
  client_confirmed_at: string | null;
  leads: { assigned_to: string | null } | null;
}

export interface StatusChangeRow {
  flight_id: string;
  new_status_sales: string | null;
  previous_status_sales: string | null;
  created_at: string;
}

export interface QuoteAmountRow {
  id: string;
  total_price: number | string | null;
  currency: string | null;
}

export interface ClosedFlight {
  id: string;
  outcome: 'sold' | 'lost';
  ownerId: string | null;
  closedAt: Date;
  /** Null when its currency has no exchange rate, so it can't be totalled. */
  amountUsd: number | null;
}

export interface FlightTotal {
  count: number;
  amount: number;
  /** Flights counted, but missing from the amount for lack of an exchange rate. */
  unconverted: number;
}

/** Rates are SAR per 1 unit, as saved in Settings → Annual Target. */
export function toUsd(amount: number, currency: string | null | undefined, rates: Record<string, number>): number | null {
  if (amount === 0) return 0;
  const code = (currency || 'SAR').toUpperCase();
  if (code === 'USD') return amount;
  const sarPerUnit = code === 'SAR' ? 1 : rates[code];
  const sarPerUsd = rates.USD || DEFAULT_EXCHANGE_RATES.USD;
  return sarPerUnit ? (amount * sarPerUnit) / sarPerUsd : null;
}

export function buildClosedFlights(
  flights: ClosedFlightRow[],
  history: StatusChangeRow[],
  quotes: QuoteAmountRow[],
  rates: Record<string, number>
): ClosedFlight[] {
  const firstConfirmed = new Map<string, string>();
  const lastLost = new Map<string, string>();
  const time = (iso: string) => new Date(iso).getTime();
  for (const h of history) {
    if (h.new_status_sales === 'confirmed') {
      const seen = firstConfirmed.get(h.flight_id);
      if (!seen || time(h.created_at) < time(seen)) firstConfirmed.set(h.flight_id, h.created_at);
    } else if (h.new_status_sales === 'lost' && h.previous_status_sales !== 'lost') {
      const seen = lastLost.get(h.flight_id);
      if (!seen || time(h.created_at) > time(seen)) lastLost.set(h.flight_id, h.created_at);
    }
  }
  const quoteById = new Map(quotes.map((q) => [q.id, q]));

  return flights.map((f) => {
    const sold = SOLD_STATUSES.includes(f.status_sales);
    const closedAt = sold
      ? f.operator_contract_signed_at ?? firstConfirmed.get(f.id) ?? f.client_contract_signed_at ?? f.client_confirmed_at ?? f.created_at
      : lastLost.get(f.id) ?? f.updated_at;

    // The currency has to come from the same place as the amount.
    const pricing = f.pricing_breakdown as { final_total?: number | string | null; currency?: string } | null;
    const quote = f.quotation_id ? quoteById.get(f.quotation_id) : undefined;
    const [amount, currency] = pricing?.final_total != null
      ? [pricing.final_total, pricing.currency]
      : [quote?.total_price, quote?.currency];

    return {
      id: f.id,
      outcome: sold ? 'sold' : 'lost',
      ownerId: f.leads?.assigned_to ?? f.created_by,
      closedAt: new Date(closedAt),
      amountUsd: toUsd(Number(amount) || 0, currency, rates),
    };
  });
}

/** Flights with this outcome that closed in [from, to). */
export function totalClosed(flights: ClosedFlight[], outcome: ClosedFlight['outcome'], from: Date, to: Date): FlightTotal {
  const matching = flights.filter((f) => f.outcome === outcome && f.closedAt >= from && f.closedAt < to);
  return {
    count: matching.length,
    amount: matching.reduce((sum, f) => sum + (f.amountUsd ?? 0), 0),
    unconverted: matching.filter((f) => f.amountUsd === null).length,
  };
}

/** Sales per month for the last six months, by the month each was confirmed. */
export function monthlyRevenue(flights: ClosedFlight[], now = new Date()) {
  return lastMonths(6, now).map(({ key, label }) => {
    const sold = flights.filter((f) => f.outcome === 'sold' && monthKey(f.closedAt) === key);
    return { key, month: label, revenue: Math.round(sold.reduce((sum, f) => sum + (f.amountUsd ?? 0), 0)) };
  });
}

export type QuoteOutcome = 'Draft' | 'Sent' | 'Accepted' | 'Lost' | 'Expired';

/** Where a flight's current quote stands. A quote stays "sent" in the
 * database when its flight is lost, so the flight's own status decides first. */
export function quoteOutcome(quoteStatus: string | null, flightStatus: string): QuoteOutcome {
  if (SOLD_STATUSES.includes(flightStatus) || quoteStatus === 'accepted' || quoteStatus === 'converted') return 'Accepted';
  if (flightStatus === 'lost' || flightStatus === 'cancelled' || quoteStatus === 'rejected') return 'Lost';
  if (quoteStatus === 'expired') return 'Expired';
  return quoteStatus === 'sent' ? 'Sent' : 'Draft';
}
