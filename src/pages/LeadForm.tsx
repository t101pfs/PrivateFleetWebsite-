import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useFlightRequests } from '@/hooks/useFlightRequests';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { PhoneInput } from '@/components/ui/phone-input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { friendlyError } from '@/lib/friendlyError';
import { RotateCcw, Route, Trash2, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  ClientOption,
  getServiceFieldConfig,
  PRIORITIES,
  SERVICE_TYPES,
} from '@/components/leads/leadPipeline';
import { logLeadActivity } from '@/components/leads/LeadActivityFeed';
import { MentionField } from '@/components/mentions/MentionField';
import { extractMentionedUserIds, notifyMentionedUsers } from '@/components/mentions/mentionUtils';
import { addLeadTeamMember } from '@/components/leads/leadTeamChat';
import { AirportAutocomplete } from '@/components/flights/AirportAutocomplete';
import { PassengersInput } from '@/components/flights/PassengersInput';
import { formatPassengers } from '@/lib/passengers';
import type { Json } from '@/integrations/supabase/types';

const SOURCES = ['Website', 'Referral', 'Phone Call', 'Email', 'Social Media', 'WhatsApp', 'Event', 'Other'];

const CLIENT_CATEGORIES: Array<{ value: string; label: string }> = [
  { value: 'B-B', label: 'B2B' },
  { value: 'B-G', label: 'B2G' },
  { value: 'B-C', label: 'B2C' },
  { value: 'Broker', label: 'Individual Broker' },
];

interface LeadFormLeg {
  id: string;
  route_from: string;
  route_to: string;
  departure_date: string;
  departure_time: string;
  passengers: number;
  passengers_range: string | null;
}

interface FlightRequestRow {
  id: string;
  route_from: string;
  route_to: string;
  departure_date: string;
  departure_time: string;
  passengers: number;
  passengers_range: string | null;
  cargo_weight_kg: number | null;
  special_requests: string | null;
  flight_type: string | null;
  preferred_aircraft_category: string | null;
  flight_legs: LeadFormLeg[] | null;
}

function deriveFlightType(legs: LeadFormLeg[]): 'one_way' | 'round_trip' | 'multi_leg' {
  if (legs.length === 2) {
    const isRoundTrip = legs[1].route_from === legs[0].route_to && legs[1].route_to === legs[0].route_from;
    return isRoundTrip ? 'round_trip' : 'multi_leg';
  }
  if (legs.length > 2) return 'multi_leg';
  return 'one_way';
}

const TIME_MINUTE_OPTIONS = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));
const TIME_HOUR_OPTIONS = Array.from({ length: 12 }, (_, i) => String(i + 1));

/** A plain `<input type="time">` opens the browser's own native picker
 * widget, which can't be restyled (no scrollbar/arrow we can add to it) and
 * is wide enough to visually spill over neighboring fields like Passengers.
 * Three plain Selects give the same "HH:mm" value with the app's own
 * scrollable dropdown (scroll-up/down arrows included) instead. */
function TimeSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [h24, m] = value ? value.split(':').map(Number) : [undefined, undefined];
  const hour12 = h24 === undefined ? '' : String((h24 % 12) || 12);
  const minute = m === undefined ? '' : String(m).padStart(2, '0');
  const period = h24 === undefined ? '' : (h24 >= 12 ? 'PM' : 'AM');

  const rebuild = (nextHour12: string, nextMinute: string, nextPeriod: string) => {
    if (!nextHour12 || !nextMinute || !nextPeriod) return;
    let h = parseInt(nextHour12, 10) % 12;
    if (nextPeriod === 'PM') h += 12;
    onChange(`${String(h).padStart(2, '0')}:${nextMinute}`);
  };

  return (
    <div className="flex gap-1.5">
      <Select value={hour12} onValueChange={(v) => rebuild(v, minute || '00', period || 'AM')}>
        <SelectTrigger className="flex-1"><SelectValue placeholder="HH" /></SelectTrigger>
        <SelectContent className="max-h-60">
          {TIME_HOUR_OPTIONS.map((h) => <SelectItem key={h} value={h}>{h}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={minute} onValueChange={(v) => rebuild(hour12 || '12', v, period || 'AM')}>
        <SelectTrigger className="flex-1"><SelectValue placeholder="MM" /></SelectTrigger>
        <SelectContent className="max-h-60">
          {TIME_MINUTE_OPTIONS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={period} onValueChange={(v) => rebuild(hour12 || '12', minute || '00', v)}>
        <SelectTrigger className="w-20"><SelectValue placeholder="--" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="AM">AM</SelectItem>
          <SelectItem value="PM">PM</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

function newLeg(overrides: Partial<LeadFormLeg> = {}): LeadFormLeg {
  return {
    id: crypto.randomUUID(),
    route_from: '',
    route_to: '',
    departure_date: '',
    departure_time: '',
    passengers: 1,
    passengers_range: null,
    ...overrides,
  };
}

export default function LeadForm() {
  const { id } = useParams<{ id?: string }>();
  const isEdit = !!id;
  const navigate = useNavigate();
  const { user, supabaseUser } = useAuth();
  const queryClient = useQueryClient();
  const { createFlight } = useFlightRequests();

  // Client & Contact
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  // Picked directly via the category buttons, or inherited from a matched
  // existing client (whose own category always wins over whatever was
  // picked here, since that's already-established truth about them).
  const [clientCategory, setClientCategory] = useState<string | null>(null);

  // Request
  const [serviceType, setServiceType] = useState('');
  const [primaryDescriptorChoice, setPrimaryDescriptorChoice] = useState('');
  const [customPrimaryDescriptor, setCustomPrimaryDescriptor] = useState('');
  const [source, setSource] = useState('');

  // Dynamic route fields
  const [legs, setLegs] = useState<LeadFormLeg[]>([newLeg()]);
  const [cargoWeight, setCargoWeight] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');
  const [existingFlightId, setExistingFlightId] = useState<string | null>(null);

  // Dynamic custom fields
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, string>>({});

  // Commercial Ownership
  const [ownerId, setOwnerId] = useState('');
  const [priority, setPriority] = useState('medium');
  const [notes, setNotes] = useState('');
  const [draftRestored, setDraftRestored] = useState(false);

  // Everything typed into a brand-new flight (not an edit of an existing
  // one, which already loads its own real data) auto-saves as a local
  // draft and restores on reopen - a stray click, a crashed tab or an
  // accidental back-navigation no longer means retyping the whole form.
  // One slot, not per-flight, since there's no flight id yet to key it by.
  const NEW_FLIGHT_DRAFT_KEY = 'pfs-new-flight-draft';

  useEffect(() => {
    if (isEdit) return;
    try {
      const raw = localStorage.getItem(NEW_FLIGHT_DRAFT_KEY);
      if (!raw) return;
      const draft = JSON.parse(raw) as Partial<{
        companyName: string; contactName: string; mobileNumber: string; email: string;
        clientCategory: string | null; serviceType: string; primaryDescriptorChoice: string;
        customPrimaryDescriptor: string; source: string; legs: LeadFormLeg[]; cargoWeight: string;
        specialRequests: string; customFieldValues: Record<string, string>; ownerId: string;
        priority: string; notes: string;
      }>;
      if (draft.companyName !== undefined) setCompanyName(draft.companyName);
      if (draft.contactName !== undefined) setContactName(draft.contactName);
      if (draft.mobileNumber !== undefined) setMobileNumber(draft.mobileNumber);
      if (draft.email !== undefined) setEmail(draft.email);
      if (draft.clientCategory !== undefined) setClientCategory(draft.clientCategory);
      if (draft.serviceType !== undefined) setServiceType(draft.serviceType);
      if (draft.primaryDescriptorChoice !== undefined) setPrimaryDescriptorChoice(draft.primaryDescriptorChoice);
      if (draft.customPrimaryDescriptor !== undefined) setCustomPrimaryDescriptor(draft.customPrimaryDescriptor);
      if (draft.source !== undefined) setSource(draft.source);
      if (draft.legs !== undefined && draft.legs.length > 0) setLegs(draft.legs);
      if (draft.cargoWeight !== undefined) setCargoWeight(draft.cargoWeight);
      if (draft.specialRequests !== undefined) setSpecialRequests(draft.specialRequests);
      if (draft.customFieldValues !== undefined) setCustomFieldValues(draft.customFieldValues);
      if (draft.ownerId !== undefined) setOwnerId(draft.ownerId);
      if (draft.priority !== undefined) setPriority(draft.priority);
      if (draft.notes !== undefined) setNotes(draft.notes);
      setDraftRestored(true);
    } catch {
      // corrupted/unreadable draft - just start from a blank form
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEdit]);

  useEffect(() => {
    if (isEdit) return;
    const timeout = setTimeout(() => {
      const draft = {
        companyName, contactName, mobileNumber, email, clientCategory, serviceType,
        primaryDescriptorChoice, customPrimaryDescriptor, source, legs, cargoWeight,
        specialRequests, customFieldValues, ownerId, priority, notes,
      };
      try {
        localStorage.setItem(NEW_FLIGHT_DRAFT_KEY, JSON.stringify(draft));
      } catch {
        // storage full/unavailable - the form still holds its own state fine either way
      }
    }, 500);
    return () => clearTimeout(timeout);
  }, [
    isEdit, companyName, contactName, mobileNumber, email, clientCategory, serviceType,
    primaryDescriptorChoice, customPrimaryDescriptor, source, legs, cargoWeight,
    specialRequests, customFieldValues, ownerId, priority, notes,
  ]);

  const config = getServiceFieldConfig(serviceType);
  const primaryDescriptor = primaryDescriptorChoice === 'Other' ? customPrimaryDescriptor : primaryDescriptorChoice;

  const { data: clients = [] } = useQuery({
    queryKey: ['clients-for-lead-form'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('clients')
        .select('id, company_name, contact_name, client_type, company_website, mobile_number, email, address, department_name, title, first_name, middle_name, last_name, pa_name, pa_contact')
        .order('company_name');
      if (error) throw error;
      return data as ClientOption[];
    },
  });

  const { data: owners = [] } = useQuery({
    queryKey: ['profiles-owners'],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('user_id, full_name, email').order('full_name');
      if (error) throw error;
      return data;
    },
  });

  // Lead ownership is a Sales/Admin responsibility - Operations manages
  // sourcing, not client relationships, so they're excluded here (same
  // reasoning as the Operator Contract signer being Admin-only).
  const { data: eligibleOwners = [] } = useQuery({
    queryKey: ['eligible-lead-owners'],
    queryFn: async () => {
      const { data: roleRows, error: roleError } = await supabase
        .from('user_roles')
        .select('user_id')
        .in('role', ['sales', 'admin', 'super_admin']);
      if (roleError) throw roleError;
      const ids = (roleRows || []).map((r) => r.user_id);
      if (ids.length === 0) return [];
      const { data, error } = await supabase.from('profiles').select('user_id, full_name, email').in('user_id', ids).order('full_name');
      if (error) throw error;
      return data;
    },
  });

  const { data: lead } = useQuery({
    queryKey: ['lead', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('leads').select('*').eq('id', id).single();
      if (error) throw error;
      return data;
    },
    enabled: isEdit,
  });

  const { data: leadFlightRequests = [], isFetched: leadFlightRequestsFetched } = useQuery({
    queryKey: ['lead-flight-requests', id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('flight_requests')
        .select('*')
        .eq('lead_id', id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data as unknown as FlightRequestRow[];
    },
    enabled: isEdit,
  });

  // Matching by name is unreliable - the same client can be typed in
  // slightly differently each time ("Mrs. test pfs sys" vs a one-letter
  // variant) and never dedupe. The phone number doesn't have that problem,
  // so that's the real identifier for finding an existing client.
  //
  // Matching the full normalized number used to miss real matches whenever
  // the two copies of the same number disagreed on country code or a
  // leading trunk 0 ("+966 55 554 6967" vs a client saved as "0555546967")
  // - comparing just the last 9 digits (a GCC mobile number without country
  // code or trunk prefix) finds the same real person either way.
  const CORE_PHONE_DIGITS = 9;
  const normalizePhone = (v: string) => v.replace(/\D/g, '').slice(-CORE_PHONE_DIGITS);
  const matchingClientsByPhone = useMemo(() => {
    const digits = normalizePhone(mobileNumber);
    if (!digits || selectedClientId || digits.length < CORE_PHONE_DIGITS) return [];
    return clients.filter((c) => c.mobile_number && normalizePhone(c.mobile_number) === digits).slice(0, 6);
  }, [clients, mobileNumber, selectedClientId]);

  const handleSelectClient = (client: ClientOption) => {
    setSelectedClientId(client.id);
    setCompanyName(client.company_name || '');
    setContactName(client.contact_name || [client.first_name, client.last_name].filter(Boolean).join(' ') || '');
    setMobileNumber(client.mobile_number || '');
    setEmail(client.email || '');
    setClientCategory(client.client_type || null);
  };

  // A single unambiguous match (and nothing else typed in yet that it would
  // overwrite) fills in automatically instead of waiting for a click on the
  // suggestion - when there's more than one match, it's left as a pick-one
  // dropdown since auto-filling could pick the wrong person.
  useEffect(() => {
    if (
      matchingClientsByPhone.length === 1 &&
      !selectedClientId &&
      !companyName.trim() &&
      !contactName.trim() &&
      !email.trim()
    ) {
      handleSelectClient(matchingClientsByPhone[0]);
    }
  }, [matchingClientsByPhone]);

  const handleServiceChange = (value: string) => {
    setServiceType(value);
    // Reset dynamic fields when switching services so stale values don't leak through
    setPrimaryDescriptorChoice('');
    setCustomPrimaryDescriptor('');
    setLegs([newLeg()]);
    setCargoWeight('');
    setSpecialRequests('');
    setCustomFieldValues({});
  };

  // Passengers is really one trip-level quantity, not a per-leg detail -
  // the same group travels every leg of a multi-leg trip. Editing it on
  // any leg applies to all of them, instead of leaving the other legs
  // showing a stale count (and only the edited leg's range ever actually
  // saving anywhere).
  const PASSENGER_FIELDS: Array<keyof LeadFormLeg> = ['passengers', 'passengers_range'];
  const updateLeg = (index: number, field: keyof LeadFormLeg, value: string | number | null) => {
    const applyToAll = PASSENGER_FIELDS.includes(field);
    setLegs((prev) => prev.map((leg, i) => (applyToAll || i === index ? { ...leg, [field]: value } : leg)));
  };

  const addReturnLeg = () => {
    const lastLeg = legs[legs.length - 1];
    setLegs((prev) => [...prev, newLeg({ route_from: lastLeg.route_to, route_to: lastLeg.route_from, departure_date: lastLeg.departure_date, passengers: lastLeg.passengers, passengers_range: lastLeg.passengers_range })]);
  };

  const addLeg = () => {
    const lastLeg = legs[legs.length - 1];
    setLegs((prev) => [...prev, newLeg({ route_from: lastLeg.route_to, departure_date: lastLeg.departure_date, passengers: lastLeg.passengers, passengers_range: lastLeg.passengers_range })]);
  };

  const removeLeg = (index: number) => {
    if (legs.length > 1) setLegs((prev) => prev.filter((_, i) => i !== index));
  };

  // Prefill on edit — only the first time this flight's data loads, not on
  // every background refetch (e.g. RealtimeSync re-syncing everything after
  // the realtime connection drops and reconnects). Otherwise whatever the
  // user is mid-typing gets silently overwritten with the last-saved values.
  const prefilledForId = useRef<string | null>(null);
  useEffect(() => {
    if (!isEdit || !lead || !leadFlightRequestsFetched || prefilledForId.current === id) return;
    prefilledForId.current = id ?? null;
    setCompanyName(lead.company_name || '');
    setContactName(lead.contact_name || '');
    setMobileNumber(lead.mobile_number || '');
    setEmail(lead.email || '');
    setSelectedClientId(lead.client_id || '');
    setClientCategory(lead.lead_type || null);

    setServiceType(lead.service_type || '');

    setSource(lead.source || '');
    setOwnerId(lead.assigned_to || user?.id || '');
    setPriority(lead.priority || 'medium');
    setNotes(lead.description || '');

    const flight = leadFlightRequests[0];
    if (flight) {
      setExistingFlightId(flight.id);
      if (flight.flight_legs && flight.flight_legs.length > 0) {
        // Passengers is one shared trip-level quantity - the flight's own
        // passengers_range column is the range for the whole trip, so it's
        // restored onto every leg, not just the first.
        setLegs(flight.flight_legs.map((leg) => newLeg({ ...leg, id: crypto.randomUUID(), passengers_range: flight.passengers_range ?? null })));
      } else {
        setLegs([newLeg({
          route_from: flight.route_from,
          route_to: flight.route_to,
          departure_date: flight.departure_date,
          departure_time: flight.departure_time,
          passengers: flight.passengers ?? 1,
          passengers_range: flight.passengers_range ?? null,
        })]);
      }
      setCargoWeight(flight.cargo_weight_kg != null ? String(flight.cargo_weight_kg) : '');
      setSpecialRequests(flight.special_requests || '');
      const svcConfig = getServiceFieldConfig(lead.service_type);
      const knownDescriptor = svcConfig.primaryDescriptorOptions.find((o) => o === flight.preferred_aircraft_category);
      setPrimaryDescriptorChoice(knownDescriptor || (flight.preferred_aircraft_category ? 'Other' : ''));
      setCustomPrimaryDescriptor(knownDescriptor ? '' : flight.preferred_aircraft_category || '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEdit, lead, leadFlightRequests, leadFlightRequestsFetched, id]);

  useEffect(() => {
    if (!isEdit && user?.id && !ownerId) setOwnerId(user.id);
  }, [isEdit, user?.id, ownerId]);

  const isValid = () => {
    if (!companyName || !mobileNumber) return false;
    if (!isEdit && !clientCategory) return false;
    if (!serviceType) return false;
    if (!source) return false;
    if (!ownerId) return false;

    if (config.kind === 'route') {
      if (legs.some((leg) => !leg.route_from || !leg.route_to || !leg.departure_date || !leg.departure_time)) return false;
      if (config.useCargoWeight && !cargoWeight) return false;
    } else if (!primaryDescriptor) {
      return false;
    }

    return true;
  };

  const composeDealSummary = () => {
    if (config.kind === 'route') {
      const qty = config.useCargoWeight ? `${cargoWeight}kg` : `${formatPassengers(legs[0].passengers, legs[0].passengers_range)} ${config.passengerLabel.toLowerCase()}`;
      const routePart = legs.length > 1
        ? `${legs[0].route_from} → ${legs[0].route_to} (+${legs.length - 1} leg${legs.length > 2 ? 's' : ''})`
        : `${legs[0].route_from} → ${legs[0].route_to}`;
      return [primaryDescriptor, routePart, qty].filter(Boolean).join(' • ');
    }
    const extras = (config.customFields || [])
      .map((f) => customFieldValues[f.key])
      .filter(Boolean)
      .join(' • ');
    return [primaryDescriptor, extras].filter(Boolean).join(' • ');
  };

  // Cargo Charter swaps the free-text Special Requests box for structured
  // fields (Number of Packages, Pallet Dimensions and Weight, Cargo Type) -
  // there's no dedicated column for those, so they're folded into the same
  // special_requests text flight_requests already has, labeled, instead of
  // a schema change just for this.
  const composeSpecialRequests = () => {
    if (config.customFields && config.customFields.length > 0) {
      return config.customFields
        .map((f) => (customFieldValues[f.key] ? `${f.label}: ${customFieldValues[f.key]}` : null))
        .filter(Boolean)
        .join(' | ') || null;
    }
    return specialRequests || null;
  };

  const saveLead = useMutation({
    mutationFn: async () => {
      // A lead typed in without ever being matched to an existing client
      // (or where the match was missed/overwritten) used to just save with
      // client_id null - meaning this same person would never show up as
      // an "already have this client" suggestion for anyone, including
      // whoever's filling this same form next. Resolve (or create) a
      // shared clients record here so the phone-number matching above
      // actually has something to find going forward.
      let resolvedClientId: string | null = selectedClientId || null;
      if (!resolvedClientId && companyName.trim() && mobileNumber.trim()) {
        const digits = normalizePhone(mobileNumber);
        const existingByPhone = digits.length === CORE_PHONE_DIGITS
          ? clients.find((c) => c.mobile_number && normalizePhone(c.mobile_number) === digits)
          : undefined;
        if (existingByPhone) {
          resolvedClientId = existingByPhone.id;
        } else {
          const { data: newClient, error: clientError } = await supabase
            .from('clients')
            .insert([{
              company_name: companyName.trim(),
              contact_name: contactName.trim() || null,
              mobile_number: mobileNumber,
              email: email || null,
              client_type: clientCategory || null,
              created_by: supabaseUser?.id || null,
            }])
            .select('id')
            .single();
          if (clientError) throw clientError;
          resolvedClientId = newClient.id;
        }
      }

      const leadPayload: Record<string, unknown> = {
        company_name: companyName,
        contact_name: contactName || null,
        mobile_number: mobileNumber,
        email,
        client_id: resolvedClientId,
        lead_type: clientCategory,
        service_type: serviceType,
        deal_summary: composeDealSummary(),
        assigned_to: ownerId,
        priority,
        source,
        description: notes || null,
      };

      let leadId: string;
      if (isEdit) {
        const { error } = await supabase.from('leads').update(leadPayload as any).eq('id', id);
        if (error) throw error;
        leadId = id as string;
      } else {
        leadPayload.status = 'new';
        leadPayload.created_by = user?.id;
        const { data, error } = await supabase.from('leads').insert(leadPayload as any).select('id').single();
        if (error) throw error;
        leadId = data.id;
      }

      if (config.kind === 'route') {
        const flightType = deriveFlightType(legs);
        const normalizedLegs = legs.map((leg) => ({
          route_from: leg.route_from,
          route_to: leg.route_to,
          departure_date: leg.departure_date,
          departure_time: leg.departure_time,
          passengers: config.useCargoWeight ? 1 : leg.passengers,
        }));
        const firstLeg = normalizedLegs[0];
        const firstLegPassengersRange = config.useCargoWeight ? null : legs[0].passengers_range;

        if (existingFlightId) {
          const { error } = await supabase.from('flight_requests').update({
            route_from: firstLeg.route_from,
            route_to: firstLeg.route_to,
            departure_date: firstLeg.departure_date,
            departure_time: firstLeg.departure_time,
            passengers: firstLeg.passengers,
            passengers_range: firstLegPassengersRange,
            special_requests: composeSpecialRequests(),
            flight_type: flightType,
            flight_legs: normalizedLegs.length > 1 ? (normalizedLegs as unknown as Json) : null,
            preferred_aircraft_category: primaryDescriptor || null,
            cargo_weight_kg: config.useCargoWeight && cargoWeight ? Number(cargoWeight) : null,
            // Editing the flight is one of the two ways to resolve an
            // "Unable to Source" flag (the other is cancelling) — clear it
            // so Operations gets a fresh look at the updated details.
            unable_to_source_at: null,
            unable_to_source_by: null,
            unable_to_source_reason: null,
            last_edited_by: supabaseUser?.id || null,
            last_edited_by_name: user?.name || null,
            last_edited_at: new Date().toISOString(),
          }).eq('id', existingFlightId);
          if (error) throw error;
        } else {
          await createFlight.mutateAsync({
            client_id: resolvedClientId || undefined,
            lead_id: leadId,
            client_name: companyName,
            legs: normalizedLegs,
            passengers_range: firstLegPassengersRange,
            special_requests: composeSpecialRequests() || undefined,
            flight_type: flightType,
            preferred_aircraft_category: primaryDescriptor || undefined,
            cargo_weight_kg: config.useCargoWeight && cargoWeight ? Number(cargoWeight) : undefined,
          });
        }
      }

      if (!isEdit) {
        const owner = owners.find((o) => o.user_id === ownerId);
        // "Flight assigned to X" read as if the whole flight - including
        // Operations - had been handed to whoever X is, which was
        // especially confusing when X is a Sales person. This is only ever
        // the Sales/Flight Owner field.
        await logLeadActivity(
          leadId,
          'assigned',
          `Sales owner: ${owner?.full_name || owner?.email || 'owner'}`,
          supabaseUser?.id,
          user?.name
        );
      } else if (lead && lead.assigned_to !== ownerId) {
        const newOwner = owners.find((o) => o.user_id === ownerId);
        await logLeadActivity(
          leadId,
          'owner_changed',
          `${user?.name || 'Someone'} changed the Sales owner to ${newOwner?.full_name || newOwner?.email || 'owner'}`,
          supabaseUser?.id,
          user?.name
        );
      }

      // General "someone touched this flight" record, separate from the
      // owner-specific one above - the only way to see who last edited the
      // flight details (route, date, passengers, notes...) and when.
      if (isEdit) {
        await logLeadActivity(
          leadId,
          'flight_updated',
          `${user?.name || 'Someone'} updated the flight details`,
          supabaseUser?.id,
          user?.name
        );
      }

      const mentionText = [notes, specialRequests].filter(Boolean).join(' ');
      const mentionedIds = extractMentionedUserIds(mentionText, owners).filter((uid) => uid !== supabaseUser?.id);
      if (mentionedIds.length > 0) {
        await notifyMentionedUsers(mentionedIds, {
          title: 'You were mentioned',
          message: `${user?.name || 'Someone'} mentioned you on flight "${companyName}"`,
          leadId,
          sourceTable: 'leads',
          sourceId: leadId,
        });
        for (const uid of mentionedIds) {
          const mentioned = owners.find((o) => o.user_id === uid);
          await addLeadTeamMember(
            leadId,
            uid,
            'Sales Support',
            undefined,
            supabaseUser?.id,
            user?.name,
            mentioned?.full_name || mentioned?.email
          );
        }
        queryClient.invalidateQueries({ queryKey: ['lead-team-members', leadId] });
      }

      return leadId;
    },
    onSuccess: (leadId) => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['lead', leadId] });
      queryClient.invalidateQueries({ queryKey: ['lead-flight-requests', leadId] });
      queryClient.invalidateQueries({ queryKey: ['lead-activities', leadId] });
      queryClient.invalidateQueries({ queryKey: ['clients-for-lead-form'] });
      // Flight Briefing keeps its own separate fetch of the flight (route,
      // legs, departure) with the default 30s staleTime - without this, a
      // leg added here could sit stale there for up to half a minute, or
      // longer if the panel never gets a chance to remount in between.
      if (existingFlightId) {
        queryClient.invalidateQueries({ queryKey: ['flight-briefing-flight', existingFlightId] });
      }
      if (!isEdit) {
        try { localStorage.removeItem(NEW_FLIGHT_DRAFT_KEY); } catch { /* best-effort */ }
      }
      toast.success(isEdit ? 'Flight updated successfully' : 'Flight created successfully');
      navigate(`/leads/${leadId}`);
    },
    onError: (error: Error) => {
      toast.error(friendlyError(error, `Failed to ${isEdit ? 'update' : 'create'} flight`));
    },
  });

  return (
    <DashboardLayout>
      <div className="max-w-3xl mx-auto space-y-6">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2"
          onClick={() => navigate(-1)}
        >
          <ArrowLeft className="h-4 w-4 mr-1" />
          Back
        </Button>

        <div>
          <h1 className="text-2xl font-bold tracking-tight">{isEdit ? 'Edit Flight' : 'Create New Flight'}</h1>
          <p className="text-sm text-muted-foreground">Fast capture first; service-specific details appear dynamically</p>
        </div>

        {draftRestored && (
          <div className="flex items-center gap-1.5 rounded-md bg-success/10 px-2.5 py-1.5 text-sm font-medium text-success">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Restored your unsaved draft - pick up where you left off.
          </div>
        )}

        <div className="rounded-lg border p-6 space-y-8">
          {/* 1. Client & Contact */}
          <div className="space-y-4">
            <h3 className="font-semibold">1. Client & Contact</h3>
            <div className="space-y-2">
              <Label>Category{!isEdit && ' *'}</Label>
              <div className="flex flex-wrap gap-2">
                {CLIENT_CATEGORIES.map((cat) => (
                  <Button
                    key={cat.value}
                    type="button"
                    size="sm"
                    variant={clientCategory === cat.value ? 'default' : 'outline'}
                    onClick={() => setClientCategory(cat.value)}
                  >
                    {cat.label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>{clientCategory === 'Broker' ? 'Name *' : 'Client *'}</Label>
                <Input
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder={clientCategory === 'Broker' ? "Broker's full name" : 'Company or individual name'}
                />
              </div>
              {clientCategory !== 'Broker' && (
                <div className="space-y-2">
                  <Label>Contact Person</Label>
                  <Input value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="Full name" />
                </div>
              )}
              <div className="space-y-2 relative">
                <Label>Mobile *</Label>
                <PhoneInput
                  value={mobileNumber}
                  onChange={(value) => { setMobileNumber(value); setSelectedClientId(''); setClientCategory(null); }}
                />
                {matchingClientsByPhone.length > 0 && (
                  <div className="absolute z-10 mt-1 w-full rounded-md border bg-popover shadow-md max-h-48 overflow-y-auto">
                    {matchingClientsByPhone.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleSelectClient(c)}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-secondary/50 flex items-center justify-between"
                      >
                        <span>{c.company_name}</span>
                        {c.client_type && <span className="text-xs text-muted-foreground">{c.client_type}</span>}
                      </button>
                    ))}
                  </div>
                )}
                {selectedClientId && (
                  <div className="flex items-center gap-1.5 rounded-md bg-success/10 px-2.5 py-1.5 text-sm font-medium text-success">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    Linked to existing client
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <Label>Email</Label>
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
            </div>
          </div>

          {/* 2. Request */}
          <div className="space-y-4 border-t pt-6">
            <h3 className="font-semibold">2. Request</h3>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label>Service *</Label>
                <Select value={serviceType} onValueChange={handleServiceChange}>
                  <SelectTrigger><SelectValue placeholder="Select service" /></SelectTrigger>
                  <SelectContent>
                    {SERVICE_TYPES.map((s) => (
                      <SelectItem key={s} value={s}>{s}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                {/* Route-kind services (every real one today) have their own
                    label - "Aircraft Preference" - and it's optional there;
                    a generic "Sub-Service" is only required for the rare
                    custom-kind service that isn't route-based. */}
                <Label>{config.primaryDescriptorLabel}{config.kind !== 'route' && ' *'}</Label>
                <Select value={primaryDescriptorChoice} onValueChange={setPrimaryDescriptorChoice} disabled={!serviceType}>
                  <SelectTrigger><SelectValue placeholder={config.primaryDescriptorPlaceholder} /></SelectTrigger>
                  <SelectContent>
                    {config.primaryDescriptorOptions.map((opt) => (
                      <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                    ))}
                    <SelectItem value="Other">Other…</SelectItem>
                  </SelectContent>
                </Select>
                {primaryDescriptorChoice === 'Other' && (
                  <Input
                    value={customPrimaryDescriptor}
                    onChange={(e) => setCustomPrimaryDescriptor(e.target.value)}
                    placeholder="Enter details"
                  />
                )}
              </div>
              <div className="space-y-2">
                <Label>Flight Source *</Label>
                <Select value={source} onValueChange={setSource}>
                  <SelectTrigger><SelectValue placeholder="How did they find us?" /></SelectTrigger>
                  <SelectContent>
                    {SOURCES.map((s) => (
                      <SelectItem key={s} value={s}>{s}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {serviceType && (
              <div className="rounded-lg bg-warning/10 border border-warning/30 p-4 space-y-4 animate-in fade-in-50">
                <p className="text-xs font-semibold text-warning uppercase tracking-wide">
                  {serviceType} Requirement
                </p>

                {config.kind === 'route' ? (
                  <>
                    <div className="space-y-3">
                      {legs.map((leg, index) => (
                        <div key={leg.id} className={cn('p-3 rounded-lg border space-y-3', index > 0 && 'bg-background/60')}>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground">
                              {legs.length > 1 ? `Leg ${index + 1}` : 'Flight Details'}
                            </span>
                            {index > 0 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-11 w-11 text-destructive hover:text-destructive"
                                onClick={() => removeLeg(index)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                          <div className="grid sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                              <Label>From *</Label>
                              <AirportAutocomplete
                                value={leg.route_from}
                                onChange={(v) => updateLeg(index, 'route_from', v)}
                                placeholder="Search airport..."
                                required
                              />
                            </div>
                            <div className="space-y-2">
                              <Label>To *</Label>
                              <AirportAutocomplete
                                value={leg.route_to}
                                onChange={(v) => updateLeg(index, 'route_to', v)}
                                placeholder="Search airport..."
                                required
                              />
                            </div>
                          </div>
                          <div className="grid sm:grid-cols-3 gap-4">
                            <div className="space-y-2">
                              <Label>Departure Date *</Label>
                              <Input type="date" value={leg.departure_date} onChange={(e) => updateLeg(index, 'departure_date', e.target.value)} />
                            </div>
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <Label>Departure Time *</Label>
                                <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
                                  <Checkbox
                                    checked={leg.departure_time === 'TBA'}
                                    onCheckedChange={(checked) => updateLeg(index, 'departure_time', checked === true ? 'TBA' : '')}
                                  />
                                  TBA
                                </label>
                              </div>
                              {leg.departure_time === 'TBA' ? (
                                <Input value="TBA" disabled />
                              ) : (
                                <TimeSelect value={leg.departure_time} onChange={(v) => updateLeg(index, 'departure_time', v)} />
                              )}
                            </div>
                            {!config.useCargoWeight && (
                              <div className="space-y-2">
                                <Label>{config.passengerLabel}</Label>
                                <PassengersInput
                                  value={{ value: leg.passengers, rangeText: leg.passengers_range }}
                                  onChange={(v) => {
                                    updateLeg(index, 'passengers', v.value);
                                    updateLeg(index, 'passengers_range', v.rangeText);
                                  }}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-2"
                        onClick={addReturnLeg}
                        disabled={!legs[legs.length - 1].route_from || !legs[legs.length - 1].route_to}
                      >
                        <RotateCcw className="h-4 w-4" /> Add Return
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-2"
                        onClick={addLeg}
                        disabled={!legs[legs.length - 1].route_to}
                      >
                        <Route className="h-4 w-4" /> Add Leg
                      </Button>
                    </div>

                    {config.useCargoWeight && (
                      <div className="space-y-2">
                        <Label>Cargo Weight (kg) *</Label>
                        <Input type="number" min="0" value={cargoWeight} onChange={(e) => setCargoWeight(e.target.value)} placeholder="e.g. 6200" />
                      </div>
                    )}

                    {config.customFields && config.customFields.length > 0 ? (
                      <div className="grid sm:grid-cols-3 gap-4">
                        {config.customFields.map((f) => (
                          <div key={f.key} className="space-y-2">
                            <Label>{f.label}</Label>
                            <Input
                              value={customFieldValues[f.key] || ''}
                              onChange={(e) => setCustomFieldValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                              placeholder={f.placeholder}
                            />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <Label>Special Requests</Label>
                        <MentionField
                          value={specialRequests}
                          onChange={setSpecialRequests}
                          candidates={owners}
                          multiline={false}
                          placeholder="VIP handling, catering... Use @ to mention a teammate"
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <div className="grid sm:grid-cols-3 gap-4">
                    {(config.customFields || []).map((f) => (
                      <div key={f.key} className="space-y-2">
                        <Label>{f.label}</Label>
                        <Input
                          type={f.type === 'date' ? 'date' : 'text'}
                          value={customFieldValues[f.key] || ''}
                          onChange={(e) => setCustomFieldValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                          placeholder={f.placeholder}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 3. Commercial Ownership */}
          <div className="space-y-4 border-t pt-6">
            <h3 className="font-semibold">3. Commercial Ownership</h3>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Flight Owner *</Label>
                <Select value={ownerId} onValueChange={setOwnerId}>
                  <SelectTrigger><SelectValue placeholder="Select owner" /></SelectTrigger>
                  <SelectContent>
                    {eligibleOwners.map((o) => (
                      <SelectItem key={o.user_id} value={o.user_id}>{o.full_name || o.email}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Priority</Label>
                <Select value={priority} onValueChange={setPriority}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Notes</Label>
              <MentionField
                value={notes}
                onChange={setNotes}
                candidates={owners}
                rows={3}
                placeholder="Any additional notes... Use @ to mention a teammate"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t pt-6">
            <Button variant="outline" onClick={() => navigate(isEdit ? `/leads/${id}` : '/leads')}>
              Cancel
            </Button>
            <Button onClick={() => saveLead.mutate()} disabled={!isValid() || saveLead.isPending}>
              {saveLead.isPending ? (isEdit ? 'Saving...' : 'Creating...') : (isEdit ? 'Save Changes' : 'Create Flight')}
            </Button>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
