DROP POLICY IF EXISTS "Anyone reads pricing" ON public.sponsor_pricing;

REVOKE SELECT ON public.sponsor_pricing FROM anon;

CREATE POLICY "Admins read sponsor pricing"
  ON public.sponsor_pricing
  FOR SELECT
  TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE OR REPLACE FUNCTION public.get_public_sponsor_pricing()
RETURNS TABLE(
  scope public.sponsor_scope,
  unit_cents integer,
  period text,
  unit text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT scope, unit_cents, period, unit
  FROM public.sponsor_pricing;
$$;

REVOKE ALL ON FUNCTION public.get_public_sponsor_pricing() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_sponsor_pricing() TO anon, authenticated, service_role;