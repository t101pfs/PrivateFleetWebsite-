import { Button } from '@/components/ui/button';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { paginate } from '@/lib/pagination';

interface FlightsPaginationProps {
  paging: ReturnType<typeof paginate>;
  onPageChange: (page: number) => void;
}

/** Range + Previous/Next under a flights list. Renders nothing when
 * everything fits on one page. */
export function FlightsPagination({ paging, onPageChange }: FlightsPaginationProps) {
  const { visible, currentPage, pageCount, start, total } = paging;
  if (pageCount <= 1) return null;

  return (
    <nav aria-label="Flights pages" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
      <span>
        Showing {start + 1}–{start + visible.length} of {total}
      </span>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" disabled={currentPage === 1} onClick={() => onPageChange(currentPage - 1)}>
          <ChevronLeft className="h-4 w-4 mr-1" />
          Previous
        </Button>
        <span className="whitespace-nowrap">Page {currentPage} of {pageCount}</span>
        <Button variant="outline" size="sm" disabled={currentPage === pageCount} onClick={() => onPageChange(currentPage + 1)}>
          Next
          <ChevronRight className="h-4 w-4 ml-1" />
        </Button>
      </div>
    </nav>
  );
}
