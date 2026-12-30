import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { StatsCard } from '@/components/dashboard/StatsCard';
import { FlightRequestCard } from '@/components/dashboard/FlightRequestCard';
import { RecentActivity } from '@/components/dashboard/RecentActivity';
import { DashboardCharts } from '@/components/dashboard/DashboardCharts';
import { AnalyticsSection } from '@/components/dashboard/AnalyticsSection';
import { TodaysDepartures } from '@/components/dashboard/TodaysDepartures';
import { KPICard } from '@/components/kpis/KPICard';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { supabase } from '@/integrations/supabase/client';
import { useDashboardStats } from '@/hooks/useDashboardStats';
import { useDashboardFlights } from '@/hooks/useDashboardFlights';
import { DateRangeOption, dateRangeLabels } from '@/lib/dateRanges';
import { formatPassengers } from '@/lib/passengers';
import { Plane, Users, TrendingUp, Clock, Filter, Target, ArrowRight, CheckCircle2, XCircle } from 'lucide-react';

interface KPIWithProgress {
  id: string;
  target_value: number;
  kpi_definitions: {
    name: string;
    metric_type: string;
    target_period: string;
  };
  currentValue: number;
}

export default function Dashboard() {
  const { user, effectiveRole, supabaseUser } = useAuth();
  const navigate = useNavigate();
  const isSales = effectiveRole === 'sales';
  const isOps = effectiveRole === 'operations' || effectiveRole === 'senior_operations';
  const isAdmin = effectiveRole === 'admin' || effectiveRole === 'super_admin';
  const [dateRange, setDateRange] = useState<DateRangeOption>('month');

  const { data: stats, isLoading: statsLoading, isError: statsFailed } = useDashboardStats(dateRange);
  const { data: flightData, isLoading: flightsLoading } = useDashboardFlights();

  // What this person should do right now, not just a generic greeting -
  // falls back to the old copy once there's nothing specifically waiting on
  // them (or before the counts have loaded). Admin has no equivalent here:
  // the Needs Attention card right below already shows the same stalled-
  // flight list in full, so repeating its count in the subtitle would just
  // say the same thing twice.
  const subtitle = (() => {
    if (isSales) {
      const reviewCount = stats?.optionsAwaitingReview || 0;
      if (reviewCount > 0) {
        return `You have ${reviewCount} quotation${reviewCount === 1 ? '' : 's'} awaiting your review.`;
      }
      return "Here's what's happening with your charter requests today.";
    }
    if (isOps) {
      const pendingCount = stats?.pendingRequests || 0;
      if (pendingCount > 0) {
        return `${pendingCount} request${pendingCount === 1 ? '' : 's'} awaiting your acceptance.`;
      }
      const sourcingCount = stats?.inSourcing || 0;
      if (sourcingCount > 0) {
        return `${sourcingCount} flight${sourcingCount === 1 ? '' : 's'} need sourcing and pricing.`;
      }
      return "Here's your operations overview for today.";
    }
    if (isAdmin) {
      return 'System overview and performance metrics.';
    }
    return '';
  })();

  const [userKPIs, setUserKPIs] = useState<KPIWithProgress[]>([]);
  const [loadingKPIs, setLoadingKPIs] = useState(true);

  const activeFlights = flightData?.activeFlights || [];
  const confirmedFlights = flightData?.confirmedFlights || [];

  // Leads this admin owns or is a genuinely shared team member on — a
  // shared lead's flight belongs in "My Flights" too, not just ones they
  // personally created. Excludes role_label = 'Management': every admin is
  // auto-added to every lead's team under that label purely so they're in
  // its team chat for oversight (see add_admins_to_new_lead_team in
  // 20261014120000_admins_in_every_chat.sql) - without this exclusion that
  // made every lead look "shared" with every admin, so "My Flights" was
  // silently showing the same thing as "All Flights".
  const { data: myLeadIds } = useQuery({
    queryKey: ['my-accessible-lead-ids', supabaseUser?.id],
    queryFn: async () => {
      const [{ data: assigned }, { data: team }] = await Promise.all([
        supabase.from('leads').select('id').eq('assigned_to', supabaseUser!.id),
        supabase.from('lead_team_members').select('lead_id').eq('user_id', supabaseUser!.id).neq('role_label', 'Management'),
      ]);
      return new Set([...(assigned || []).map((l) => l.id), ...(team || []).map((t) => t.lead_id)]);
    },
    enabled: isAdmin && !!supabaseUser?.id,
  });

  // Admin/Super Admin see everyone's active flights in one unfiltered list —
  // split out the ones they personally created or share (own the lead, or
  // are a team member on it) so "mine" isn't lost in "all".
  const myActiveFlights = activeFlights.filter(
    (f) => f.createdBy === supabaseUser?.id || (f.leadId && myLeadIds?.has(f.leadId))
  );

  useEffect(() => {
    if (!isAdmin) {
      fetchUserKPIs();
    } else {
      setLoadingKPIs(false);
    }
  }, [isAdmin]);

  const fetchUserKPIs = async () => {
    try {
      const { data: assignments, error } = await supabase
        .from('kpi_assignments')
        .select(`
          id,
          target_value,
          kpi_definitions (name, metric_type, target_period)
        `)
        .eq('is_active', true)
        .limit(3);

      if (error) throw error;

      const kpisWithProgress: KPIWithProgress[] = [];
      
      for (const assignment of assignments || []) {
        const { data: progress } = await supabase
          .from('kpi_progress')
          .select('current_value')
          .eq('assignment_id', assignment.id)
          .order('recorded_date', { ascending: false })
          .limit(1);

        kpisWithProgress.push({
          ...assignment,
          currentValue: progress?.[0]?.current_value || 0
        } as KPIWithProgress);
      }

      setUserKPIs(kpisWithProgress);
    } catch (error) {
      console.error('Error fetching KPIs:', error);
    } finally {
      setLoadingKPIs(false);
    }
  };

  const formatCurrency = (value: number) => {
    if (value >= 1000000) {
      return `$${(value / 1000000).toFixed(1)}M`;
    }
    if (value >= 1000) {
      return `$${(value / 1000).toFixed(0)}K`;
    }
    return `$${Math.round(value)}`;
  };

  // A failed load must not look like a real zero.
  const count = (value: number | undefined) => (statsFailed && !stats ? '—' : value ?? 0);
  const money = (value: number | undefined) => (statsFailed && !stats ? '—' : formatCurrency(value ?? 0));

  // Confirmed flights are already won, so they aren't "open" - but they still
  // need work, so they're mentioned instead of silently left out.
  const openFlightsNote = stats?.awaitingCompletion
    ? `+ ${stats.awaitingCompletion} confirmed, not completed`
    : 'Not yet won or lost';

  return (
    <DashboardLayout>
      <div className="space-y-4 md:space-y-6">
        {/* Header - title and the Week/Month/Quarter toggle share one row
            instead of the toggle sitting alone on its own row below, which
            just added a block of empty space between the greeting and the
            rest of the page. */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl md:text-3xl font-bold text-foreground">
              Welcome back, {user?.name.split(' ')[0]}
            </h1>
            <p className="text-sm md:text-base text-muted-foreground mt-1">
              {subtitle}
            </p>
          </div>
          <ToggleGroup
            type="single"
            value={dateRange}
            onValueChange={(value) => value && setDateRange(value as DateRangeOption)}
            className="bg-muted/30 rounded-lg p-1 self-start sm:self-auto"
          >
            <ToggleGroupItem value="week" className="text-xs px-3">Week</ToggleGroupItem>
            <ToggleGroupItem value="month" className="text-xs px-3">Month</ToggleGroupItem>
            <ToggleGroupItem value="quarter" className="text-xs px-3">Quarter</ToggleGroupItem>
          </ToggleGroup>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
          {isSales && (
            <>
              <StatsCard
                title="Open Flights"
                value={count(stats?.openFlights)}
                subtitle={openFlightsNote}
                icon={Plane}
                variant="accent"
                isLoading={statsLoading}
              />
              <StatsCard
                title="Total Clients"
                value={count(stats?.totalClients)}
                icon={Users}
                isLoading={statsLoading}
              />
              <StatsCard
                title={dateRangeLabels[dateRange]}
                value={money(stats?.revenue)}
                subtitle="Revenue generated"
                icon={TrendingUp}
                variant="accent"
                trend={stats?.revenueTrend}
                isLoading={statsLoading}
              />
              <StatsCard
                title="Confirmed Flights"
                value={confirmedFlights.length}
                subtitle="Ready for departure"
                icon={CheckCircle2}
                isLoading={flightsLoading}
              />
            </>
          )}
          {isOps && (
            <>
              <StatsCard
                title="Pending Requests"
                value={count(stats?.pendingRequests)}
                subtitle="Awaiting acceptance"
                icon={Plane}
                variant="accent"
                isLoading={statsLoading}
              />
              <StatsCard
                title="In Sourcing"
                value={count(stats?.inSourcing)}
                subtitle="Aircraft being sourced"
                icon={Clock}
                variant="accent"
                isLoading={statsLoading}
              />
              <StatsCard
                title="Confirmed Today"
                value={count(stats?.confirmedToday)}
                subtitle="Confirmed and departing today"
                icon={TrendingUp}
                isLoading={statsLoading}
              />
              <StatsCard
                title="Your Flights"
                value={count(stats?.assignedFlights)}
                subtitle={`Departing ${dateRangeLabels[dateRange].toLowerCase()}`}
                icon={Users}
                trend={stats?.assignedFlightsTrend}
                isLoading={statsLoading}
              />
            </>
          )}
          {isAdmin && (
            <>
              <StatsCard
                title="Open Flights"
                value={count(stats?.openFlights)}
                subtitle={openFlightsNote}
                icon={Plane}
                variant="accent"
                isLoading={statsLoading}
                onClick={() => navigate('/leads')}
              />
              <StatsCard
                title="Revenue"
                value={money(stats?.revenue)}
                subtitle={dateRangeLabels[dateRange]}
                icon={TrendingUp}
                variant="accent"
                trend={stats?.revenueTrend}
                isLoading={statsLoading}
                onClick={() => navigate('/leads')}
              />
              <StatsCard
                title="Confirmed Flights"
                value={count(stats?.confirmedFlightsCount)}
                subtitle={`${dateRangeLabels[dateRange]} · ${money(stats?.confirmedFlightsAmount)} in value`}
                icon={CheckCircle2}
                isLoading={statsLoading}
                onClick={() => navigate('/leads')}
              />
              <StatsCard
                title="Lost Flights"
                value={count(stats?.lostFlightsCount)}
                subtitle={`${dateRangeLabels[dateRange]} · ${money(stats?.lostFlightsAmount)} quoted`}
                icon={XCircle}
                isLoading={statsLoading}
                onClick={() => navigate('/leads')}
              />
            </>
          )}
        </div>

        {!!stats?.unconvertedCount && (
          <p className="text-sm text-warning">
            {stats.unconvertedCount} flight{stats.unconvertedCount === 1 ? ' is' : 's are'} missing from these amounts: no
            exchange rate for {stats.unconvertedCount === 1 ? 'its' : 'their'} currency. Add it in Settings → Annual Target.
          </p>
        )}

        {/* My Flights - moved up here so it's visible as soon as the
            dashboard opens, instead of below the charts and departures. */}
        {isAdmin && (
          <div className="space-y-4">
            <h2 className="font-display text-xl font-semibold">My Flights</h2>
            {flightsLoading ? (
              <div className="text-muted-foreground">Loading flights...</div>
            ) : myActiveFlights.length === 0 ? (
              <div className="bg-muted/30 rounded-lg p-6 text-center text-muted-foreground">
                You haven't created any active flight requests.
              </div>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {myActiveFlights.slice(0, 4).map((flight) => (
                    <FlightRequestCard key={flight.id} flight={flight} />
                  ))}
                </div>
                {myActiveFlights.length > 4 && (
                  <button
                    onClick={() => navigate('/leads')}
                    className="text-sm text-muted-foreground hover:text-foreground underline underline-offset-2"
                  >
                    +{myActiveFlights.length - 4} more — View All
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* Today's Departures */}
        <TodaysDepartures />

        {/* Charts Section */}
        {isAdmin ? (
          <AnalyticsSection />
        ) : (
          <DashboardCharts variant={isSales ? 'sales' : 'ops'} />
        )}

        {/* KPIs Section (for non-admin users) */}
        {!isAdmin && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold flex items-center gap-2">
                <Target className="h-5 w-5 text-primary" />
                My KPIs
              </h2>
              <Button variant="ghost" size="sm" onClick={() => navigate('/kpis')} className="gap-1">
                View All <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
            {loadingKPIs ? (
              <div className="text-muted-foreground">Loading KPIs...</div>
            ) : userKPIs.length === 0 ? (
              <div className="bg-muted/30 rounded-lg p-6 text-center text-muted-foreground">
                No KPIs assigned yet. Contact your administrator.
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {userKPIs.map((kpi) => (
                  <KPICard
                    key={kpi.id}
                    name={kpi.kpi_definitions?.name || ''}
                    currentValue={kpi.currentValue}
                    targetValue={kpi.target_value}
                    metricType={kpi.kpi_definitions?.metric_type as 'count' | 'currency' | 'percentage'}
                    targetPeriod={kpi.kpi_definitions?.target_period || ''}
                    onClick={() => navigate('/kpis')}
                  />
                ))}
              </div>
            )}
          </div>
        )}


        {/* Confirmed Flights Section - Sales only. Admin already has a
            dedicated Confirmed Flights stat card above, and can filter to
            them from the Leads page's Won/Stage filter - a third list of
            flights that need no action was just more scrolling. */}
        {isSales && confirmedFlights.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-success" />
                Confirmed Flights
              </h2>
              <Button variant="ghost" size="sm" onClick={() => navigate('/leads')} className="gap-1">
                View All <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {confirmedFlights.slice(0, 3).map((flight) => (
                <div
                  key={flight.id}
                  onClick={() => navigate(`/flights/${flight.id}`)}
                  className="bg-card border border-success/20 rounded-xl p-4 cursor-pointer hover:border-success/40 transition-colors"
                >
                  <div className="flex items-center justify-between mb-3">
                    <span className="font-mono text-sm font-medium">#{flight.id.slice(0, 8).toUpperCase()}</span>
                    <span className="text-xs bg-success/10 text-success px-2 py-1 rounded-full">Confirmed</span>
                  </div>
                  <div className="text-sm font-medium mb-1">
                    {flight.route.departure.split(' ')[0]} → {flight.route.arrival.split(' ')[0]}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span>{new Date(flight.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
                    <span>{flight.time}</span>
                    <span>{formatPassengers(flight.passengers, flight.passengersRange)} pax</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Active Requests */}
        {isAdmin ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold">All Flights</h2>
              <Button variant="outline" size="sm" className="gap-2" onClick={() => navigate('/leads')}>
                <Filter className="h-4 w-4" />
                View All
              </Button>
            </div>
            {flightsLoading ? (
              <div className="text-muted-foreground">Loading flights...</div>
            ) : activeFlights.length === 0 ? (
              <div className="bg-muted/30 rounded-lg p-6 text-center text-muted-foreground">
                No active flight requests.
              </div>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {activeFlights.slice(0, 4).map((flight) => (
                    <FlightRequestCard key={flight.id} flight={flight} />
                  ))}
                </div>
                {activeFlights.length > 4 && (
                  <button
                    onClick={() => navigate('/leads')}
                    className="text-sm text-muted-foreground hover:text-foreground underline underline-offset-2"
                  >
                    +{activeFlights.length - 4} more — View All
                  </button>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold">
                {isOps ? 'Your Active Flights' : 'Your Active Flight Requests'}
              </h2>
              <Button variant="outline" size="sm" className="gap-2" onClick={() => navigate(isOps ? '/request-queue' : '/leads')}>
                <Filter className="h-4 w-4" />
                View All
              </Button>
            </div>
            {flightsLoading ? (
              <div className="text-muted-foreground">Loading flights...</div>
            ) : activeFlights.length === 0 ? (
              <div className="bg-muted/30 rounded-lg p-6 text-center text-muted-foreground">
                No active flight requests.
              </div>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {activeFlights.slice(0, 3).map((flight) => (
                    <FlightRequestCard key={flight.id} flight={flight} />
                  ))}
                </div>
                {activeFlights.length > 3 && (
                  <button
                    onClick={() => navigate(isOps ? '/request-queue' : '/leads')}
                    className="text-sm text-muted-foreground hover:text-foreground underline underline-offset-2"
                  >
                    +{activeFlights.length - 3} more — View All
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* Activity Feed - Full Width Below */}
        <RecentActivity />
      </div>
    </DashboardLayout>
  );
}
