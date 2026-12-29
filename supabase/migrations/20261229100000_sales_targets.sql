-- Annual sales target: one row per year holding the company target, how it is
-- weighted across the quarters, and how it is shared between the sales team.
-- Edited in Settings -> Annual Target, shown on the Sales Target page.

CREATE TABLE public.sales_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year integer NOT NULL UNIQUE CHECK (year BETWEEN 2000 AND 2100),
  annual_target numeric NOT NULL CHECK (annual_target > 0),
  -- Percent of the year in Q1..Q4, and the reasoning behind each.
  quarter_weights numeric[] NOT NULL DEFAULT '{24,20,28,28}' CHECK (cardinality(quarter_weights) = 4),
  quarter_notes text[] NOT NULL DEFAULT '{"","","",""}' CHECK (cardinality(quarter_notes) = 4),
  -- [{ id, user_id | null, name, role, percent, quarter_weights | null }]
  -- user_id is null for someone without an account (e.g. they left);
  -- quarter_weights is null when they follow the company weighting.
  members jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(members) = 'array'),
  -- SAR per 1 unit of each currency flights can be priced in.
  exchange_rates jsonb NOT NULL DEFAULT '{"USD": 3.75, "AED": 1.0211}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

ALTER TABLE public.sales_targets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Sales and admins can view sales targets" ON public.sales_targets
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'sales'::app_role) OR public.is_admin(auth.uid()));

CREATE POLICY "Admins manage sales targets" ON public.sales_targets
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- Confirmed sales for a year, totalled per owner, month and currency.
--
-- Sales can only read their own flights, so the team-wide view needs a
-- SECURITY DEFINER function. It returns totals only - never flights, clients
-- or prices of a single deal by name.
--
--   A sale  = a flight that is confirmed (both contracts signed) or completed.
--   Owner   = the lead's assigned Sales rep, else whoever created the flight.
--   Date    = when it was confirmed, in Riyadh time.
--   Amount  = the final client price, after any discount.
CREATE OR REPLACE FUNCTION public.get_sales_by_owner(p_year integer)
RETURNS TABLE (owner_id uuid, month integer, currency text, amount numeric, deals integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'sales'::app_role) OR public.is_admin(auth.uid())) THEN
    RAISE EXCEPTION 'Not allowed to view sales targets';
  END IF;

  RETURN QUERY
  WITH sales AS (
    SELECT
      COALESCE(l.assigned_to, fr.created_by) AS s_owner,
      COALESCE(
        fr.operator_contract_signed_at,
        (SELECT min(h.created_at) FROM public.flight_status_history h
          WHERE h.flight_id = fr.id AND h.new_status_sales = 'confirmed'),
        fr.client_contract_signed_at,
        fr.client_confirmed_at,
        fr.created_at
      ) AT TIME ZONE 'Asia/Riyadh' AS s_at,
      COALESCE((fr.pricing_breakdown->>'final_total')::numeric, q.total_price, 0) AS s_amount,
      -- Currency comes from the same place as the amount.
      upper(COALESCE(
        CASE WHEN fr.pricing_breakdown->>'final_total' IS NOT NULL
          THEN fr.pricing_breakdown->>'currency' ELSE q.currency END,
        'SAR')) AS s_currency
    FROM public.flight_requests fr
    LEFT JOIN public.leads l ON l.id = fr.lead_id
    LEFT JOIN public.quotes q ON q.id = fr.quotation_id
    WHERE fr.status_sales IN ('confirmed', 'completed')
  )
  SELECT s_owner, extract(month FROM s_at)::integer, s_currency, sum(s_amount), count(*)::integer
  FROM sales
  WHERE extract(year FROM s_at)::integer = p_year
  GROUP BY 1, 2, 3;
END;
$$;

REVOKE ALL ON FUNCTION public.get_sales_by_owner(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_sales_by_owner(integer) TO authenticated;

INSERT INTO public.page_access (page_key, label, path, enabled)
VALUES ('sales_target', 'Sales Target', '/sales-target', true)
ON CONFLICT (page_key) DO NOTHING;

-- 2026 plan, from the "2026 Yearly & Quarterly Target" document (22 Feb 2026).
-- Each person is linked to their account only when exactly one matches by
-- first name; anyone left unlinked can be linked in Settings -> Annual Target.
WITH plan(ord, name, role, percent, weights) AS (
  VALUES
    (1, 'Noora',  'Revenue anchor',    33, NULL::jsonb),
    (2, 'Mariah', 'Core',              30, NULL),
    (3, 'Mishal', 'Minor (left PFS)',   2, '[100, 0, 0, 0]'),
    (4, 'Waleed', 'Minor contributor', 20, '[0, 20, 40, 40]'),
    (5, 'Odai',   'Minor contributor', 15, NULL)
),
linked AS (
  SELECT plan.*, (
    SELECT CASE WHEN count(*) = 1 THEN min(p.user_id::text) END
    FROM public.profiles p
    WHERE lower(split_part(trim(p.full_name), ' ', 1)) = lower(plan.name)
  ) AS user_id
  FROM plan
)
INSERT INTO public.sales_targets (year, annual_target, quarter_weights, quarter_notes, members)
SELECT
  2026, 25000000, '{24,20,28,28}',
  ARRAY[
    'Strong (business + events)',
    'Transitional (Ramadan/Hajj variability)',
    'Strong (international peak, Europe/Mediterranean demand)',
    'Strong (KSA events + winter season and year-end)'
  ],
  jsonb_agg(jsonb_build_object(
    'id', gen_random_uuid(), 'user_id', user_id, 'name', name, 'role', role,
    'percent', percent, 'quarter_weights', weights
  ) ORDER BY ord)
FROM linked
ON CONFLICT (year) DO NOTHING;

-- Let the API see the new table and function straight away.
NOTIFY pgrst, 'reload schema';
