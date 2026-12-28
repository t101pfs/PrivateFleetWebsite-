import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, maybeSingle } = vi.hoisted(() => ({ rpc: vi.fn(), maybeSingle: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc, from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }) },
}));

import { getFlightOpsTargetIds, getOpsTargetIds } from './opsRouting';

const respond = (onShift: string[] | null, all: string[] = ['ops1', 'ops2', 'ops3']) =>
  rpc.mockImplementation(async (fn: string) => {
    const ids = fn === 'get_paired_ops_ids' ? onShift : all;
    return { data: ids && ids.map((user_id) => ({ user_id })), error: null };
  });

describe('getOpsTargetIds', () => {
  beforeEach(() => rpc.mockReset());

  it('notifies only who the shift lookup returns, for that submitter', async () => {
    respond(['ops1']);
    expect(await getOpsTargetIds('sales1')).toEqual(['ops1']);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('get_paired_ops_ids', { _submitter_id: 'sales1' });
  });

  it('lists an Ops person with two shift entries once', async () => {
    respond(['ops1', 'ops1', 'ops2']);
    expect(await getOpsTargetIds('sales1')).toEqual(['ops1', 'ops2']);
  });

  it.each([[[]], [null]])('falls back to every Operations user when nobody is on shift (%j)', async (onShift) => {
    respond(onShift);
    expect(await getOpsTargetIds('sales1')).toEqual(['ops1', 'ops2', 'ops3']);
  });
});

describe('getFlightOpsTargetIds', () => {
  beforeEach(() => rpc.mockReset());

  it('notifies only the person who accepted the flight', async () => {
    maybeSingle.mockResolvedValue({ data: { assigned_ops_id: 'ops3', created_by: 'sales1' } });
    respond(['ops1']);
    expect(await getFlightOpsTargetIds('f1')).toEqual(['ops3']);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("uses the submitting rep's shift pairing while nobody has accepted", async () => {
    maybeSingle.mockResolvedValue({ data: { assigned_ops_id: null, created_by: 'sales1' } });
    respond(['ops1']);
    expect(await getFlightOpsTargetIds('f1')).toEqual(['ops1']);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('get_paired_ops_ids', { _submitter_id: 'sales1' });
  });
});
