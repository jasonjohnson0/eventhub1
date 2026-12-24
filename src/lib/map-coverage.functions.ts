import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPin, locationIssue, type LocationIssue } from "@/lib/map-coverage";

export type MapCoverageRow = {
  id: string;
  title: string;
  start_time: string;
  location: string | null;
  status: string;
  issue: LocationIssue;
};

export type MapCoverage = {
  total: number;
  pinned: number;
  online: number;
  missing: MapCoverageRow[];
};

/** The signed-in coordinator's own upcoming events and which of them have no
 *  map pin. Read-only: it never looks an address up and never writes a pin. */
export const getMyMapCoverage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MapCoverage> => {
    // biome-ignore lint/suspicious/noExplicitAny: event_format not in generated types everywhere
    const sb = context.supabase as any;
    const { data: events, error } = await sb
      .from("events")
      .select("id, title, start_time, location, status, event_format")
      .eq("coordinator_id", context.userId)
      .in("status", ["approved", "draft"])
      .gte("end_time", new Date().toISOString())
      .order("start_time", { ascending: true })
      .order("id", { ascending: true })
      .limit(500);
    if (error) throw new Error(error.message);
    const rows = (events ?? []) as {
      id: string;
      title: string;
      start_time: string;
      location: string | null;
      status: string;
      event_format: string | null;
    }[];

    const pinnedIds = new Set<string>();
    for (let i = 0; i < rows.length; i += 100) {
      const ids = rows.slice(i, i + 100).map((r) => r.id);
      const { data: pins, error: pinError } = await sb
        .from("event_locations")
        .select("event_id, latitude, longitude")
        .in("event_id", ids);
      if (pinError) throw new Error(pinError.message);
      for (const p of (pins ?? []) as { event_id: string; latitude: unknown; longitude: unknown }[]) {
        if (p.latitude == null || p.longitude == null) continue;
        if (hasPin({ latitude: Number(p.latitude), longitude: Number(p.longitude) })) pinnedIds.add(p.event_id);
      }
    }

    const missing: MapCoverageRow[] = [];
    let online = 0;
    for (const r of rows) {
      if (pinnedIds.has(r.id)) continue;
      const issue = locationIssue(r);
      if (issue === "online") {
        online += 1;
        continue;
      }
      missing.push({ id: r.id, title: r.title, start_time: r.start_time, location: r.location, status: r.status, issue });
    }
    return { total: rows.length, pinned: pinnedIds.size, online, missing };
  });
