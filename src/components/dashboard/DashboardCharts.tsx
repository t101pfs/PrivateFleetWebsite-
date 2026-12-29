import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useClosedFlights } from '@/hooks/useClosedFlights';
import { monthlyRevenue } from '@/lib/dashboardMetrics';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, PieChart, Pie, Cell } from 'recharts';
import { TrendingUp, BarChart3, PieChartIcon } from 'lucide-react';

const chartConfig = {
  flights: {
    label: 'Flights',
    color: 'hsl(var(--primary))',
  },
  revenue: {
    label: 'Revenue ($K)',
    color: 'hsl(var(--accent))',
  },
};

interface DashboardChartsProps {
  variant?: 'sales' | 'ops';
}

export function DashboardCharts({ variant = 'sales' }: DashboardChartsProps) {
  const { user, supabaseUser } = useAuth();
  // A real Ops user's charts are scoped to their own assignments; a super_admin
  // browsing the Ops-styled view sees system-wide data instead.
  const isRealOps = user?.role === 'operations';
  
  const isRealSales = user?.role === 'sales';

  // Same source as the revenue card above, so the two always agree.
  const { data: closedFlights = [] } = useClosedFlights(variant === 'sales');

  // Fetch flight requests for status distribution - filtered for ops users
  const { data: flightRequests = [] } = useQuery({
    queryKey: ['dashboard-flight-requests-status', variant, supabaseUser?.id],
    queryFn: async () => {
      let query = supabase
        .from('flight_requests')
        .select('status_sales, status_ops, departure_date');

      // Filter to only assigned flights for real operations users
      if (variant === 'ops' && isRealOps && supabaseUser?.id) {
        query = query.eq('assigned_ops_id', supabaseUser.id);
      }

      const { data, error } = await query;
      if (error) throw error;
      return data;
    },
  });

  // Flights by departure month, and revenue by the month a sale was confirmed
  const flightActivityData = useMemo(() => {
    const own = isRealSales ? closedFlights.filter((f) => f.ownerId === supabaseUser?.id) : closedFlights;
    return monthlyRevenue(own).map(({ key, month, revenue }) => ({
      month,
      flights: flightRequests.filter(
        (f) => f.departure_date?.startsWith(key) && !['cancelled', 'lost'].includes(f.status_sales)
      ).length,
      revenue: Math.round(revenue / 100) / 10, // In thousands
    }));
  }, [flightRequests, closedFlights, isRealSales, supabaseUser?.id]);

  const statusDistribution = useMemo(() => {
    const countOf = (...statuses: string[]) => flightRequests.filter((f) => statuses.includes(f.status_sales)).length;
    return [
      { name: 'New', value: countOf('draft', 'posted'), color: 'hsl(var(--muted-foreground))' },
      { name: 'In Progress', value: countOf('in_progress'), color: 'hsl(var(--warning))' },
      { name: 'Confirmed', value: countOf('confirmed'), color: 'hsl(var(--success))' },
      { name: 'Completed', value: countOf('completed'), color: 'hsl(var(--accent))' },
      { name: 'Lost or Cancelled', value: countOf('lost', 'cancelled'), color: 'hsl(var(--destructive))' },
    ].filter(item => item.value > 0);
  }, [flightRequests]);

  const totalFlights = useMemo(() => 
    statusDistribution.reduce((sum, item) => sum + item.value, 0),
    [statusDistribution]
  );

  const hasFlightData = flightActivityData.some(d => d.flights > 0);
  const hasRevenueData = flightActivityData.some(d => d.revenue > 0);
  const hasStatusData = statusDistribution.length > 0;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Flight Activity Chart */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <TrendingUp className="h-4 w-4 text-primary" />
            Flights by Departure Month
          </CardTitle>
        </CardHeader>
        <CardContent>
          {hasFlightData ? (
            <ChartContainer config={chartConfig} className="h-[200px] w-full">
              <AreaChart data={flightActivityData}>
                <defs>
                  <linearGradient id="flightGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border/50" />
                <XAxis 
                  dataKey="month" 
                  tick={{ fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis 
                  tick={{ fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  width={30}
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Area
                  type="monotone"
                  dataKey="flights"
                  stroke="hsl(var(--primary))"
                  strokeWidth={2}
                  fill="url(#flightGradient)"
                />
              </AreaChart>
            </ChartContainer>
          ) : (
            <div className="h-[200px] flex items-center justify-center text-muted-foreground text-sm">
              No flight activity data available
            </div>
          )}
        </CardContent>
      </Card>

      {/* Revenue Chart (Sales only) */}
      {variant === 'sales' && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <BarChart3 className="h-4 w-4 text-accent" />
              Monthly Revenue ($K)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {hasRevenueData ? (
              <ChartContainer config={chartConfig} className="h-[200px] w-full">
                <BarChart data={flightActivityData}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border/50" />
                  <XAxis 
                    dataKey="month" 
                    tick={{ fontSize: 12 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis 
                    tick={{ fontSize: 12 }}
                    tickLine={false}
                    axisLine={false}
                    width={30}
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar
                    dataKey="revenue"
                    fill="hsl(var(--accent))"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ChartContainer>
            ) : (
              <div className="h-[200px] flex items-center justify-center text-muted-foreground text-sm">
                No revenue data available
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Status Distribution (Ops view) */}
      {variant === 'ops' && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <PieChartIcon className="h-4 w-4 text-primary" />
              Flight Status Distribution
            </CardTitle>
          </CardHeader>
          <CardContent>
            {hasStatusData ? (
              <div className="flex items-center gap-6">
                <ChartContainer config={chartConfig} className="h-[160px] w-[160px]">
                  <PieChart>
                    <Pie
                      data={statusDistribution}
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={70}
                      paddingAngle={2}
                      dataKey="value"
                    >
                      {statusDistribution.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <ChartTooltip content={<ChartTooltipContent />} />
                  </PieChart>
                </ChartContainer>
                <div className="flex-1 space-y-2">
                  {statusDistribution.map((item) => (
                    <div key={item.name} className="flex items-center justify-between text-sm">
                      <div className="flex items-center gap-2">
                        <div 
                          className="h-2.5 w-2.5 rounded-full" 
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="text-muted-foreground">{item.name}</span>
                      </div>
                      <span className="font-medium">{item.value}</span>
                    </div>
                  ))}
                  <div className="border-t border-border pt-2 flex items-center justify-between text-sm font-semibold">
                    <span>Total</span>
                    <span>{totalFlights}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="h-[160px] flex items-center justify-center text-muted-foreground text-sm">
                No flight status data available
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
