import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { DEFAULT_QUARTER_WEIGHTS, type SalesRow, type SalesTarget, type TargetMember } from '@/lib/salesTarget';

/** Every year's plan, newest first. There is one small row per year. */
export function useSalesTargets() {
  return useQuery({
    queryKey: ['sales-targets'],
    queryFn: async (): Promise<SalesTarget[]> => {
      const { data, error } = await supabase
        .from('sales_targets')
        .select('year, annual_target, quarter_weights, quarter_notes, members, exchange_rates')
        .order('year', { ascending: false });
      if (error) throw error;
      return data.map((row) => ({
        year: row.year,
        annual_target: Number(row.annual_target),
        quarter_weights: row.quarter_weights?.map(Number) ?? [...DEFAULT_QUARTER_WEIGHTS],
        quarter_notes: row.quarter_notes ?? ['', '', '', ''],
        members: (row.members ?? []) as unknown as TargetMember[],
        exchange_rates: (row.exchange_rates ?? {}) as Record<string, number>,
      }));
    },
  });
}

/** Confirmed sales for the year, totalled per owner, month and currency. */
export function useSalesByOwner(year: number, enabled = true) {
  return useQuery({
    queryKey: ['sales-by-owner', year],
    queryFn: async (): Promise<SalesRow[]> => {
      const { data, error } = await supabase.rpc('get_sales_by_owner', { p_year: year });
      if (error) throw error;
      return (data ?? []).map((r) => ({ ...r, amount: Number(r.amount) }));
    },
    enabled,
  });
}
