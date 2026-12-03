-- Same recurring gap as every other table senior_operations has hit since
-- the role was created (operators, aircraft, flight_documents, quotes,
-- can_access_lead - see 20261024090000/20261026090000/20261028090000):
-- this specific UPDATE policy was never extended to it, even though
-- can_access_flight() (the read-side gate) already grants Yousif blanket
-- access to any non-draft flight.
--
-- Concretely: "Accept" (assignToMe in useFlightRequests.ts) does a plain
-- UPDATE with .maybeSingle() - RLS silently excludes the row for a role
-- the WITH CHECK doesn't recognize (no thrown error, just zero rows
-- updated), and the code then reads that as "if (!data) throw new
-- Error('ALREADY_ACCEPTED')" - surfacing the misleading toast "This
-- request is no longer available - it was accepted by someone else or
-- escalated to Admin" on EVERY flight he tries to accept, regardless of
-- its real state. The same silent-UPDATE-exclusion also meant the
-- options_status/sla_satisfied_at updates inside createOption
-- (useFlightOptions.ts) never actually applied for him, even on flights
-- he could otherwise add options to.
DROP POLICY IF EXISTS "Operations update their flights and accept from the queue" ON public.flight_requests;
CREATE POLICY "Operations update their flights and accept from the queue"
  ON public.flight_requests FOR UPDATE TO authenticated
  USING (
    (
      public.has_role(auth.uid(), 'operations')
      AND status_sales <> 'draft'
      AND (
        assigned_ops_id = auth.uid()
        OR (assigned_ops_id IS NULL AND status_ops IN ('new', 'escalated'))
      )
    )
    OR (
      public.has_role(auth.uid(), 'senior_operations')
      AND status_sales <> 'draft'
    )
  )
  WITH CHECK (
    (
      public.has_role(auth.uid(), 'operations')
      AND status_sales <> 'draft'
      AND (assigned_ops_id = auth.uid() OR assigned_ops_id IS NULL)
    )
    OR (
      public.has_role(auth.uid(), 'senior_operations')
      AND status_sales <> 'draft'
    )
  );
