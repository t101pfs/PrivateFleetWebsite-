import { addDays, differenceInCalendarDays, format } from 'date-fns';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthIndexOf = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());

const WEEK_HEADER = /^(\d{1,2})(?:\s+([A-Za-z]{3,})\.?)?(?:\s+\d{4})?\s*[-–—]\s*(\d{1,2})\s+([A-Za-z]{3,})/;

/**
 * Turns a weekly table's heading into the real dates it covers, in order.
 * Handles weeks inside one month ("20 - 26 December") and weeks that cross
 * into another month or year ("27 December - 02 January 2027").
 *
 * The year comes from the schedule's own title month (whichever year puts
 * the heading closest to it), since most headings don't print one.
 * Returns null if the line isn't a week heading.
 */
export function parseWeekHeader(text: string, titleYear: number, titleMonthIndex: number): string[] | null {
  const m = text.trim().match(WEEK_HEADER);
  if (!m) return null;
  const endMonth = monthIndexOf(m[4]);
  const startMonth = m[2] ? monthIndexOf(m[2]) : endMonth;
  if (startMonth < 0 || endMonth < 0) return null;

  const toDate = (month: number, day: number) => {
    const gap = month - titleMonthIndex;
    const year = titleYear + (gap > 6 ? -1 : gap < -6 ? 1 : 0);
    const d = new Date(year, month, day);
    return d.getMonth() === month ? d : null; // rejects e.g. 31 November
  };
  const start = toDate(startMonth, parseInt(m[1], 10));
  const end = toDate(endMonth, parseInt(m[3], 10));
  if (!start || !end) return null;

  const span = differenceInCalendarDays(end, start);
  if (span < 0 || span > 6) return null;
  return Array.from({ length: span + 1 }, (_, i) => format(addDays(start, i), 'yyyy-MM-dd'));
}
