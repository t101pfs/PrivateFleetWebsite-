import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Bell } from 'lucide-react';
import {
  APP_TIME_ZONE_LABEL,
  AVAILABILITY_META,
  AVAILABILITY_STATUSES,
  REMINDER_FREQUENCY_LABEL,
  formatAppDateTime,
  previewNextFollowUp,
  type AvailabilityStatus,
  type ReminderFrequency,
} from '@/lib/aircraftAvailability';
import { availableAgainAtFromForm, type AvailabilityFormValue } from './availabilityForm';
import { useAvailabilityStaff } from '@/hooks/useAircraftAvailability';

const NONE = '__none__';

interface AvailabilityFormFieldsProps {
  value: AvailabilityFormValue;
  onChange: (value: AvailabilityFormValue) => void;
  idPrefix: string;
  enabled?: boolean;
}

export function AvailabilityFormFields({ value, onChange, idPrefix, enabled = true }: AvailabilityFormFieldsProps) {
  const { staff, opsUpdaters, isLoading } = useAvailabilityStaff(enabled);
  const set = (patch: Partial<AvailabilityFormValue>) => onChange({ ...value, ...patch });
  const id = (name: string) => `${idPrefix}_${name}`;

  // A previously assigned person who no longer qualifies stays visible so
  // the form never silently drops them; the server rejects saving them.
  const repOptions = staff;
  const updaterOptions = opsUpdaters;
  const nameOf = (uid: string) => staff.find((s) => s.user_id === uid)?.name;
  const assigneeName = nameOf(value.opsUpdaterId) || nameOf(value.responsibleRepId);
  const channels = [value.reminderInApp && 'In-app', value.reminderEmail && 'Email'].filter(Boolean).join(' + ');
  const nextDue = previewNextFollowUp(value.reminderFrequency, value.status, availableAgainAtFromForm(value));

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor={id('status')}>Current Status</Label>
          <Select value={value.status} onValueChange={(v) => set({ status: v as AvailabilityStatus })}>
            <SelectTrigger id={id('status')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AVAILABILITY_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {AVAILABILITY_META[s].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{AVAILABILITY_META[value.status].description}</p>
        </div>

        {value.status !== 'available' && (
          <>
            <div className="space-y-2">
              <Label htmlFor={id('return_date')}>Expected available again</Label>
              <Input id={id('return_date')} type="date" value={value.returnDate} onChange={(e) => set({ returnDate: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={id('return_time')}>Time ({APP_TIME_ZONE_LABEL})</Label>
              <Input id={id('return_time')} type="time" value={value.returnTime} onChange={(e) => set({ returnTime: e.target.value })} />
            </div>
          </>
        )}

        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor={id('reason')}>Reason</Label>
          <Input
            id={id('reason')}
            placeholder="e.g. Scheduled maintenance, Operator confirmed"
            value={value.reason}
            maxLength={200}
            onChange={(e) => set({ reason: e.target.value })}
          />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor={id('notes')}>Notes</Label>
          <Textarea id={id('notes')} rows={2} value={value.notes} onChange={(e) => set({ notes: e.target.value })} />
        </div>
      </div>

      <div className="space-y-4 rounded-lg border border-border p-4">
        <p className="text-sm font-semibold text-foreground">Assignment & reminders</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={id('rep')}>Responsible Representative</Label>
            <Select value={value.responsibleRepId || NONE} onValueChange={(v) => set({ responsibleRepId: v === NONE ? '' : v })}>
              <SelectTrigger id={id('rep')}>
                <SelectValue placeholder={isLoading ? 'Loading staff…' : 'Not assigned'} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Not assigned</SelectItem>
                {repOptions.map((s) => (
                  <SelectItem key={s.user_id} value={s.user_id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor={id('updater')}>Operations Updater</Label>
            <Select value={value.opsUpdaterId || NONE} onValueChange={(v) => set({ opsUpdaterId: v === NONE ? '' : v })}>
              <SelectTrigger id={id('updater')}>
                <SelectValue placeholder={isLoading ? 'Loading staff…' : 'Not assigned'} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Not assigned</SelectItem>
                {updaterOptions.map((s) => (
                  <SelectItem key={s.user_id} value={s.user_id}>{s.name}</SelectItem>
                ))}
                {value.opsUpdaterId && !updaterOptions.some((s) => s.user_id === value.opsUpdaterId) && (
                  <SelectItem value={value.opsUpdaterId} disabled>
                    {nameOf(value.opsUpdaterId) || 'Previous assignee'} (not in Operations)
                  </SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor={id('frequency')}>Reminder Frequency</Label>
            <Select value={value.reminderFrequency} onValueChange={(v) => set({ reminderFrequency: v as ReminderFrequency })}>
              <SelectTrigger id={id('frequency')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(['off', 'daily', 'weekly'] as const).map((f) => (
                  <SelectItem key={f} value={f}>{REMINDER_FREQUENCY_LABEL[f]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <fieldset className="space-y-2" disabled={value.reminderFrequency === 'off'}>
            <legend className="text-sm font-medium leading-none mb-3">Reminder Channels</legend>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={value.reminderInApp}
                disabled={value.reminderFrequency === 'off'}
                onCheckedChange={(c) => set({ reminderInApp: c === true })}
              />
              In-app notification
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={value.reminderEmail}
                disabled={value.reminderFrequency === 'off'}
                onCheckedChange={(c) => set({ reminderEmail: c === true })}
              />
              Email
            </label>
          </fieldset>
        </div>

        <div className="flex gap-3 rounded-md bg-muted/50 p-3 text-sm" aria-live="polite">
          <Bell className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />
          <div>
            <p className="font-medium text-foreground">Reminder preview</p>
            {value.reminderFrequency === 'off' ? (
              <p className="text-muted-foreground">
                Reminders are off.
                {nextDue && ` The aircraft will appear in the follow-up queue at its expected return (${formatAppDateTime(nextDue.toISOString())}).`}
              </p>
            ) : (
              <p className="text-muted-foreground">
                {REMINDER_FREQUENCY_LABEL[value.reminderFrequency]} reminder to{' '}
                <span className="text-foreground font-medium">{assigneeName || 'nobody yet - choose an assignee'}</span>
                {channels ? ` by ${channels}` : ''}. Next due{' '}
                <span className="text-foreground font-medium">{nextDue ? formatAppDateTime(nextDue.toISOString()) : '—'}</span>
                {' '}if saved now.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
