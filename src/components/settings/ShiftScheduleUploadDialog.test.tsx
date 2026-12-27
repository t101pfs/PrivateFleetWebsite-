import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { parseShiftSchedulePdf } from '@/lib/shiftSchedulePdf';
import { ShiftScheduleUploadDialog } from './ShiftScheduleUploadDialog';

const { insert } = vi.hoisted(() => ({ insert: vi.fn(async (_rows: unknown[]) => ({ error: null })) }));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({ insert, delete: () => ({ gte: () => ({ lte: async () => ({ error: null }) }) }) }),
  },
}));
vi.mock('@/lib/shiftSchedulePdf', () => ({ parseShiftSchedulePdf: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const person = (user_id: string, full_name: string) => ({ user_id, full_name, email: `${user_id}@example.test` });
const cell = (pairedRawNames: [string, string]) => ({
  date: '2099-01-10', shiftType: 'day' as const, colorHex: '#ff0000', matchedLegendName: 'Qusai', pairedRawNames,
});

const upload = async (cells: ReturnType<typeof cell>[]) => {
  vi.mocked(parseShiftSchedulePdf).mockResolvedValue({ monthLabel: null, legend: [], warnings: [], cells } as never);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ShiftScheduleUploadDialog
        open
        onOpenChange={() => {}}
        opsUsers={[person('ops1', 'Qusai')]}
        pairPool={[person('s1', 'Odai'), person('s2', 'Noora'), person('s3', 'Mariah'), person('s4', 'Walid')]}
      />
    </QueryClientProvider>,
  );
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [new File(['x'], 'schedule.pdf', { type: 'application/pdf' })] },
  });
  await screen.findByRole('button', { name: `Save ${cells.length} Shifts` });
};

beforeEach(() => insert.mockClear());

describe('schedule upload duplicates', () => {
  it('blocks one person with two pairs in the same slot until a row is removed', async () => {
    await upload([cell(['Odai', 'Noora']), cell(['Mariah', 'Walid'])]);
    expect(screen.getByRole('button', { name: 'Save 2 Shifts' })).toBeDisabled();
    expect(screen.getAllByText('Duplicate')).toHaveLength(2);

    fireEvent.click(screen.getAllByRole('button', { name: 'Remove duplicate row' })[1]);
    expect(screen.queryByText('Duplicate')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 Shifts' }));
    await waitFor(() => expect(insert).toHaveBeenCalledTimes(1));
    expect(insert.mock.calls[0][0]).toMatchObject([{ ops_id: 'ops1', paired_user_id_1: 's1', paired_user_id_2: 's2' }]);
  });

  it('still collapses exact repeats without asking', async () => {
    await upload([cell(['Odai', 'Noora']), cell(['Noora', 'Odai'])]);
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 Shifts' }));
    await waitFor(() => expect(insert).toHaveBeenCalledTimes(1));
    expect(insert.mock.calls[0][0]).toHaveLength(1);
  });
});
