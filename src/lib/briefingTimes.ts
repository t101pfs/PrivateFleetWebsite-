import { formatInTimeZone } from 'date-fns-tz';
import { estimateFlightTime, localArrival } from '@/lib/flightTime';

// "2h 30m", "1h", "~2h", "2:30", "90 min" -> minutes (null if it can't tell)
export function parseDurationMinutes(text: string): number | null {
  const clock = text.match(/^\s*~?\s*(\d{1,2}):(\d{2})\s*$/);
  if (clock) return parseInt(clock[1]) * 60 + parseInt(clock[2]);
  const hours = text.match(/(\d+(?:\.\d+)?)\s*h/i);
  const mins = text.match(/(\d+)\s*m/i);
  if (!hours && !mins) return null;
  return Math.round((hours ? parseFloat(hours[1]) * 60 : 0) + (mins ? parseInt(mins[1]) : 0));
}

/** Departure + duration on the departure airport's clock. Only right when both
 * airports share a timezone - used when an airport's position isn't known, and
 * to recognise arrival times saved before timezones were taken into account. */
export function arrivalOnDepartureClock(departure: string, duration: string): string {
  const dep = departure.match(/^(\d{1,2}):(\d{2})/);
  const durMins = parseDurationMinutes(duration);
  if (!dep || durMins === null) return '';
  const total = parseInt(dep[1]) * 60 + parseInt(dep[2]) + durMins;
  const wrapped = ((total % 1440) + 1440) % 1440;
  const hh = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const mm = String(wrapped % 60).padStart(2, '0');
  return `${hh}:${mm}${total >= 1440 ? ' (+1)' : ''}`;
}

/** The day a briefing was approved (KSA calendar), so downloading it again
 * later doesn't change its date. Today while it's still awaiting approval. */
export function briefingIssuedDate(approvedAt: string | null | undefined, now = new Date()): string {
  return formatInTimeZone(approvedAt ? new Date(approvedAt) : now, 'Asia/Riyadh', 'yyyy-MM-dd');
}

export interface RouteLeg {
  date: string;
  from: string;
  to: string;
}

/** Arrival in the destination's own local time, e.g. "18:25", with "(+1)" when
 * it lands on a later calendar date there than the one it left on. */
export function legArrival(leg: RouteLeg, departure: string, duration: string): string {
  const minutes = parseDurationMinutes(duration);
  const local = minutes === null ? null : localArrival(leg.from, leg.to, leg.date, departure, minutes);
  if (!local) return arrivalOnDepartureClock(departure, duration);
  const { arrivalTime, dayOffset } = local;
  return dayOffset ? `${arrivalTime} (${dayOffset > 0 ? '+' : ''}${dayOffset})` : arrivalTime;
}

/** The aircraft option's duration is for the first leg. It also holds for a
 * leg between the same two airports; any other route is estimated. */
export function legDuration(leg: RouteLeg, firstLeg: RouteLeg, firstDuration: string): string {
  const pair = (l: RouteLeg) => [l.from.trim(), l.to.trim()].sort().join('|');
  if (pair(leg) === pair(firstLeg)) return firstDuration;
  return estimateFlightTime(leg.from, leg.to)?.label ?? firstDuration;
}
