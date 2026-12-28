import tzlookup from 'tz-lookup';
import { fromZonedTime, formatInTimeZone } from 'date-fns-tz';
import { AIRPORT_COORDINATES } from '@/data/airportCoordinates';

// Typical block speeds (km/h) by aircraft category, used when the category is known.
const SPEED_KMH: Record<string, number> = {
  'Very Light Jet': 620,
  'Light Jet': 720,
  'Midsize Jet': 800,
  'Super-Midsize Jet': 840,
  'Heavy Jet': 880,
  'VIP Airliner': 900,
};
const DEFAULT_SPEED_KMH = 800;
// Taxi, take-off, climb, descent and approach, on top of the time in the cruise.
const OVERHEAD_HOURS = 0.4;
// Flights are never perfectly straight (air corridors, weather, arrival routes).
const ROUTING_FACTOR = 1.05;
const EARTH_RADIUS_KM = 6371;

/** ICAO code from a route label like "Dubai (OMDW)" or a bare "OMDW". */
export function airportCode(route: string): string | null {
  const bracketed = route.match(/\(([A-Z0-9]{4})\)/);
  if (bracketed) return bracketed[1];
  const bare = route.trim().toUpperCase();
  return /^[A-Z0-9]{4}$/.test(bare) ? bare : null;
}

function greatCircleKm(a: [number, number], b: [number, number]): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export interface FlightTimeEstimate {
  minutes: number;
  /** e.g. "5h 10m" */
  label: string;
  distanceKm: number;
}

/** Flight time between two airports, worked out from their real positions:
 * the great-circle distance (plus a little for routing) at the aircraft
 * category's typical speed, plus the time on the ground and in the climb and
 * descent. Rounded to 5 minutes. Null if either airport isn't known. */
export function estimateFlightTime(from: string, to: string, category?: string): FlightTimeEstimate | null {
  const fromCode = airportCode(from);
  const toCode = airportCode(to);
  if (!fromCode || !toCode) return null;
  const a = AIRPORT_COORDINATES[fromCode];
  const b = AIRPORT_COORDINATES[toCode];
  if (!a || !b) return null;

  const distanceKm = greatCircleKm(a, b);
  if (distanceKm < 1) return null;
  const speed = (category && SPEED_KMH[category]) || DEFAULT_SPEED_KMH;
  const hours = (distanceKm * ROUTING_FACTOR) / speed + OVERHEAD_HOURS;
  const minutes = Math.max(15, Math.round((hours * 60) / 5) * 5);
  return { minutes, label: formatDuration(minutes), distanceKm: Math.round(distanceKm) };
}

export interface ArrivalEstimate extends FlightTimeEstimate {
  /** Local clock time at the destination, e.g. "10:15" - not the departure
   * airport's clock, which is wrong whenever the two airports don't share
   * a timezone. */
  arrivalTime: string;
  /** The calendar date (in the destination's own timezone) the arrival
   * clock time above falls on, as "yyyy-MM-dd" - shown under the time
   * whenever it differs from the departure date, so a next-day arrival is
   * never misread as the same day. */
  arrivalDate: string;
  /** Days later than the departure date (can be negative crossing the date
   * line westbound on a short late-night hop). 0 most of the time. */
  dayOffset: number;
}

/** Where and when a flight of `minutes` lands, on the destination's own clock -
 * converted through each airport's timezone (worked out from its coordinates).
 * Null if either airport isn't known or there's no date/time to start from. */
export function localArrival(
  from: string,
  to: string,
  departureDate: string,
  departureTime: string,
  minutes: number
): Pick<ArrivalEstimate, 'arrivalTime' | 'arrivalDate' | 'dayOffset'> | null {
  if (!departureDate || !/^(\d{1,2}):(\d{2})$/.test(departureTime)) return null;
  const fromCoords = AIRPORT_COORDINATES[airportCode(from) ?? ''];
  const toCoords = AIRPORT_COORDINATES[airportCode(to) ?? ''];
  if (!fromCoords || !toCoords) return null;

  const fromTz = tzlookup(fromCoords[0], fromCoords[1]);
  const toTz = tzlookup(toCoords[0], toCoords[1]);

  const departureUtc = fromZonedTime(`${departureDate}T${departureTime.padStart(5, '0')}:00`, fromTz);
  if (Number.isNaN(departureUtc.getTime())) return null;
  const arrivalUtc = new Date(departureUtc.getTime() + minutes * 60_000);

  const arrivalTime = formatInTimeZone(arrivalUtc, toTz, 'HH:mm');
  const arrivalDate = formatInTimeZone(arrivalUtc, toTz, 'yyyy-MM-dd');
  const dayOffset = Math.round(
    (new Date(`${arrivalDate}T00:00:00Z`).getTime() - new Date(`${departureDate}T00:00:00Z`).getTime()) / 86_400_000
  );
  return { arrivalTime, arrivalDate, dayOffset };
}

/** Same flight-time estimate as estimateFlightTime, plus the real local
 * arrival clock time - not just the departure clock plus flight minutes,
 * which silently assumes both ends share a timezone. */
export function estimateArrival(
  from: string,
  to: string,
  departureDate: string,
  departureTime: string,
  category?: string
): ArrivalEstimate | null {
  const estimate = estimateFlightTime(from, to, category);
  const arrival = estimate && localArrival(from, to, departureDate, departureTime, estimate.minutes);
  return arrival ? { ...estimate, ...arrival } : null;
}
