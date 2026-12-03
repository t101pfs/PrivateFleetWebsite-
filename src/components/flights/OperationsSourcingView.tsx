import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { friendlyError } from '@/lib/friendlyError';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { useFlightOptions, type CreateOptionInput, type FlightOption } from '@/hooks/useFlightOptions';
import { useFlightRequests } from '@/hooks/useFlightRequests';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import { ArrowLeft, Check, CheckCircle2, Clock, Loader2, Plus, Package, StickyNote, Trash2 } from 'lucide-react';
import { formatDuration } from '@/lib/duration';
import { OpsTimelineStatus } from '@/components/leads/OpsTimelineStatus';
import { SlaSetting, LeadRow, getLeadDisplayName, resolveSourceWindowMinutes } from '@/components/leads/leadPipeline';
import { formatPassengers } from '@/lib/passengers';
import { SourcingOptionCard } from '@/components/flights/SourcingOptionCard';
import { AddFlightOptionDialog } from '@/components/flights/AddFlightOptionDialog';
import { EditFlightOptionDialog } from '@/components/flights/EditFlightOptionDialog';
import { SetOptionPricingDialog } from '@/components/flights/SetOptionPricingDialog';
import { ReassignFlightDialog } from '@/components/flights/ReassignFlightDialog';
import { PostQuotationWorkflow } from '@/components/flights/PostQuotationWorkflow';
import { ExtensionRequestPanel } from '@/components/flights/ExtensionRequestPanel';
import { useDeadlineExtensions } from '@/hooks/useDeadlineExtensions';
import { UnableToSourceDialog } from '@/components/flights/UnableToSourceDialog';
import { FlightBriefingPanel } from '@/components/flights/FlightBriefingPanel';
import { CateringPreferencesCard } from '@/components/flights/CateringPreferencesCard';
import { FlightFeedbackCard } from '@/components/flights/FlightFeedbackCard';
import { notifyFlightSales } from '@/lib/notifyFlightSales';
import { extractMentionedUserIds, notifyMentionedUsers } from '@/components/mentions/mentionUtils';
import type { FlightRequestRow } from './flightSourcingTypes';

const STATUS_OPS_LABELS: Record<string, string> = {
  new: 'Awaiting Acceptance',
  aircraft_sourcing: 'Operations Sourcing',
  operator_confirmed: 'Operator Confirmed',
  escalated: 'Escalated to Admin',
  cancelled: 'Cancelled',
  lost: 'Lost',
};

function referenceFor(flight: FlightRequestRow, lead: LeadRow | null): string {
  return lead?.reference_number || `REQ-${flight.id.slice(0, 6).toUpperCase()}`;
}

type StepStatus = 'done' | 'current' | 'upcoming';

// Same numbered-circle language as the Add Aircraft Option / Generate
// Client Contract wizards - checkmark once done, filled while current,
// muted while upcoming - so the whole flight record reads as one process
// instead of a pile of unrelated cards.
function StepHeader({ index, status, title, summary }: { index: number; status: StepStatus; title: string; summary: string }) {
  return (
    <div className="flex items-center gap-3 text-left min-w-0">
      <span
        className={cn(
          'flex items-center justify-center h-7 w-7 rounded-full text-xs font-semibold shrink-0',
          status === 'current' ? 'bg-primary text-primary-foreground' : status === 'done' ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'
        )}
      >
        {status === 'done' ? <Check className="h-3.5 w-3.5" /> : index}
      </span>
      <div className="min-w-0">
        <p className="font-semibold text-sm">{title}</p>
        <p className="text-xs text-muted-foreground font-normal truncate">{summary}</p>
      </div>
    </div>
  );
}

interface OperationsSourcingViewProps {
  flightId: string;
  /** When true, renders just the content (no DashboardLayout/Back button)
   * for composing into the Admin combined view in FlightSourcing.tsx. */
  embedded?: boolean;
  /** Admin combined view only: rendered right after the options list, so the
   * Sales actions (approval, quotation) sit where they belong in the flow
   * instead of in a second copy of the page further down. */
  afterOptions?: ReactNode;
}

export function OperationsSourcingView({ flightId, embedded = false, afterOptions }: OperationsSourcingViewProps) {
  const navigate = useNavigate();
  const { user, supabaseUser } = useAuth();
  const queryClient = useQueryClient();
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingOption, setEditingOption] = useState<FlightOption | null>(null);
  const [pricingDialogOpen, setPricingDialogOpen] = useState(false);
  const [pricingOption, setPricingOption] = useState<FlightOption | null>(null);
  const [unableToSourceOpen, setUnableToSourceOpen] = useState(false);
  // Ticks once a minute so the options-window countdown/lockout below
  // updates on its own instead of only changing on the next full refresh.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, []);

  const { data: flight, error: flightError } = useQuery({
    queryKey: ['flight-sourcing-detail', flightId],
    queryFn: async () => {
      const { data, error } = await supabase.from('flight_requests').select('*').eq('id', flightId).single();
      if (error) throw error;
      return data as unknown as FlightRequestRow;
    },
    enabled: !!flightId,
    retry: false,
  });

  const { data: lead = null } = useQuery({
    queryKey: ['lead', flight?.lead_id],
    queryFn: async () => {
      const { data, error } = await supabase.from('leads').select('*').eq('id', flight!.lead_id!).single();
      if (error) throw error;
      return data as LeadRow;
    },
    enabled: !!flight?.lead_id,
  });

  const { data: owners = [] } = useQuery({
    queryKey: ['profiles-owners'],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('user_id, full_name, email').order('full_name');
      if (error) throw error;
      return data;
    },
  });

  const { data: slaSettings = [] } = useQuery({
    queryKey: ['sla-settings'],
    queryFn: async () => {
      const { data, error } = await supabase.from('sla_settings').select('service_type, stage, duration_minutes');
      if (error) throw error;
      return data as SlaSetting[];
    },
  });

  // Drives the Flight Briefing / Feedback step badges below - same existence
  // checks PostConfirmationChecklist used to run, relocated here now that
  // the checklist itself is gone (the accordion's own step status replaces
  // the "table of contents" it used to provide).
  const { data: hasBriefing = false, isLoading: briefingLoading } = useQuery({
    queryKey: ['flight-briefing', flightId, 'exists'],
    queryFn: async () => {
      const { data, error } = await supabase.from('flight_briefings').select('id').eq('flight_id', flightId).maybeSingle();
      if (error) throw error;
      return !!data;
    },
    enabled: !!flightId,
  });

  const { data: feedbackExists = { operator: false, client: false }, isLoading: feedbackLoading } = useQuery({
    queryKey: ['flight-feedback-exists-pair', flightId],
    queryFn: async () => {
      const { data, error } = await supabase.from('flight_feedback').select('kind').eq('flight_id', flightId);
      if (error) throw error;
      return { operator: (data || []).some((f) => f.kind === 'operator'), client: (data || []).some((f) => f.kind === 'client') };
    },
    enabled: !!flightId,
  });

  // Hooks can't run conditionally, so these use `flight?.` and are computed
  // here (before the `!flight` early return below) even though they're only
  // actually shown once `flight` is loaded.
  const sourcingDone = flight?.options_status != null;
  const quotationDone = flight?.options_status === 'quotation_issued';
  const contractsDone = flight?.status_sales === 'confirmed' || flight?.status_sales === 'completed';
  // Lets a Super Admin who can personally vouch the contract is genuinely
  // signed (just not run through the full upload/sign flow yet) open the
  // Flight Briefing early, without touching status_sales - that still
  // requires both contracts actually signed, enforced at the DB level.
  const isSuperAdmin = user?.role === 'super_admin';
  const briefingUnlocked = contractsDone || !!flight?.briefing_unlocked_at;
  const sourcingStatus: StepStatus = sourcingDone ? 'done' : 'current';
  const quotationStatus: StepStatus = quotationDone ? 'done' : sourcingDone ? 'current' : 'upcoming';
  const contractsStatus: StepStatus = contractsDone ? 'done' : quotationDone ? 'current' : 'upcoming';
  const briefingStatus: StepStatus = hasBriefing ? 'done' : briefingUnlocked ? 'current' : 'upcoming';
  const feedbackDone = feedbackExists.operator && (!embedded || feedbackExists.client);
  const feedbackStatus: StepStatus = feedbackDone ? 'done' : contractsDone ? 'current' : 'upcoming';
  const currentStepId = sourcingStatus === 'current'
    ? 'sourcing'
    : quotationStatus === 'current'
      ? 'quotation'
      : contractsStatus === 'current'
        ? 'contracts'
        : briefingStatus === 'current'
          ? 'briefing'
          : feedbackStatus === 'current'
            ? 'feedback'
            : 'sourcing';
  // Nothing should auto-open off a half-loaded state (flight loaded but the
  // briefing/feedback existence checks still mid-flight would briefly read
  // as "current" by default and get stuck open even after the real answer
  // arrives, since the effect below only adds steps, never removes them).
  const stepsDataReady = !!flight && !briefingLoading && !feedbackLoading;
  const [openSteps, setOpenSteps] = useState<string[]>([]);
  // Opens the newly-current step automatically as the flow advances
  // (e.g. right after Prepare Quotation), without closing anything the
  // person already opened or closed themselves.
  useEffect(() => {
    if (!stepsDataReady) return;
    setOpenSteps((prev) => (prev.includes(currentStepId) ? prev : [...prev, currentStepId]));
  }, [currentStepId, stepsDataReady]);

  const { options, isOperationsOrAdmin, isAdmin, createOption, updateOption, deleteOption, toggleOptionSelection } = useFlightOptions(flightId);
  const { assignToMe } = useFlightRequests();
  // Noora needs this regardless of whatever her account's one role happens
  // to be - same reasoning as canDeleteFlight below, checked by email
  // rather than role so it doesn't depend on her being literally an Admin.
  const canReassign = isAdmin || user?.role === 'senior_operations' || user?.email === 'noora@privatefleetservices.com';
  const [reassignOpen, setReassignOpen] = useState(false);
  // Deleting a flight cascades away its options, quotes, documents,
  // passengers and feedback - kept to Noora and Odai specifically rather
  // than every admin, matching the database policy that actually enforces
  // this (so this is just hiding a button neither of them could use anyway).
  const canDeleteFlight = isAdmin && (user?.email === 'noora@privatefleetservices.com' || user?.email === 'odai@privatefleetservices.com');
  const deleteFlight = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('flight_requests').delete().eq('id', flightId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Flight deleted');
      navigate(lead?.id ? `/leads/${lead.id}` : '/leads');
    },
    onError: (e: Error) => toast.error(friendlyError(e, 'Failed to delete flight')),
  });
  const handleDeleteFlight = () => {
    if (!flight) return;
    const ref = lead?.reference_number || `REQ-${flightId.slice(0, 6).toUpperCase()}`;
    if (!confirm(`Permanently delete flight ${ref}? This removes every option, quote, document, passenger and feedback record attached to it. This cannot be undone.`)) return;
    deleteFlight.mutate();
  };
  const quotedOptions = options.filter((o) => o.is_selected);
  const sourceMinutes = resolveSourceWindowMinutes(flight?.departure_date);
  // Once a quotation is issued, PostQuotationWorkflow (rendered below) has
  // its own useDeadlineExtensions for this same flight — disabled here then,
  // so only one realtime subscription is open per flight at a time.
  const extensions = useDeadlineExtensions(
    flightId,
    'Operations',
    lead?.reference_number || `REQ-${flightId.slice(0, 6).toUpperCase()}`,
    !flight?.quotation_id
  );

  const invalidateFlight = () => {
    queryClient.invalidateQueries({ queryKey: ['flight-sourcing-detail', flightId] });
  };

  // Previously only Sales could click "Request More Options" to reopen a
  // closed window - Operations had to go ask them to do it. Lets Operations
  // reopen their own window directly instead, same instant no-approval
  // mechanism Sales already has (separate from the Admin-approved "ask for
  // more time" extension panel below, which is for when even a reopened
  // window isn't enough).
  const requestMoreOptionsSelf = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from('flight_requests')
        .update({ more_options_requested_at: new Date().toISOString() })
        .eq('id', flightId);
      if (error) throw error;

      await notifyFlightSales(flightId, {
        type: 'status_update',
        title: 'More Options Window Reopened',
        message: `${user?.name || 'Operations'} reopened the options window for ${lead?.reference_number || `REQ-${flightId.slice(0, 6).toUpperCase()}`} — they have ${sourceMinutes} more minutes to add options.`,
      }, supabaseUser?.id);
    },
    onSuccess: () => {
      invalidateFlight();
      toast.success(`Reopened — ${sourceMinutes} more minutes to add options`);
    },
    onError: (e: Error) => toast.error(friendlyError(e, 'Failed to reopen')),
  });

  // Super Admin override: the flight stays technically unconfirmed
  // (status_sales, and the two real contract-signed timestamps, are
  // untouched - that still needs both contracts actually signed through
  // the normal flow), but lets Operations start the Flight Briefing now
  // when someone who can personally vouch for it says the contract is
  // genuinely already signed.
  const unlockBriefing = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from('flight_requests')
        .update({ briefing_unlocked_at: new Date().toISOString(), briefing_unlocked_by: supabaseUser?.id })
        .eq('id', flightId);
      if (error) throw error;

      await supabase.from('audit_logs').insert({
        user_id: supabaseUser?.id,
        action: 'briefing_unlocked_early',
        entity_type: 'flight_request',
        entity_id: flightId,
      });
    },
    onSuccess: () => {
      invalidateFlight();
      toast.success('Flight Briefing unlocked — Operations can start filling it in');
    },
    onError: (e: Error) => toast.error(friendlyError(e, 'Failed to unlock the Flight Briefing')),
  });

  const notifyOptionMentions = async (aircraftNotes: string | undefined, optionId: string) => {
    const mentionedIds = extractMentionedUserIds(aircraftNotes || '', owners).filter((uid) => uid !== user?.id);
    if (mentionedIds.length > 0) {
      await notifyMentionedUsers(mentionedIds, {
        title: 'You were mentioned',
        message: `${user?.name || 'Someone'} mentioned you in aircraft notes for a flight option`,
        flightId,
        sourceTable: 'flight_options',
        sourceId: optionId,
      });
    }
  };

  const handleAddOption = (data: CreateOptionInput) => {
    createOption.mutate(data, {
      onSuccess: (created) => {
        setAddDialogOpen(false);
        notifyOptionMentions(data.aircraft_notes, created.id);
      },
    });
  };

  const handleUpdateOption = (optionId: string, updates: Partial<FlightOption>) => {
    updateOption.mutate({ optionId, updates }, {
      onSuccess: () => {
        setEditDialogOpen(false);
        setEditingOption(null);
        if (updates.aircraft_notes !== undefined) {
          notifyOptionMentions(updates.aircraft_notes || undefined, optionId);
        }
      },
    });
  };

  const handleDeleteOption = (optionId: string) => {
    if (confirm('Are you sure you want to delete this option?')) {
      deleteOption.mutate(optionId);
    }
  };

  // Admin combined view only: the same list also carries the Sales selection,
  // instead of repeating every option again in a second section.
  const handleSelectOption = (optionId: string) => {
    const option = options.find((x) => x.id === optionId);
    if (!option?.is_selected && option?.availability_status === 'unavailable') {
      toast.error("This aircraft isn't available — pick another option");
      return;
    }
    toggleOptionSelection.mutate({ optionId, isSelected: !option?.is_selected });
  };

  if (!flight) {
    // A query error here (RLS denying access, most commonly) used to leave
    // this stuck on "Loading..." forever, since `flight` never arrives —
    // e.g. a request escalated to Admin after nobody accepted it in time is
    // no longer visible to Operations at all until an Admin reassigns it.
    const content = flightError ? (
      <div className="rounded-lg border border-warning/30 bg-warning/10 p-4 max-w-md">
        <p className="text-sm font-semibold">Can't open this request</p>
        <p className="text-sm text-muted-foreground mt-1">
          Either it was escalated to Admin after nobody accepted it in time (and needs to be reassigned before
          Operations can open it again), or you don't have access to it.
        </p>
      </div>
    ) : (
      <p className="text-muted-foreground">Loading...</p>
    );
    return embedded ? content : <DashboardLayout>{content}</DashboardLayout>;
  }

  const hasQuotation = !!flight.quotation_id;
  // Sales clicking "Request More Options" is meant to reopen Ops' ability
  // to add/edit options even after a quotation already went out - but
  // canManageOptions was only ever checking !hasQuotation, which stays
  // true forever once a single quotation has ever been issued. Ops ended
  // up permanently locked out after the first quote: notified that more
  // options were wanted, with no way to actually add them. Reopened here
  // whenever the request came after that quotation was issued.
  const moreOptionsReopened = !!flight.more_options_requested_at
    && (!flight.quotation_issued_at || new Date(flight.more_options_requested_at) > new Date(flight.quotation_issued_at));
  // Missing the 10-minute accept window flags the request as overdue and
  // notifies Admin, but no longer locks Operations out of it - they can
  // still accept it themselves, just later than the target.
  const isAccepted = !!flight.assigned_ops_id;
  const isEscalated = flight.status_ops === 'escalated' || !!flight.ops_lockout_at;
  const canAccept = isOperationsOrAdmin && !isAccepted && (flight.status_ops === 'new' || flight.status_ops === 'escalated');
  // Operations gets a fixed window to add options - the first one starts
  // when they accept the flight, and Sales clicking "Request More Options"
  // (once it's closed) opens a fresh one. Reuses the same sourcing-stage
  // extension grants as the existing "ask for more time" panel below, so an
  // Admin-approved extension pushes this deadline out too instead of the two
  // systems disagreeing.
  const optionsWindowStart = flight.more_options_requested_at || flight.ops_accepted_at;
  const optionsWindowMinutes = extensions.effectiveMinutes('sourcing', optionsWindowStart, sourceMinutes);
  const optionsWindowDeadline = optionsWindowStart ? new Date(optionsWindowStart).getTime() + optionsWindowMinutes * 60_000 : null;
  const optionsWindowOpen = !optionsWindowDeadline || now < optionsWindowDeadline;
  // A quotation already being issued used to lock Operations out of adding
  // more options entirely until someone explicitly reopened it (Sales, or
  // now Operations themselves) - even if their own sourcing window hadn't
  // actually run out yet. If there's still time left on that window, Ops
  // can add more on their own initiative without waiting on anyone's
  // explicit request first; an explicit reopen is only needed once that
  // window has genuinely closed.
  const canManageOptions = isOperationsOrAdmin && isAccepted && (!hasQuotation || moreOptionsReopened || optionsWindowOpen);
  // Fixing an existing option (a typo, a price correction) is lower-risk
  // than adding a brand new one, so it isn't tied to the sourcing window
  // closing - Ops can edit any option right up until the client has
  // actually confirmed, after which the deal is locked in and shouldn't
  // quietly change underneath it.
  const canEditOptions = isOperationsOrAdmin && isAccepted && flight.status_sales !== 'confirmed' && flight.status_sales !== 'completed';
  const acceptRequest = () =>
    assignToMe.mutate(flight.id, { onSuccess: () => invalidateFlight() });
  const acceptedByMe = flight.assigned_ops_id === supabaseUser?.id;
  // Who actually sent this request - the flight's own creator, not
  // necessarily the lead's assigned owner (a teammate can submit a flight
  // under someone else's lead).
  const requesterName = owners.find((o) => o.user_id === flight.created_by)?.full_name || null;
  const Wrapper = embedded ? 'div' : DashboardLayout;

  return (
    <Wrapper>
      <div className="space-y-6">
        {!embedded && (
          <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate(-1)}>
            <ArrowLeft className="h-4 w-4 mr-1" />
            Back
          </Button>
        )}

        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {referenceFor(flight, lead)} • Sourcing Workspace
            </h1>
            <p className="text-sm text-muted-foreground">
              {acceptedByMe ? 'Accepted by you' : flight.assigned_ops_name ? `Accepted by ${flight.assigned_ops_name}` : 'Unassigned'}
              {requesterName && ` • Requested by ${requesterName}`}
            </p>
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              <Badge className="bg-success text-success-foreground uppercase">
                {STATUS_OPS_LABELS[flight.status_ops] || flight.status_ops}
              </Badge>
              {canAccept && (
                <Button size="sm" className="gap-1.5" onClick={acceptRequest} disabled={assignToMe.isPending}>
                  {assignToMe.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  Accept Request
                </Button>
              )}
              {canReassign && flight.status_sales !== 'confirmed' && flight.status_sales !== 'completed' && (
                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setReassignOpen(true)}>
                  {isAccepted ? 'Reassign Ops' : 'Assign Ops'}
                </Button>
              )}
              {canDeleteFlight && (
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5 text-destructive hover:text-destructive hover:bg-destructive/10"
                  onClick={handleDeleteFlight}
                  disabled={deleteFlight.isPending}
                >
                  {deleteFlight.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  Delete Flight
                </Button>
              )}
            </div>
          </div>

          <div className="rounded-lg bg-primary/5 border border-primary/20 p-4 min-w-[220px]">
            <p className="text-[10px] font-semibold text-primary uppercase tracking-wide mb-1">Operation Timeline</p>
            <OpsTimelineStatus
              submittedToOpsAt={flight.submitted_to_ops_at}
              opsAcceptedAt={flight.ops_accepted_at}
              opsLockoutAt={flight.ops_lockout_at}
              slaSatisfiedAt={flight.sla_satisfied_at}
              slaSettings={slaSettings}
              serviceType={lead?.service_type}
              departureDate={flight.departure_date}
              createdBy={flight.created_by}
              hideLabel
            />
          </div>
        </div>

        <div>
          <div className="rounded-lg border p-4">
            <h3 className="font-semibold mb-3">Flight Details</h3>
            <div className="space-y-2.5">
              {/* A multi-leg trip (e.g. Riyadh - Red Sea - AlUla - Riyadh) only
                  ever has its FIRST leg stored on route_from/route_to/
                  departure_date/time - those flat columns exist for
                  single-leg flights. Showing just them here made every leg
                  after the first invisible to Operations. */}
              {flight.flight_legs && flight.flight_legs.length > 1 ? (
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-4 text-sm">
                    <span className="text-muted-foreground shrink-0">Route</span>
                    <span className="font-medium text-right">{flight.flight_legs.length} legs</span>
                  </div>
                  {flight.flight_legs.map((leg, i) => (
                    <div key={i} className="pl-3 border-l-2 text-sm">
                      <p className="font-medium">{leg.route_from} → {leg.route_to}</p>
                      <p className="text-xs text-muted-foreground">
                        {format(new Date(leg.departure_date), 'd MMM')} • {leg.departure_time}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-4 text-sm">
                    <span className="text-muted-foreground">Route</span>
                    <span className="font-medium text-right">{flight.route_from} → {flight.route_to}</span>
                  </div>
                  <div className="flex items-start justify-between gap-4 text-sm">
                    <span className="text-muted-foreground">Departure</span>
                    <span className="font-medium text-right">{format(new Date(flight.departure_date), 'd MMM')} • {flight.departure_time}</span>
                  </div>
                </>
              )}
              {[
                [flight.cargo_weight_kg != null ? 'Cargo Weight' : 'Passengers', flight.cargo_weight_kg != null ? `${flight.cargo_weight_kg} kg` : formatPassengers(flight.passengers, flight.passengers_range)],
                ['Aircraft', flight.preferred_aircraft_category || 'Not specified'],
                ['Flexibility', flight.flexibility_hours ? `± ${flight.flexibility_hours} hours` : 'None'],
                ['Special Requests', flight.special_requests || 'None'],
              ].map(([label, value]) => (
                <div key={label} className="flex items-start justify-between gap-4 text-sm">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="font-medium text-right">{value}</span>
                </div>
              ))}
              {/* Sales' own freeform note from when the lead was first
                  created - lived on leads.description with no Ops-facing
                  surface anywhere, so it was effectively invisible to the
                  person it's usually meant for. Called out the same way
                  SourcingOptionCard flags an aircraft's own notes, so it
                  reads as "pay attention" rather than another detail row. */}
              {lead?.description && (
                <div className="flex items-start gap-1.5 rounded-md bg-amber-500/10 border border-amber-500/20 p-2 text-xs mt-1">
                  <StickyNote className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-0.5">Notes from Sales</p>
                    <p className="whitespace-pre-wrap text-foreground">{lead.description}</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Workflow steps - one place to see the whole process and exactly
            where it stands, instead of everything below stacked flat with
            no structure. Only the current step opens by default; completed
            and upcoming steps collapse to a one-line status. */}
        <div className="rounded-lg border">
          <Accordion type="multiple" value={openSteps} onValueChange={setOpenSteps}>
            <AccordionItem value="sourcing" className="border-b px-4">
              <AccordionTrigger className="hover:no-underline">
                <StepHeader
                  index={1}
                  status={sourcingStatus}
                  title="Sourcing"
                  summary={
                    sourcingDone
                      ? `${options.length} option${options.length === 1 ? '' : 's'} added`
                      : isAccepted
                        ? 'Add aircraft options to continue'
                        : 'Waiting to be accepted'
                  }
                />
              </AccordionTrigger>
              <AccordionContent>
                <div className="space-y-4">
                  {!isAccepted && (isOperationsOrAdmin || canReassign) && (
                    <div className={cn(
                      'rounded-lg border p-4 flex items-center justify-between gap-3 flex-wrap',
                      isEscalated ? 'border-destructive/30 bg-destructive/10' : 'border-warning/30 bg-warning/10'
                    )}>
                      <div>
                        <p className="text-sm font-semibold">
                          {isEscalated ? 'Past the accept window' : 'Accept this request to start sourcing'}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {isEscalated
                            ? `Nobody accepted it within the 10-minute window and Admin's been notified - ${canAccept ? "you can still accept it now, just beyond the target time" : 'assign it to whoever should pick it up'}.`
                            : canAccept
                              ? `Options can only be added after you accept it, and the ${sourceMinutes}-minute sourcing timer starts when you do.`
                              : 'Options can only be added once someone accepts it - assign it to whoever should pick it up.'}
                        </p>
                      </div>
                      <div className="flex gap-2 flex-wrap">
                        {canAccept && (
                          <Button size="sm" onClick={acceptRequest} disabled={assignToMe.isPending}>
                            {assignToMe.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <CheckCircle2 className="h-4 w-4 mr-1.5" />}
                            Accept Request
                          </Button>
                        )}
                        {canReassign && (
                          <Button size="sm" variant="outline" onClick={() => setReassignOpen(true)}>
                            Assign Ops
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-muted-foreground">
                      Operations uploads supplier/operator options here. Sales can view, but cannot edit supplier inputs.
                    </p>
                    {canManageOptions && (
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" onClick={() => setUnableToSourceOpen(true)}>
                          Unable to Source
                        </Button>
                        {/* canManageOptions already covers every case Ops should be
                            able to add from (including the sourcing window having
                            run out, pre-quotation) - a second, stricter disable here
                            tied only to the window re-blocked adding a 2nd/3rd
                            option the moment that countdown ran out, even though
                            nothing else about the flight had changed. The countdown
                            below stays purely informational now. */}
                        <Button onClick={() => setAddDialogOpen(true)}>
                          <Plus className="h-4 w-4 mr-2" />
                          Add Operator Option
                        </Button>
                      </div>
                    )}
                  </div>

                  {canManageOptions && (
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      {optionsWindowOpen && optionsWindowDeadline ? (
                        <span>{formatDuration(optionsWindowDeadline - now)} left to add options</span>
                      ) : optionsWindowDeadline ? (
                        <span>Past the {optionsWindowMinutes}-minute sourcing target - you can still add options</span>
                      ) : (
                        <span>{optionsWindowMinutes}-minute window to add options</span>
                      )}
                    </div>
                  )}

                  {/* The one case canManageOptions actually blocks: a quotation has
                      already gone out, the sourcing window (or a prior reopen) has
                      run out, and nobody's reopened it since. The old "Reopen it"
                      button lived inside the canManageOptions-gated block above, so
                      it only ever showed once Ops could already add options - never
                      in the one state where they genuinely needed it. This is that
                      button, where it's actually reachable. */}
                  {isOperationsOrAdmin && isAccepted && !canManageOptions && (
                    <div className="flex items-center gap-2 text-xs rounded-md border border-dashed p-3">
                      <span className="text-muted-foreground flex-1">
                        A quotation already went out and the sourcing window has closed. You can still edit the options already
                        here — reopen it to add a new one.
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs shrink-0"
                        onClick={() => requestMoreOptionsSelf.mutate()}
                        disabled={requestMoreOptionsSelf.isPending}
                      >
                        {requestMoreOptionsSelf.isPending ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : null}
                        Reopen Sourcing
                      </Button>
                    </div>
                  )}

                  {canManageOptions && (
                    <ExtensionRequestPanel
                      windowLabel={`${sourceMinutes}-minute sourcing`}
                      canRequest={canManageOptions}
                      ownerLabel="Operations"
                      pending={extensions.pendingFor('sourcing')}
                      lastDecline={extensions.lastDeclineFor('sourcing')}
                      isRequesting={extensions.requestExtension.isPending}
                      onRequest={(reason) => extensions.requestExtension.mutate({ stage: 'sourcing', reason })}
                      late={false}
                    />
                  )}

                  {flight.availability_issue_at && !flight.quotation_id && (
                    <div className="rounded-lg border border-warning/30 bg-warning/10 p-4">
                      <p className="text-sm font-semibold">Aircraft not available — find other options</p>
                      <p className="text-sm text-muted-foreground mt-0.5">{flight.availability_issue_note}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Sales was notified {new Date(flight.availability_issue_at).toLocaleString()}. Add replacement options below and Sales will re-quote.
                      </p>
                    </div>
                  )}

                  {flight.unable_to_source_at && !embedded && (
                    <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4">
                      <p className="text-sm font-semibold text-destructive">Flagged unable to source</p>
                      <p className="text-sm text-muted-foreground mt-0.5">{flight.unable_to_source_reason}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {new Date(flight.unable_to_source_at).toLocaleString()} — waiting on Sales to update the flight or cancel it.
                      </p>
                    </div>
                  )}

                  {options.length === 0 ? (
                    <div className="text-center py-8">
                      <Package className="h-10 w-10 mx-auto mb-2 text-muted-foreground/50" />
                      <p className="text-sm text-muted-foreground">No options added yet</p>
                    </div>
                  ) : (
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {options.map((option, index) => (
                        <SourcingOptionCard
                          key={option.id}
                          option={option}
                          optionNumber={`A${index + 1}`}
                          canManage={canManageOptions}
                          canEdit={canEditOptions}
                          onEdit={() => { setEditingOption(option); setEditDialogOpen(true); }}
                          onDelete={() => handleDeleteOption(option.id)}
                          onPrice={() => { setPricingOption(option); setPricingDialogOpen(true); }}
                          onPublish={() => updateOption.mutate({ optionId: option.id, updates: { is_draft: false } })}
                          showOperator
                          showClientPrice={isAdmin}
                          selectable={embedded}
                          isSelected={embedded ? option.is_selected : undefined}
                          onSelect={embedded ? () => handleSelectOption(option.id) : undefined}
                          isConfirmed={flight.status_sales === 'confirmed' || flight.status_sales === 'completed'}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="quotation" className="border-b px-4">
              <AccordionTrigger className="hover:no-underline">
                <StepHeader
                  index={2}
                  status={quotationStatus}
                  title="Quotation"
                  summary={
                    quotationDone
                      ? 'Quotation sent to the client'
                      : sourcingDone
                        ? 'Review options and send the quotation'
                        : 'Waiting on sourcing'
                  }
                />
              </AccordionTrigger>
              <AccordionContent>
                {sourcingDone ? afterOptions : (
                  <p className="text-sm text-muted-foreground">Available once at least one option has been added.</p>
                )}
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="contracts" className="border-b px-4">
              <AccordionTrigger className="hover:no-underline">
                <StepHeader
                  index={3}
                  status={contractsStatus}
                  title="Confirmation & Contracts"
                  summary={
                    contractsDone
                      ? 'Confirmed — contracts signed'
                      : quotationDone
                        ? 'Confirm with the client and collect signed contracts'
                        : 'Waiting on the quotation'
                  }
                />
              </AccordionTrigger>
              <AccordionContent>
                {flight.options_status === 'quotation_issued' ? (
                  // embedded only ever means "the combined Admin sourcing workspace"
                  // (see FlightSourcing.tsx) - admin gets every control from both
                  // sides here instead of this rendering twice (once per side).
                  <PostQuotationWorkflow flight={flight} viewerRole={embedded ? 'admin' : 'operations'} onUpdate={invalidateFlight} quotedOptions={quotedOptions} />
                ) : (
                  <p className="text-sm text-muted-foreground">Available once the quotation has been sent.</p>
                )}
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="briefing" className="border-b px-4">
              <AccordionTrigger className="hover:no-underline">
                <StepHeader
                  index={4}
                  status={briefingStatus}
                  title="Flight Briefing"
                  summary={
                    hasBriefing
                      ? 'Operational details saved'
                      : briefingUnlocked
                        ? 'Fill in handling agents, times & permits'
                        : 'Available once the flight is confirmed'
                  }
                />
              </AccordionTrigger>
              <AccordionContent>
                {briefingUnlocked ? (
                  <div className="space-y-4">
                    {!contractsDone && (
                      <p className="text-xs text-warning">
                        Unlocked early by a Super Admin - the flight itself isn't formally Confirmed yet (both contracts still need to be signed through the normal flow).
                      </p>
                    )}
                    {/* Operations only ever reaches a flight through this page
                        (Request Queue -> /flights/:id) - the client's catering
                        choices otherwise only ever surfaced on the Lead 360
                        page's Passengers tab, which Operations has no nav
                        access to at all, so they never saw what was picked. */}
                    <CateringPreferencesCard flightId={flight.id} />
                    <FlightBriefingPanel flightId={flight.id} />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">Available once the flight is confirmed.</p>
                    {isSuperAdmin && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => unlockBriefing.mutate()}
                        disabled={unlockBriefing.isPending}
                      >
                        {unlockBriefing.isPending ? 'Unlocking…' : 'Contract already signed? Unlock Flight Briefing now'}
                      </Button>
                    )}
                  </div>
                )}
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="feedback" className="px-4">
              <AccordionTrigger className="hover:no-underline">
                <StepHeader
                  index={5}
                  status={feedbackStatus}
                  title="Feedback"
                  summary={
                    feedbackDone
                      ? 'Feedback recorded'
                      : contractsDone
                        ? `Rate the operator${embedded ? ' and client' : ''}`
                        : 'Available once the flight is confirmed'
                  }
                />
              </AccordionTrigger>
              <AccordionContent>
                {contractsDone ? (
                  <div className="space-y-3">
                    <FlightFeedbackCard flightId={flight.id} kind="operator" />
                    {/* embedded = the combined Admin workspace, which has no separate Sales view */}
                    {embedded && <FlightFeedbackCard flightId={flight.id} kind="client" />}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Available once the flight is confirmed.</p>
                )}
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>
      </div>

      <AddFlightOptionDialog
        open={addDialogOpen}
        onOpenChange={setAddDialogOpen}
        onSubmit={handleAddOption}
        flightId={flight.id}
        isPending={createOption.isPending}
        flightRoute={{ from: flight.route_from, to: flight.route_to, departureTime: flight.departure_time }}
      />

      <UnableToSourceDialog
        flightId={flight.id}
        createdBy={flight.created_by}
        open={unableToSourceOpen}
        onOpenChange={setUnableToSourceOpen}
      />

      {editingOption && (
        <EditFlightOptionDialog
          open={editDialogOpen}
          onOpenChange={(open) => {
            setEditDialogOpen(open);
            if (!open) setEditingOption(null);
          }}
          option={editingOption}
          onSubmit={handleUpdateOption}
          isPending={updateOption.isPending}
          flightRoute={{ from: flight.route_from, to: flight.route_to, departureTime: flight.departure_time }}
        />
      )}

      <SetOptionPricingDialog
        open={pricingDialogOpen}
        onOpenChange={(open) => {
          setPricingDialogOpen(open);
          if (!open) setPricingOption(null);
        }}
        option={pricingOption}
        viewerRole={user?.role || 'operations'}
        isPending={updateOption.isPending}
        onSave={(updates) => {
          if (!pricingOption) return;
          updateOption.mutate(
            { optionId: pricingOption.id, updates },
            { onSuccess: () => { setPricingDialogOpen(false); setPricingOption(null); } }
          );
        }}
      />

      {canReassign && (
        <ReassignFlightDialog
          open={reassignOpen}
          onOpenChange={setReassignOpen}
          flightId={flight.id}
          leadId={flight.lead_id}
          currentOpsId={flight.assigned_ops_id}
          onReassigned={invalidateFlight}
        />
      )}
    </Wrapper>
  );
}
