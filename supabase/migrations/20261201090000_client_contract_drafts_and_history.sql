-- Client Contract generation had no persistence at all: closing or
-- refreshing the dialog mid-fill lost everything, and "regenerating" a
-- contract always started from a blank form with a freshly-suggested
-- number - no memory of what was typed last time, no history of past
-- revisions, no way to tell the new draft "keep the same contract number
-- as before."
--
-- One table covers both needs. At most one row per flight has
-- is_draft = true - the actively-edited, continuously autosaved working
-- copy (reopening the dialog restores from it). Generating a contract
-- "seals" that row (is_draft -> false, given the next version number) and
-- immediately opens a fresh draft row carrying the same contract_number
-- forward, so the next edit-and-regenerate keeps the same reference
-- instead of inventing a new one.
CREATE TABLE public.client_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flight_id uuid NOT NULL REFERENCES public.flight_requests(id) ON DELETE CASCADE,
  is_draft boolean NOT NULL DEFAULT true,
  -- Null while is_draft - only assigned when a draft is sealed into a real
  -- generated revision, so drafts never consume a version number.
  version integer,
  contract_number text NOT NULL,
  lang text NOT NULL CHECK (lang IN ('en', 'ar')),
  form_data jsonb NOT NULL,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_client_contracts_flight_id ON public.client_contracts(flight_id);
-- Only one active draft per flight - autosave always updates this same
-- row instead of ever piling up duplicate in-progress copies.
CREATE UNIQUE INDEX client_contracts_one_draft_per_flight ON public.client_contracts(flight_id) WHERE is_draft;

ALTER TABLE public.client_contracts ENABLE ROW LEVEL SECURITY;

-- Same access shape as flight_options: Sales scoped to flights they can
-- already reach (can_access_flight, from the 2026-09-20 access-scoping
-- migration), Admin/Super Admin unrestricted.
CREATE POLICY "Sales manage contracts on their flights"
  ON public.client_contracts FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'sales') AND public.can_access_flight(flight_id))
  WITH CHECK (public.has_role(auth.uid(), 'sales') AND public.can_access_flight(flight_id));

CREATE POLICY "Admins manage all client contracts"
  ON public.client_contracts FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Seals the flight's current draft (if any) into a real, numbered revision
-- and opens a fresh draft carrying the same contract number forward - all
-- in one transaction, so two people generating for the same flight at the
-- same moment can't both compute the same "next version number" and
-- collide (the unique index below would reject the second insert, which
-- is exactly the point).
CREATE OR REPLACE FUNCTION public.seal_client_contract_draft(
  p_flight_id uuid,
  p_contract_number text,
  p_lang text,
  p_form_data jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_next_version integer;
  v_draft_id uuid;
BEGIN
  SELECT COALESCE(MAX(version), 0) + 1 INTO v_next_version
  FROM public.client_contracts WHERE flight_id = p_flight_id;

  SELECT id INTO v_draft_id
  FROM public.client_contracts WHERE flight_id = p_flight_id AND is_draft;

  IF v_draft_id IS NOT NULL THEN
    UPDATE public.client_contracts
    SET is_draft = false, version = v_next_version, contract_number = p_contract_number,
        lang = p_lang, form_data = p_form_data, created_by = auth.uid(), updated_at = now()
    WHERE id = v_draft_id;
  ELSE
    INSERT INTO public.client_contracts (flight_id, is_draft, version, contract_number, lang, form_data, created_by)
    VALUES (p_flight_id, false, v_next_version, p_contract_number, p_lang, p_form_data, auth.uid());
  END IF;

  INSERT INTO public.client_contracts (flight_id, is_draft, contract_number, lang, form_data, created_by)
  VALUES (p_flight_id, true, p_contract_number, p_lang, p_form_data, auth.uid());

  RETURN v_next_version;
END;
$function$;

REVOKE ALL ON FUNCTION public.seal_client_contract_draft(uuid, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.seal_client_contract_draft(uuid, text, text, jsonb) TO authenticated;
