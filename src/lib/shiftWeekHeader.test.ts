import { describe, expect, it } from 'vitest';
import { parseWeekHeader } from './shiftWeekHeader';

const DEC = 11;
const ends = (dates: string[] | null) => dates && [dates[0], dates[dates.length - 1], dates.length];

describe('parseWeekHeader', () => {
  it.each([
    ['29 November - 05 December', '2026-11-29', '2026-12-05'],
    ['06 -12 December', '2026-12-06', '2026-12-12'],
    ['20 - 26 December', '2026-12-20', '2026-12-26'],
    ['27 December - 02 January 2027', '2026-12-27', '2027-01-02'],
    ['27 December 2026 – 02 January 2027', '2026-12-27', '2027-01-02'],
  ])('reads "%s" in the December 2026 schedule', (text, first, last) => {
    expect(ends(parseWeekHeader(text, 2026, DEC))).toEqual([first, last, 7]);
  });

  it('puts a December start in the previous year for a January schedule', () => {
    expect(ends(parseWeekHeader('27 December - 02 January', 2027, 0))).toEqual(['2026-12-27', '2027-01-02', 7]);
  });

  it.each(['Night', '-Day shift timing: 08:00 - 22:00 KSA time.', '08 - 22 KSA time', '26 - 20 December'])(
    'ignores "%s"',
    (text) => expect(parseWeekHeader(text, 2026, DEC)).toBeNull()
  );
});
