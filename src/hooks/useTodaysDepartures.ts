import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { appToday } from '@/lib/dateRanges';

export interface TodaysDeparture {
  id: string;
  routeFrom: string;
  routeTo: string;
  departureTime: string;
  passengers: number;
  passengersRange: string | null;
  clientName: string | null;
  statusSales: string;
  statusOps: string;
}

export function useTodaysDepartures() {
  const { user, supabaseUser } = useAuth();
  const isOps = user?.role === 'operations';

  return useQuery({
    queryKey: ['todays-departures', user?.role, supabaseUser?.id],
    queryFn: async (): Promise<TodaysDeparture[]> => {
      let query = supabase
        .from('flight_requests')
        .select('id, route_from, route_to, departure_time, passengers, passengers_range, client_name, status_sales, status_ops')
        .eq('departure_date', appToday())
        .not('status_sales', 'in', '(cancelled,lost)')
        .order('departure_time', { ascending: true });

      // Sales: row-level security already limits this to their own and shared flights.
      if (isOps) query = query.eq('assigned_ops_id', supabaseUser?.id);

      const { data, error } = await query;
      if (error) throw error;

      return (data || []).map((f) => ({
        id: f.id,
        routeFrom: f.route_from,
        routeTo: f.route_to,
        departureTime: f.departure_time,
        passengers: f.passengers,
        passengersRange: f.passengers_range,
        // Ops never sees client identity, matching the rest of the app's visibility rule.
        clientName: isOps ? null : f.client_name,
        statusSales: f.status_sales,
        statusOps: f.status_ops,
      }));
    },
    enabled: !!user && !!supabaseUser,
    staleTime: 30000,
  });
}
