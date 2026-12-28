import { expect, it } from 'vitest';
import { paginate, splitPages } from './pagination';

it('pages single records 80 at a time and clamps the page', () => {
  const items = Array.from({ length: 171 }, (_, i) => i);
  expect(paginate(items, 2)).toMatchObject({ from: 81, to: 160, total: 171, pageCount: 3 });
  expect(paginate(items, 9)).toMatchObject({ from: 161, to: 171, currentPage: 3 });
  expect(paginate([], 1)).toMatchObject({ visible: [], pageCount: 1, total: 0 });
  expect(paginate(items.slice(0, 80), 1).pageCount).toBe(1);
});

it('never splits a group, even one bigger than a page', () => {
  expect(splitPages([50, 30, 1, 200, 5], (n) => n)).toEqual([[50, 30], [1], [200], [5]]);
  expect(paginate([50, 40, 10], 2, (n) => n)).toMatchObject({ visible: [40, 10], from: 51, to: 100, total: 100 });
});
