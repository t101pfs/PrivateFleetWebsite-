import { describe, expect, it } from 'vitest';
import {
  companyProgress, companyQuarterTargets, currentTargetPeriod, emptySalesTarget, formatCompactSar, memberAnnualTarget,
  memberProgress, memberQuarterTargets, otherProgress, validateSalesTarget, type SalesTarget, type TargetMember,
} from './salesTarget';

const member = (name: string, percent: number, quarter_weights: number[] | null = null): TargetMember => ({
  id: name, user_id: `u-${name}`, name, role: '', percent, quarter_weights,
});

// The 2026 document, as written.
const plan: SalesTarget = {
  ...emptySalesTarget(2026),
  annual_target: 25_000_000,
  members: [
    member('Noora', 33), member('Mariah', 30), member('Mishal', 2, [100, 0, 0, 0]),
    member('Waleed', 20, [0, 20, 40, 40]), member('Odai', 15),
  ],
};
const sale = (owner: string, month: number, amount: number, currency = 'SAR', deals = 1) =>
  ({ owner_id: `u-${owner}`, month, amount, currency, deals });

describe('2026 target document', () => {
  it.each([
    ['Noora', 8_250_000, [1_980_000, 1_650_000, 2_310_000, 2_310_000]],
    ['Mariah', 7_500_000, [1_800_000, 1_500_000, 2_100_000, 2_100_000]],
    ['Mishal', 500_000, [500_000, 0, 0, 0]],
    ['Waleed', 5_000_000, [0, 1_000_000, 2_000_000, 2_000_000]],
    ['Odai', 3_750_000, [900_000, 750_000, 1_050_000, 1_050_000]],
  ])('%s matches the distribution tables', (name, annual, quarters) => {
    const m = plan.members.find((x) => x.name === name)!;
    expect(memberAnnualTarget(plan, m)).toBe(annual);
    expect(memberQuarterTargets(plan, m)).toEqual(quarters);
  });

  it('splits the company target by the quarter weights', () => {
    expect(companyQuarterTargets(plan)).toEqual([6_000_000, 5_000_000, 7_000_000, 7_000_000]);
    expect(validateSalesTarget(plan)).toBeNull();
  });
});

describe('progress', () => {
  const rows = [
    sale('Noora', 3, 1_000_000), sale('Noora', 4, 100_000, 'USD', 2),
    sale('Odai', 12, 50_000), sale('Outsider', 1, 10_000), sale('Noora', 5, 9_000, 'EUR'),
  ];
  const yearEnd = new Date('2027-01-05T00:00:00Z');

  it('credits a person with only their own sales, converted to SAR', () => {
    const p = memberProgress(plan, plan.members[0], rows, 'year', yearEnd);
    expect(p.achieved).toBe(1_375_000);
    expect(p.deals).toBe(3);
    expect(p.quarters.map((q) => q.achieved)).toEqual([1_000_000, 375_000, 0, 0]);
    expect(p.unconverted).toEqual([{ currency: 'EUR', deals: 1 }]);
    expect(p.expected).toBe(8_250_000);
  });

  it('limits a quarter to that quarter', () => {
    const p = memberProgress(plan, plan.members[0], rows, 0, yearEnd);
    expect([p.target, p.achieved, p.unconverted.length]).toEqual([1_980_000, 1_000_000, 0]);
  });

  it('counts everyone for the company, including people outside the plan', () => {
    expect(companyProgress(plan, rows, 'year', yearEnd).achieved).toBe(1_435_000);
    expect(otherProgress(plan, rows, 'year', yearEnd).achieved).toBe(10_000);
  });

  it('gives an unlinked person no sales, even ownerless ones', () => {
    const p = memberProgress(plan, { ...plan.members[2], user_id: null }, [{ ...rows[0], owner_id: null }], 'year', yearEnd);
    expect(p.achieved).toBe(0);
  });

  it('expects sales in line with the quarter weights so far', () => {
    expect(companyProgress(plan, [], 'year', new Date('2026-06-30T21:00:00Z')).expected).toBe(11_000_000);
    expect(companyProgress(plan, [], 3, new Date('2026-06-30T21:00:00Z')).expected).toBe(0);
  });

  it('uses the Riyadh calendar for the current period', () => {
    expect(currentTargetPeriod(new Date('2026-12-31T22:00:00Z'))).toEqual({ year: 2027, quarter: 0 });
  });
});

describe('validateSalesTarget', () => {
  it.each([
    [{ annual_target: 0 }, 'annual target'],
    [{ quarter_weights: [25, 25, 25, 24] }, 'add up to 100%'],
    [{ members: [member('A', 60), member('B', 41)] }, 'more than 100%'],
    [{ members: [member('A', 10), { ...member('B', 10), user_id: 'u-A' }] }, 'already in the plan'],
    [{ members: [member('A', 10, [50, 0, 0, 0])] }, "A's quarter weights"],
    [{ members: [member('A', NaN)] }, "A's share"],
  ])('rejects %j', (change, message) => {
    expect(validateSalesTarget({ ...plan, ...change })).toContain(message);
  });

  it('accepts decimal weights that total 100 despite float rounding', () => {
    expect(validateSalesTarget({ ...plan, quarter_weights: [33.3, 33.3, 33.3, 0.1] })).toBeNull();
  });
});

it('formats compact amounts', () => {
  expect([8_250_000, 25_000_000, 900_000, 1_200].map(formatCompactSar)).toEqual(['8.25M', '25M', '900K', '1,200']);
});
