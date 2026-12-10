-- Senior Operations approves and downloads Flight Briefings, which now print
-- the company logo uploaded in Admin Settings (system_settings key
-- 'company_logo'). The "Staff can view settings" policy only covered sales,
-- operations and admins, so senior_operations silently got the built-in
-- logo (and default quotation wording). Read-only; writes stay admin-only.
DROP POLICY IF EXISTS "Staff can view settings" ON public.system_settings;
CREATE POLICY "Staff can view settings"
ON public.system_settings FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'sales'::app_role)
  OR public.has_role(auth.uid(), 'operations'::app_role)
  OR public.has_role(auth.uid(), 'senior_operations'::app_role)
  OR public.is_admin(auth.uid())
);
