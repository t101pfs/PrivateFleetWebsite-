-- get_paired_ops_ids always looked up the shift pairing for right now,
-- which is correct for routing a request the moment it's submitted, but
-- wrong for displaying "who should have picked this up" on an older,
-- already-escalated flight - if today's shift schedule hasn't been
-- uploaded yet (or simply differs from the day it was submitted), the
-- lookup silently returns nothing instead of the real answer. Adding an
-- optional _at parameter (defaulting to now(), so every existing caller
-- keeps today's real-time behavior) lets the UI pass the flight's own
-- submitted_to_ops_at instead, so it reflects the shift that was actually
-- in effect at the time.
--
-- Adding a parameter changes the function's signature, so the old
-- single-argument overload would otherwise stick around side by side
-- (and PostgREST/RPC calls that pass only _submitter_id could then
-- resolve ambiguously between the two) - drop it first so there's only
-- ever one version of this function.
DROP FUNCTION IF EXISTS public.get_paired_ops_ids(uuid);

CREATE OR REPLACE FUNCTION public.get_paired_ops_ids(_submitter_id uuid, _at timestamptz DEFAULT now())
RETURNS TABLE(user_id uuid)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH at_ksa AS (
    SELECT (_at AT TIME ZONE 'Asia/Riyadh') AS ts
  ),
  on_shift AS (
    SELECT ss.ops_id, ss.paired_user_id_1, ss.paired_user_id_2
    FROM public.shift_schedules ss, at_ksa
    WHERE
      (ss.shift_type = 'day' AND ss.shift_date = at_ksa.ts::date AND at_ksa.ts::time BETWEEN TIME '08:00' AND TIME '22:00')
      OR
      (ss.shift_type = 'night' AND (
        (ss.shift_date = at_ksa.ts::date AND at_ksa.ts::time >= TIME '22:00')
        OR
        (ss.shift_date = (at_ksa.ts::date - INTERVAL '1 day')::date AND at_ksa.ts::time < TIME '08:00')
      ))
  ),
  paired_match AS (
    SELECT DISTINCT ops_id FROM on_shift
    WHERE _submitter_id IN (paired_user_id_1, paired_user_id_2)
  )
  SELECT ops_id AS user_id FROM paired_match
  UNION ALL
  SELECT ops_id AS user_id FROM on_shift
  WHERE NOT EXISTS (SELECT 1 FROM paired_match)
$function$;
