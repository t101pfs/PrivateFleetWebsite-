import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { UserRole } from '@/types/charter';
import type { AvailabilityStatus, ReminderFrequency } from '@/lib/aircraftAvailability';

/** Same roles the aircraft RLS policies let manage aircraft. */
export const AIRCRAFT_MANAGER_ROLES: UserRole[] = ['operations', 'senior_operations', 'admin', 'super_admin'];
const OPS_UPDATER_ROLES = ['operations', 'senior_operations'];

export function canManageAircraft(role: UserRole | undefined | null): boolean {
  return !!role && AIRCRAFT_MANAGER_ROLES.includes(role);
}

export interface StaffMember {
  user_id: string;
  name: string;
  roles: string[];
}

/** Staff from profiles + user_roles. Representatives can be any staff
 * member; Operations Updaters only Operations / Senior Operations. */
export function useAvailabilityStaff(enabled = true) {
  const query = useQuery({
    queryKey: ['aircraft-availability-staff'],
    queryFn: async () => {
      const { data: roleRows, error: roleError } = await supabase.from('user_roles').select('user_id, role');
      if (roleError) throw roleError;
      const rolesByUser = new Map<string, string[]>();
      for (const r of roleRows || []) {
        rolesByUser.set(r.user_id, [...(rolesByUser.get(r.user_id) || []), r.role]);
      }
      const ids = [...rolesByUser.keys()];
      if (ids.length === 0) return [] as StaffMember[];
      const { data, error } = await supabase.from('profiles').select('user_id, full_name, email').in('user_id', ids);
      if (error) throw error;
      return (data || [])
        .map((p) => ({ user_id: p.user_id, name: p.full_name?.trim() || p.email, roles: rolesByUser.get(p.user_id) || [] }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    enabled,
    staleTime: 60_000,
  });
  const staff = query.data || [];
  return {
    ...query,
    staff,
    opsUpdaters: staff.filter((s) => s.roles.some((r) => OPS_UPDATER_ROLES.includes(r))),
  };
}

export interface AvailabilityHistoryEntry {
  id: string;
  version: number;
  previous_status: string | null;
  new_status: string | null;
  previous_available_again_at: string | null;
  available_again_at: string | null;
  reason: string | null;
  notes: string | null;
  changed_by_name: string | null;
  changed_at: string;
}

export function useAvailabilityHistory(aircraftId: string | null | undefined) {
  return useQuery({
    queryKey: ['aircraft-availability-history', aircraftId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('aircraft_availability_history')
        .select('id, version, previous_status, new_status, previous_available_again_at, available_again_at, reason, notes, changed_by_name, changed_at')
        .eq('aircraft_id', aircraftId!)
        .order('changed_at', { ascending: false })
        .order('version', { ascending: false });
      if (error) throw error;
      return data as AvailabilityHistoryEntry[];
    },
    enabled: !!aircraftId,
  });
}

export interface AvailabilityUpdateInput {
  aircraftId: string;
  expectedVersion: number;
  status: AvailabilityStatus;
  availableAgainAt: string | null;
  reason: string;
  notes: string;
  responsibleRepId: string | null;
  opsUpdaterId: string | null;
  reminderFrequency: ReminderFrequency;
  reminderInApp: boolean;
  reminderEmail: boolean;
}

/** Every screen that shows aircraft availability. */
export function invalidateAircraftAvailability(queryClient: ReturnType<typeof useQueryClient>, aircraftId?: string) {
  queryClient.invalidateQueries({ queryKey: ['aircraft-list'] });
  queryClient.invalidateQueries({ queryKey: ['aircraft-for-assignment'] });
  queryClient.invalidateQueries({ queryKey: ['aircraft'] });
  queryClient.invalidateQueries({ queryKey: ['aircraft-availability-history', aircraftId] });
}

export function useUpdateAircraftAvailability() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: AvailabilityUpdateInput) => {
      const { data, error } = await supabase.rpc('update_aircraft_availability', {
        p_aircraft_id: input.aircraftId,
        p_expected_version: input.expectedVersion,
        p_status: input.status,
        p_available_again_at: input.availableAgainAt,
        p_reason: input.reason.trim() || null,
        p_notes: input.notes.trim() || null,
        p_responsible_rep_id: input.responsibleRepId,
        p_ops_updater_id: input.opsUpdaterId,
        p_reminder_frequency: input.reminderFrequency,
        p_reminder_in_app: input.reminderInApp,
        p_reminder_email: input.reminderEmail,
      });
      if (error) throw error;
      return data;
    },
    onSettled: (_data, _error, input) => invalidateAircraftAvailability(queryClient, input.aircraftId),
  });
}
