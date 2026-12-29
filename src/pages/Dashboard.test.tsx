import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import Dashboard from './Dashboard';

type Row = Record<string, unknown>;
const now = new Date().toISOString();
const longAgo = new Date(Date.now() - 200 * 86_400_000).toISOString();

const flight = (id: string, status_sales: string, over: Row = {}): Row => ({
  id, status_sales, status_ops: 'new', created_by: 'someone', created_at: longAgo, updated_at: longAgo,
  route_from: 'RUH', route_to: 'JED', departure_date: '2030-01-01', departure_time: '10:00', passengers: 2,
  quotation_id: null, lead_id: null, leads: null, pricing_breakdown: { final_total: 10_000, currency: 'USD' }, ...over,
});

const db = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, broken: '' }));
db.tables = {
  flight_requests: [
    ...Array.from({ length: 12 }, (_, i) => flight(`open-${i}`, 'in_progress')),
    // Sorts after the first ten, where the list used to be cut off.
    flight('mine', 'in_progress', { created_by: 'me', departure_date: '2031-01-01' }),
    flight('done', 'completed', { lead_id: 'l-done', operator_contract_signed_at: now }),
    flight('sar', 'confirmed', { operator_contract_signed_at: now, pricing_breakdown: { final_total: 37_500, currency: 'SAR' } }),
    flight('old-sale', 'completed', { operator_contract_signed_at: longAgo }),
    flight('lost-now', 'lost'),
    flight('lost-before', 'lost'),
  ],
  leads: [
    { id: 'l1', status: 'new' },
    { id: 'l2', status: 'quoted' },
    { id: 'l3', status: 'negotiation' },
    { id: 'l-won', status: 'converted', converted_to_client_id: 'c' },
    { id: 'l-lost', status: 'lost' },
    { id: 'l-done', status: 'qualified' },
  ],
  flight_status_history: [
    { flight_id: 'lost-now', new_status_sales: 'lost', previous_status_sales: 'in_progress', created_at: now },
    { flight_id: 'lost-before', new_status_sales: 'lost', previous_status_sales: 'in_progress', created_at: longAgo },
  ],
};

vi.mock('@/integrations/supabase/client', () => {
  const from = (table: string) => {
    let rows = [...(db.tables[table] ?? [])];
    let max = Infinity;
    const list = (v: string) => v.replace(/[()"]/g, '').split(',');
    const query: Record<string, unknown> = {
      select: () => query, order: () => query,
      limit: (n: number) => { max = n; return query; },
      eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return query; },
      neq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] !== v); return query; },
      in: (c: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[c])); return query; },
      not: (c: string, op: string, v: string) => {
        rows = rows.filter((r) => (op === 'in' ? !list(v).includes(String(r[c])) : r[c] != null));
        return query;
      },
      then: (ok: (r: unknown) => unknown, fail: (e: unknown) => unknown) =>
        Promise.resolve(db.broken === table
          ? { data: null, count: null, error: new Error('offline') }
          : { data: rows.slice(0, max), count: rows.length, error: null }).then(ok, fail),
    };
    return query;
  };
  const channel = { on: () => channel, subscribe: () => channel };
  return { supabase: { from, channel: () => channel, removeChannel: () => {} } };
});
vi.mock('@/contexts/AuthContext', () => {
  const auth = { user: { name: 'Test User', role: 'super_admin' }, supabaseUser: { id: 'me' }, effectiveRole: 'super_admin' };
  return { useAuth: () => auth };
});
vi.mock('@/components/layout/DashboardLayout', () => ({ DashboardLayout: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock('@/components/dashboard/RecentActivity', () => ({ RecentActivity: () => null }));

beforeAll(() => {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(() => { cleanup(); db.broken = ''; });

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><Dashboard /></MemoryRouter>
  </QueryClientProvider>,
);
const card = (title: string) => screen.getByText(title, { selector: 'p' }).closest('[role=button]')!.textContent;

describe('admin dashboard', () => {
  it('counts sales and losses for the selected period, in one currency', async () => {
    renderPage();
    fireEvent.click(screen.getByText('Week'));
    await waitFor(() => expect(card('Revenue')).toContain('$20K'));
    expect(card('Confirmed Flights')).toContain('2This Week · $20K in value');
    expect(card('Lost Flights')).toContain('1This Week · $10K quoted');
  });

  it('counts open flights by the Flights page rule', async () => {
    renderPage();
    await waitFor(() => expect(card('Open Flights')).toContain('Open Flights3+ 1 confirmed, not completed'));
  });

  it('finds my flight even when many others depart first', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('+10 more — View All')).toBeTruthy());
    expect(screen.queryByText("You haven't created any active flight requests.")).toBeNull();
  });

  it('shows a dash, not zero, when the numbers fail to load', async () => {
    db.broken = 'flight_status_history';
    renderPage();
    await waitFor(() => expect(card('Revenue')).toContain('—'));
  });
});
