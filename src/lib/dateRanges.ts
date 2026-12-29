import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { APP_TIME_ZONE } from '@/lib/aircraftAvailability';

export type DateRangeOption = 'week' | 'month' | 'quarter';

export const dateRangeLabels: Record<DateRangeOption, string> = {
  week: 'This Week',
  month: 'This Month',
  quarter: 'This Quarter',
};

export const dateRangeTrendLabels: Record<DateRangeOption, string> = {
  week: 'vs last week',
  month: 'vs last month',
  quarter: 'vs last quarter',
};

/** Each period is [start, end): the end is the first day after it. */
export interface DateRangeBounds {
  /** Calendar days (YYYY-MM-DD), for date columns such as departure_date. */
  start: string;
  end: string;
  prevStart: string;
  prevEnd: string;
  /** The same boundaries as instants, for comparing timestamps. */
  startAt: Date;
  endAt: Date;
  prevStartAt: Date;
  prevEndAt: Date;
}

/** Today's date in Riyadh. toISOString() would give the UTC date, which is
 * still yesterday until 3am here. */
export const appToday = (now = new Date()) => formatInTimeZone(now, APP_TIME_ZONE, 'yyyy-MM-dd');

/** Midnight in Riyadh at the start of a YYYY-MM-DD day. */
const dayStart = (day: string) => fromZonedTime(`${day}T00:00:00`, APP_TIME_ZONE);

/** Calendar arithmetic only; Date.UTC normalises overflowing days and months. */
const calendarDay = (year: number, month: number, day: number) =>
  new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);

/** The current week (from Sunday), month or quarter in Riyadh, and the one before it. */
export function getDateRangeBounds(range: DateRangeOption, now = new Date()): DateRangeBounds {
  const [year, month1, day] = appToday(now).split('-').map(Number);
  const month = month1 - 1;
  let start: string;
  let end: string;
  let prevStart: string;

  if (range === 'week') {
    const sunday = day - new Date(Date.UTC(year, month, day)).getUTCDay();
    start = calendarDay(year, month, sunday);
    end = calendarDay(year, month, sunday + 7);
    prevStart = calendarDay(year, month, sunday - 7);
  } else {
    const length = range === 'quarter' ? 3 : 1;
    const first = Math.floor(month / length) * length;
    start = calendarDay(year, first, 1);
    end = calendarDay(year, first + length, 1);
    prevStart = calendarDay(year, first - length, 1);
  }

  return {
    start,
    end,
    prevStart,
    prevEnd: start,
    startAt: dayStart(start),
    endAt: dayStart(end),
    prevStartAt: dayStart(prevStart),
    prevEndAt: dayStart(start),
  };
}

export interface MonthBucket {
  /** YYYY-MM */
  key: string;
  label: string;
}

/** The last `count` calendar months in Riyadh, oldest first, ending with this one. */
export function lastMonths(count: number, now = new Date()): MonthBucket[] {
  const [year, month] = appToday(now).split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const first = new Date(Date.UTC(year, month - count + i, 1));
    return {
      key: first.toISOString().slice(0, 7),
      label: first.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
    };
  });
}

/** Which YYYY-MM month an instant falls in, in Riyadh. */
export const monthKey = (at: Date) => formatInTimeZone(at, APP_TIME_ZONE, 'yyyy-MM');
