import { useState, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { AlertTriangle, Goal, Loader2, TrendingDown, TrendingUp, Trophy } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useSalesByOwner, useSalesTargets } from '@/hooks/useSalesTarget';
import { FlightPathProgress } from '@/components/sales-target/FlightPathProgress';
import { friendlyError } from '@/lib/friendlyError';
import { cn } from '@/lib/utils';
import {
  ALL_MEMBERS, QUARTERS, companyProgress, currentTargetPeriod, formatCompactSar, formatFullSar, memberProgress,
  otherProgress, percentOf, type TargetPeriod, type TargetProgress,
} from '@/lib/salesTarget';

// Rounded down, so 100% only ever means the target was really reached.
const percentLabel = (value: number | null) => (value === null ? 'No target' : `${Math.floor(value)}%`);
const dealsLabel = (deals: number) => `${deals} confirmed ${deals === 1 ? 'flight' : 'flights'}`;

function Bar({ percent }: { percent: number | null }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-muted">
      <div
        className="h-full rounded-full bg-accent transition-[width] duration-700 motion-reduce:transition-none"
        style={{ width: `${Math.min(100, percent ?? 0)}%` }}
      />
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold tabular-nums md:text-2xl">{value}</p>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

/** Ahead of or behind the plan, in words and an icon rather than color alone. */
function Pace({ progress }: { progress: TargetProgress }) {
  const { achieved, target, expected } = progress;
  if (achieved >= target) {
    return <span className="inline-flex items-center gap-1.5 text-success"><Trophy className="h-4 w-4" />Target reached</span>;
  }
  if (expected === 0) return <span className="text-muted-foreground">Not started yet</span>;
  const gap = achieved - expected;
  const Icon = gap >= 0 ? TrendingUp : TrendingDown;
  return (
    <span className={cn('inline-flex items-center gap-1.5', gap >= 0 ? 'text-success' : 'text-destructive')}>
      <Icon className="h-4 w-4" />
      SAR {formatCompactSar(Math.abs(gap))} {gap >= 0 ? 'ahead of' : 'behind'} plan
    </span>
  );
}

export default function SalesTarget() {
  const { user, isLoading: authLoading } = useAuth();
  const now = currentTargetPeriod();
  const [year, setYear] = useState(now.year);
  const [period, setPeriod] = useState<TargetPeriod>('year');
  // Null until someone picks, so the page opens on the signed-in employee.
  const [picked, setPicked] = useState<string | null>(null);

  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';
  const canView = isAdmin || user?.role === 'sales';
  const plansQuery = useSalesTargets();
  const salesQuery = useSalesByOwner(year, canView);

  if (!authLoading && user && !canView) return <Navigate to="/dashboard" replace />;

  const plans = plansQuery.data ?? [];
  const plan = plans.find((p) => p.year === year);
  const years = [...new Set([now.year, ...plans.map((p) => p.year)])].sort((a, b) => b - a);

  // People are matched by account across years; those without one by plan entry.
  const memberKey = (m: { id: string; user_id: string | null }) => m.user_id ?? m.id;
  const members = plan?.members ?? [];
  const wanted = picked ?? user?.id;
  const member = wanted === ALL_MEMBERS ? undefined : members.find((m) => memberKey(m) === wanted);
  const selection = member ? memberKey(member) : ALL_MEMBERS;

  const rows = salesQuery.data ?? [];
  const progress = plan && (member ? memberProgress(plan, member, rows, period) : companyProgress(plan, rows, period));
  const percent = progress ? percentOf(progress.achieved, progress.target) : null;
  const periodLabel = period === 'year' ? String(year) : `Q${period + 1} ${year}`;
  const error = plansQuery.error ?? salesQuery.error;

  let waypoints: { label: string; at: number }[] = [];
  if (progress && period === 'year') {
    let total = 0;
    waypoints = progress.quarters
      .map((q, i) => ({ label: `Q${i + 1}`, at: (total += q.target), target: q.target }))
      // Someone who left or joined mid-year has quarters with nothing to reach.
      .filter((w) => w.target > 0);
  } else if (progress) {
    waypoints = [0.25, 0.5, 0.75, 1].map((f) => ({ label: f === 1 ? 'Goal' : `${f * 100}%`, at: progress.target * f }));
  }

  const others = plan ? otherProgress(plan, rows, period) : null;

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="font-display flex items-center gap-2 text-2xl font-bold text-foreground md:text-3xl">
            <Goal className="h-7 w-7 text-accent" />
            Sales Target
          </h1>
          <p className="mt-1 text-muted-foreground">Confirmed sales against the annual goal.</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
            <SelectTrigger className="w-28" aria-label="Year"><SelectValue /></SelectTrigger>
            <SelectContent>
              {years.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
            </SelectContent>
          </Select>
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label="Period"
            value={String(period)}
            onValueChange={(v) => v && setPeriod(v === 'year' ? 'year' : (Number(v) as TargetPeriod))}
          >
            <ToggleGroupItem value="year" className="px-3">Full year</ToggleGroupItem>
            {QUARTERS.map((q) => <ToggleGroupItem key={q} value={String(q)} className="px-3">Q{q + 1}</ToggleGroupItem>)}
          </ToggleGroup>
          {plan && (
            <Select value={selection} onValueChange={setPicked}>
              <SelectTrigger className="w-full sm:w-56" aria-label="Employee"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_MEMBERS}>All</SelectItem>
                {members.map((m) => (
                  <SelectItem key={m.id} value={memberKey(m)}>
                    {m.name}{m.user_id && m.user_id === user?.id ? ' (you)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        {plansQuery.isLoading || salesQuery.isLoading || authLoading || !user ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <Card>
            <CardContent className="space-y-3 py-12 text-center">
              <p className="text-sm text-muted-foreground">{friendlyError(error, "The sales target couldn't be loaded.")}</p>
              <Button variant="outline" onClick={() => { plansQuery.refetch(); salesQuery.refetch(); }}>Try again</Button>
            </CardContent>
          </Card>
        ) : !plan || !progress ? (
          <Card>
            <CardContent className="space-y-3 py-12 text-center">
              <p className="font-medium">No target set for {year}</p>
              <p className="text-sm text-muted-foreground">
                {isAdmin ? 'Set it up in Settings, under Annual Target.' : 'An admin needs to set it up first.'}
              </p>
              {isAdmin && <Button asChild variant="outline"><Link to="/settings">Open Settings</Link></Button>}
            </CardContent>
          </Card>
        ) : (
          <>
            {progress.unconverted.length > 0 && (
              <div className="flex items-start gap-2 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <span>
                  Not counted: {progress.unconverted.map((u) => `${dealsLabel(u.deals)} in ${u.currency}`).join(', ')}.
                  {' '}{isAdmin ? 'Add the exchange rate in Settings, under Annual Target.' : 'An admin needs to add the exchange rate.'}
                </span>
              </div>
            )}
            {member && !member.user_id && (
              <div className="flex items-start gap-2 rounded-lg border bg-muted/50 p-3 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <span>
                  {member.name} isn't linked to an account, so no sales can be counted.
                  {isAdmin && ' Link one in Settings, under Annual Target.'}
                </span>
              </div>
            )}

            <Card>
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
                <div>
                  <CardTitle>{member ? member.name : 'Whole company'}</CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {[member?.role, periodLabel].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="text-4xl font-bold">{percentLabel(percent)}</p>
                  {progress.target > 0 && <p className="mt-1 text-sm"><Pace progress={progress} /></p>}
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                {progress.target > 0 ? (
                  <FlightPathProgress
                    achieved={progress.achieved}
                    target={progress.target}
                    expected={progress.expected}
                    waypoints={waypoints}
                  />
                ) : (
                  <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
                    {member?.name ?? 'The company'} has no target for {periodLabel}.
                  </p>
                )}
                <div className="grid grid-cols-1 gap-4 border-t pt-5 sm:grid-cols-3">
                  <Stat label="Achieved" value={formatFullSar(progress.achieved)} hint={dealsLabel(progress.deals)} />
                  <Stat
                    label="Goal"
                    value={formatFullSar(progress.target)}
                    hint={member && period === 'year' ? `${member.percent}% of the company target` : undefined}
                  />
                  {progress.achieved > progress.target ? (
                    <Stat label="Above goal" value={formatFullSar(progress.achieved - progress.target)} />
                  ) : (
                    <Stat label="Still to go" value={formatFullSar(progress.target - progress.achieved)} />
                  )}
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {progress.quarters.map((q, i) => {
                const reached = percentOf(q.achieved, q.target);
                const isCurrent = year === now.year && i === now.quarter;
                return (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={period === i}
                    onClick={() => setPeriod(period === i ? 'year' : (i as TargetPeriod))}
                    className={cn(
                      'flex flex-col justify-start gap-3 rounded-xl border bg-card p-4 text-left transition-colors hover:border-accent/50',
                      period === i && 'border-accent ring-1 ring-accent',
                    )}
                  >
                    <div className="flex items-baseline justify-between">
                      <span className="font-semibold">
                        Q{i + 1}
                        {isCurrent && <span className="ml-2 text-xs font-normal text-muted-foreground">Current</span>}
                      </span>
                      <span className="text-sm font-semibold tabular-nums">{percentLabel(reached)}</span>
                    </div>
                    <Bar percent={reached} />
                    <p className="text-sm tabular-nums">
                      <span className="font-medium">{formatCompactSar(q.achieved)}</span>
                      <span className="text-muted-foreground"> of SAR {formatCompactSar(q.target)}</span>
                    </p>
                    {plan.quarter_notes[i] && <p className="text-xs text-muted-foreground">{plan.quarter_notes[i]}</p>}
                  </button>
                );
              })}
            </div>

            {!member && (
              <Card>
                <CardHeader>
                  <CardTitle>Team progress</CardTitle>
                </CardHeader>
                <CardContent className="divide-y">
                  {members.length === 0 && (
                    <p className="py-4 text-sm text-muted-foreground">No employees have been added to this target yet.</p>
                  )}
                  {members.map((m) => {
                    const p = memberProgress(plan, m, rows, period);
                    const reached = percentOf(p.achieved, p.target);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPicked(memberKey(m))}
                        className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 rounded-md px-2 py-3 text-left hover:bg-muted/50 md:grid-cols-[14rem_1fr_13rem_5.5rem]"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{m.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {m.user_id ? m.role : [m.role, 'no account linked'].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <span className="order-last col-span-2 md:order-none md:col-span-1"><Bar percent={reached} /></span>
                        <span className="hidden text-right text-sm tabular-nums md:block">
                          {formatCompactSar(p.achieved)}
                          <span className="text-muted-foreground"> of SAR {formatCompactSar(p.target)}</span>
                        </span>
                        <span className="text-right text-sm font-semibold tabular-nums">{percentLabel(reached)}</span>
                      </button>
                    );
                  })}
                  {others && others.deals > 0 && (
                    <div className="flex items-center justify-between gap-4 px-2 py-3 text-sm">
                      <span className="text-muted-foreground">Sales by people outside this plan</span>
                      <span className="font-medium tabular-nums">SAR {formatCompactSar(others.achieved)}</span>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
