import { useEffect, useRef, useState } from 'react';
import { paginate } from '@/lib/pagination';

interface UsePaginationOptions<T> {
  /** Search/filter state as one value - when it changes it's a new list, so
   * paging starts over. */
  resetKey?: string;
  /** See splitPages - for lists whose items are groups of records. */
  sizeOf?: (item: T) => number;
  /** Where to be until the user picks a page themselves. */
  defaultPage?: number;
}

/** Paging for a list page: render `paging.visible`, put `topRef` on the list
 * so changing page scrolls back up to it, and hand `paging`/`goToPage` to
 * ListPagination. */
export function usePagination<T>(items: T[], { resetKey, sizeOf, defaultPage = 1 }: UsePaginationOptions<T> = {}) {
  const [page, setPage] = useState<number | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPage(null);
  }, [resetKey]);

  const goToPage = (next: number) => {
    setPage(next);
    topRef.current?.scrollIntoView({ block: 'start' });
  };

  return { paging: paginate(items, page ?? defaultPage, sizeOf), goToPage, topRef };
}
