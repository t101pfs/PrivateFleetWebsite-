import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ShiftScheduleSettings } from './ShiftScheduleSettings';

type Row = Record<string, unknown>;

const { db, writes } = vi.hoisted(() => ({
  db: {} as Record<string, Record<string, unknown>[]>,
  writes: [] as { kind: string; payload: unknown }[],
}));

vi.mock('@/integrations/supabase/client', () => {
  const from = (table: string) => {
    let rows = db[table] ?? [];
    const narrow = (keep: (r: Row) => boolean) => {
      rows = rows.filter(keep);
      return query;
    };
    const query = {
      select: () => query,
      order: () => query,
      limit: () => query,
      range: (from: number, to: number) => { rows = rows.slice(from, to + 1); return query; },
      gte: (c: string, v: string) => narrow((r) => String(r[c]) >= v),
      eq: (c: string, v: unknown) => narrow((r) => r[c] === v),
      neq: (c: string, v: unknown) => narrow((r) => r[c] !== v),
      in: (c: string, v: unknown[]) => narrow((r) => v.includes(r[c])),
      insert: (payload: unknown) => { writes.push({ kind: 'insert', payload }); return query; },
      update: (payload: unknown) => { writes.push({ kind: 'update', payload }); return query; },
      then: (resolve: (v: unknown) => void) => resolve({ data: rows, error: null }),
    };
    return query;
  };
  return { supabase: { from } };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('./ShiftScheduleUploadDialog', () => ({ ShiftScheduleUploadDialog: () => null }));

const person = (user_id: string, full_name: string) => ({ user_id, full_name, email: `${user_id}@example.test` });
const shift = (id: string, shift_date: string, pair: [string, string]) => ({
  id, shift_date, shift_type: 'day', ops_id: 'ops1', paired_user_id_1: pair[0], paired_user_id_2: pair[1], notes: null,
});

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.hasPointerCapture = () => false;
});

beforeEach(() => {
  vi.clearAllMocks();
  writes.length = 0;
  db.user_roles = [
    { user_id: 'ops1', role: 'operations' }, { user_id: 'ops2', role: 'operations' },
    ...['s1', 's2', 's3', 's4'].map((user_id) => ({ user_id, role: 'sales' })),
  ];
  db.profiles = [
    person('ops1', 'Ops One'), person('ops2', 'Ops Two'),
    person('s1', 'Sales One'), person('s2', 'Sales Two'), person('s3', 'Sales Three'), person('s4', 'Sales Four'),
  ];
  db.shift_schedules = [shift('a', '2099-01-10', ['s1', 's2'])];
});

const renderPage = async () => {
  render(<QueryClientProvider client={new QueryClient()}><ShiftScheduleSettings /></QueryClientProvider>);
  await screen.findAllByText('Ops One');
};

const pick = async (label: string, option: string) => {
  fireEvent.keyDown(screen.getByLabelText(label), { key: 'Enter' });
  fireEvent.keyDown(await screen.findByRole('option', { name: option }), { key: 'Enter' });
};

const addShift = async (date: string, period: string, ops: string) => {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add Shift' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Add Shift' }));
  fireEvent.change(await screen.findByLabelText('Date *'), { target: { value: date } });
  await pick('Shift *', period);
  await pick('Operations Person *', ops);
  if (period.startsWith('Day')) {
    await pick('Paired With *', 'Sales Three');
    await pick('And *', 'Sales Four');
  }
  fireEvent.click(screen.getByRole('button', { name: 'Add Shift' }));
};

const DAY = 'Day (08:00–22:00 KSA)';
const NIGHT = 'Night (22:00–08:00 KSA)';

it('lists past months too, beyond the 1,000 rows one request returns', async () => {
  db.shift_schedules = [
    ...Array.from({ length: 1000 }, (_, i) => shift(`n${i}`, '2099-01-10', ['s1', 's2'])),
    shift('old', '2020-03-05', ['s1', 's2']),
  ];
  await renderPage();
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  expect(screen.getByText('Thursday, Mar 5, 2020')).toBeInTheDocument();
});

describe('duplicate shift validation', () => {
  it('rejects the same person, period and date even with a different pair', async () => {
    await renderPage();
    await addShift('2099-01-10', DAY, 'Ops One');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      'Ops One already has a Day shift on Jan 10, 2099. Edit that shift instead.',
    ));
    expect(writes).toEqual([]);
  });

  it.each([
    ['another period', '2099-01-10', NIGHT, 'Ops One'],
    ['another person', '2099-01-10', DAY, 'Ops Two'],
    ['another date', '2099-01-11', DAY, 'Ops One'],
  ])('allows %s', async (_name, date, period, ops) => {
    await renderPage();
    await addShift(date, period, ops);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Shift added'));
    expect(writes).toHaveLength(1);
  });

  it('rejects moving a shift onto a taken date, but allows editing an existing duplicate', async () => {
    db.shift_schedules = [
      shift('a', '2099-01-10', ['s1', 's2']),
      shift('b', '2099-01-10', ['s3', 's4']),
      shift('c', '2099-01-11', ['s1', 's2']),
    ];
    await renderPage();
    const editButtons = () => screen.getAllByRole('button', { hidden: true }).filter((b) => b.querySelector('.lucide-pencil'));

    fireEvent.click(editButtons()[2]);
    fireEvent.change(await screen.findByLabelText('Date *'), { target: { value: '2099-01-10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(writes).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(editButtons()[0]);
    fireEvent.change(await screen.findByLabelText('Notes'), { target: { value: 'swap' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Shift updated'));
  });
});
