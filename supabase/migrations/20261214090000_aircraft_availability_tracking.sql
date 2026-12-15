-- Aircraft Availability Tracking
--
-- Operations needs to know, before sourcing starts, whether an aircraft can
-- be offered. Until now `aircraft.status` was a free-ish text column that
-- several places wrote to as a side effect (the Add Aircraft Option upsert
-- always wrote 'available', a cron job flipped maintenance back to
-- 'available' when the end date passed) - so it said "Available" without
-- anyone having confirmed it.
--
-- This migration:
--   * adds availability_* columns on aircraft. They are the ONE authoritative
--     source. The legacy status / maintenance_start / maintenance_end columns
--     are now derived from them by a trigger, so existing readers (dashboard
--     analytics) keep working and legacy writers can no longer change
--     availability by accident;
--   * records every availability change in aircraft_availability_history,
--     in the same transaction, with the actor and timestamp taken on the
--     server (auth.uid(), now());
--   * adds optimistic concurrency (availability_version) through
--     update_aircraft_availability(), so a stale form is rejected instead of
--     silently overwriting a newer update;
--   * adds a Responsible Representative and an Operations Updater, a
--     reminder schedule (off / daily / weekly; in-app and/or email) and a
--     server-side reminder job with an idempotent delivery log.
--
-- Status values: available, in_maintenance, on_flight, tentative,
-- unavailable, unknown. NULL (never recorded) is shown as Availability
-- Unknown. Times are stored as timestamptz; the application's working time
-- zone is Asia/Riyadh (same as shift schedules and feedback reminders).

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.aircraft
  ADD COLUMN IF NOT EXISTS availability_status text,
  ADD COLUMN IF NOT EXISTS available_again_at timestamptz,
  ADD COLUMN IF NOT EXISTS availability_reason text,
  ADD COLUMN IF NOT EXISTS availability_notes text,
  ADD COLUMN IF NOT EXISTS availability_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS availability_updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS availability_updated_by_name text,
  ADD COLUMN IF NOT EXISTS availability_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS responsible_rep_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS responsible_rep_name text,
  ADD COLUMN IF NOT EXISTS ops_updater_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ops_updater_name text,
  ADD COLUMN IF NOT EXISTS reminder_frequency text NOT NULL DEFAULT 'off',
  ADD COLUMN IF NOT EXISTS reminder_in_app boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS reminder_email boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS next_reminder_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_reminder_at timestamptz;

ALTER TABLE public.aircraft DROP CONSTRAINT IF EXISTS aircraft_availability_status_check;
ALTER TABLE public.aircraft ADD CONSTRAINT aircraft_availability_status_check
  CHECK (availability_status IS NULL OR availability_status IN
    ('available', 'in_maintenance', 'on_flight', 'tentative', 'unavailable', 'unknown'));

ALTER TABLE public.aircraft DROP CONSTRAINT IF EXISTS aircraft_reminder_frequency_check;
ALTER TABLE public.aircraft ADD CONSTRAINT aircraft_reminder_frequency_check
  CHECK (reminder_frequency IN ('off', 'daily', 'weekly'));

-- The original CHECK never allowed 'unavailable', which the Edit Aircraft
-- dialog offered. The legacy column is derived from now on; widen it so
-- every derived value fits.
ALTER TABLE public.aircraft DROP CONSTRAINT IF EXISTS aircraft_status_check;
ALTER TABLE public.aircraft ADD CONSTRAINT aircraft_status_check
  CHECK (status IS NULL OR status IN ('available', 'in_flight', 'maintenance', 'reserved', 'inactive', 'unavailable'));
-- A brand-new aircraft has no confirmed availability.
ALTER TABLE public.aircraft ALTER COLUMN status DROP DEFAULT;

CREATE INDEX IF NOT EXISTS aircraft_next_reminder_at_idx
  ON public.aircraft (next_reminder_at) WHERE next_reminder_at IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. Backfill from the legacy status (only where the meaning is clear).
--    availability_updated_at stays NULL: nobody has confirmed these yet, so
--    every existing aircraft starts in the Needs Update queue.
-- ---------------------------------------------------------------------------
UPDATE public.aircraft SET
  availability_status = CASE lower(btrim(status))
    WHEN 'available' THEN 'available'
    WHEN 'maintenance' THEN 'in_maintenance'
    WHEN 'in_maintenance' THEN 'in_maintenance'
    WHEN 'in_flight' THEN 'on_flight'
    WHEN 'on_flight' THEN 'on_flight'
    WHEN 'reserved' THEN 'tentative'
    WHEN 'tentative' THEN 'tentative'
    WHEN 'unavailable' THEN 'unavailable'
    WHEN 'inactive' THEN 'unavailable'
    ELSE NULL
  END,
  -- Maintenance ended on maintenance_end (a date): available again from the
  -- start of the following day, Riyadh time.
  available_again_at = CASE
    WHEN lower(btrim(status)) = 'maintenance' AND maintenance_end IS NOT NULL
      THEN ((maintenance_end + 1)::timestamp AT TIME ZONE 'Asia/Riyadh')
    ELSE NULL
  END
WHERE availability_status IS NULL;

-- ---------------------------------------------------------------------------
-- 3. History
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.aircraft_availability_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aircraft_id uuid NOT NULL REFERENCES public.aircraft(id) ON DELETE CASCADE,
  version integer NOT NULL,
  previous_status text,
  new_status text,
  previous_available_again_at timestamptz,
  available_again_at timestamptz,
  reason text,
  notes text,
  changed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_by_name text,
  changed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (aircraft_id, version)
);

CREATE INDEX IF NOT EXISTS aircraft_availability_history_aircraft_idx
  ON public.aircraft_availability_history (aircraft_id, changed_at DESC);

ALTER TABLE public.aircraft_availability_history ENABLE ROW LEVEL SECURITY;

-- Same people who can see/manage aircraft. Rows are written only by the
-- SECURITY DEFINER trigger below - no insert/update/delete policies, so the
-- history cannot be edited from the client.
DROP POLICY IF EXISTS "Aircraft staff can view availability history" ON public.aircraft_availability_history;
CREATE POLICY "Aircraft staff can view availability history"
  ON public.aircraft_availability_history FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'operations')
    OR public.has_role(auth.uid(), 'senior_operations')
    OR public.is_admin(auth.uid())
  );

-- ---------------------------------------------------------------------------
-- 4. Reminder delivery log (idempotency)
--    One row per aircraft + due time + channel. The reminder job inserts
--    here with ON CONFLICT DO NOTHING and only sends for rows it actually
--    inserted, inside the same transaction as the send, so a retried or
--    overlapping run can never deliver the same reminder twice.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.aircraft_availability_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aircraft_id uuid NOT NULL REFERENCES public.aircraft(id) ON DELETE CASCADE,
  due_at timestamptz NOT NULL,
  channel text NOT NULL CHECK (channel IN ('in_app', 'email')),
  recipient_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notification_id uuid REFERENCES public.notifications(id) ON DELETE SET NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (aircraft_id, due_at, channel)
);

ALTER TABLE public.aircraft_availability_reminders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Aircraft staff can view availability reminders" ON public.aircraft_availability_reminders;
CREATE POLICY "Aircraft staff can view availability reminders"
  ON public.aircraft_availability_reminders FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'operations')
    OR public.has_role(auth.uid(), 'senior_operations')
    OR public.is_admin(auth.uid())
  );

-- ---------------------------------------------------------------------------
-- 5. Helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.staff_display_name(_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(NULLIF(btrim(p.full_name), ''), p.email)
  FROM public.profiles p WHERE p.user_id = _user_id
$$;

-- When the next follow-up is due. Reminders repeat every day / week after
-- the last availability update; if the aircraft is not available and is
-- expected back sooner than that, the follow-up is due at the return time
-- (an expected return time is not a confirmation - someone has to check).
-- With reminders off there is still a follow-up at the return time, but
-- nothing is sent for it.
CREATE OR REPLACE FUNCTION public.aircraft_next_follow_up_at(
  _frequency text,
  _base timestamptz,
  _status text,
  _available_again_at timestamptz
)
RETURNS timestamptz
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN _frequency = 'daily' THEN LEAST(_base + interval '1 day', return_due)
    WHEN _frequency = 'weekly' THEN LEAST(_base + interval '7 days', return_due)
    ELSE return_due
  END
  FROM (SELECT CASE
          WHEN _available_again_at IS NOT NULL
            AND COALESCE(_status, 'unknown') <> 'available'
            AND _available_again_at > _base
          THEN _available_again_at
        END AS return_due) r
$$;

CREATE OR REPLACE FUNCTION public.legacy_aircraft_status(_availability text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE _availability
    WHEN 'available' THEN 'available'
    WHEN 'in_maintenance' THEN 'maintenance'
    WHEN 'on_flight' THEN 'in_flight'
    WHEN 'tentative' THEN 'reserved'
    WHEN 'unavailable' THEN 'unavailable'
    ELSE NULL
  END
$$;

-- ---------------------------------------------------------------------------
-- 6. Trigger: stamp, validate, derive legacy columns, schedule, log history
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.aircraft_availability_before_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  availability_changed boolean;
  schedule_changed boolean;
  actor uuid := auth.uid();
BEGIN
  NEW.availability_reason := NULLIF(btrim(NEW.availability_reason), '');
  NEW.availability_notes := NULLIF(btrim(NEW.availability_notes), '');

  -- Server-owned columns: never trust what the client sent.
  IF TG_OP = 'INSERT' THEN
    availability_changed := NEW.availability_status IS NOT NULL;
    NEW.availability_version := 0;
    NEW.availability_updated_at := NULL;
    NEW.availability_updated_by := NULL;
    NEW.availability_updated_by_name := NULL;
    NEW.last_reminder_at := NULL;
  ELSE
    -- A version bump from update_aircraft_availability() means "recorded an
    -- update" even when every value is unchanged (a re-confirmation).
    availability_changed :=
      NEW.availability_version IS DISTINCT FROM OLD.availability_version
      OR NEW.availability_status IS DISTINCT FROM OLD.availability_status
      OR NEW.available_again_at IS DISTINCT FROM OLD.available_again_at
      OR NEW.availability_reason IS DISTINCT FROM OLD.availability_reason
      OR NEW.availability_notes IS DISTINCT FROM OLD.availability_notes;
    NEW.availability_version := OLD.availability_version;
    NEW.availability_updated_at := OLD.availability_updated_at;
    NEW.availability_updated_by := OLD.availability_updated_by;
    NEW.availability_updated_by_name := OLD.availability_updated_by_name;
  END IF;

  IF availability_changed THEN
    NEW.availability_version := NEW.availability_version + 1;
    NEW.availability_updated_at := now();
    NEW.availability_updated_by := actor;
    NEW.availability_updated_by_name := public.staff_display_name(actor);
  END IF;

  -- Assignment: names are snapshots taken from profiles on the server.
  IF TG_OP = 'INSERT' OR NEW.ops_updater_id IS DISTINCT FROM OLD.ops_updater_id THEN
    IF NEW.ops_updater_id IS NOT NULL AND NOT (
      public.has_role(NEW.ops_updater_id, 'operations')
      OR public.has_role(NEW.ops_updater_id, 'senior_operations')
    ) THEN
      RAISE EXCEPTION 'The Operations Updater must be a member of the Operations team'
        USING ERRCODE = 'check_violation';
    END IF;
    NEW.ops_updater_name := public.staff_display_name(NEW.ops_updater_id);
  END IF;
  IF TG_OP = 'INSERT' OR NEW.responsible_rep_id IS DISTINCT FROM OLD.responsible_rep_id THEN
    IF NEW.responsible_rep_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = NEW.responsible_rep_id) THEN
      RAISE EXCEPTION 'The Responsible Representative must be a staff member'
        USING ERRCODE = 'check_violation';
    END IF;
    NEW.responsible_rep_name := public.staff_display_name(NEW.responsible_rep_id);
  END IF;

  -- Legacy columns are always derived (never written independently).
  NEW.status := public.legacy_aircraft_status(NEW.availability_status);
  IF NEW.availability_status = 'in_maintenance' THEN
    NEW.maintenance_end := CASE WHEN NEW.available_again_at IS NOT NULL
      THEN ((NEW.available_again_at AT TIME ZONE 'Asia/Riyadh') - interval '1 microsecond')::date END;
    NEW.maintenance_start := CASE
      WHEN TG_OP = 'UPDATE' AND OLD.availability_status = 'in_maintenance' AND OLD.maintenance_start IS NOT NULL
        THEN OLD.maintenance_start
      ELSE (COALESCE(NEW.availability_updated_at, now()) AT TIME ZONE 'Asia/Riyadh')::date
    END;
  ELSE
    NEW.maintenance_start := NULL;
    NEW.maintenance_end := NULL;
  END IF;

  -- Recalculate the follow-up schedule whenever availability or the
  -- reminder settings change. The reminder job itself only moves
  -- next_reminder_at forward, which does not trigger a recalculation.
  schedule_changed := TG_OP = 'INSERT' OR availability_changed
    OR NEW.reminder_frequency IS DISTINCT FROM OLD.reminder_frequency
    OR NEW.ops_updater_id IS DISTINCT FROM OLD.ops_updater_id
    OR NEW.responsible_rep_id IS DISTINCT FROM OLD.responsible_rep_id;
  IF schedule_changed THEN
    NEW.next_reminder_at := public.aircraft_next_follow_up_at(
      NEW.reminder_frequency,
      CASE WHEN availability_changed OR TG_OP = 'INSERT' THEN now()
           ELSE GREATEST(COALESCE(NEW.availability_updated_at, now()), COALESCE(NEW.last_reminder_at, '-infinity'::timestamptz)) END,
      NEW.availability_status,
      NEW.available_again_at
    );
    -- Nothing recorded yet and reminders on: due straight away.
    IF NEW.availability_updated_at IS NULL AND NEW.reminder_frequency <> 'off' THEN
      NEW.next_reminder_at := now();
    END IF;
  END IF;

  RETURN NEW;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.aircraft_availability_after_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.availability_version = 0 THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.availability_version = OLD.availability_version THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.aircraft_availability_history (
    aircraft_id, version, previous_status, new_status,
    previous_available_again_at, available_again_at,
    reason, notes, changed_by, changed_by_name, changed_at
  ) VALUES (
    NEW.id, NEW.availability_version,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.availability_status END,
    NEW.availability_status,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.available_again_at END,
    NEW.available_again_at,
    NEW.availability_reason, NEW.availability_notes,
    NEW.availability_updated_by, NEW.availability_updated_by_name, NEW.availability_updated_at
  );
  RETURN NULL;
END;
$fn$;

DROP TRIGGER IF EXISTS aircraft_availability_before_write ON public.aircraft;
CREATE TRIGGER aircraft_availability_before_write
  BEFORE INSERT OR UPDATE ON public.aircraft
  FOR EACH ROW EXECUTE FUNCTION public.aircraft_availability_before_write();

DROP TRIGGER IF EXISTS aircraft_availability_after_write ON public.aircraft;
CREATE TRIGGER aircraft_availability_after_write
  AFTER INSERT OR UPDATE ON public.aircraft
  FOR EACH ROW EXECUTE FUNCTION public.aircraft_availability_after_write();

-- Existing rows: derive legacy columns once and set the initial schedule
-- (no history row: availability_version is unchanged).
UPDATE public.aircraft SET next_reminder_at = public.aircraft_next_follow_up_at(
  reminder_frequency, now(), availability_status, available_again_at);

-- ---------------------------------------------------------------------------
-- 7. Update RPC with optimistic concurrency
--    SECURITY INVOKER: the caller's own aircraft RLS policies decide whether
--    the update is allowed (Operations, Senior Operations, Admins).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_aircraft_availability(
  p_aircraft_id uuid,
  p_expected_version integer,
  p_status text,
  p_available_again_at timestamptz,
  p_reason text,
  p_notes text,
  p_responsible_rep_id uuid,
  p_ops_updater_id uuid,
  p_reminder_frequency text,
  p_reminder_in_app boolean,
  p_reminder_email boolean
)
RETURNS public.aircraft
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $fn$
DECLARE
  current_version integer;
  result public.aircraft;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('available', 'in_maintenance', 'on_flight', 'tentative', 'unavailable', 'unknown') THEN
    RAISE EXCEPTION 'Choose a valid availability status' USING ERRCODE = 'check_violation';
  END IF;
  IF p_reminder_frequency NOT IN ('off', 'daily', 'weekly') THEN
    RAISE EXCEPTION 'Choose a valid reminder frequency' USING ERRCODE = 'check_violation';
  END IF;
  IF p_reminder_frequency <> 'off' AND NOT (COALESCE(p_reminder_in_app, false) OR COALESCE(p_reminder_email, false)) THEN
    RAISE EXCEPTION 'Pick at least one reminder channel, or turn reminders off' USING ERRCODE = 'check_violation';
  END IF;

  SELECT availability_version INTO current_version
  FROM public.aircraft WHERE id = p_aircraft_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aircraft not found, or you do not have permission to update it' USING ERRCODE = 'P0002';
  END IF;
  IF current_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'AVAILABILITY_STALE: Someone else updated this aircraft''s availability after you opened it. Reload to see the latest before saving.'
      USING ERRCODE = 'PT409'; -- PostgREST answers 409 Conflict
  END IF;

  UPDATE public.aircraft SET
    availability_status = p_status,
    -- A return time only makes sense while the aircraft is not available.
    available_again_at = CASE WHEN p_status = 'available' THEN NULL ELSE p_available_again_at END,
    availability_reason = p_reason,
    availability_notes = p_notes,
    availability_version = current_version + 1,
    responsible_rep_id = p_responsible_rep_id,
    ops_updater_id = p_ops_updater_id,
    reminder_frequency = p_reminder_frequency,
    reminder_in_app = COALESCE(p_reminder_in_app, false),
    reminder_email = COALESCE(p_reminder_email, false)
  WHERE id = p_aircraft_id
  RETURNING * INTO result;

  IF result.id IS NULL THEN
    RAISE EXCEPTION 'You do not have permission to update this aircraft' USING ERRCODE = '42501';
  END IF;
  RETURN result;
END;
$fn$;

REVOKE ALL ON FUNCTION public.update_aircraft_availability(uuid, integer, text, timestamptz, text, text, uuid, uuid, text, boolean, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_aircraft_availability(uuid, integer, text, timestamptz, text, text, uuid, uuid, text, boolean, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.staff_display_name(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.staff_display_name(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 8. Reminder delivery
-- ---------------------------------------------------------------------------
-- Email without an in-app row (when only the Email channel is selected).
-- Same Edge Function and shared secret the notifications_send_email trigger
-- uses - no new configuration.
CREATE OR REPLACE FUNCTION public.queue_notification_email(
  p_user_id uuid,
  p_title text,
  p_message text,
  p_type text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  recipient_email text;
  webhook_secret text;
BEGIN
  SELECT email INTO recipient_email FROM public.profiles WHERE user_id = p_user_id;
  IF recipient_email IS NULL THEN RETURN false; END IF;

  SELECT decrypted_secret INTO webhook_secret
  FROM vault.decrypted_secrets WHERE name = 'notifications_webhook_secret';
  IF webhook_secret IS NULL THEN RETURN false; END IF;

  PERFORM net.http_post(
    url := 'https://qipvpijztuqeacfayumd.functions.supabase.co/send-notification-email',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', webhook_secret),
    body := jsonb_build_object('to', recipient_email, 'title', p_title, 'message', p_message, 'type', p_type)
  );
  RETURN true;
END;
$fn$;

REVOKE ALL ON FUNCTION public.queue_notification_email(uuid, text, text, text) FROM PUBLIC, authenticated, anon;

CREATE OR REPLACE FUNCTION public.send_due_aircraft_availability_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  ac record;
  recipient uuid;
  step interval;
  next_due timestamptz;
  inserted_id uuid;
  notif_id uuid;
  title text;
  body text;
  label text;
  sent integer := 0;
BEGIN
  FOR ac IN
    SELECT a.*
    FROM public.aircraft a
    WHERE a.reminder_frequency <> 'off'
      AND a.next_reminder_at IS NOT NULL
      AND a.next_reminder_at <= now()
    ORDER BY a.next_reminder_at
    FOR UPDATE SKIP LOCKED
  LOOP
    recipient := COALESCE(ac.ops_updater_id, ac.responsible_rep_id);
    step := CASE ac.reminder_frequency WHEN 'daily' THEN interval '1 day' ELSE interval '7 days' END;
    label := ac.tail_number || COALESCE(' (' || NULLIF(btrim(ac.model), '') || ')', '');
    title := 'Aircraft availability update due';
    body := 'Please confirm the current availability of ' || label || '. Last recorded: '
      || CASE COALESCE(ac.availability_status, 'unknown')
           WHEN 'available' THEN 'Available'
           WHEN 'in_maintenance' THEN 'In Maintenance'
           WHEN 'on_flight' THEN 'On Flight'
           WHEN 'tentative' THEN 'Tentative'
           WHEN 'unavailable' THEN 'Unavailable'
           ELSE 'Availability Unknown'
         END
      || CASE WHEN ac.availability_updated_at IS NULL THEN ' (never confirmed).'
              ELSE ' on ' || to_char(ac.availability_updated_at AT TIME ZONE 'Asia/Riyadh', 'DD Mon YYYY, HH24:MI') || ' (KSA).' END;

    IF recipient IS NOT NULL THEN
      IF ac.reminder_in_app THEN
        inserted_id := NULL;
        INSERT INTO public.aircraft_availability_reminders (aircraft_id, due_at, channel, recipient_id)
        VALUES (ac.id, ac.next_reminder_at, 'in_app', recipient)
        ON CONFLICT (aircraft_id, due_at, channel) DO NOTHING
        RETURNING id INTO inserted_id;

        IF inserted_id IS NOT NULL THEN
          INSERT INTO public.notifications (user_id, type, title, message, send_email, metadata)
          VALUES (recipient, 'status_update', title, body, false,
            jsonb_build_object('kind', 'aircraft_availability_reminder', 'aircraft_id', ac.id))
          RETURNING id INTO notif_id;
          UPDATE public.aircraft_availability_reminders SET notification_id = notif_id WHERE id = inserted_id;
          sent := sent + 1;
        END IF;
      END IF;

      IF ac.reminder_email THEN
        inserted_id := NULL;
        INSERT INTO public.aircraft_availability_reminders (aircraft_id, due_at, channel, recipient_id)
        VALUES (ac.id, ac.next_reminder_at, 'email', recipient)
        ON CONFLICT (aircraft_id, due_at, channel) DO NOTHING
        RETURNING id INTO inserted_id;

        IF inserted_id IS NOT NULL THEN
          PERFORM public.queue_notification_email(recipient, title, body, 'aircraft_availability_reminder');
          sent := sent + 1;
        END IF;
      END IF;
    END IF;

    -- Move to the next slot after now, keeping the cadence (no burst of
    -- catch-up reminders after downtime).
    next_due := ac.next_reminder_at + step;
    WHILE next_due <= now() LOOP
      next_due := next_due + step;
    END LOOP;

    UPDATE public.aircraft
    SET next_reminder_at = next_due, last_reminder_at = now()
    WHERE id = ac.id;
  END LOOP;

  RETURN sent;
END;
$fn$;

REVOKE ALL ON FUNCTION public.send_due_aircraft_availability_reminders() FROM PUBLIC, authenticated, anon;

-- Availability reminders are only sent on the channels chosen for them
-- (in-app / email) - keep them off WhatsApp, which otherwise fires for every
-- notification row. Unchanged otherwise from 20261130110000.
CREATE OR REPLACE FUNCTION public.notify_whatsapp_on_notification_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  recipient_phone text;
  webhook_secret text;
BEGIN
  IF NEW.type = 'chat_message' THEN
    RETURN NEW;
  END IF;
  IF NEW.metadata ->> 'kind' = 'aircraft_availability_reminder' THEN
    RETURN NEW;
  END IF;

  SELECT regexp_replace(phone_number, '\s+', '', 'g') INTO recipient_phone
  FROM public.profiles WHERE user_id = NEW.user_id;
  IF recipient_phone IS NULL OR recipient_phone = '' THEN
    RETURN NEW;
  END IF;

  SELECT decrypted_secret INTO webhook_secret
  FROM vault.decrypted_secrets WHERE name = 'notifications_webhook_secret';
  IF webhook_secret IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url := 'https://qipvpijztuqeacfayumd.functions.supabase.co/send-notification-whatsapp',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', webhook_secret
    ),
    body := jsonb_build_object(
      'to', recipient_phone,
      'title', NEW.title,
      'message', NEW.message,
      'flight_id', NEW.flight_id
    )
  );

  RETURN NEW;
END;
$function$;

-- The old hourly job flipped maintenance back to Available once the end
-- date passed. An expected return time is not a confirmation, so it now
-- does nothing; the follow-up schedule above puts the aircraft in the
-- Needs Update queue at its return time instead.
CREATE OR REPLACE FUNCTION public.release_expired_aircraft_maintenance()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT NULL::void;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'release-expired-aircraft-maintenance') THEN
    PERFORM cron.unschedule('release-expired-aircraft-maintenance');
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aircraft-availability-reminders') THEN
    PERFORM cron.unschedule('aircraft-availability-reminders');
  END IF;
END $$;

SELECT cron.schedule(
  'aircraft-availability-reminders',
  '*/15 * * * *',
  'SELECT public.send_due_aircraft_availability_reminders()'
);

-- ---------------------------------------------------------------------------
-- 9. Realtime: the list and picker refresh when history lands.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'aircraft_availability_history'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.aircraft_availability_history;
  END IF;
END $$;
