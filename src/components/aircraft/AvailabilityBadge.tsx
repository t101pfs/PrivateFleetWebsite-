import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { AVAILABILITY_META, formatAppDateTime, normalizeAvailability } from '@/lib/aircraftAvailability';
import { CheckCircle2, CircleHelp, Clock, PlaneTakeoff, Wrench, XCircle } from 'lucide-react';

const ICONS = {
  available: CheckCircle2,
  in_maintenance: Wrench,
  on_flight: PlaneTakeoff,
  tentative: Clock,
  unavailable: XCircle,
  unknown: CircleHelp,
} as const;

interface AvailabilityBadgeProps {
  status: string | null | undefined;
  availableAgainAt?: string | null;
  /** Show "Available again: …" under the badge when a return time is set. */
  showReturn?: boolean;
  className?: string;
}

export function AvailabilityBadge({ status, availableAgainAt, showReturn = false, className }: AvailabilityBadgeProps) {
  const key = normalizeAvailability(status);
  const meta = AVAILABILITY_META[key];
  const Icon = ICONS[key];
  return (
    <div className={cn('min-w-0', className)}>
      <Badge variant="secondary" className={cn('text-xs border-0 gap-1 whitespace-nowrap', meta.className)}>
        <Icon className="h-3 w-3" aria-hidden />
        {meta.label}
      </Badge>
      {showReturn && key !== 'available' && availableAgainAt && (
        <p className="text-[11px] text-muted-foreground mt-1">Expected back: {formatAppDateTime(availableAgainAt)}</p>
      )}
    </div>
  );
}
