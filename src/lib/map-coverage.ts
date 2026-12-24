/** Map coverage: which events can be drawn on a map, and — for the ones that
 *  cannot — a plain reason a coordinator can act on. Pure; no guessing of
 *  coordinates ever happens here. */

export type Locatable = {
  latitude?: number | null;
  longitude?: number | null;
};

export function hasPin(e: Locatable): boolean {
  return (
    typeof e.latitude === "number" &&
    typeof e.longitude === "number" &&
    Number.isFinite(e.latitude) &&
    Number.isFinite(e.longitude) &&
    // 0,0 is what a blank coordinate turns into; never a real event.
    !(e.latitude === 0 && e.longitude === 0) &&
    Math.abs(e.latitude) <= 90 &&
    Math.abs(e.longitude) <= 180
  );
}

export function splitByPin<T extends Locatable>(events: T[]): { located: T[]; unlocated: T[] } {
  const located: T[] = [];
  const unlocated: T[] = [];
  for (const e of events) (hasPin(e) ? located : unlocated).push(e);
  return { located, unlocated };
}

export type LocationIssue = "online" | "no_location" | "area_only" | "not_pinned";

const AREA_ONLY =
  /^(?:[a-z .'-]+ county|[a-z .'-]+,\s*[a-z]{2}|[a-z .'-]+ county,\s*[a-z]{2,}|downtown [a-z .'-]+|various locations?|multiple locations?|tba|tbd|to be (?:announced|determined))\.?$/i;

/** Why an event has no pin. `online` is not a problem; the rest are. */
export function locationIssue(e: { location: string | null; event_format?: string | null }): LocationIssue {
  if (e.event_format === "virtual") return "online";
  const text = (e.location ?? "").trim();
  if (!text) return "no_location";
  if (AREA_ONLY.test(text)) return "area_only";
  return "not_pinned";
}

export const ISSUE_LABEL: Record<LocationIssue, string> = {
  online: "Online event",
  no_location: "No location entered",
  area_only: "Area only, no address",
  not_pinned: "Address not placed on the map",
};

export const ISSUE_HINT: Record<LocationIssue, string> = {
  online: "Online events don't need a map pin.",
  no_location: "Add a venue name and street address to the event.",
  area_only: "A town or county alone can't be pinned. Add the venue's street address.",
  not_pinned: "Check the address, then save the pin if the match is right.",
};

/** Bounding box for a set of pins, or null when there are none. */
export function pinBounds(
  events: Locatable[],
): [[number, number], [number, number]] | null {
  const pins = events.filter(hasPin) as { latitude: number; longitude: number }[];
  if (pins.length === 0) return null;
  let south = 90;
  let north = -90;
  let west = 180;
  let east = -180;
  for (const p of pins) {
    south = Math.min(south, p.latitude);
    north = Math.max(north, p.latitude);
    west = Math.min(west, p.longitude);
    east = Math.max(east, p.longitude);
  }
  return [
    [south, west],
    [north, east],
  ];
}

export function coverageSummary(located: number, unlocated: number): string {
  const total = located + unlocated;
  if (total === 0) return "No events match these filters.";
  if (unlocated === 0) return `All ${total} ${total === 1 ? "event is" : "events are"} on the map.`;
  if (located === 0)
    return `None of the ${total} ${total === 1 ? "event has" : "events have"} a map location yet.`;
  return `${located} of ${total} events are on the map. ${unlocated} ${unlocated === 1 ? "has" : "have"} no map location and ${unlocated === 1 ? "is" : "are"} listed below.`;
}
