export const PAGE_SIZE = 80;

/** Splits a list into pages of about `pageSize` records. Each item counts as
 * one record unless `sizeOf` says it's a group (a flight's quotes, a date's
 * shifts) - groups are never split, so a page ends early rather than cutting
 * one in half, and a single group bigger than a page gets a page to itself. */
export function splitPages<T>(items: T[], sizeOf: (item: T) => number = () => 1, pageSize = PAGE_SIZE): T[][] {
  const pages: T[][] = [[]];
  let used = 0;
  for (const item of items) {
    const size = sizeOf(item);
    if (used > 0 && used + size > pageSize) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(item);
    used += size;
  }
  return pages;
}

export interface Paging<T> {
  visible: T[];
  /** 1-based, clamped - live sync can shrink the list while someone is on
   * the last page. */
  currentPage: number;
  pageCount: number;
  /** 1-based positions of the first and last visible record. */
  from: number;
  to: number;
  total: number;
}

export function paginate<T>(items: T[], page: number, sizeOf: (item: T) => number = () => 1): Paging<T> {
  const pages = splitPages(items, sizeOf);
  const count = (list: T[]) => list.reduce((sum, item) => sum + sizeOf(item), 0);
  const currentPage = Math.min(page, pages.length);
  const visible = pages[currentPage - 1];
  const before = count(pages.slice(0, currentPage - 1).flat());
  return {
    visible,
    currentPage,
    pageCount: pages.length,
    from: before + 1,
    to: before + count(visible),
    total: count(items),
  };
}
