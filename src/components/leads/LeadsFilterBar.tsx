import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { SlidersHorizontal } from 'lucide-react';
import { CLOSED_STAGES, PRIORITIES, OwnerProfile, STAGE_FILTER_COMPLETED, STAGE_FILTER_OPEN, STAGE_FILTER_RECENT_CLOSED } from './leadPipeline';

export interface LeadFilters {
  service: string;
  stage: string;
  owner: string;
  date: string;
  priority: string;
}

// Closed work (Won/Completed/Lost) is hidden by default so the table stays
// focused on what's live - expressed as the actual Stage selection, so the
// dropdown always says what the list is showing.
export const DEFAULT_LEAD_FILTERS: LeadFilters = {
  service: 'all',
  stage: STAGE_FILTER_OPEN,
  owner: 'all',
  date: 'all',
  priority: 'all',
};

interface LeadsFilterBarProps {
  filters: LeadFilters;
  onChange: (filters: LeadFilters) => void;
  serviceOptions: string[];
  owners: OwnerProfile[];
}

const DATE_OPTIONS = [
  { value: 'all', label: 'All Dates' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'today', label: 'Due Today' },
  { value: 'week', label: 'Due This Week' },
  { value: 'none', label: 'No Date Set' },
];

export function LeadsFilterBar({ filters, onChange, serviceOptions, owners }: LeadsFilterBarProps) {
  const set = (key: keyof LeadFilters, value: string) => onChange({ ...filters, [key]: value });

  const activeCount = [
    filters.service !== 'all',
    filters.stage !== DEFAULT_LEAD_FILTERS.stage,
    filters.owner !== 'all',
    filters.date !== 'all',
    filters.priority !== 'all',
  ].filter(Boolean).length;

  return (
    <div className="flex items-center gap-1.5">
      <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5 shrink-0 px-2.5">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Filters
          {activeCount > 0 && (
            <Badge variant="secondary" className="ml-0.5 h-5 min-w-5 justify-center px-1 rounded-full">
              {activeCount}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-72 overflow-y-auto"
        style={{ maxHeight: 'var(--radix-popover-content-available-height)' }}
        align="start"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">Filters</p>
            {activeCount > 0 && (
              <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => onChange(DEFAULT_LEAD_FILTERS)}>
                Clear all
              </Button>
            )}
          </div>

          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Service</Label>
            <Select value={filters.service} onValueChange={(v) => set('service', v)}>
              <SelectTrigger><SelectValue placeholder="All Services" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Services</SelectItem>
                {serviceOptions.map((s) => (
                  <SelectItem key={s} value={s}>{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Stage</Label>
            <Select value={filters.stage} onValueChange={(v) => set('stage', v)}>
              <SelectTrigger><SelectValue placeholder="All Stages" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Stages</SelectItem>
                <SelectItem value={STAGE_FILTER_OPEN}>Open</SelectItem>
                <SelectItem value={STAGE_FILTER_COMPLETED}>Completed</SelectItem>
                {CLOSED_STAGES.map((s) => (
                  <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                ))}
                {/* Only reachable from the Conversion Rate card - listed while
                    active so the dropdown isn't blank. */}
                {filters.stage === STAGE_FILTER_RECENT_CLOSED && (
                  <SelectItem value={STAGE_FILTER_RECENT_CLOSED}>Closed (last 30 days)</SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Owner</Label>
            <Select value={filters.owner} onValueChange={(v) => set('owner', v)}>
              <SelectTrigger><SelectValue placeholder="Owner" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Owners</SelectItem>
                {owners.map((o) => (
                  <SelectItem key={o.user_id} value={o.user_id}>{o.full_name || o.email}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Date</Label>
            <Select value={filters.date} onValueChange={(v) => set('date', v)}>
              <SelectTrigger><SelectValue placeholder="Date" /></SelectTrigger>
              <SelectContent>
                {DATE_OPTIONS.map((d) => (
                  <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Priority</Label>
            <Select value={filters.priority} onValueChange={(v) => set('priority', v)}>
              <SelectTrigger><SelectValue placeholder="Priority" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Priorities</SelectItem>
                {PRIORITIES.map((p) => (
                  <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </PopoverContent>
      </Popover>
    </div>
  );
}
