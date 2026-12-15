import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { AlertTriangle, History, Loader2, Plane } from 'lucide-react';
import { toast } from 'sonner';
import { friendlyError } from '@/lib/friendlyError';
import {
  AVAILABILITY_META,
  formatAppDateTime,
  isStaleAvailabilityError,
  normalizeAvailability,
  type AvailabilityFields,
} from '@/lib/aircraftAvailability';
import { useAvailabilityHistory, useUpdateAircraftAvailability } from '@/hooks/useAircraftAvailability';
import { AvailabilityBadge } from './AvailabilityBadge';
import { AvailabilityFormFields } from './AvailabilityFormFields';
import {
  availabilityFormFromAircraft,
  availableAgainAtFromForm,
  validateAvailabilityForm,
  type AvailabilityFormValue,
} from './availabilityForm';

export type AvailabilityAircraft = AvailabilityFields & {
  id: string;
  tail_number: string;
  model: string | null;
  aircraft_type: string;
};

interface UpdateAvailabilityDialogProps {
  /** Always pass the latest row from the list query, so a newer update made
   * elsewhere (realtime) is noticed while the dialog is open. */
  aircraft: AvailabilityAircraft | null;
  operatorName?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function UpdateAvailabilityDialog({ aircraft, operatorName, open, onOpenChange }: UpdateAvailabilityDialogProps) {
  const [form, setForm] = useState<AvailabilityFormValue>(() => availabilityFormFromAircraft(aircraft));
  // The version the user started editing from. A save is only accepted if
  // the aircraft is still at this version.
  const [baseVersion, setBaseVersion] = useState<number>(aircraft?.availability_version ?? 0);
  const [conflict, setConflict] = useState(false);
  const update = useUpdateAircraftAvailability();
  const { data: history = [], isLoading: historyLoading } = useAvailabilityHistory(open ? aircraft?.id : null);

  // Reset only when the dialog opens for an aircraft - not on every
  // refetch, which would wipe what the user is typing.
  useEffect(() => {
    if (open && aircraft) {
      setForm(availabilityFormFromAircraft(aircraft));
      setBaseVersion(aircraft.availability_version);
      setConflict(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, aircraft?.id]);

  const changedElsewhere = !!aircraft && aircraft.availability_version !== baseVersion;

  const save = () => {
    if (!aircraft) return;
    const problem = validateAvailabilityForm(form);
    if (problem) {
      toast.error(problem);
      return;
    }
    update.mutate(
      {
        aircraftId: aircraft.id,
        expectedVersion: baseVersion,
        status: form.status,
        availableAgainAt: availableAgainAtFromForm(form),
        reason: form.reason,
        notes: form.notes,
        responsibleRepId: form.responsibleRepId || null,
        opsUpdaterId: form.opsUpdaterId || null,
        reminderFrequency: form.reminderFrequency,
        reminderInApp: form.reminderInApp,
        reminderEmail: form.reminderEmail,
      },
      {
        onSuccess: () => {
          toast.success(`Availability updated for ${aircraft.tail_number}`);
          onOpenChange(false);
        },
        onError: (error) => {
          if (isStaleAvailabilityError(error)) {
            setConflict(true);
            return;
          }
          toast.error(friendlyError(error, 'Failed to update availability'));
        },
      }
    );
  };

  const keepMineOnLatest = () => {
    if (!aircraft) return;
    setBaseVersion(aircraft.availability_version);
    setConflict(false);
  };
  const discardMine = () => {
    if (!aircraft) return;
    setForm(availabilityFormFromAircraft(aircraft));
    setBaseVersion(aircraft.availability_version);
    setConflict(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Plane className="h-5 w-5 text-primary" />
            Update Availability
          </DialogTitle>
          <DialogDescription>
            {aircraft ? `${aircraft.model || aircraft.aircraft_type} · ${aircraft.tail_number}` : ''}
            {operatorName ? ` · ${operatorName}` : ''}
          </DialogDescription>
        </DialogHeader>

        {aircraft && (
          <div className="grid gap-6 md:grid-cols-[1fr_280px]">
            <div className="space-y-4">
              {(conflict || changedElsewhere) && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>Updated by someone else</AlertTitle>
                  <AlertDescription className="space-y-2">
                    <p>
                      {aircraft.availability_updated_by_name || 'Another user'} saved{' '}
                      <strong>{AVAILABILITY_META[normalizeAvailability(aircraft.availability_status)].label}</strong>
                      {aircraft.availability_updated_at ? ` at ${formatAppDateTime(aircraft.availability_updated_at)}` : ''} after you
                      opened this form. Your changes have not been saved.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={discardMine}>Load latest</Button>
                      <Button size="sm" variant="outline" onClick={keepMineOnLatest}>Keep my changes</Button>
                    </div>
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap items-center gap-3 rounded-md border border-border p-3 text-sm">
                <span className="text-muted-foreground">Now:</span>
                <AvailabilityBadge status={aircraft.availability_status} availableAgainAt={aircraft.available_again_at} showReturn />
                <span className="text-muted-foreground ml-auto text-xs">
                  {aircraft.availability_updated_at
                    ? `Last updated ${formatAppDateTime(aircraft.availability_updated_at)}${aircraft.availability_updated_by_name ? ` by ${aircraft.availability_updated_by_name}` : ''}`
                    : 'Never updated'}
                </span>
              </div>

              <AvailabilityFormFields value={form} onChange={setForm} idPrefix="ua" enabled={open} />
            </div>

            <aside className="space-y-3">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <History className="h-4 w-4 text-muted-foreground" />
                Status History
              </p>
              {historyLoading ? (
                <p className="text-sm text-muted-foreground">Loading…</p>
              ) : history.length === 0 ? (
                <p className="text-sm text-muted-foreground">No availability updates recorded yet.</p>
              ) : (
                <ol className="space-y-3 border-l border-border pl-4">
                  {history.map((h) => (
                    <li key={h.id} className="relative text-sm">
                      <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary/60" aria-hidden />
                      <p className="font-medium text-foreground">
                        {h.previous_status !== null || h.version > 1
                          ? `${AVAILABILITY_META[normalizeAvailability(h.previous_status)].label} → `
                          : 'Set to '}
                        {AVAILABILITY_META[normalizeAvailability(h.new_status)].label}
                      </p>
                      {h.reason && <p className="text-muted-foreground">{h.reason}</p>}
                      {h.available_again_at && h.new_status !== 'available' && (
                        <p className="text-xs text-muted-foreground">Expected back {formatAppDateTime(h.available_again_at)}</p>
                      )}
                      {h.notes && <p className="text-xs text-muted-foreground italic">{h.notes}</p>}
                      <p className="text-xs text-muted-foreground">
                        {h.changed_by_name || 'System'} · {formatAppDateTime(h.changed_at)}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </aside>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={update.isPending || conflict || changedElsewhere}>
            {update.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Update Availability
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
