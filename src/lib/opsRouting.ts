import { supabase } from '@/integrations/supabase/client';

/**
 * Who in Operations should hear about a newly submitted (or reopened) flight
 * request, in order:
 *  1. the Ops person paired with the submitter on the current shift;
 *  2. nobody paired right now (e.g. night shift): everyone on shift;
 *  3. a gap in the schedule (nobody on shift): every Operations user.
 *
 * get_paired_ops_ids covers 1 and 2. It returns one row per shift entry, so
 * an Ops person covering two pairings on the same day can come back twice -
 * de-duplicated here so they get one notification, not two.
 */
export async function getOpsTargetIds(submitterId: string | null | undefined): Promise<string[]> {
  if (submitterId) {
    const { data: onShift } = await supabase.rpc('get_paired_ops_ids', { _submitter_id: submitterId });
    if (onShift?.length) return [...new Set(onShift.map((o) => o.user_id))];
  }
  const { data: allOps } = await supabase.rpc('get_operations_user_ids');
  return [...new Set((allOps || []).map((o) => o.user_id))];
}

/**
 * Who in Operations should hear about an existing flight: whoever accepted
 * it, or - while nobody has - whoever the shift schedule points to for the
 * Sales rep who submitted it (not for whoever happens to be clicking).
 * The database's own alerts follow the same rule (get_flight_ops_target_ids).
 */
export async function getFlightOpsTargetIds(flightId: string): Promise<string[]> {
  const { data: flight } = await supabase
    .from('flight_requests')
    .select('assigned_ops_id, created_by')
    .eq('id', flightId)
    .maybeSingle();
  if (flight?.assigned_ops_id) return [flight.assigned_ops_id];
  return getOpsTargetIds(flight?.created_by);
}
