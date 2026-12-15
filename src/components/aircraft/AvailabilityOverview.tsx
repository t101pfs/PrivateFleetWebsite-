import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { AlertTriangle, CalendarClock, CheckCircle2, ListChecks } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  NEEDS_UPDATE_REASON_LABEL,
  availabilityOverview,
  formatAppDateTime,
  needsUpdateReasons,
  reminderAssignee,
} from '@/lib/aircraftAvailability';
import { AvailabilityBadge } from './AvailabilityBadge';
import type { AvailabilityAircraft } from './UpdateAvailabilityDialog';

interface AvailabilityOverviewProps<T extends AvailabilityAircraft & { operator_id: string | null }> {
  aircraft: T[];
  operatorName: (operatorId: string | null) => string | null;
  canUpdate: boolean;
  onUpdate: (aircraft: T) => void;
}

export function AvailabilityOverview<T extends AvailabilityAircraft & { operator_id: string | null }>({
  aircraft,
  operatorName,
  canUpdate,
  onUpdate,
}: AvailabilityOverviewProps<T>) {
  // Re-evaluated every minute and whenever the list refetches (on save or
  // realtime), so items move into "due" on time. Counts and queue always come
  // from the same snapshot and the same rules.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const overview = useMemo(() => ({ ...availabilityOverview(aircraft, now), now }), [aircraft, now]);

  const stats = [
    { label: 'Needs Update', value: overview.needsUpdate, icon: AlertTriangle, tone: 'text-destructive bg-destructive/10' },
    { label: 'Due Today', value: overview.dueToday, icon: CalendarClock, tone: 'text-warning bg-warning/10' },
    { label: 'Recently Updated', hint: 'last 7 days', value: overview.recentlyUpdated, icon: CheckCircle2, tone: 'text-success bg-success/10' },
  ];

  return (
    <section className="bg-card rounded-xl border border-border p-4 md:p-5 space-y-4" aria-labelledby="availability-overview-title">
      <h2 id="availability-overview-title" className="font-display font-semibold text-lg text-foreground">
        Aircraft Availability Overview
      </h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {stats.map((s) => (
          <div key={s.label} className="flex items-center gap-3 rounded-lg border border-border p-3">
            <div className={cn('h-10 w-10 rounded-lg flex items-center justify-center shrink-0', s.tone)}>
              <s.icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-bold leading-none text-foreground">{s.value}</p>
              <p className="text-xs text-muted-foreground mt-1">
                {s.label}
                {s.hint ? ` (${s.hint})` : ''}
              </p>
            </div>
          </div>
        ))}
      </div>

      <div>
        <p className="flex items-center gap-2 text-sm font-semibold mb-2">
          <ListChecks className="h-4 w-4 text-muted-foreground" />
          Follow-up Queue (Needs Update)
        </p>
        {overview.queue.length === 0 ? (
          <p className="text-sm text-muted-foreground py-3">Every aircraft has a current availability update.</p>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto rounded-md border border-border">
            <table className="mobile-cards w-full text-sm">
              <thead className="sticky top-0 bg-secondary">
                <tr className="text-left text-xs text-muted-foreground uppercase tracking-wider">
                  <th className="px-3 py-2 font-semibold">Aircraft</th>
                  <th className="px-3 py-2 font-semibold">Operator</th>
                  <th className="px-3 py-2 font-semibold">Current Status</th>
                  <th className="px-3 py-2 font-semibold">Assignee</th>
                  <th className="px-3 py-2 font-semibold">Next Due</th>
                  <th className="px-3 py-2 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {overview.queue.map((ac) => {
                  const reasons = needsUpdateReasons(ac, overview.now);
                  return (
                    <tr key={ac.id}>
                      <td data-label="Aircraft" className="px-3 py-2">
                        <p className="font-medium text-foreground">{ac.model || ac.aircraft_type}</p>
                        <p className="font-mono text-xs text-muted-foreground">{ac.tail_number}</p>
                      </td>
                      <td data-label="Operator" className="px-3 py-2">{operatorName(ac.operator_id) || '—'}</td>
                      <td data-label="Current Status" className="px-3 py-2">
                        <AvailabilityBadge status={ac.availability_status} />
                        <p className="text-[11px] text-muted-foreground mt-1">
                          {reasons.map((r) => NEEDS_UPDATE_REASON_LABEL[r]).join(' · ')}
                        </p>
                      </td>
                      <td data-label="Assignee" className="px-3 py-2">{reminderAssignee(ac) || <span className="text-muted-foreground">Unassigned</span>}</td>
                      <td data-label="Next Due" className="px-3 py-2 whitespace-nowrap">
                        {ac.next_reminder_at ? formatAppDateTime(ac.next_reminder_at) : <span className="text-muted-foreground">Now</span>}
                      </td>
                      <td data-label="Action" className="px-3 py-2 text-right">
                        {canUpdate && (
                          <Button size="sm" variant="outline" onClick={() => onUpdate(ac)}>
                            Update
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
