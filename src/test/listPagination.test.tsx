import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactElement, ReactNode } from 'react';
import CRM from '@/pages/CRM';
import Quotations from '@/pages/Quotations';
import Aircraft from '@/pages/Aircraft';
import { ShiftScheduleSettings } from '@/components/settings/ShiftScheduleSettings';

const { db } = vi.hoisted(() => ({ db: {} as Record<string, unknown[]> }));

vi.mock('@/integrations/supabase/client', () => {
  const from = (table: string) => {
    const query: unknown = new Proxy(Promise.resolve({ data: db[table] ?? [], error: null }), {
      get: (target, key) => {
        if (key === 'then') return target.then.bind(target);
        return () => query;
      },
    });
    return query;
  };
  const channel = { on: () => channel, subscribe: () => channel };
  return { supabase: { from, channel: () => channel, removeChannel: () => {} } };
});
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { role: 'super_admin' }, supabaseUser: { id: 'me' }, isLoading: false }),
}));
vi.mock('@/components/layout/DashboardLayout', () => ({
  DashboardLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const many = <T,>(length: number, make: (i: number) => T) => Array.from({ length }, (_, i) => make(i));
const show = (page: ReactElement) =>
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{page}</MemoryRouter></QueryClientProvider>);
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));
const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => Object.keys(db).forEach((k) => delete db[k]));

it('Accounts: pages each tab separately and resets on search', async () => {
  db.clients = many(90, (i) => ({ id: `c${i}`, company_name: `Client ${i}`, status: 'active' }));
  db.leads = many(100, (i) => ({ id: `l${i}`, client_name: `Lead ${i}`, status: 'new' }));
  show(<CRM />);
  await screen.findByText('Showing 1–80 of 90');
  next();
  expect(screen.getByText('Showing 81–90 of 90')).toBeInTheDocument();
  expect(screen.getAllByRole('heading', { name: /^Client \d+$/ })).toHaveLength(10);
  openTab('Potential Clients');
  expect(screen.getByText('Showing 1–80 of 100')).toBeInTheDocument();
  openTab('Active Clients');
  fireEvent.change(screen.getByPlaceholderText('Search...'), { target: { value: 'client' } });
  expect(screen.getByText('Showing 1–80 of 90')).toBeInTheDocument();
});

it('Quotations: counts quotes but keeps a flight together', async () => {
  const quote = (i: number, flight_id: string | null) => ({
    id: `q${i}`, quote_number: `QT-${i}`, route_from: 'A', route_to: 'B', departure_date: '2026-12-31', total_price: 1, status: 'sent', flight_id,
  });
  // 30 flights x 3 quotes, then 2 unmatched quotes: 26 flights fit (78).
  db.quotes = [...many(90, (i) => quote(i, `f${Math.floor(i / 3)}`)), quote(90, null), quote(91, null)];
  show(<Quotations />);
  await screen.findByText('Showing 1–78 of 92');
  expect(screen.queryByText(/^Other Quotes/)).not.toBeInTheDocument();
  next();
  expect(screen.getByText('Showing 79–92 of 92')).toBeInTheDocument();
  expect(screen.getAllByText('3 quotes')).toHaveLength(4);
  expect(screen.getByText(/^Other Quotes/)).toBeInTheDocument();
});

it('Aircraft & Operators: pages both tabs', async () => {
  db.aircraft = many(85, (i) => ({ id: `a${i}`, tail_number: `T-${i}`, aircraft_type: 'Jet', availability_status: 'available' }));
  db.operators = many(81, (i) => ({ id: `o${i}`, name: `Operator ${i}` }));
  show(<Aircraft />);
  await screen.findByText('Showing 1–80 of 85');
  next();
  expect(screen.getAllByRole('button', { name: 'View Details' })).toHaveLength(5);
  openTab('Operators');
  expect(screen.getByText('Showing 1–80 of 81')).toBeInTheDocument();
  next();
  expect(screen.getAllByRole('row')).toHaveLength(2);
});

it('Shift Schedule: opens on the page holding today, with whole dates', async () => {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' });
  // 3 a day for 60 days with today at #40 - 26 dates (78 shifts) per page.
  db.shift_schedules = many(180, (i) => ({
    id: `s${i}`, shift_date: day(Math.floor(i / 3) - 40), shift_type: 'night', ops_id: `ops${i % 3}`,
    paired_user_id_1: null, paired_user_id_2: null, notes: `shift ${i}`,
  }));
  show(<ShiftScheduleSettings />);
  await screen.findByText('Showing 79–156 of 180');
  expect(screen.getByText('shift 120')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  expect(screen.getByText('Showing 1–78 of 180')).toBeInTheDocument();
});
