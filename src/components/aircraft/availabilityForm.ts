import {
  fromAppDateTimeInputs,
  normalizeAvailability,
  toAppDateTimeInputs,
  type AvailabilityFields,
  type AvailabilityStatus,
  type ReminderFrequency,
} from '@/lib/aircraftAvailability';

export interface AvailabilityFormValue {
  status: AvailabilityStatus;
  returnDate: string;
  returnTime: string;
  reason: string;
  notes: string;
  responsibleRepId: string;
  opsUpdaterId: string;
  reminderFrequency: ReminderFrequency;
  reminderInApp: boolean;
  reminderEmail: boolean;
}

export const emptyAvailabilityForm: AvailabilityFormValue = {
  status: 'unknown',
  returnDate: '',
  returnTime: '',
  reason: '',
  notes: '',
  responsibleRepId: '',
  opsUpdaterId: '',
  reminderFrequency: 'off',
  reminderInApp: true,
  reminderEmail: false,
};

export function availabilityFormFromAircraft(ac: Partial<AvailabilityFields> | null | undefined): AvailabilityFormValue {
  if (!ac) return emptyAvailabilityForm;
  const { date, time } = toAppDateTimeInputs(ac.available_again_at);
  const freq = ac.reminder_frequency;
  return {
    status: normalizeAvailability(ac.availability_status),
    returnDate: date,
    returnTime: time,
    reason: ac.availability_reason || '',
    notes: ac.availability_notes || '',
    responsibleRepId: ac.responsible_rep_id || '',
    opsUpdaterId: ac.ops_updater_id || '',
    reminderFrequency: freq === 'daily' || freq === 'weekly' ? freq : 'off',
    reminderInApp: ac.reminder_in_app ?? true,
    reminderEmail: ac.reminder_email ?? false,
  };
}

/** Client-side checks; the database enforces the same rules. */
export function validateAvailabilityForm(v: AvailabilityFormValue): string | null {
  if (v.returnTime && !v.returnDate) return 'Add the date the aircraft is expected back, or clear the time';
  if (v.reminderFrequency !== 'off' && !v.reminderInApp && !v.reminderEmail) {
    return 'Pick at least one reminder channel, or turn reminders off';
  }
  if (v.reminderFrequency !== 'off' && !v.opsUpdaterId && !v.responsibleRepId) {
    return 'Choose who should receive the reminders';
  }
  return null;
}

export function availableAgainAtFromForm(v: AvailabilityFormValue): string | null {
  return v.status === 'available' ? null : fromAppDateTimeInputs(v.returnDate, v.returnTime);
}
