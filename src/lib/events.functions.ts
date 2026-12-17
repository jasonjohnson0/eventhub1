import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ianaTimeZone } from "@/lib/timezone-schema";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { CATEGORIES } from "@/lib/categories";

const isoDate = z.string().datetime({ offset: true });

/** Spec 08: shared by deleteMyEvent and adminRemoveEvent -- both cancel an
 *  event the same way, so both fire the same notification the same way. */
export async function notifyEventCancelled(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  eventId: string,
  ev: { title: string; coordinator_id: string },
  refundedCount: number,
): Promise<void> {
  // biome-ignore lint/suspicious/noExplicitAny: RPC not in generated types yet
  const { data: counts } = await (supabase as any).rpc("get_event_rsvp_counts", {
    p_event_id: eventId,
  });
  const going = (counts as { going: number }[] | null)?.[0]?.going ?? 0;
  const { notifyCoordinator } = await import("@/lib/chat-notify.server");
  void notifyCoordinator(
    ev.coordinator_id,
    "event_cancelled",
    `"${ev.title}" was cancelled. ${going} RSVPs, ${refundedCount} paid tickets refunded.`,
  );
}

export const listMyEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // Coordinator sees events they own, plus events of coordinators whose staff they are.
    const { data: staff } = await context.supabase
      .from("workspace_staff")
      .select("coordinator_id")
      .eq("staff_user_id", context.userId)
      .not("accepted_at", "is", null);
    const coordinatorIds = [context.userId, ...(staff ?? []).map((s) => s.coordinator_id)];
    const columns =
      "id, title, description, location, start_time, end_time, status, coordinator_id, category, tags, series_id, timezone";
    // Only own/workspace events (any status except removed). Other calendars'
    // events must not appear in a coordinator's own calendar.
    const owned = await context.supabase
      .from("events")
      .select(columns)
      .in("coordinator_id", coordinatorIds)
      .neq("status", "removed");
    if (owned.error) throw new Error(owned.error.message);
    const byId = new Map<string, NonNullable<typeof owned.data>[number]>();
    for (const row of owned.data ?? []) byId.set(row.id, row);
    return [...byId.values()].sort(
      (a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime(),
    );
  });

export const createEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        title: z.string().min(1).max(200),
        description: z.string().max(4000).optional().nullable(),
        location: z.string().max(300).optional().nullable(),
        start_time: isoDate,
        end_time: isoDate,
        category: z
          .enum(CATEGORIES)
          .default("other"),
        tags: z.array(z.string().min(1).max(40)).max(20).default([]),
        latitude: z.number().min(-90).max(90).optional().nullable(),
        longitude: z.number().min(-180).max(180).optional().nullable(),
        event_format: z.enum(["in_person", "virtual", "hybrid"]).default("in_person"),
        virtual_link: z.string().url().max(500).optional().nullable(),
        livestream_provider: z.enum(["zoom", "google_meet", "youtube", "none"]).default("none"),
        landscape_image_url: z.string().trim().url().max(1000).optional().nullable(),
        image_alt_text: z.string().trim().max(300).optional().nullable(),
        // No enum here: the DB trigger falls back to the coordinator's own
        // profile timezone (or America/Chicago) when this is left unset, and
        // rejecting an unrecognized IANA name at write time isn't spec 03's
        // contract -- display code falls back to UTC instead. See
        // events_default_timezone() in the spec 03 migration.
        timezone: ianaTimeZone.optional(),
        // Coordinator-only creation path (this server fn), never exposed on
        // /submit-event -- public submitters cannot hide an event from the
        // coordinator's own calendar (spec 04, F4).
        visibility: z.enum(["public", "unlisted", "private"]).default("public"),
        // The coordinator's own highlight -- never a paid placement -- and an
        // optional area from their own list.
        is_featured: z.boolean().default(false),
        sub_area: z.string().trim().max(60).optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const nowIso = new Date().toISOString();
    const { data: activeBans } = await context.supabase
      .from("bans")
      .select("id, reason, expires_at")
      .eq("scope", "user")
      .eq("target_user_id", context.userId)
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .limit(1);
    if (activeBans && activeBans.length > 0) {
      throw new Error(
        `You are banned from creating events: ${activeBans[0].reason ?? "no reason provided"}`,
      );
    }
    const { data: row, error } = await context.supabase
      .from("events")
      .insert({
        coordinator_id: context.userId,
        title: data.title,
        description: data.description ?? null,
        location: data.location ?? null,
        start_time: data.start_time,
        end_time: data.end_time,
        status: "approved",
        category: data.category,
        tags: data.tags,
        // biome-ignore lint/suspicious/noExplicitAny: new columns not yet in generated types
        ...({
          event_format: data.event_format,
          virtual_link: data.event_format === "in_person" ? null : (data.virtual_link ?? null),
          livestream_provider:
            data.event_format === "in_person" ? "none" : data.livestream_provider,
          timezone: data.timezone,
          visibility: data.visibility,
          is_featured: data.is_featured,
          sub_area: data.sub_area || null,
        } as any),
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    if (data.latitude != null && data.longitude != null && data.location) {
      await context.supabase.from("event_locations").upsert(
        {
          event_id: row.id,
          location_name: data.location,
          latitude: data.latitude,
          longitude: data.longitude,
        },
        { onConflict: "event_id" },
      );
    }
    if (data.landscape_image_url) {
      await context.supabase.from("event_details").upsert(
        {
          event_id: row.id,
          landscape_image_url: data.landscape_image_url,
          metadata: data.image_alt_text ? { image_alt_text: data.image_alt_text } : {},
        },
        { onConflict: "event_id" },
      );
    }
    return row;
  });

/** Set (or clear) an event's header image -- available at creation and, since
 *  a coordinator's first pick isn't always their last, at any point after. */
export const updateEventCoverImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        event_id: z.string().uuid(),
        landscape_image_url: z.string().trim().url().max(1000).optional().nullable(),
        // Optional, but there was no way to set one at all before this --
        // same "no server-side way to describe an event image" gap the
        // submission form had.
        image_alt_text: z.string().trim().max(300).optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertEventAccess(context.supabase, context.userId, data.event_id);
    const { error } = await context.supabase.from("event_details").upsert(
      {
        event_id: data.event_id,
        landscape_image_url: data.landscape_image_url ?? null,
        metadata: data.image_alt_text ? { image_alt_text: data.image_alt_text } : {},
      },
      { onConflict: "event_id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Confirms the caller owns (or staffs) the event's coordinator workspace,
 *  and returns its coordinator_id. Shared by every event mutation below that
 *  isn't already scoped some other way. */
async function assertEventAccess(
  // biome-ignore lint/suspicious/noExplicitAny: context.supabase's generic client type
  supabase: any,
  userId: string,
  eventId: string,
): Promise<string> {
  const { data: event, error } = await supabase
    .from("events")
    .select("coordinator_id")
    .eq("id", eventId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!event) throw new Error("Event not found");
  const { data: isMember } = await supabase.rpc("is_workspace_member", {
    _user_id: userId,
    _coord_id: event.coordinator_id,
  });
  if (!isMember) throw new Error("Not authorized to manage this event");
  return event.coordinator_id as string;
}

/** Corrects a mistake on an already-created event -- a typo in the title, a
 *  wrong address, the wrong category. Anything not passed is left alone. */
export const updateEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        event_id: z.string().uuid(),
        title: z.string().min(1).max(200).optional(),
        description: z.string().max(4000).optional().nullable(),
        location: z.string().max(300).optional().nullable(),
        category: z
          .enum(CATEGORIES)
          .optional(),
        tags: z.array(z.string().min(1).max(40)).max(20).optional(),
        start_time: isoDate.optional(),
        end_time: isoDate.optional(),
        timezone: ianaTimeZone.optional(),
        visibility: z.enum(["public", "unlisted", "private"]).optional(),
        is_featured: z.boolean().optional(),
        sub_area: z
          .string()
          .trim()
          .max(60)
          .optional()
          .nullable()
          .transform((v) => (v === "" ? null : v)),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { event_id, ...patch } = data;
    await assertEventAccess(context.supabase, context.userId, event_id);
    if (
      patch.start_time &&
      patch.end_time &&
      new Date(patch.end_time) <= new Date(patch.start_time)
    ) {
      throw new Error("End time must be after the start time");
    }
    if (Object.keys(patch).length === 0) return { ok: true };
    // biome-ignore lint/suspicious/noExplicitAny: events.timezone not yet in generated types
    const { error } = await context.supabase.from("events").update(patch as any).eq("id", event_id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** A coordinator removing their own event -- the self-service equivalent of
 *  adminRemoveEvent, without a reason or an audit-log entry (there is no one
 *  to explain yourself to when it's your own calendar). Soft delete: status
 *  flips to "removed" rather than a hard DELETE, so it drops out of every
 *  public and "my events" listing (both already filter it out) without
 *  breaking submissions, tickets or RSVPs that reference it. */
export const deleteMyEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ event_id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    await assertEventAccess(context.supabase, context.userId, data.event_id);
    // timezone isn't in the generated types yet (see other biome-ignore notes);
    // selected so the refund email states the event's own local time.
    const { data: evRow, error: readErr } = await (context.supabase as any)
      .from("events")
      .select("title, start_time, coordinator_id, timezone")
      .eq("id", data.event_id)
      .single();
    const ev = evRow as { title: string; start_time: string; coordinator_id: string; timezone: string | null };
    if (readErr) throw new Error(readErr.message);
    const { error } = await context.supabase
      .from("events")
      // biome-ignore lint/suspicious/noExplicitAny: removed_* columns not yet in generated types
      .update({
        status: "removed",
        removed_by: context.userId,
        removed_at: new Date().toISOString(),
      } as any)
      .eq("id", data.event_id);
    if (error) throw new Error(error.message);
    // Refund failures are logged, not thrown -- the event is already
    // cancelled at this point and the coordinator shouldn't be blocked by
    // a Stripe hiccup on someone else's ticket.
    const { autoRefundConfirmedTickets } = await import("@/lib/monetization.functions");
    const refundResult = await autoRefundConfirmedTickets(data.event_id, ev.title, ev.start_time, ev.timezone);
    await notifyEventCancelled(context.supabase, data.event_id, ev, refundResult.refunded);
    return { ok: true };
  });

export const rescheduleEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z.object({ id: z.string().uuid(), start_time: isoDate, end_time: isoDate }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("events")
      .update({ start_time: data.start_time, end_time: data.end_time })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const getEvent = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    // biome-ignore lint/suspicious/noExplicitAny: timezone not yet in generated types
    const { data: ev, error } = await (context.supabase as any)
      .from("events")
      .select(
        "id, title, description, location, start_time, end_time, status, coordinator_id, created_at, category, tags, series_id, is_exception, max_capacity, has_waitlist, timezone, visibility, is_featured, sub_area",
      )
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!ev) throw new Error("Event not found");

    // getEvent backs both /events/$id/manage and /events/$id/checkin, and had
    // no ownership check at all: any signed-in user could load either page for
    // any event by URL. RLS still capped what the underlying tables would
    // return to a stranger, so nothing was leaked -- but a stranger could still
    // reach a "manage this event" screen for an event that is not theirs, which
    // is not a screen they should ever see load at all.
    const [{ data: isStaff }, { data: isAdmin }] = await Promise.all([
      context.supabase.rpc("is_workspace_member", {
        _user_id: context.userId,
        _coord_id: ev.coordinator_id,
      }),
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);
    if (!isStaff && !isAdmin) {
      throw new Error("Not authorized to manage this event");
    }

    const { data: series } = ev.series_id
      ? await context.supabase
          .from("event_series")
          .select("id, rrule, dtstart, until")
          .eq("id", ev.series_id)
          .maybeSingle()
      : { data: null };

    const { data: details } = await context.supabase
      .from("event_details")
      .select("landscape_image_url, portrait_image_url, metadata")
      .eq("event_id", data.id)
      .maybeSingle();

    const { data: loc } = await context.supabase
      .from("event_locations")
      .select("latitude, longitude, location_name")
      .eq("event_id", data.id)
      .maybeSingle();

    const [
      { count: rsvpGoing },
      { count: rsvpInterested },
      { count: rsvpDeclined },
      { count: shareCount },
      { count: clickCount },
    ] = await Promise.all([
      context.supabase
        .from("event_rsvps")
        .select("*", { count: "exact", head: true })
        .eq("event_id", data.id)
        .eq("status", "going"),
      context.supabase
        .from("event_rsvps")
        .select("*", { count: "exact", head: true })
        .eq("event_id", data.id)
        .eq("status", "interested"),
      context.supabase
        .from("event_rsvps")
        .select("*", { count: "exact", head: true })
        .eq("event_id", data.id)
        .eq("status", "declined"),
      context.supabase
        .from("share_tracking")
        .select("*", { count: "exact", head: true })
        .eq("event_id", data.id),
      context.supabase
        .from("click_tracking")
        .select("*", { count: "exact", head: true })
        .eq("event_id", data.id)
        .gte("clicked_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()),
    ]);

    const { data: myRsvp } = await context.supabase
      .from("event_rsvps")
      .select("status")
      .eq("event_id", data.id)
      .eq("user_id", context.userId)
      .maybeSingle();

    const { count: waitlistCount } = await context.supabase
      .from("event_waitlist")
      .select("*", { count: "exact", head: true })
      .eq("event_id", data.id)
      .eq("status", "waitlisted");

    const { data: myWaitlist } = await context.supabase
      .from("event_waitlist")
      .select("position, status")
      .eq("event_id", data.id)
      .eq("user_id", context.userId)
      .maybeSingle();

    const { data: slots } = await context.supabase
      .from("sponsored_slots")
      .select("id, position, slot_type, status, cost_cents")
      .eq("event_id", data.id)
      .order("position");

    return {
      event: ev,
      details,
      series: series ?? null,
      geo: loc ?? null,
      counts: {
        going: rsvpGoing ?? 0,
        interested: rsvpInterested ?? 0,
        declined: rsvpDeclined ?? 0,
        shares: shareCount ?? 0,
        clicksLast24h: clickCount ?? 0,
        waitlist: waitlistCount ?? 0,
      },
      myRsvp: myRsvp?.status ?? null,
      myWaitlistPosition:
        myWaitlist && myWaitlist.status === "waitlisted" ? myWaitlist.position : null,
      slots: slots ?? [],
      isCoordinator: ev.coordinator_id === context.userId,
    };
  });

export const listEventCounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ ids: z.array(z.string().uuid()).max(200) }).parse(data))
  .handler(async ({ data, context }) => {
    if (data.ids.length === 0) return {} as Record<string, { rsvps: number; shares: number }>;
    const [rsvps, shares] = await Promise.all([
      context.supabase.from("event_rsvps").select("event_id").in("event_id", data.ids),
      context.supabase.from("share_tracking").select("event_id").in("event_id", data.ids),
    ]);
    const acc: Record<string, { rsvps: number; shares: number }> = {};
    for (const id of data.ids) acc[id] = { rsvps: 0, shares: 0 };
    for (const r of rsvps.data ?? []) if (acc[r.event_id]) acc[r.event_id].rsvps += 1;
    for (const s of shares.data ?? []) if (acc[s.event_id]) acc[s.event_id].shares += 1;
    return acc;
  });
