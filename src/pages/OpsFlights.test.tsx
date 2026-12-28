import { beforeAll, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import OpsFlights from './OpsFlights';

const { rows } = vi.hoisted(() => ({
  rows: Array.from({ length: 91 }, (_, i) => ({
    id: `flight-${i}`,
    route_from: 'Jeddah',
    route_to: 'Riyadh',
    departure_date: '2026-12-30',
    departure_time: '12:00',
    passengers: 4,
    passengers_range: null,
    cargo_weight_kg: null,
    is_urgent: false,
    status_ops: 'aircraft_sourcing',
    status_sales: 'new',
    assigned_ops_id: i < 85 ? 'me' : 'other',
    assigned_ops_name: 'Ops One',
    created_at: '2026-12-01T00:00:00Z',
    leads: { reference_number: `REF-${i}`, service_type: null },
  })),
}));

vi.mock('@/integrations/supabase/client', () => {
  const query = Object.assign(Promise.resolve({ data: rows, error: null }), {
    select: () => query,
    order: () => query,
  });
  const channel = { on: () => channel, subscribe: () => channel };
  return { supabase: { from: () => query, channel: () => channel, removeChannel: () => {} } };
});
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { role: 'senior_operations' }, supabaseUser: { id: 'me' }, isLoading: false }),
}));
vi.mock('@/components/layout/DashboardLayout', () => ({
  DashboardLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

it('pages 80 at a time, returns to page 1 on filter, and hides the pager for short lists', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter><OpsFlights /></MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText('Showing 1–80 of 91');
  expect(screen.getAllByRole('row')).toHaveLength(81);
  expect(screen.getByText('91 flights')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('Showing 81–91 of 91')).toBeInTheDocument();
  expect(screen.getAllByRole('row')).toHaveLength(12);
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByText('Showing 1–80 of 85')).toBeInTheDocument();

  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'REF-84' } });
  expect(screen.getAllByRole('row')).toHaveLength(2);
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});
