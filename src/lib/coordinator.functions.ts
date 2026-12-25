import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { normalizeHost } from "@/lib/custom-domain";
import { calendarOrigin, classifyHost, slugPathRedirect } from "@/lib/site-host";

export type PageLayout = "classic" | "immersive";

/** The public face of a coordinator. Deliberately excludes contact_email,
 *  setup state and anything else a visitor has no business seeing. */
export type PublicCoordinator = {
  coordinator_id: string;
  slug: string;
  company_name: string | null;
  description: string | null;
  logo_url: string | null;
  favicon_url: string | null;
  primary_color: string;
  secondary_color: string;
  show_nearby_events: boolean;
  /** Already sanitized on write (see sanitizeCustomCss); safe to inject
   *  directly into a <style> tag on the public calendar and the embed. */
  custom_css: string | null;
  /** Background behind the header, 1920x480 (4:1) recommended. Null means
   *  render the color-gradient header, same as before this existed. */
  header_image_url: string | null;
  /** Opt-in presentation of /c/$slug. "classic" is what every calendar had
   *  before layouts existed, and what any calendar that never chooses keeps. */
  page_layout: PageLayout;
  /** Short accent line shown above the name in the immersive layout. */
  hero_tagline: string | null;
  /** https link to a short looping video behind the immersive hero. */
  hero_video_url: string | null;
  /** Shows the newsletter sign-up on this calendar's page. Off by default. */
  show_newsletter_signup: boolean;
  /** Coordinator-defined areas/neighborhoods events can be tagged with. */
  sub_areas: string[];
};

/** Fills in the presentation fields for rows that predate them (and for any
 *  backend that has not applied the migration), so a missing column can only
 *  ever mean "classic, nothing extra". */
function toPublicCoordinator(row: Partial<PublicCoordinator> | undefined): PublicCoordinator | null {
  if (!row || !row.coordinator_id || !row.slug) return null;
  return {
    coordinator_id: row.coordinator_id,
    slug: row.slug,
    company_name: row.company_name ?? null,
    description: row.description ?? null,
    logo_url: row.logo_url ?? null,
    favicon_url: row.favicon_url ?? null,
    primary_color: row.primary_color ?? "#f97316",
    secondary_color: row.secondary_color ?? "#06b6d4",
    show_nearby_events: row.show_nearby_events ?? true,
    custom_css: row.custom_css ?? null,
    header_image_url: row.header_image_url ?? null,
    page_layout: row.page_layout === "immersive" ? "immersive" : "classic",
    hero_tagline: row.hero_tagline ?? null,
    hero_video_url: row.hero_video_url ?? null,
    show_newsletter_signup: row.show_newsletter_signup === true,
    sub_areas: Array.isArray(row.sub_areas) ? row.sub_areas : [],
  };
}

// Same shape onboarding validates against, so a slug that can be claimed is a
// slug that can be resolved.
const slugSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/),
});

/**
 * Resolve a coordinator's public profile by slug.
 *
 * Goes through get_public_coordinator_profile() rather than selecting the
 * table. Production does not grant anon SELECT on coordinator_profiles -- the
 * repo's migrations say it does and the live database disagrees -- so a direct
 * select 404s every anonymous visitor. Granting the table would fix that and
 * overshare: RLS filters rows, not columns, so anon would also read
 * contact_email and custom_domain on every live profile.
 *
 * The function also enforces setup_completed_at IS NOT NULL, so a half-finished
 * onboarding is invisible by construction rather than by our remembering to
 * filter for it.
 */
export const getPublicCoordinator = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => slugSchema.parse(d))
  .handler(async ({ data }): Promise<PublicCoordinator | null> => {
    // biome-ignore lint/suspicious/noExplicitAny: RPC not in generated types yet
    const { data: rows, error } = await (supabase as any).rpc(
      "get_public_coordinator_profile",
      { p_slug: data.slug },
    );

    if (error) {
      console.error("getPublicCoordinator error", error);
      return null;
    }
    return toPublicCoordinator(((rows as Partial<PublicCoordinator>[] | null) ?? [])[0]);
  });

export type PublicCoordinatorListing = {
  slug: string;
  company_name: string | null;
  logo_url: string | null;
};

/** Every live coordinator, for the "which community is this for?" picker on
 *  /submit-event when it isn't reached with a slug already in hand. */
export const listLiveCoordinators = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicCoordinatorListing[]> => {
    // biome-ignore lint/suspicious/noExplicitAny: RPC not in generated types yet
    const { data, error } = await (supabase as any).rpc("get_public_coordinator_list");
    if (error) {
      console.error("listLiveCoordinators error", error);
      return [];
    }
    return (data as PublicCoordinatorListing[] | null) ?? [];
  },
);

/**
 * The one community a white-labeled deployment belongs to, when the operator
 * has set DEFAULT_COORDINATOR_SLUG. /submit-event uses it to lock the
 * community picker instead of listing every community on the platform -- one
 * community's visitors should never see another community's name. Returns
 * null when unset (the multi-community network home keeps the full picker).
 */
export const getSiteCoordinator = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicCoordinator | null> => {
    const slug = process.env.DEFAULT_COORDINATOR_SLUG?.trim();
    if (!slug) return null;
    const parsed = slugSchema.safeParse({ slug });
    if (!parsed.success) return null;
    // biome-ignore lint/suspicious/noExplicitAny: RPC not in generated types yet
    const { data: rows, error } = await (supabase as any).rpc("get_public_coordinator_profile", {
      p_slug: parsed.data.slug,
    });
    if (error) {
      console.error("getSiteCoordinator error", error);
      return null;
    }
    return toPublicCoordinator(((rows as Partial<PublicCoordinator>[] | null) ?? [])[0]);
  },
);

async function requestHost(): Promise<string | null> {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  return normalizeHost(getRequestHeader("x-forwarded-host") ?? getRequestHeader("host"));
}

export type CalendarAddress = {
  coordinator_id: string;
  slug: string;
  name: string;
  custom_domain: string | null;
  is_demo: boolean;
  /** Origin for canonical links: the calendar's own domain when it has one. */
  origin: string;
  /** Set when a platform path should send the visitor to the calendar's own domain. */
  redirect: string | null;
};

async function lookupAddress(
  args: { slug?: string; coordinatorId?: string },
  host: string | null,
): Promise<CalendarAddress | null> {
  // biome-ignore lint/suspicious/noExplicitAny: RPC not in generated types yet
  const { data, error } = await (supabase as any).rpc("get_calendar_public_meta", {
    p_slug: args.slug ?? null,
    p_coordinator_id: args.coordinatorId ?? null,
  });
  if (error) {
    console.error("lookupAddress error", error);
    return null;
  }
  const row = ((data as Record<string, unknown>[] | null) ?? [])[0];
  if (!row || typeof row["slug"] !== "string") return null;
  const customDomain = typeof row["custom_domain"] === "string" && row["custom_domain"] ? (row["custom_domain"] as string) : null;
  return {
    coordinator_id: String(row["coordinator_id"]),
    slug: row["slug"] as string,
    name: (row["company_name"] as string | null) || (row["slug"] as string),
    custom_domain: customDomain,
    is_demo: row["is_demo"] === true,
    origin: calendarOrigin({ customDomain, host, platformOrigin: (process.env.PUBLIC_SITE_URL ?? "").replace(/\/+$/, "") }),
    redirect: slugPathRedirect({ customDomain, host }),
  };
}

const addressSchema = z
  .object({ slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{1,40}$/).optional(), coordinatorId: z.string().uuid().optional() })
  .refine((d) => !!d.slug || !!d.coordinatorId);

/** A calendar's public address: its slug, own domain and demo flag. */
export const getCalendarAddress = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => addressSchema.parse(d))
  .handler(async ({ data }): Promise<CalendarAddress | null> => {
    const args: { slug?: string; coordinatorId?: string } = {};
    if (data.slug) args.slug = data.slug;
    if (data.coordinatorId) args.coordinatorId = data.coordinatorId;
    return lookupAddress(args, await requestHost());
  });

export type CalendarDirectoryEntry = {
  coordinator_id: string;
  slug: string;
  company_name: string | null;
  logo_url: string | null;
  custom_domain: string | null;
};

/** Every live, non-demo calendar with its public address. */
export const listCalendarDirectory = createServerFn({ method: "GET" }).handler(
  async (): Promise<CalendarDirectoryEntry[]> => {
    // biome-ignore lint/suspicious/noExplicitAny: RPC not in generated types yet
    const { data, error } = await (supabase as any).rpc("get_public_calendar_directory");
    if (error) {
      console.error("listCalendarDirectory error", error);
      return [];
    }
    return (data as CalendarDirectoryEntry[] | null) ?? [];
  },
);

async function hostSlug(host: string | null): Promise<string | null> {
  const kind = classifyHost(host);
  if (kind.kind === "platform") return null;
  if (kind.kind === "subdomain") return (await lookupAddress({ slug: kind.slug }, host))?.slug ?? null;
  // biome-ignore lint/suspicious/noExplicitAny: RPC not in generated types yet
  const { data, error } = await (supabase as any).rpc("get_coordinator_slug_by_domain", { p_host: kind.host });
  if (error) {
    console.error("hostSlug error", error);
    return null;
  }
  const slug = typeof data === "string" ? data : null;
  return slug && slugSchema.safeParse({ slug }).success ? slug : null;
}

/**
 * The calendar this request's host name belongs to: a calendar's own domain
 * (coordinator_profiles.custom_domain) or a platform subdomain. Platform and
 * hosting hosts never resolve, whatever a profile claims.
 */
export const getHostCoordinatorSlug = createServerFn({ method: "GET" }).handler(
  async (): Promise<string | null> => hostSlug(await requestHost()),
);
