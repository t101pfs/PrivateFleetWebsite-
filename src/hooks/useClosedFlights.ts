import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { DEFAULT_EXCHANGE_RATES } from '@/lib/salesTarget';
import { buildClosedFlights, type ClosedFlight, type ClosedFlightRow } from '@/lib/dashboardMetrics';

/** SAR per unit of each currency, from the newest annual target. */
export async function fetchExchangeRates(): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('sales_targets')
    .select('exchange_rates')
    .order('year', { ascending: false })
    .limit(1);
  // USD and AED are pegged, so the defaults are safe to carry on with. Any
  // other currency is then reported as missing a rate rather than guessed.
  if (error) console.error('Could not load exchange rates:', error);
  return { ...DEFAULT_EXCHANGE_RATES, ...((data?.[0]?.exchange_rates ?? {}) as Record<string, number>) };
}

/** Every sold or lost flight the signed-in user can see, dated and priced. */
export async function fetchClosedFlights(): Promise<ClosedFlight[]> {
  const [flights, history, rates] = await Promise.all([
    supabase
      .from('flight_requests')
      .select('id, status_sales, created_by, created_at, updated_at, quotation_id, pricing_breakdown, operator_contract_signed_at, client_contract_signed_at, client_confirmed_at, leads(assigned_to)')
      .in('status_sales', ['confirmed', 'completed', 'lost']),
    supabase
      .from('flight_status_history')
      .select('flight_id, new_status_sales, previous_status_sales, created_at')
      .in('new_status_sales', ['confirmed', 'lost'])
      // Newest first, so if the API's row limit is ever hit it's the oldest that go.
      .order('created_at', { ascending: false }),
    fetchExchangeRates(),
  ]);
  if (flights.error) throw flights.error;
  if (history.error) throw history.error;
  const rows = flights.data as unknown as ClosedFlightRow[];

  // Only flights without their own price fall back to their quote's.
  const quoteIds = rows
    .filter((f) => (f.pricing_breakdown as { final_total?: number } | null)?.final_total == null && f.quotation_id)
    .map((f) => f.quotation_id as string);
  const quotes = quoteIds.length > 0
    ? await supabase.from('quotes').select('id, total_price, currency').in('id', quoteIds)
    : { data: [], error: null };
  if (quotes.error) throw quotes.error;

  return buildClosedFlights(rows, history.data, quotes.data, rates);
}

export function useClosedFlights(enabled = true) {
  const { supabaseUser } = useAuth();
  return useQuery({
    queryKey: ['dashboard-closed-flights', supabaseUser?.id],
    queryFn: fetchClosedFlights,
    enabled: enabled && !!supabaseUser,
    staleTime: 30000,
  });
}
