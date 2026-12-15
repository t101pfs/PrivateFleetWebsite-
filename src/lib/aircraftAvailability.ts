import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

/** The application's working time zone (shift schedules, feedback reminders
 * and the availability reminder job all run on Riyadh time). */
export const APP_TIME_ZONE = 'Asia/Riyadh';
export const APP_TIME_ZONE_LABEL = 'KSA';

export const AVAILABILITY_STATUSES = [
  'available',
  'in_maintenance',
  'on_flight',
  'tentative',
  'unavailable',
  'unknown',
] as const;

export type AvailabilityStatus = (typeof AVAILABILITY_STATUSES)[number];

export const AVAILABILITY_META: Record<AvailabilityStatus, { label: string; description: string; className: string }> = {
  available: { label: 'Available', description: 'Ready to be sourced', className: 'bg-success/10 text-success' },
  in_maintenance: { label: 'In Maintenance', description: 'Not available until the return time', className: 'bg-warning/10 text-warning' },
  on_flight: { label: 'On Flight', description: 'Currently in operation', className: 'bg-primary/10 text-primary' },
  tentative: { label: 'Tentative', description: 'Held or not yet confirmed', className: 'bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  unavailable: { label: 'Unavailable', description: 'Cannot be offered', className: 'bg-destructive/10 text-destructive' },
  unknown: { label: 'Availability Unknown', description: 'Status not yet updated', className: 'bg-muted text-muted-foreground' },
};

/** Any missing or unrecognized stored value is shown as Availability Unknown. */
export function normalizeAvailability(value: string | null | undefined): AvailabilityStatus {
  return (AVAILABILITY_STATUSES as readonly string[]).includes(value ?? '') ? (value as AvailabilityStatus) : 'unknown';
}

/** Only an explicit "Available" is a confirmed availability. An expected
 * return time on its own never confirms anything. */
export function isConfirmedAvailable(value: string | null | undefined): boolean {
  return normalizeAvailability(value) === 'available';
}

export type ReminderFrequency = 'off' | 'daily' | 'weekly';
export const REMINDER_FREQUENCY_LABEL: Record<ReminderFrequency, string> = { off: 'Off', daily: 'Daily', weekly: 'Weekly' };

export interface AvailabilityFields {
  availability_status: string | null;
  available_again_at: string | null;
  availability_reason: string | null;
  availability_notes: string | null;
  availability_updated_at: string | null;
  availability_updated_by_name: string | null;
  availability_version: number;
  responsible_rep_id: string | null;
  responsible_rep_name: string | null;
  ops_updater_id: string | null;
  ops_updater_name: string | null;
  reminder_frequency: string;
  reminder_in_app: boolean;
  reminder_email: boolean;
  next_reminder_at: string | null;
}

// ---------------------------------------------------------------------------
// Time zone helpers
// ---------------------------------------------------------------------------

/** "24 Jan 2027, 09:00 KSA" */
export function formatAppDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  return `${formatInTimeZone(new Date(iso), APP_TIME_ZONE, 'd MMM yyyy, HH:mm')} ${APP_TIME_ZONE_LABEL}`;
}

/** Split a stored timestamp into the date/time inputs, in app time. */
export function toAppDateTimeInputs(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: '', time: '' };
  const d = new Date(iso);
  return { date: formatInTimeZone(d, APP_TIME_ZONE, 'yyyy-MM-dd'), time: formatInTimeZone(d, APP_TIME_ZONE, 'HH:mm') };
}

/** Date/time inputs (read as app time) to an ISO timestamp. No time = 00:00. */
export function fromAppDateTimeInputs(date: string, time: string): string | null {
  if (!date) return null;
  return fromZonedTime(`${date}T${time || '00:00'}:00`, APP_TIME_ZONE).toISOString();
}

function appDay(d: Date): string {
  return formatInTimeZone(d, APP_TIME_ZONE, 'yyyy-MM-dd');
}

// ---------------------------------------------------------------------------
// Follow-up rules. The overview counts and the follow-up queue both use
// these, so they can never disagree.
// ---------------------------------------------------------------------------

export const STALE_AFTER_DAYS = 7;
const DAY_MS = 86_400_000;

export type NeedsUpdateReason = 'never_updated' | 'stale' | 'reminder_due';

export function needsUpdateReasons(
  ac: Pick<AvailabilityFields, 'availability_updated_at' | 'next_reminder_at'>,
  now: Date = new Date()
): NeedsUpdateReason[] {
  const reasons: NeedsUpdateReason[] = [];
  if (!ac.availability_updated_at) reasons.push('never_updated');
  else if (now.getTime() - new Date(ac.availability_updated_at).getTime() > STALE_AFTER_DAYS * DAY_MS) reasons.push('stale');
  if (ac.next_reminder_at && new Date(ac.next_reminder_at).getTime() <= now.getTime()) reasons.push('reminder_due');
  return reasons;
}

export function needsUpdate(ac: Pick<AvailabilityFields, 'availability_updated_at' | 'next_reminder_at'>, now: Date = new Date()): boolean {
  return needsUpdateReasons(ac, now).length > 0;
}

/** The next follow-up falls on today's date in the app time zone. */
export function isDueToday(ac: Pick<AvailabilityFields, 'next_reminder_at'>, now: Date = new Date()): boolean {
  return !!ac.next_reminder_at && appDay(new Date(ac.next_reminder_at)) === appDay(now);
}

export function isRecentlyUpdated(ac: Pick<AvailabilityFields, 'availability_updated_at'>, now: Date = new Date()): boolean {
  if (!ac.availability_updated_at) return false;
  const age = now.getTime() - new Date(ac.availability_updated_at).getTime();
  return age >= 0 && age <= STALE_AFTER_DAYS * DAY_MS;
}

export function availabilityOverview<T extends Pick<AvailabilityFields, 'availability_updated_at' | 'next_reminder_at'>>(
  aircraft: T[],
  now: Date = new Date()
) {
  const queue = aircraft
    .filter((ac) => needsUpdate(ac, now))
    .sort((a, b) => {
      // Never-updated first, then the most overdue follow-up / oldest update.
      const key = (ac: T) =>
        Math.min(
          ac.availability_updated_at ? new Date(ac.availability_updated_at).getTime() + STALE_AFTER_DAYS * DAY_MS : -Infinity,
          ac.next_reminder_at ? new Date(ac.next_reminder_at).getTime() : Infinity
        );
      return key(a) - key(b);
    });
  return {
    needsUpdate: queue.length,
    dueToday: aircraft.filter((ac) => isDueToday(ac, now)).length,
    recentlyUpdated: aircraft.filter((ac) => isRecentlyUpdated(ac, now)).length,
    queue,
  };
}

export const NEEDS_UPDATE_REASON_LABEL: Record<NeedsUpdateReason, string> = {
  never_updated: 'Never updated',
  stale: `No update in ${STALE_AFTER_DAYS}+ days`,
  reminder_due: 'Follow-up due',
};

/** Who a reminder goes to: the Operations Updater, else the Representative. */
export function reminderAssignee(ac: Pick<AvailabilityFields, 'ops_updater_name' | 'responsible_rep_name'>): string | null {
  return ac.ops_updater_name || ac.responsible_rep_name || null;
}

/** Client-side mirror of public.aircraft_next_follow_up_at(), used only to
 * preview the schedule in the editor before saving. The server computes the
 * stored value. */
export function previewNextFollowUp(
  frequency: ReminderFrequency,
  status: AvailabilityStatus,
  availableAgainAt: string | null,
  now: Date = new Date()
): Date | null {
  const returnDue =
    availableAgainAt && status !== 'available' && new Date(availableAgainAt).getTime() > now.getTime()
      ? new Date(availableAgainAt)
      : null;
  const step = frequency === 'daily' ? DAY_MS : frequency === 'weekly' ? 7 * DAY_MS : null;
  if (step === null) return returnDue;
  const regular = new Date(now.getTime() + step);
  return returnDue && returnDue < regular ? returnDue : regular;
}

export const STALE_AVAILABILITY_ERROR = 'AVAILABILITY_STALE';

export function isStaleAvailabilityError(error: unknown): boolean {
  const msg = (error as { message?: string } | null)?.message || '';
  const code = (error as { code?: string } | null)?.code || '';
  return code === 'PT409' || msg.includes(STALE_AVAILABILITY_ERROR);
}
