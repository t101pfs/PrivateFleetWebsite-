-- Flight alerts to Operations used to go to every Operations user whenever
-- a flight had nobody assigned yet. New requests already follow the Shift
-- Schedule; this makes the database's own alerts follow it too:
--   1. whoever accepted the flight;
--   2. otherwise the Ops person paired with the submitting Sales rep on the
--      current shift, or everyone on shift if that rep isn't paired;
--   3. every Operations user only if the schedule has a gap right now.
-- Mirrors getFlightOpsTargetIds() in src/lib/opsRouting.ts.
CREATE OR REPLACE FUNCTION public.get_flight_ops_target_ids(_assigned_ops_id uuid, _submitter_id uuid)
RETURNS TABLE(user_id uuid)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH shift_ops AS (
    SELECT DISTINCT p.user_id FROM public.get_paired_ops_ids(_submitter_id) p
    WHERE _assigned_ops_id IS NULL
  )
  SELECT _assigned_ops_id AS user_id WHERE _assigned_ops_id IS NOT NULL
  UNION
  SELECT s.user_id FROM shift_ops s
  UNION
  SELECT o.user_id FROM public.get_operations_user_ids() o
  WHERE _assigned_ops_id IS NULL AND NOT EXISTS (SELECT 1 FROM shift_ops)
$function$;

-- The three functions below are unchanged apart from who in Operations they
-- notify.

CREATE OR REPLACE FUNCTION public.check_deadline_breaches()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  accept_minutes integer;
  source_minutes integer;
BEGIN
  SELECT duration_minutes INTO accept_minutes
  FROM public.sla_settings WHERE service_type IS NULL AND stage = 'accept' LIMIT 1;
  accept_minutes := COALESCE(accept_minutes, 10);

  SELECT duration_minutes INTO source_minutes
  FROM public.sla_settings WHERE service_type IS NULL AND stage = 'source' LIMIT 1;
  source_minutes := COALESCE(source_minutes, 60);

  -- 0. Accept window missed: lock the request out of the Ops queue and hand
  -- it to Admin.
  INSERT INTO public.notifications (user_id, type, title, message, flight_id)
  SELECT DISTINCT admin.user_id, 'status_update', 'Flight Request Escalated',
    'No one accepted #' || upper(left(fr.id::text, 8)) || ' within ' || accept_minutes || ' minutes — needs manual assignment',
    fr.id
  FROM public.flight_requests fr
  CROSS JOIN LATERAL public.get_ops_escalation_admin_ids() admin
  WHERE fr.status_ops = 'new'
    AND fr.assigned_ops_id IS NULL
    AND fr.ops_lockout_at IS NULL
    AND fr.submitted_to_ops_at IS NOT NULL
    AND now() > fr.submitted_to_ops_at + (accept_minutes || ' minutes')::interval;

  UPDATE public.flight_requests fr SET status_ops = 'escalated', ops_lockout_at = now()
  WHERE fr.status_ops = 'new'
    AND fr.assigned_ops_id IS NULL
    AND fr.ops_lockout_at IS NULL
    AND fr.submitted_to_ops_at IS NOT NULL
    AND now() > fr.submitted_to_ops_at + (accept_minutes || ' minutes')::interval;

  -- 1. Ops sourcing timeline breached (clock starts at acceptance)
  INSERT INTO public.notifications (user_id, type, title, message, flight_id)
  SELECT DISTINCT target.user_id, 'status_update', 'Operations Timeline Breached',
    'No option was published in time for #' || upper(left(fr.id::text, 8)),
    fr.id
  FROM public.flight_requests fr
  CROSS JOIN LATERAL (
    SELECT fr.assigned_ops_id AS user_id WHERE fr.assigned_ops_id IS NOT NULL
    UNION
    SELECT user_id FROM public.get_ops_escalation_admin_ids()
  ) target
  WHERE fr.ops_accepted_at IS NOT NULL
    AND fr.sla_satisfied_at IS NULL
    AND fr.sla_breach_alerted_at IS NULL
    AND now() > public.stage_deadline(fr.id, 'sourcing', fr.ops_accepted_at, source_minutes);

  UPDATE public.flight_requests fr SET sla_breach_alerted_at = now()
  WHERE fr.ops_accepted_at IS NOT NULL AND fr.sla_satisfied_at IS NULL AND fr.sla_breach_alerted_at IS NULL
    AND now() > public.stage_deadline(fr.id, 'sourcing', fr.ops_accepted_at, source_minutes);

  -- 2. Client confirmation breached - window scales with how soon the
  -- flight departs, same tiers as resolveClientConfirmMinutes in
  -- leadPipeline.ts: within 3 days -> 60 min, within 2 weeks -> 2 hours,
  -- beyond that -> 12 hours.
  INSERT INTO public.notifications (user_id, type, title, message, flight_id)
  SELECT DISTINCT target.user_id, 'status_update', 'Client Confirmation Overdue',
    'The window to confirm with the client has passed for #' || upper(left(fr.id::text, 8)),
    fr.id
  FROM public.flight_requests fr
  CROSS JOIN LATERAL (
    SELECT s.user_id FROM public.flight_sales_user_ids(fr.id) s
    UNION
    SELECT user_id FROM public.get_admin_user_ids()
  ) target
  WHERE fr.quotation_issued_at IS NOT NULL
    AND fr.client_confirmed_at IS NULL
    AND fr.confirm_breach_alerted_at IS NULL
    AND now() > public.stage_deadline(
      fr.id, 'client_confirmation', fr.quotation_issued_at,
      CASE
        WHEN fr.departure_date::timestamptz - now() <= interval '3 days' THEN 60
        WHEN fr.departure_date::timestamptz - now() <= interval '14 days' THEN 120
        ELSE 720
      END
    );

  UPDATE public.flight_requests fr SET confirm_breach_alerted_at = now()
  WHERE fr.quotation_issued_at IS NOT NULL AND fr.client_confirmed_at IS NULL AND fr.confirm_breach_alerted_at IS NULL
    AND now() > public.stage_deadline(
      fr.id, 'client_confirmation', fr.quotation_issued_at,
      CASE
        WHEN fr.departure_date::timestamptz - now() <= interval '3 days' THEN 60
        WHEN fr.departure_date::timestamptz - now() <= interval '14 days' THEN 120
        ELSE 720
      END
    );

  -- 3. Client Contract breached (30 min since Operations confirmed availability)
  INSERT INTO public.notifications (user_id, type, title, message, flight_id)
  SELECT DISTINCT target.user_id, 'status_update', 'Client Contract Overdue',
    'The 30-minute window to upload the Client Contract has passed for #' || upper(left(fr.id::text, 8)),
    fr.id
  FROM public.flight_requests fr
  CROSS JOIN LATERAL (
    SELECT s.user_id FROM public.flight_sales_user_ids(fr.id) s
    UNION
    SELECT user_id FROM public.get_admin_user_ids()
  ) target
  WHERE fr.availability_confirmed_at IS NOT NULL
    AND fr.client_contract_uploaded_at IS NULL
    AND fr.client_contract_breach_alerted_at IS NULL
    AND now() > public.stage_deadline(fr.id, 'client_contract', fr.availability_confirmed_at, 30);

  UPDATE public.flight_requests fr SET client_contract_breach_alerted_at = now()
  WHERE fr.availability_confirmed_at IS NOT NULL AND fr.client_contract_uploaded_at IS NULL AND fr.client_contract_breach_alerted_at IS NULL
    AND now() > public.stage_deadline(fr.id, 'client_contract', fr.availability_confirmed_at, 30);

  -- 4. Operator Contract breached (30 min since the Client Contract upload)
  INSERT INTO public.notifications (user_id, type, title, message, flight_id)
  SELECT DISTINCT target.user_id, 'status_update', 'Operator Contract Overdue',
    'The 30-minute window to upload the Operator Contract has passed for #' || upper(left(fr.id::text, 8)),
    fr.id
  FROM public.flight_requests fr
  CROSS JOIN LATERAL (
    SELECT o.user_id FROM public.get_flight_ops_target_ids(fr.assigned_ops_id, fr.created_by) o
    UNION
    SELECT user_id FROM public.get_ops_escalation_admin_ids()
  ) target
  WHERE fr.client_contract_uploaded_at IS NOT NULL
    AND fr.operator_contract_uploaded_at IS NULL
    AND fr.operator_contract_breach_alerted_at IS NULL
    AND now() > public.stage_deadline(fr.id, 'operator_contract', fr.client_contract_uploaded_at, 30);

  UPDATE public.flight_requests fr SET operator_contract_breach_alerted_at = now()
  WHERE fr.client_contract_uploaded_at IS NOT NULL AND fr.operator_contract_uploaded_at IS NULL AND fr.operator_contract_breach_alerted_at IS NULL
    AND now() > public.stage_deadline(fr.id, 'operator_contract', fr.client_contract_uploaded_at, 30);
END;
$function$;

CREATE OR REPLACE FUNCTION public.check_feedback_overdue()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  noora_id uuid := 'cffa6713-f1ea-4895-978f-00285d4882f1';
BEGIN
  -- Operator feedback (owed by Operations) - daily nudge while still
  -- inside the 3-day window.
  INSERT INTO public.notifications (user_id, type, title, message, flight_id)
  SELECT DISTINCT target.user_id, 'status_update', 'Operator Feedback Needed',
    'Submit operator feedback for #' || upper(left(fr.id::text, 8)) || ' (' || fr.route_from || ' → ' || fr.route_to || ') - '
      || GREATEST(1, ceil(extract(epoch FROM (public.flight_feedback_due_at(fr.departure_date, fr.departure_time::text, fr.flight_legs) - now())) / 86400))::int
      || ' day(s) left before it''s escalated.',
    fr.id
  FROM public.flight_requests fr
  CROSS JOIN LATERAL (
    SELECT o.user_id FROM public.get_flight_ops_target_ids(fr.assigned_ops_id, fr.created_by) o
  ) target
  WHERE fr.status_sales IN ('confirmed', 'completed')
    AND NOT EXISTS (SELECT 1 FROM public.flight_feedback ff WHERE ff.flight_id = fr.id AND ff.kind = 'operator')
    AND now() >= public.flight_last_leg_at(fr.departure_date, fr.departure_time::text, fr.flight_legs)
    AND now() <= public.flight_feedback_due_at(fr.departure_date, fr.departure_time::text, fr.flight_legs)
    AND (fr.operator_feedback_warned_at IS NULL OR fr.operator_feedback_warned_at < now() - interval '23 hours');

  -- Operator feedback, past the 3-day deadline - Noora is pulled in every
  -- day this stays unresolved, on top of the assignee still hearing about it.
  INSERT INTO public.notifications (user_id, type, title, message, flight_id)
  SELECT DISTINCT target.user_id, 'status_update', 'Operator Feedback Overdue',
    'More than 3 days have passed since the flight and no operator feedback has been submitted for #'
      || upper(left(fr.id::text, 8)) || ' (' || fr.route_from || ' → ' || fr.route_to || ')',
    fr.id
  FROM public.flight_requests fr
  CROSS JOIN LATERAL (
    SELECT o.user_id FROM public.get_flight_ops_target_ids(fr.assigned_ops_id, fr.created_by) o
    UNION
    SELECT noora_id
  ) target
  WHERE fr.status_sales IN ('confirmed', 'completed')
    AND NOT EXISTS (SELECT 1 FROM public.flight_feedback ff WHERE ff.flight_id = fr.id AND ff.kind = 'operator')
    AND now() > public.flight_feedback_due_at(fr.departure_date, fr.departure_time::text, fr.flight_legs)
    AND (fr.operator_feedback_warned_at IS NULL OR fr.operator_feedback_warned_at < now() - interval '23 hours');

  UPDATE public.flight_requests fr SET operator_feedback_warned_at = now()
  WHERE fr.status_sales IN ('confirmed', 'completed')
    AND NOT EXISTS (SELECT 1 FROM public.flight_feedback ff WHERE ff.flight_id = fr.id AND ff.kind = 'operator')
    AND now() >= public.flight_last_leg_at(fr.departure_date, fr.departure_time::text, fr.flight_legs)
    AND (fr.operator_feedback_warned_at IS NULL OR fr.operator_feedback_warned_at < now() - interval '23 hours');

  -- Client feedback (owed by Sales) - same shape as operator feedback above.
  INSERT INTO public.notifications (user_id, type, title, message, flight_id)
  SELECT DISTINCT target.user_id, 'status_update', 'Client Feedback Needed',
    'Submit client feedback for #' || upper(left(fr.id::text, 8)) || ' (' || fr.route_from || ' → ' || fr.route_to || ') - '
      || GREATEST(1, ceil(extract(epoch FROM (public.flight_feedback_due_at(fr.departure_date, fr.departure_time::text, fr.flight_legs) - now())) / 86400))::int
      || ' day(s) left before it''s escalated.',
    fr.id
  FROM public.flight_requests fr
  CROSS JOIN LATERAL (
    SELECT s.user_id FROM public.flight_sales_user_ids(fr.id) s
  ) target
  WHERE fr.status_sales IN ('confirmed', 'completed')
    AND NOT EXISTS (SELECT 1 FROM public.flight_feedback ff WHERE ff.flight_id = fr.id AND ff.kind = 'client')
    AND now() >= public.flight_last_leg_at(fr.departure_date, fr.departure_time::text, fr.flight_legs)
    AND now() <= public.flight_feedback_due_at(fr.departure_date, fr.departure_time::text, fr.flight_legs)
    AND (fr.client_feedback_warned_at IS NULL OR fr.client_feedback_warned_at < now() - interval '23 hours');

  INSERT INTO public.notifications (user_id, type, title, message, flight_id)
  SELECT DISTINCT target.user_id, 'status_update', 'Client Feedback Overdue',
    'More than 3 days have passed since the flight and no client feedback has been submitted for #'
      || upper(left(fr.id::text, 8)) || ' (' || fr.route_from || ' → ' || fr.route_to || ')',
    fr.id
  FROM public.flight_requests fr
  CROSS JOIN LATERAL (
    SELECT s.user_id FROM public.flight_sales_user_ids(fr.id) s
    UNION
    SELECT noora_id
  ) target
  WHERE fr.status_sales IN ('confirmed', 'completed')
    AND NOT EXISTS (SELECT 1 FROM public.flight_feedback ff WHERE ff.flight_id = fr.id AND ff.kind = 'client')
    AND now() > public.flight_feedback_due_at(fr.departure_date, fr.departure_time::text, fr.flight_legs)
    AND (fr.client_feedback_warned_at IS NULL OR fr.client_feedback_warned_at < now() - interval '23 hours');

  UPDATE public.flight_requests fr SET client_feedback_warned_at = now()
  WHERE fr.status_sales IN ('confirmed', 'completed')
    AND NOT EXISTS (SELECT 1 FROM public.flight_feedback ff WHERE ff.flight_id = fr.id AND ff.kind = 'client')
    AND now() >= public.flight_last_leg_at(fr.departure_date, fr.departure_time::text, fr.flight_legs)
    AND (fr.client_feedback_warned_at IS NULL OR fr.client_feedback_warned_at < now() - interval '23 hours');
END;
$function$;

CREATE OR REPLACE FUNCTION public.extend_client_option(p_flight_id uuid, p_comment text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  fr public.flight_requests%ROWTYPE;
  current_deadline timestamptz;
  new_deadline timestamptz;
  mins integer;
  ref text;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'sales') OR public.is_admin(auth.uid())) THEN
    RAISE EXCEPTION 'Only Sales can extend the client option';
  END IF;
  IF p_comment IS NULL OR length(btrim(p_comment)) = 0 THEN
    RAISE EXCEPTION 'Add a follow-up comment before extending';
  END IF;

  SELECT * INTO fr FROM public.flight_requests WHERE id = p_flight_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Flight not found'; END IF;
  IF NOT public.can_access_flight(p_flight_id) THEN RAISE EXCEPTION 'No access to this flight'; END IF;
  IF fr.quotation_issued_at IS NULL THEN RAISE EXCEPTION 'No quotation has been issued yet'; END IF;
  IF fr.client_confirmed_at IS NOT NULL THEN RAISE EXCEPTION 'The client has already confirmed'; END IF;

  current_deadline := public.stage_deadline(p_flight_id, 'client_confirmation', fr.quotation_issued_at, 60);
  IF now() > current_deadline THEN
    RAISE EXCEPTION 'The window has already passed — request an extension from an Admin';
  END IF;

  new_deadline := current_deadline + interval '60 minutes';
  mins := ceil(extract(epoch FROM (new_deadline - now())) / 60.0)::integer;
  ref := '#' || upper(left(p_flight_id::text, 8));

  -- Recorded as an already-approved extension so the existing deadline logic
  -- (screen countdown, overdue alerts) picks it up unchanged.
  INSERT INTO public.deadline_extension_requests
    (flight_id, stage, reason, requested_by, status, decided_by, decided_at, decision_notes, extension_minutes)
  VALUES
    (p_flight_id, 'client_confirmation', 'Follow-up extension', auth.uid(), 'approved', auth.uid(), now(),
     'Extended by Sales while following up with the client', mins);

  INSERT INTO public.option_followups (flight_id, comment, extended_minutes, extended_until, created_by)
  VALUES (p_flight_id, btrim(p_comment), 60, new_deadline, auth.uid());

  UPDATE public.flight_requests
  SET confirm_breach_alerted_at = NULL, option_reminded_for = NULL
  WHERE id = p_flight_id;

  -- Operations hears it was extended - never what the client said.
  INSERT INTO public.notifications (user_id, type, title, message, flight_id)
  SELECT t.user_id, 'status_update', 'Option Extended',
    'Sales extended the client option on ' || ref || ' by 1 hour (until '
      || to_char(new_deadline AT TIME ZONE 'Asia/Riyadh', 'HH24:MI') || ') — please keep the aircraft on hold.',
    p_flight_id
  FROM (
    SELECT o.user_id FROM public.get_flight_ops_target_ids(fr.assigned_ops_id, fr.created_by) o
  ) t;

  INSERT INTO public.audit_logs (user_id, action, entity_type, entity_id, details)
  VALUES (auth.uid(), 'option_extended', 'flight_request', p_flight_id,
    jsonb_build_object('until', new_deadline));
END;
$fn$;
