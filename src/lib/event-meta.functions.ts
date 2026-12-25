import { resolveEventImage } from "@/lib/event-image";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { normalizeHost } from "@/lib/custom-domain";
import { calendarOrigin } from "@/lib/site-host";

/** Just enough to render <head> and JSON-LD for a public event page --
 *  deliberately separate from the rich client-side fetch events.$id.tsx
 *  already does (RLS-respecting, RPC-heavy) so that fetch's behavior is
 *  untouched. Uses the plain anon client, same as that fetch and
 *  fetchEvents/listLiveCoordinators -- an approved, public event's title/
 *  time/location is already readable by anyone, so there's no reason for
 *  this to run as service-role. Returns nothing for an event that isn't
 *  public/approved, the same thing an anonymous visitor would see anyway,
 *  just available during SSR for crawlers. */
export const getEventMeta = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    // biome-ignore lint/suspicious/noExplicitAny: extended columns not yet in generated types
    const sb = supabase as any;
    const { data: ev } = await sb
      .from("events")
      .select(
        "id, title, description, location, start_time, end_time, category, status, visibility, coordinator_id",
      )
      .eq("id", data.id)
      .maybeSingle();
    if (!ev || ev.status !== "approved" || (ev.visibility ?? "public") !== "public") return null;

    const [{ data: details }, { data: profile }, { data: photo }] = await Promise.all([
      sb
        .from("event_details")
        .select("landscape_image_url, portrait_image_url, metadata")
        .eq("event_id", data.id)
        .maybeSingle(),
      sb.from("profiles").select("display_name").eq("id", ev.coordinator_id).maybeSingle(),
      sb.from("event_photos").select("photo_url, caption").eq("event_id", data.id)
        .order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);

    // The calendar this event belongs to: its name, address and demo flag.
    const { data: metaRows } = await sb.rpc("get_calendar_public_meta", { p_slug: null, p_coordinator_id: ev.coordinator_id });
    const cal = ((metaRows as Record<string, unknown>[] | null) ?? [])[0] ?? null;
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const host = normalizeHost(getRequestHeader("x-forwarded-host") ?? getRequestHeader("host"));
    const platformOrigin = (process.env.PUBLIC_SITE_URL ?? "").replace(/\/+$/, "");
    const calendar = cal && typeof cal["slug"] === "string"
      ? {
          slug: cal["slug"] as string,
          name: ((cal["company_name"] as string | null) || (cal["slug"] as string)),
          isDemo: cal["is_demo"] === true,
          origin: calendarOrigin({ customDomain: cal["custom_domain"] as string | null, host, platformOrigin }),
        }
      : null;

    return {
      calendar,
      id: ev.id as string,
      title: ev.title as string,
      description: (ev.description as string | null) ?? null,
      location: (ev.location as string | null) ?? null,
      start_time: ev.start_time as string,
      end_time: ev.end_time as string,
      category: (ev.category as string | null) ?? null,
      coordinatorName: calendar?.name ?? (profile?.display_name as string | null) ?? null,
      // Uploaded photos resolve to the app's own photo address; share cards
      // need it absolute.
      image: resolveEventImage(
        (details?.landscape_image_url ?? details?.portrait_image_url ?? photo?.photo_url ?? null) as string | null,
        (process.env.PUBLIC_SITE_URL ?? "").replace(/\/+$/, ""),
      ),
      imageAlt: ((details?.metadata as { image_alt_text?: string } | null)?.image_alt_text as
        | string
        | undefined) ?? photo?.caption ?? null,
    };
  });
