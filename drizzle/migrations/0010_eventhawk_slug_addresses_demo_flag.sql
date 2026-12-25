ALTER TABLE public.coordinator_profiles
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS slug_aliases text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.coordinator_profiles.is_demo IS 'Test/demo calendar: excluded from public lists and sitemaps, and noindexed.';
COMMENT ON COLUMN public.coordinator_profiles.slug_aliases IS 'Former slugs that still resolve to this calendar.';

CREATE OR REPLACE FUNCTION public.get_public_coordinator_profile(p_slug text)
 RETURNS TABLE(coordinator_id uuid, slug text, company_name text, description text, logo_url text, favicon_url text, primary_color text, secondary_color text, show_nearby_events boolean, custom_css text, header_image_url text, page_layout text, hero_tagline text, hero_video_url text, show_newsletter_signup boolean, sub_areas text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT cp.coordinator_id, cp.slug, cp.company_name, cp.description,
         cp.logo_url, cp.favicon_url, cp.primary_color, cp.secondary_color,
         cp.show_nearby_events, cp.custom_css, cp.header_image_url,
         cp.page_layout, cp.hero_tagline, cp.hero_video_url,
         cp.show_newsletter_signup, cp.sub_areas
  FROM public.coordinator_profiles cp
  WHERE (cp.slug = p_slug OR p_slug = ANY(cp.slug_aliases))
    AND cp.setup_completed_at IS NOT NULL
  ORDER BY (cp.slug = p_slug) DESC
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_coordinator_list()
 RETURNS TABLE(slug text, company_name text, logo_url text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT cp.slug, cp.company_name, cp.logo_url
  FROM public.coordinator_profiles cp
  WHERE cp.setup_completed_at IS NOT NULL
    AND cp.slug IS NOT NULL AND cp.slug <> ''
    AND NOT cp.is_demo
  ORDER BY cp.company_name NULLS LAST, cp.slug;
$function$;

CREATE OR REPLACE FUNCTION public.is_slug_available(_slug text, _coordinator_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.coordinator_profiles
    WHERE (lower(slug) = lower(_slug) OR lower(_slug) = ANY(slug_aliases))
      AND (_coordinator_id IS NULL OR coordinator_id <> _coordinator_id)
  );
$function$;

CREATE OR REPLACE FUNCTION public.get_calendar_public_meta(p_slug text DEFAULT NULL, p_coordinator_id uuid DEFAULT NULL)
 RETURNS TABLE(coordinator_id uuid, slug text, company_name text, custom_domain text, is_demo boolean, logo_url text, primary_color text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT cp.coordinator_id, cp.slug, cp.company_name, NULLIF(cp.custom_domain, ''), cp.is_demo,
         cp.logo_url, cp.primary_color
  FROM public.coordinator_profiles cp
  WHERE cp.setup_completed_at IS NOT NULL
    AND cp.slug IS NOT NULL AND cp.slug <> ''
    AND (
      (p_slug IS NOT NULL AND (cp.slug = lower(p_slug) OR lower(p_slug) = ANY(cp.slug_aliases)))
      OR (p_coordinator_id IS NOT NULL AND cp.coordinator_id = p_coordinator_id)
    )
  ORDER BY (cp.slug = lower(p_slug)) DESC NULLS LAST
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_calendar_directory()
 RETURNS TABLE(coordinator_id uuid, slug text, company_name text, logo_url text, custom_domain text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT cp.coordinator_id, cp.slug, cp.company_name, cp.logo_url, NULLIF(cp.custom_domain, '')
  FROM public.coordinator_profiles cp
  WHERE cp.setup_completed_at IS NOT NULL
    AND cp.slug IS NOT NULL AND cp.slug <> ''
    AND NOT cp.is_demo
  ORDER BY cp.company_name NULLS LAST, cp.slug;
$function$;

GRANT EXECUTE ON FUNCTION public.get_calendar_public_meta(text, uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_calendar_directory() TO anon, authenticated, service_role;

UPDATE public.coordinator_profiles
   SET slug = 'dothantoday', slug_aliases = ARRAY['jaco-today'], custom_domain = 'dothantoday.com'
 WHERE coordinator_id = '69a8177c-6290-44a9-abc4-c50a05ec084b' AND slug = 'jaco-today';

UPDATE public.coordinator_profiles
   SET is_demo = true
 WHERE coordinator_id = '0b6772ce-b992-4874-9424-171db38e840b';