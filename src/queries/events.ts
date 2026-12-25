import { supabase } from "@/integrations/supabase/client";
import { safeTimeZone } from "@/lib/timezone";
import { resolveEventImage } from "@/lib/event-image";

export type CalendarEvent = {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  start_time: string;
  end_time: string;
  category: string | null;
  image_url: string | null;
  /** The coordinator's own description of the image, when they wrote one. */
  image_alt?: string | null;
  going_count: number;
  organizers: string[];
  latitude: number | null;
  longitude: number | null;
  /** IANA zone the event is scheduled in (spec 03) -- what "6pm" means on
   *  the coordinator's own calendar, not the viewer's browser zone. */
  timezone: string;
  /** Spec 05 (timeline view)'s optional group-by-venue toggle. */
  venue_id: string | null;
  venue_name: string | null;
  /** The coordinator's own highlight; unrelated to sponsored placements. */
  is_featured?: boolean;
  /** Area/neighborhood from the coordinator's own list. */
  sub_area?: string | null;
};

export type EventFilters = {
  /** ISO string — only events ending at/after this moment */
  from?: string | null;
  /** ISO string — only events starting at/before this moment */
  to?: string | null;
  category?: string | null;
  /** free text over title/description/location */
  q?: string | null;
  /** substring match on location */
  location?: string | null;
  organizer?: string | null;
  /** Restrict to one coordinator's events. Drives per-coordinator pages and embeds. */
  coordinator?: string | null;
  /** Leave out demo/test events. Every public listing sets this. */
  excludeDemo?: boolean;
  limit?: number;
};

/* ---------- geo helpers ---------- */
export const RADIUS_OPTIONS = [5, 10, 25, 50] as const;

export function distanceMiles(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
): number {
  const R = 3958.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export type GeocodeResult = { label: string; latitude: number; longitude: number };

/** Geocode a free-form address or ZIP code (OpenStreetMap Nominatim). */
export async function geocodeAddress(input: string): Promise<GeocodeResult | null> {
  const q = input.trim().slice(0, 200);
  if (!q) return null;
  const { geocodeServer } = await import("@/lib/geocode.functions");
  return geocodeServer({ data: { q } });
}

const sel = (s: string): string => s;

/**
 * Single source of truth for calendar event reads.
 * All views (Month / Week / Day / List / Agenda) go through this.
 */
export async function fetchEvents(filters: EventFilters = {}): Promise<CalendarEvent[]> {
  const limit = filters.limit ?? 300;
  let q = supabase
    .from("events")
    .select(sel("id, title, description, location, start_time, end_time, category, timezone, venue_id, is_featured, sub_area"))
    .eq("status", "approved")
    // Unlisted events are omitted from every listing surface (spec 04) --
    // this is the single shared query behind Month/Week/Day/List/Agenda/
    // Summary/Photo, the public coordinator page, the embed endpoint, and
    // /events. Reachable only by direct link/invitation, not by browsing.
    // biome-ignore lint/suspicious/noExplicitAny: visibility not yet in generated types
    .eq("visibility" as any, "public")
    .order("start_time", { ascending: true })
    .limit(limit);

  if (filters.from) q = q.gte("end_time", filters.from);
  if (filters.to) q = q.lte("start_time", filters.to);
  if (filters.category) q = q.eq("category", filters.category as never);
  if (filters.coordinator) q = q.eq("coordinator_id", filters.coordinator);
  if (filters.excludeDemo) q = q.eq("is_demo", false);
  if (filters.location) q = q.ilike("location", `%${filters.location.replace(/[%,]/g, "")}%`);

  type Row = {
    id: string;
    title: string;
    description: string | null;
    location: string | null;
    start_time: string;
    end_time: string;
    category: string | null;
    timezone: string | null;
    venue_id: string | null;
    is_featured: boolean | null;
    sub_area: string | null;
  };
  const { data: rows, error } = await q.returns<Row[]>();
  if (error) throw new Error(error.message);
  const base = rows ?? [];
  const ids = base.map((r) => r.id);
  const venueIds = [...new Set(base.map((r) => r.venue_id).filter((v): v is string => !!v))];
  const [enriched, venueNames] = await Promise.all([enrich(ids), venueNameMap(venueIds)]);

  let out: CalendarEvent[] = base.map((r) => ({
    ...r,
    timezone: safeTimeZone(r.timezone),
    is_featured: r.is_featured === true,
    sub_area: r.sub_area ?? null,
    image_url: enriched.images.get(r.id) ?? null,
    image_alt: enriched.alts.get(r.id) ?? null,
    going_count: enriched.counts.get(r.id) ?? 0,
    organizers: enriched.organizers.get(r.id) ?? [],
    latitude: enriched.coords.get(r.id)?.lat ?? null,
    longitude: enriched.coords.get(r.id)?.lng ?? null,
    venue_name: r.venue_id ? (venueNames.get(r.venue_id) ?? null) : null,
  }));

  const text = filters.q?.trim().toLowerCase();
  if (text) {
    out = out.filter((e) =>
      `${e.title} ${e.description ?? ""} ${e.location ?? ""}`.toLowerCase().includes(text),
    );
  }
  if (filters.organizer) {
    out = out.filter((e) => e.organizers.includes(filters.organizer as string));
  }
  return out;
}

/** Events the signed-in user is registered for (RSVP going/interested). */
export async function fetchMyEvents(filters: EventFilters = {}): Promise<
  (CalendarEvent & { rsvp_status: string })[]
> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id;
  if (!userId) return [];

  const { data: rsvps, error } = await supabase
    .from("event_rsvps")
    .select("event_id, status")
    .eq("user_id", userId)
    .neq("status", "declined");
  if (error) throw new Error(error.message);
  const statusById = new Map((rsvps ?? []).map((r) => [r.event_id, r.status as string]));
  if (statusById.size === 0) return [];

  const all = await fetchEvents({ ...filters, limit: filters.limit ?? 500 });
  return all
    .filter((e) => statusById.has(e.id))
    .map((e) => ({ ...e, rsvp_status: statusById.get(e.id) as string }));
}

async function enrich(ids: string[]) {
  const images = new Map<string, string | null>();
  const alts = new Map<string, string>();
  const counts = new Map<string, number>();
  const organizers = new Map<string, string[]>();
  const coords = new Map<string, { lat: number; lng: number }>();
  if (!ids.length) return { images, alts, counts, organizers, coords };

  const [detailsRes, rsvpRes, orgRes, locRes, photoRes] = await Promise.all([
    supabase.from("event_details").select("event_id, landscape_image_url, portrait_image_url, metadata").in("event_id", ids),
    // event_rsvps' own RLS only lets a caller read their own row (or an
    // event's staff/admin see everyone's), so a direct count here read as zero
    // for almost every visitor -- including signed-in attendees who are not
    // staff -- on the "going" badge shown across every calendar view. This RPC
    // returns the true aggregate for many events in one call, without exposing
    // who is attending any of them.
    // biome-ignore lint/suspicious/noExplicitAny: RPC not in generated types yet
    (supabase as any).rpc("get_event_rsvp_counts_bulk", { p_event_ids: ids }),
    supabase.from("event_organizers").select("event_id, organizers(name)").in("event_id", ids),
    supabase.from("event_locations").select("event_id, latitude, longitude").in("event_id", ids),
    supabase.from("event_photos").select("event_id, photo_url, caption").in("event_id", ids).order("created_at", { ascending: false }),
  ]);

  for (const d of detailsRes.data ?? []) {
    // Uploaded photos are rewritten to the app's own photo address here, once,
    // so every card, feed and embed downstream gets a loadable address.
    images.set(d.event_id, resolveEventImage(d.landscape_image_url ?? d.portrait_image_url));
    const alt = (d.metadata as { image_alt_text?: unknown } | null)?.image_alt_text;
    if (typeof alt === "string" && alt.trim()) alts.set(d.event_id, alt.trim());
  }
  // No cover? An approved event's gallery photo can still illustrate its card.
  // Only ids already returned by the public events query are enriched here.
  for (const p of photoRes.data ?? []) {
    if (images.get(p.event_id)) continue;
    const image = resolveEventImage(p.photo_url);
    if (!image) continue;
    images.set(p.event_id, image);
    if (p.caption?.trim()) alts.set(p.event_id, p.caption.trim());
  }
  for (const r of (rsvpRes.data ?? []) as { event_id: string; going: number }[]) {
    counts.set(r.event_id, r.going);
  }
  for (const o of (orgRes.data ?? []) as { event_id: string; organizers: { name: string } | null }[]) {
    if (!o.organizers?.name) continue;
    organizers.set(o.event_id, [...(organizers.get(o.event_id) ?? []), o.organizers.name]);
  }
  for (const l of locRes.data ?? []) {
    if (l.latitude == null || l.longitude == null) continue;
    coords.set(l.event_id, { lat: Number(l.latitude), lng: Number(l.longitude) });
  }
  return { images, alts, counts, organizers, coords };
}

/** Bulk venue-name lookup for spec 05's timeline group-by-venue toggle.
 *  Keyed by venue id, not event id -- several events commonly share one
 *  venue, so this is one query for the distinct set rather than one per
 *  event. */
async function venueNameMap(venueIds: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (!venueIds.length) return names;
  const { data } = await supabase.from("venues").select("id, name").in("id", venueIds);
  for (const v of data ?? []) names.set(v.id, v.name);
  return names;
}

export type NearbyEvent = {
  id: string;
  title: string;
  coordinator_id: string;
  start_time: string;
  location: string | null;
  category: string | null;
  distance_meters: number;
};

/**
 * Other coordinators' approved events near a point, via the search_events_nearby
 * RPC. Used for the opt-in "also happening nearby" cross-promotion on a
 * coordinator's own public calendar -- deliberately excludes that
 * coordinator's own events, since the calendar already shows those.
 */
export async function fetchNearbyEvents(opts: {
  lat: number;
  lng: number;
  radiusMiles?: number;
  excludeCoordinator: string;
  limit?: number;
}): Promise<NearbyEvent[]> {
  const radiusMeters = (opts.radiusMiles ?? 25) * 1609.34;
  // biome-ignore lint/suspicious/noExplicitAny: RPC not in generated types yet
  const { data, error } = await (supabase as any).rpc("search_events_nearby", {
    _lat: opts.lat,
    _lng: opts.lng,
    _radius_meters: radiusMeters,
    _limit: (opts.limit ?? 6) + 20, // headroom since the caller's own events get filtered out below
  });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as NearbyEvent[];
  return rows
    .filter((r) => r.coordinator_id !== opts.excludeCoordinator)
    .slice(0, opts.limit ?? 6);
}

/* ---------- shared date helpers used by the views ---------- */
// Moved to lib/event-dates.ts (pure, unit-testable, and evaluated on each
// event's own wall clock -- see that module's header). Re-exported so every
// existing `from "@/queries/events"` import keeps working unchanged.
export {
  addDays,
  eventWall,
  fmtDateRange,
  fmtEventDate,
  fmtTime,
  isMultiDay,
  occupiesDates,
  occupiesDay,
  sameDay,
  startOfDay,
  startOfWeek,
} from "@/lib/event-dates";
