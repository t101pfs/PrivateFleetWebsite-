import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { DateRangeOption, appToday, getDateRangeBounds, dateRangeTrendLabels } from '@/lib/dateRanges';
import { SOLD_STATUSES, totalClosed } from '@/lib/dashboardMetrics';
import { resolveListStage } from '@/components/leads/leadPipeline';
import { fetchClosedFlights } from '@/hooks/useClosedFlights';

export interface Trend {
  value: number;
  isPositive: boolean;
  label: string;
}

export interface DashboardStats {
  /** Deals neither won nor lost - the same count as Open Flights on the Flights page. */
  openFlights: number;
  /** Confirmed flights still to be completed. Not part of openFlights. */
  awaitingCompletion: number;
  // Sales and Admin, for the selected period. Amounts are in USD.
  revenue: number;
  revenueTrend?: Trend;
  confirmedFlightsCount: number;
  confirmedFlightsAmount: number;
  lostFlightsCount: number;
  lostFlightsAmount: number;
  /** Flights left out of those amounts because their currency has no exchange rate. */
  unconvertedCount: number;
  // Sales
  /** Quotation options Ops has published and is waiting on this rep to review/select before a quotation can go out. */
  optionsAwaitingReview: number;
  totalClients: number;
  // Operations
  pendingRequests: number;
  inSourcing: number;
  confirmedToday: number;
  assignedFlights: number;
  assignedFlightsTrend?: Trend;
}

const CLOSED = '(completed,cancelled,lost)';
const DEAD = '(cancelled,lost)';

/** Throws on failure, so a failed query is never shown as a real zero. */
async function countRows(query: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

/** Uses the Flights page's own stage rule, so both pages show one number. */
async function countOpenFlights(): Promise<number> {
  const [leads, completed] = await Promise.all([
    supabase.from('leads').select('id, status, converted_to_client_id'),
    supabase.from('flight_requests').select('lead_id').eq('status_sales', 'completed').not('lead_id', 'is', null),
  ]);
  if (leads.error) throw leads.error;
  if (completed.error) throw completed.error;
  const completedLeadIds = new Set(completed.data.map((f) => f.lead_id));
  return leads.data.filter((l) => resolveListStage(l, completedLeadIds.has(l.id)) === 'open').length;
}

// Percent change from `previous` to `current`. Undefined when the previous
// period was zero: there is no percentage to give.
function computeTrend(current: number, previous: number, range: DateRangeOption): Trend | undefined {
  if (previous === 0) return undefined;
  const change = ((current - previous) / previous) * 100;
  return { value: Math.round(change), isPositive: change >= 0, label: dateRangeTrendLabels[range] };
}

export function useDashboardStats(dateRange: DateRangeOption = 'month') {
  const { user, supabaseUser, effectiveRole } = useAuth();
  const queryClient = useQueryClient();
  const isSales = effectiveRole === 'sales';
  const isOps = effectiveRole === 'operations' || effectiveRole === 'senior_operations';
  const isAdmin = effectiveRole === 'admin' || effectiveRole === 'super_admin';
  // Real role (not the super_admin view-mode override) — controls whether stats
  // are scoped to "my own" records or shown system-wide. Senior Operations is
  // deliberately excluded here (same as Admin) - their whole point is
  // team-wide visibility, not just their own assigned work.
  const isRealSales = user?.role === 'sales';
  const isRealOps = user?.role === 'operations';

  // Set up real-time subscriptions for stats updates
  useEffect(() => {
    if (!user || !supabaseUser) return;

    const channels: ReturnType<typeof supabase.channel>[] = [];

    // Subscribe to flight_requests changes
    const flightChannel = supabase
      .channel('dashboard-stats-flights')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'flight_requests',
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
        }
      )
      .subscribe();
    channels.push(flightChannel);

    // Subscribe to quotes changes for revenue stats
    if (isSales || isAdmin) {
      const quotesChannel = supabase
        .channel('dashboard-stats-quotes')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'quotes',
          },
          () => {
            queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
          }
        )
        .subscribe();
      channels.push(quotesChannel);
    }

    // Subscribe to clients changes for Sales
    if (isSales) {
      const clientsChannel = supabase
        .channel('dashboard-stats-clients')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'clients',
          },
          () => {
            queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
          }
        )
        .subscribe();
      channels.push(clientsChannel);
    }

    return () => {
      channels.forEach(channel => supabase.removeChannel(channel));
    };
  }, [user, supabaseUser, queryClient, isSales, isAdmin]);

  return useQuery({
    queryKey: ['dashboard-stats', effectiveRole, supabaseUser?.id, dateRange],
    queryFn: async (): Promise<DashboardStats> => {
      const stats: DashboardStats = {
        openFlights: 0,
        awaitingCompletion: 0,
        optionsAwaitingReview: 0,
        totalClients: 0,
        pendingRequests: 0,
        inSourcing: 0,
        confirmedToday: 0,
        assignedFlights: 0,
        revenue: 0,
        confirmedFlightsCount: 0,
        confirmedFlightsAmount: 0,
        lostFlightsCount: 0,
        lostFlightsAmount: 0,
        unconvertedCount: 0,
      };
      const userId = supabaseUser!.id;
      const period = getDateRangeBounds(dateRange);

      if (isSales || isAdmin) {
        // No "my own" filter on these counts: row-level security already
        // limits Sales to the flights they work on, as on the Flights page.
        const [openFlights, awaitingCompletion, closed] = await Promise.all([
          countOpenFlights(),
          countRows(
            supabase.from('flight_requests').select('*', { count: 'exact', head: true }).eq('status_sales', 'confirmed')
          ),
          fetchClosedFlights(),
        ]);
        stats.openFlights = openFlights;
        stats.awaitingCompletion = awaitingCompletion;

        const own = isRealSales ? closed.filter((f) => f.ownerId === userId) : closed;
        const sold = totalClosed(own, 'sold', period.startAt, period.endAt);
        const prevSold = totalClosed(own, 'sold', period.prevStartAt, period.prevEndAt);
        const lost = totalClosed(own, 'lost', period.startAt, period.endAt);
        stats.revenue = sold.amount;
        stats.revenueTrend = computeTrend(sold.amount, prevSold.amount, dateRange);
        stats.confirmedFlightsCount = sold.count;
        stats.confirmedFlightsAmount = sold.amount;
        stats.lostFlightsCount = lost.count;
        stats.lostFlightsAmount = lost.amount;
        stats.unconvertedCount = sold.unconverted + lost.unconverted;
      }

      if (isSales) {
        // Options Ops has published and is waiting on this rep to review and
        // select before a quotation can be sent - the clearest "do this now"
        // item on a Sales rep's plate.
        stats.optionsAwaitingReview = await countRows(
          supabase
            .from('flight_requests')
            .select('*', { count: 'exact', head: true })
            .eq('options_status', 'options_prepared')
            .not('status_sales', 'in', CLOSED)
        );

        // This user's own clients for a real Sales rep, all clients otherwise
        let clientQuery = supabase.from('clients').select('*', { count: 'exact', head: true });
        if (isRealSales) clientQuery = clientQuery.eq('created_by', userId);
        stats.totalClients = await countRows(clientQuery);
      }

      if (isOps) {
        // Each Ops query is scoped to this user for a real Ops rep; system-wide
        // when a super_admin is browsing the Ops-styled view.
        const flights = () => {
          const query = supabase.from('flight_requests').select('*', { count: 'exact', head: true });
          return isRealOps ? query.eq('assigned_ops_id', userId) : query;
        };

        const [pending, sourcing, departingToday, assigned, prevAssigned] = await Promise.all([
          // The Request Queue: nobody has accepted these yet, so they have no
          // assignee to filter on.
          countRows(
            supabase
              .from('flight_requests')
              .select('*', { count: 'exact', head: true })
              .in('status_ops', ['new', 'escalated'])
          ),
          countRows(flights().eq('status_ops', 'aircraft_sourcing')),
          countRows(flights().in('status_sales', SOLD_STATUSES).eq('departure_date', appToday())),
          countRows(flights().not('status_sales', 'in', DEAD).gte('departure_date', period.start).lt('departure_date', period.end)),
          countRows(flights().not('status_sales', 'in', DEAD).gte('departure_date', period.prevStart).lt('departure_date', period.prevEnd)),
        ]);
        stats.pendingRequests = pending;
        stats.inSourcing = sourcing;
        stats.confirmedToday = departingToday;
        stats.assignedFlights = assigned;
        stats.assignedFlightsTrend = computeTrend(assigned, prevAssigned, dateRange);
      }

      return stats;
    },
    enabled: !!user && !!supabaseUser,
    staleTime: 30000,
  });
}
