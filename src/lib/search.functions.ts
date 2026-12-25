import { createServerFn } from "@tanstack/react-start";
import { savableCategory } from "@/lib/category-schema";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { CATEGORIES } from "@/lib/categories";

const categoryEnum = z.enum(CATEGORIES);

export const searchEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        query: z.string().max(200).optional().default(""),
        categories: z.array(categoryEnum).optional().default([]),
        startDate: z.string().datetime({ offset: true }).optional().nullable(),
        endDate: z.string().datetime({ offset: true }).optional().nullable(),
        latitude: z.number().optional().nullable(),
        longitude: z.number().optional().nullable(),
        radiusMiles: z.number().positive().max(500).optional().nullable(),
        limit: z.number().int().positive().max(100).optional().default(50),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    // Distance search path: use RPC then filter in-memory
    if (data.latitude != null && data.longitude != null && data.radiusMiles) {
      const meters = data.radiusMiles * 1609.34;
      // Caller is already authenticated by middleware; the RPC only returns approved
      // events, so it runs server-side and is not exposed to client roles.
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: rows, error } = await supabaseAdmin.rpc("search_events_nearby", {
        _lat: data.latitude,
        _lng: data.longitude,
        _radius_meters: meters,
        _limit: data.limit,
      });
      if (error) throw new Error(error.message);
      const q = data.query.trim().toLowerCase();
      return (rows ?? []).filter((r) => {
        if (data.categories.length && !data.categories.includes(r.category)) return false;
        if (data.startDate && new Date(r.start_time) < new Date(data.startDate)) return false;
        if (data.endDate && new Date(r.start_time) > new Date(data.endDate)) return false;
        if (q && !(r.title.toLowerCase().includes(q) || (r.description ?? "").toLowerCase().includes(q))) return false;
        return true;
      });
    }

    let qb = context.supabase
      .from("events")
      .select("id, title, description, location, start_time, end_time, status, coordinator_id, category, tags")
      .eq("status", "approved")
      // Unlisted events are omitted from this platform-wide search too
      // (spec 04) -- same treatment as every other listing surface.
      // biome-ignore lint/suspicious/noExplicitAny: visibility not yet in generated types
      .eq("visibility" as any, "public")
      .order("start_time", { ascending: true })
      .limit(data.limit);

    if (data.query.trim()) {
      const q = data.query.trim().replace(/[%,]/g, "");
      qb = qb.or(`title.ilike.%${q}%,description.ilike.%${q}%`);
    }
    // biome-ignore lint/suspicious/noExplicitAny: the 10 new categories aren't in generated
    // types until the migration (20261010000000) is applied and types regenerated
    if (data.categories.length) qb = qb.in("category" as any, data.categories);
    if (data.startDate) qb = qb.gte("start_time", data.startDate);
    if (data.endDate) qb = qb.lte("start_time", data.endDate);

    const { data: rows, error } = await qb;
    if (error) throw new Error(error.message);
    return (rows ?? []).map((r) => ({ ...r, latitude: null, longitude: null, distance_meters: null }));
  });

export const getEventsByCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z.object({ category: categoryEnum, limit: z.number().int().positive().max(100).default(20) }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("events")
      .select("id, title, description, location, start_time, end_time, status, category, tags")
      .eq("status", "approved")
      // biome-ignore lint/suspicious/noExplicitAny: visibility not yet in generated types
      .eq("visibility" as any, "public")
      // biome-ignore lint/suspicious/noExplicitAny: see note above on the categories filter
      .eq("category" as any, data.category)
      .order("start_time", { ascending: true })
      .limit(data.limit);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const getCategoryCounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    let query = context.supabase
      .from("events")
      .select("category")
      .eq("status", "approved")
      // biome-ignore lint/suspicious/noExplicitAny: visibility not yet in generated types
      .eq("visibility" as any, "public")
      .gte("end_time", new Date().toISOString());
    const slug = process.env.DEFAULT_COORDINATOR_SLUG?.trim();
    if (slug) {
      const { data: profiles } = await context.supabase.rpc("get_public_coordinator_profile", { p_slug: slug });
      const id = profiles?.[0]?.coordinator_id;
      if (!id) return {};
      query = query.eq("coordinator_id", id);
    }
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const counts: Record<string, number> = {};
    for (const r of data ?? []) counts[r.category] = (counts[r.category] ?? 0) + 1;
    return counts;
  });

export const getMapEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    let query = context.supabase
      .from("event_locations")
      .select("event_id, location_name, latitude, longitude, events!inner(id,title,start_time,end_time,category,status,location,coordinator_id)")
      .eq("events.status", "approved")
      // biome-ignore lint/suspicious/noExplicitAny: events.visibility not yet in generated types
      .eq("events.visibility" as any, "public")
      .gte("events.end_time", new Date().toISOString());
    const slug = process.env.DEFAULT_COORDINATOR_SLUG?.trim();
    if (slug) {
      const { data: profiles } = await context.supabase.rpc("get_public_coordinator_profile", { p_slug: slug });
      const id = profiles?.[0]?.coordinator_id;
      if (!id) return [];
      query = query.eq("events.coordinator_id", id);
    }
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      id: r.event_id,
      title: r.events.title,
      start_time: r.events.start_time,
      category: r.events.category,
      location: r.events.location,
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
    }));
  });

export const updateEventLocation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        eventId: z.string().uuid(),
        locationName: z.string().min(1).max(300),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("event_locations")
      .upsert(
        {
          event_id: data.eventId,
          location_name: data.locationName,
          latitude: data.latitude,
          longitude: data.longitude,
        },
        { onConflict: "event_id" },
      )
      .select("id, event_id, location_name, latitude, longitude, created_at, updated_at")
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const updateEventCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ eventId: z.string().uuid(), category: savableCategory }).parse(data))
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("events")
      // biome-ignore lint/suspicious/noExplicitAny: see note above on the categories filter
      .update({ category: data.category as any })
      .eq("id", data.eventId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const updateEventTags = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({ eventId: z.string().uuid(), tags: z.array(z.string().min(1).max(40)).max(20) })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("events")
      .update({ tags: data.tags })
      .eq("id", data.eventId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return row;
  });