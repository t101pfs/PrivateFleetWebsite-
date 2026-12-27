import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import Leads from './Leads';

const lead = (id: string, status: string) => ({
  id,
  status,
  reference_number: id,
  priority: 'medium',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
});

const tables: Record<string, unknown[]> = {
  leads: [
    ...Array.from({ length: 100 }, (_, i) => lead(`OPEN-${i}`, 'new')),
    lead('WON-1', 'won'),
    lead('DONE-1', 'won'),
    lead('LOST-1', 'lost'),
  ],
  flight_requests: [{ lead_id: 'DONE-1', status_sales: 'completed' }],
};

vi.mock('@/integrations/supabase/client', () => {
  const from = (table: string) => {
    const result = Promise.resolve({ data: tables[table] ?? [], error: null });
    const query = Object.assign(result, { select: () => query, order: () => query, not: () => query });
    return query;
  };
  const channel = { on: () => channel, subscribe: () => channel };
  return { supabase: { from, channel: () => channel, removeChannel: () => {} } };
});
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { name: 'Test User' }, effectiveRole: 'super_admin' }),
}));
vi.mock('@/components/layout/DashboardLayout', () => ({
  DashboardLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.hasPointerCapture = () => false;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Leads />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const refs = () =>
  within(screen.getByRole('table', { hidden: true }))
    .getAllByRole('row', { hidden: true })
    .slice(1)
    .map((row) => row.querySelector('td')?.textContent);

const stageSelect = () => screen.getAllByRole('combobox', { hidden: true })[1];

const pickStage = async (name: string) => {
  fireEvent.keyDown(stageSelect(), { key: 'Enter' });
  fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
};

describe('Flights list', () => {
  it('defaults the Stage filter to Open and applies changes immediately', async () => {
    renderPage();
    await screen.findByText('Showing 1–80 of 100');
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(stageSelect()).toHaveTextContent('Open');

    await pickStage('Lost');
    expect(refs()).toEqual(['LOST-1']);
    await pickStage('Completed');
    expect(refs()).toEqual(['DONE-1']);
    await pickStage('All Stages');
    expect(screen.getByText('Showing 1–80 of 103')).toBeInTheDocument();
  });

  it('pages 80 at a time and returns to page 1 when the list changes', async () => {
    renderPage();
    await screen.findByText('Showing 1–80 of 100');
    expect(refs()).toHaveLength(80);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Showing 81–100 of 100')).toBeInTheDocument();
    expect(refs()).toHaveLength(20);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    await pickStage('All Stages');
    expect(screen.getByText('Showing 1–80 of 103')).toBeInTheDocument();
  });
});
