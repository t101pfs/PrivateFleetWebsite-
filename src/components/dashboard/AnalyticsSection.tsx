import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import { fetchExchangeRates, useClosedFlights } from '@/hooks/useClosedFlights';
import { monthlyRevenue, quoteOutcome, toUsd, type QuoteOutcome } from '@/lib/dashboardMetrics';
import { AVAILABILITY_META, AVAILABILITY_STATUSES, normalizeAvailability, type AvailabilityStatus } from '@/lib/aircraftAvailability';
import { resolveListStage, type LeadRow, type ListStage } from '@/components/leads/leadPipeline';

const AIRCRAFT_COLORS: Record<AvailabilityStatus, string> = {
  available: 'hsl(142, 76%, 36%)',
  in_maintenance: 'hsl(38, 92%, 50%)',
  on_flight: 'hsl(217, 91%, 53%)',
  tentative: 'hsl(199, 89%, 60%)',
  unavailable: 'hsl(0, 84%, 60%)',
  unknown: 'hsl(215, 16%, 60%)',
};

/** Deeper business reporting (revenue, quotes, leads, fleet) — folded into
 * the Admin Dashboard rather than living on its own /analytics page. */
export function AnalyticsSection() {
  const { data: closedFlights = [] } = useClosedFlights();

  // One quote per flight: the one it currently points to. Re-quoting leaves
  // the old ones behind as "sent", and counting those too would inflate the
  // total and drag the conversion rate down.
  const { data: quotes = [] } = useQuery({
    queryKey: ['dashboard-current-quotes'],
    queryFn: async () => {
      const [flights, allQuotes, rates] = await Promise.all([
        supabase.from('flight_requests').select('quotation_id, status_sales').not('quotation_id', 'is', null),
        supabase.from('quotes').select('id, status, total_price, currency').order('created_at', { ascending: false }),
        fetchExchangeRates(),
      ]);
      if (flights.error) throw flights.error;
      if (allQuotes.error) throw allQuotes.error;
      const flightStatus = new Map(flights.data.map((f) => [f.quotation_id, f.status_sales]));
      return allQuotes.data
        .filter((q) => flightStatus.has(q.id))
        .map((q) => ({
          outcome: quoteOutcome(q.status, flightStatus.get(q.id)!),
          amountUsd: toUsd(Number(q.total_price) || 0, q.currency, rates),
        }));
    },
  });

  // Completed is recorded on the flight, not the lead (see resolveListStage).
  const { data: completedLeadIds = new Set<string>() } = useQuery({
    queryKey: ['dashboard-completed-leads'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('flight_requests')
        .select('lead_id')
        .eq('status_sales', 'completed')
        .not('lead_id', 'is', null);
      if (error) throw error;
      return new Set(data.map((f) => f.lead_id as string));
    },
  });

  const { data: leads = [] } = useQuery({
    queryKey: ['leads-analytics'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('leads')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const { data: aircraft = [] } = useQuery({
    queryKey: ['aircraft-analytics'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('aircraft')
        .select('*');
      if (error) throw error;
      return data;
    },
  });

  const totalQuotes = quotes.length;
  const quotesWith = (outcome: QuoteOutcome) => quotes.filter((q) => q.outcome === outcome).length;
  const acceptedQuotes = quotesWith('Accepted');
  const issuedQuotes = totalQuotes - quotesWith('Draft');
  const winRate = issuedQuotes > 0 ? Math.round((acceptedQuotes / issuedQuotes) * 100) : 0;
  const pricedQuotes = quotes.flatMap((q) => (q.amountUsd ? [q.amountUsd] : []));
  const avgQuote = pricedQuotes.length > 0 ? pricedQuotes.reduce((a, b) => a + b, 0) / pricedQuotes.length : 0;

  // Colors belong to the status, so they don't shift when another one is empty.
  const quoteStatusData = [
    { name: 'Draft', value: quotesWith('Draft'), color: 'hsl(222, 70%, 14%)' },
    { name: 'Sent', value: quotesWith('Sent'), color: 'hsl(217, 91%, 53%)' },
    { name: 'Accepted', value: acceptedQuotes, color: 'hsl(142, 76%, 36%)' },
    { name: 'Lost', value: quotesWith('Lost'), color: 'hsl(0, 84%, 60%)' },
    { name: 'Expired', value: quotesWith('Expired'), color: 'hsl(38, 92%, 50%)' },
  ].filter((d) => d.value > 0);

  // Same stages as the Flights page, so every flight lands in exactly one.
  const stages = leads.map((l) => resolveListStage(l as LeadRow, completedLeadIds.has(l.id)));
  const inStage = (stage: ListStage) => stages.filter((s) => s === stage).length;
  const wonFlights = inStage('won') + inStage('completed');
  const decidedFlights = wonFlights + inStage('lost');
  const leadStatusData = [
    { name: 'Open', value: inStage('open'), color: 'hsl(217, 91%, 60%)' },
    { name: 'Won', value: inStage('won'), color: 'hsl(142, 76%, 36%)' },
    { name: 'Completed', value: inStage('completed'), color: 'hsl(215, 16%, 47%)' },
    { name: 'Lost', value: inStage('lost'), color: 'hsl(0, 84%, 60%)' },
  ].filter((d) => d.value > 0);

  const monthlyRevenueData = monthlyRevenue(closedFlights);

  const aircraftWith = (status: AvailabilityStatus) =>
    aircraft.filter((a) => normalizeAvailability(a.availability_status) === status).length;
  const aircraftStatusData = AVAILABILITY_STATUSES
    .map((status) => ({ name: AVAILABILITY_META[status].label, value: aircraftWith(status), color: AIRCRAFT_COLORS[status] }))
    .filter((d) => d.value > 0);

  return (
    <div className="space-y-4">
      <h2 className="font-display text-xl font-semibold flex items-center gap-2">
        <BarChart3 className="h-5 w-5 text-primary" />
        Business Analytics
      </h2>

      {/* The Flights tab reads from the leads table (a flight can exist as a
          lead before it's ever a flight_request) and uses the Flights page's
          own stages, so it says "Open" like that page does. The Active
          Flights card above counts flight_requests instead, confirmed ones
          included, so the two can differ. */}

      {/* Charts */}
      <Tabs defaultValue="revenue" className="space-y-4">
        <TabsList>
          <TabsTrigger value="revenue">Revenue</TabsTrigger>
          <TabsTrigger value="quotes">Quotes</TabsTrigger>
          <TabsTrigger value="leads">Flights</TabsTrigger>
          <TabsTrigger value="fleet">Fleet</TabsTrigger>
        </TabsList>

        <TabsContent value="revenue">
          {/* Capped to roughly the width it had when paired with the
              now-removed Quote Count chart, instead of stretching full
              width - full-width-but-short read as a long thin strip
              rather than the squarer shape it had before. */}
          <Card className="max-w-xl">
            <CardHeader>
              <CardTitle>Monthly Revenue Trend</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={monthlyRevenueData}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis dataKey="month" className="text-xs" />
                    <YAxis className="text-xs" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '8px',
                      }}
                      formatter={(value: number) => ['$' + value.toLocaleString(), 'Revenue']}
                    />
                    <Line
                      type="monotone"
                      dataKey="revenue"
                      stroke="hsl(217, 91%, 53%)"
                      strokeWidth={2}
                      dot={{ fill: 'hsl(217, 91%, 53%)' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="quotes">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Quote Status Distribution</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-[300px]">
                  {quoteStatusData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={quoteStatusData}
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={100}
                          paddingAngle={5}
                          dataKey="value"
                          label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                        >
                          {quoteStatusData.map((d) => <Cell key={d.name} fill={d.color} />)}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-muted-foreground">
                      No quote data available
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Quote Metrics</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex items-center justify-between p-4 rounded-lg bg-muted/50">
                    <span className="text-sm font-medium">Flights Quoted</span>
                    <span className="text-2xl font-bold">{totalQuotes}</span>
                  </div>
                  <div className="flex items-center justify-between p-4 rounded-lg bg-success/10">
                    <span className="text-sm font-medium">Accepted</span>
                    <span className="text-2xl font-bold text-success">{acceptedQuotes}</span>
                  </div>
                  <div className="flex items-center justify-between p-4 rounded-lg bg-primary/10">
                    <span className="text-sm font-medium">Conversion Rate</span>
                    <span className="text-2xl font-bold text-primary">{winRate}%</span>
                  </div>
                  <div className="flex items-center justify-between p-4 rounded-lg bg-accent/10">
                    <span className="text-sm font-medium">Avg Quote Value</span>
                    <span className="text-2xl font-bold text-accent">
                      ${Math.round(avgQuote).toLocaleString()}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="leads">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Flight Status</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-[300px]">
                  {leadStatusData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={leadStatusData}
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={100}
                          paddingAngle={5}
                          dataKey="value"
                          label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                        >
                          {leadStatusData.map((d) => <Cell key={d.name} fill={d.color} />)}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-muted-foreground">
                      No flight data available
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Flight Summary</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex items-center justify-between p-4 rounded-lg bg-muted/50">
                    <span className="text-sm font-medium">Total Flights</span>
                    <span className="text-2xl font-bold">{leads.length}</span>
                  </div>
                  <div className="flex items-center justify-between p-4 rounded-lg bg-accent/10">
                    <span className="text-sm font-medium">Open Flights</span>
                    <span className="text-2xl font-bold text-accent">{inStage('open')}</span>
                  </div>
                  <div className="flex items-center justify-between p-4 rounded-lg bg-success/10">
                    <span className="text-sm font-medium">Won Flights</span>
                    <span className="text-2xl font-bold text-success">
                      {wonFlights}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-4 rounded-lg bg-primary/10">
                    <span className="text-sm font-medium">Conversion Rate</span>
                    <span className="text-2xl font-bold text-primary">
                      {decidedFlights > 0 ? Math.round((wonFlights / decidedFlights) * 100) : 0}%
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="fleet">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Fleet Status</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-[300px]">
                  {aircraftStatusData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={aircraftStatusData}
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={100}
                          paddingAngle={5}
                          dataKey="value"
                          label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                        >
                          {aircraftStatusData.map((d) => <Cell key={d.name} fill={d.color} />)}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-muted-foreground">
                      No aircraft data available
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Fleet Summary</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex items-center justify-between p-4 rounded-lg bg-success/10">
                    <span className="text-sm font-medium">Available</span>
                    <span className="text-2xl font-bold text-success">{aircraftWith('available')}</span>
                  </div>
                  <div className="flex items-center justify-between p-4 rounded-lg bg-accent/10">
                    <span className="text-sm font-medium">In Flight</span>
                    <span className="text-2xl font-bold text-accent">
                      {aircraftWith('on_flight')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-4 rounded-lg bg-warning/10">
                    <span className="text-sm font-medium">In Maintenance</span>
                    <span className="text-2xl font-bold text-warning">
                      {aircraftWith('in_maintenance')}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
