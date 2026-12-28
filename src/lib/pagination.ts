export const FLIGHTS_PAGE_SIZE = 80;

/** Slices one page out of a list. `page` is 1-based and gets clamped, since
 * live sync can shrink the list while someone is on the last page. */
export function paginate<T>(items: T[], page: number, pageSize = FLIGHTS_PAGE_SIZE) {
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * pageSize;
  const visible = items.slice(start, start + pageSize);
  return { visible, currentPage, pageCount, start, total: items.length };
}
