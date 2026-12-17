ALTER TABLE public.coordinator_profiles
  ADD COLUMN IF NOT EXISTS page_layout text NOT NULL DEFAULT 'classic',
  ADD COLUMN IF NOT EXISTS hero_tagline text,
  ADD COLUMN IF NOT EXISTS hero_video_url text,
  ADD COLUMN IF NOT EXISTS show_newsletter_signup boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sub_areas text[] NOT NULL DEFAULT '{}';

ALTER TABLE public.coordinator_profiles
  ADD CONSTRAINT coordinator_profiles_page_layout_check CHECK (page_layout IN ('classic', 'immersive')),
  ADD CONSTRAINT coordinator_profiles_hero_tagline_len CHECK (hero_tagline IS NULL OR char_length(hero_tagline) <= 80),
  ADD CONSTRAINT coordinator_profiles_hero_video_https CHECK (hero_video_url IS NULL OR hero_video_url ~* '^https://'),
  ADD CONSTRAINT coordinator_profiles_sub_areas_max CHECK (cardinality(sub_areas) <= 40);

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sub_area text;

ALTER TABLE public.events
  ADD CONSTRAINT events_sub_area_len CHECK (sub_area IS NULL OR char_length(sub_area) BETWEEN 1 AND 60);

CREATE INDEX IF NOT EXISTS idx_events_coordinator_sub_area
  ON public.events (coordinator_id, sub_area) WHERE sub_area IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_events_coordinator_featured
  ON public.events (coordinator_id, start_time) WHERE is_featured;

-- One domain, one calendar.
CREATE UNIQUE INDEX IF NOT EXISTS coordinator_profiles_custom_domain_key
  ON public.coordinator_profiles (lower(custom_domain))
  WHERE custom_domain IS NOT NULL AND custom_domain <> '';

-- Return type changes, so the function has to be dropped and recreated.
DROP FUNCTION IF EXISTS public.get_public_coordinator_profile(text);
CREATE FUNCTION public.get_public_coordinator_profile(p_slug text)
RETURNS TABLE(
  coordinator_id uuid, slug text, company_name text, description text,
  logo_url text, favicon_url text, primary_color text, secondary_color text,
  show_nearby_events boolean, custom_css text, header_image_url text,
  page_layout text, hero_tagline text, hero_video_url text,
  show_newsletter_signup boolean, sub_areas text[]
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT cp.coordinator_id, cp.slug, cp.company_name, cp.description,
         cp.logo_url, cp.favicon_url, cp.primary_color, cp.secondary_color,
         cp.show_nearby_events, cp.custom_css, cp.header_image_url,
         cp.page_layout, cp.hero_tagline, cp.hero_video_url,
         cp.show_newsletter_signup, cp.sub_areas
  FROM public.coordinator_profiles cp
  WHERE cp.slug = p_slug AND cp.setup_completed_at IS NOT NULL
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.get_public_coordinator_profile(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_coordinator_profile(text) TO anon, authenticated, service_role;

-- Which live calendar, if any, a request's host name belongs to. Returns only
-- the slug; "www." is treated as the same site.
CREATE OR REPLACE FUNCTION public.get_coordinator_slug_by_domain(p_host text)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT cp.slug
  FROM public.coordinator_profiles cp
  WHERE cp.custom_domain IS NOT NULL AND cp.custom_domain <> ''
    AND cp.setup_completed_at IS NOT NULL
    AND cp.slug IS NOT NULL AND cp.slug <> ''
    AND regexp_replace(lower(cp.custom_domain), '^www\.', '')
        = regexp_replace(lower(trim(p_host)), '^www\.', '')
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.get_coordinator_slug_by_domain(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_coordinator_slug_by_domain(text) TO anon, authenticated, service_role;