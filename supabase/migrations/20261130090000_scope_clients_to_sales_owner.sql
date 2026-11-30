-- Sales could see and manage every client in the system ("Sales can manage
-- clients" had no ownership check at all) - the ask is for each Sales rep
-- to see only their own clients, with Admin/Super Admin still seeing
-- everything (is_admin() already covers both roles).

-- Every one of the 44 clients in production today has created_by = NULL -
-- it was never set anywhere (not on the "Create New Client" dialog, and
-- clients backfilled from unlinked leads got none either) - so scoping by
-- created_by without first backfilling it would leave every Sales rep with
-- an empty client list overnight. Assign each one an owner before scoping:
-- 1) the lead that actually converted into it (leads.converted_to_client_id
--    - the authoritative link), or failing that
-- 2) the earliest lead matching by email or phone/mobile (same
--    normalization find_matching_client already uses),
-- taking that lead's assigned Sales rep, falling back to whoever created
-- the lead. A client with no matching lead at all (one, in production
-- today - "Sergey") is left unowned - visible to Admin/Super Admin only,
-- same as any client created directly by an Admin going forward.
UPDATE public.clients c
SET created_by = owner.user_id
FROM (
  SELECT DISTINCT ON (c2.id)
    c2.id AS client_id,
    COALESCE(l.assigned_to, l.created_by) AS user_id
  FROM public.clients c2
  JOIN public.leads l ON (
    l.converted_to_client_id = c2.id
    OR (c2.email IS NOT NULL AND trim(c2.email) <> '' AND lower(trim(l.email)) = lower(trim(c2.email)))
    OR (c2.mobile_number IS NOT NULL AND length(regexp_replace(c2.mobile_number, '\D', '', 'g')) >= 7
        AND right(regexp_replace(COALESCE(l.mobile_number, l.phone, ''), '\D', '', 'g'), 9)
            = right(regexp_replace(c2.mobile_number, '\D', '', 'g'), 9))
  )
  WHERE c2.created_by IS NULL
  ORDER BY c2.id, (l.converted_to_client_id = c2.id) DESC, l.created_at ASC
) owner
WHERE c.id = owner.client_id AND c.created_by IS NULL;

DROP POLICY IF EXISTS "Sales can manage clients" ON public.clients;
CREATE POLICY "Sales manage their own clients" ON public.clients
  FOR ALL USING (public.has_role(auth.uid(), 'sales') AND created_by = auth.uid())
  WITH CHECK (public.has_role(auth.uid(), 'sales') AND created_by = auth.uid());

-- convert_lead_to_client() set the new client's created_by to the lead's
-- own created_by only - null for any publicly-submitted lead with no
-- authenticated creator, even when it has a real assigned_to. With clients
-- now scoped by created_by above, that would make the converted client
-- invisible to the very Sales rep who'd been working it. Prefer assigned_to
-- (whoever's actually responsible for the lead right now), same priority
-- the backfill above used.
CREATE OR REPLACE FUNCTION public.convert_lead_to_client(p_lead_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lead RECORD;
  v_client_id UUID;
BEGIN
  SELECT * INTO v_lead FROM public.leads WHERE id = p_lead_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead not found';
  END IF;

  IF v_lead.converted_to_client_id IS NOT NULL THEN
    RAISE EXCEPTION 'Lead already converted';
  END IF;

  v_client_id := public.find_matching_client(v_lead.email, v_lead.phone, v_lead.mobile_number);

  IF v_client_id IS NULL THEN
    INSERT INTO public.clients (
      client_type, company_name, company_website, title, first_name, middle_name,
      last_name, email, phone, mobile_number, department_name, government_references,
      pa_name, pa_contact, notes, preferred_currency, billing_entity, address,
      created_by, status
    ) VALUES (
      v_lead.lead_type, v_lead.company_name, v_lead.company_website, v_lead.title,
      v_lead.first_name, v_lead.middle_name, v_lead.last_name, v_lead.email,
      v_lead.phone, v_lead.mobile_number, v_lead.department_name, v_lead.government_references,
      v_lead.pa_name, v_lead.pa_contact, v_lead.notes, v_lead.preferred_currency,
      v_lead.billing_entity, v_lead.address, COALESCE(v_lead.assigned_to, v_lead.created_by), 'active'
    )
    RETURNING id INTO v_client_id;
  END IF;

  UPDATE public.leads
  SET converted_to_client_id = v_client_id,
      converted_at = NOW(),
      status = 'converted'
  WHERE id = p_lead_id;

  UPDATE public.flight_requests
  SET client_id = v_client_id
  WHERE lead_id = p_lead_id;

  RETURN v_client_id;
END;
$$;
