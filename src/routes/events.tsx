import { createFileRoute, Link, Outlet, notFound, useNavigate, useRouterState } from "@tanstack/react-router";
import { getHostCoordinatorSlug, getPublicCoordinator, listCalendarDirectory, type CalendarDirectoryEntry, type PublicCoordinator } from "@/lib/coordinator.functions";
import { PlatformHeader } from "@/components/platform-header";
import { BRAND, pageTitle } from "@/lib/brand";
import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { fallback, zodValidator } from "@tanstack/zod-adapter";
import { useSuspenseQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { PublicHero } from "@/components/public-hero";
import { SiteFooter } from "@/components/site-footer";
import { EventCardPublic } from "@/components/event-card-public";
import { CalendarDays, ChevronLeft, ChevronRight, PartyPopper } from "lucide-react";
import { fetchEvents, addDays, startOfWeek, distanceMiles, type CalendarEvent } from "@/queries/events";
import { geolocateIpServer } from "@/lib/geocode.functions";
import { GeoFilter, type GeoState } from "@/components/geo-filter";
import { UnlocatedEvents } from "@/components/unlocated-events";
import { coverageSummary, splitByPin, hasPin } from "@/lib/map-coverage";
import { MonthView } from "@/components/CalendarViews/MonthView";
import { WeekView } from "@/views/WeekView";
import { PhotoView } from "@/views/PhotoView";
import { SummaryView } from "@/views/SummaryView";
import { TimelineView } from "@/views/TimelineView";
import { EventsCountdownWidget } from "@/components/widgets/EventsCountdownWidget";
import { WeekEventsWidget } from "@/components/widgets/WeekEventsWidget";
import { FeaturedVenueWidget } from "@/components/widgets/FeaturedVenueWidget";
import { DayView } from "@/components/CalendarViews/DayView";
import { ListView } from "@/components/CalendarViews/ListView";
import { AgendaView } from "@/components/CalendarViews/AgendaView";
import { useChristmasVariant, useHolidayTheme } from "@/hooks/use-holiday-theme";
import { HOLIDAY_THEMES } from "@/lib/holiday-themes";
import { ChristmasHero } from "@/components/christmas-hero";

// Client-only: leaflet touches `window` at module load.
const MapCanvas = lazy(() => import("@/components/map-canvas"));

// Every field is optional with no .default() -- a .default() makes the
// router rewrite the bare /events URL to spell out every default
// (?category=&q=&range=all&view=grid&near=&lat=0&lng=0&radius=25) before
// it will even render, a implementation-detail-looking URL for the one
// link every visitor actually lands on. Same reasoning as c.$slug.tsx's
// searchSchema. fallback() still protects against malformed values.
const searchSchema = z.object({
  category: fallback(z.string(), "").optional(),
  q: fallback(z.string(), "").optional(),
  range: fallback(z.string(), "all").optional(),
  view: fallback(z.string(), "grid").optional(),
  near: fallback(z.string(), "").optional(),
  lat: fallback(z.number(), 0).optional(),
  lng: fallback(z.number(), 0).optional(),
  radius: fallback(z.number(), 25).optional(),
  /** Which calendar to show. Events are only ever listed for one calendar. */
  c: fallback(z.string(), "").optional(),
});

const eventsQuery = (coordinatorId: string) => ({
  queryKey: ["public-events", coordinatorId, 400] as const,
  queryFn: () => fetchEvents({ coordinator: coordinatorId, excludeDemo: true, limit: 400 }),
  staleTime: 60_000,
});

type EventsLoaderData = { calendar: PublicCoordinator | null; directory: CalendarDirectoryEntry[] };

export const Route = createFileRoute("/events")({
  validateSearch: zodValidator(searchSchema),
  // Load events in the route loader so the first paint already has them --
  // the page previously fetched in a post-mount effect, which is what made
  // visitors stare at a blank/skeleton page for seconds after navigation.
  loaderDeps: ({ search }) => ({ c: search.c ?? "" }),
  // Live events are only ever listed for one calendar: the one this host
  // belongs to, or the one named in ?c=. With neither, visitors get a list
  // of calendars to choose from -- never a cross-calendar feed.
  loader: async ({ context, deps, location }): Promise<EventsLoaderData> => {
    if (location.pathname !== "/events") return { calendar: null, directory: [] };
    const hostSlug = await getHostCoordinatorSlug().catch(() => null);
    const slug = hostSlug ?? (/^[a-z0-9-]{1,40}$/.test(deps.c) ? deps.c : null);
    if (!slug) return { calendar: null, directory: await listCalendarDirectory() };
    const calendar = await getPublicCoordinator({ data: { slug } });
    if (!calendar) throw notFound();
    await context.queryClient.ensureQueryData(eventsQuery(calendar.coordinator_id));
    return { calendar, directory: [] };
  },
  notFoundComponent: () => (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-2xl font-black text-slate-900">No calendar here</h1>
      <Link to="/events" className="font-semibold text-fuchsia-700 underline">Find a calendar</Link>
    </div>
  ),
  errorComponent: () => (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-2xl font-black text-slate-900">This page didn't load</h1>
      <Link to="/" className="font-semibold text-fuchsia-700 underline">Go to the home page</Link>
    </div>
  ),
  // No cache-control at all before this -- every request re-rendered the
  // SSR shell from scratch. Short enough that a newly-approved event still
  // shows up well within the window.
  headers: () => ({
    "cache-control": "public, max-age=60, s-maxage=300, stale-while-revalidate=86400",
  }),
  head: ({ loaderData }) => {
    const name = loaderData?.calendar ? loaderData.calendar.company_name || loaderData.calendar.slug : null;
    const title = name ? `${name} — Events` : pageTitle("Find a community calendar");
    const description = name
      ? `Upcoming events from ${name}. No account needed to browse.`
      : `Community calendars running on ${BRAND}. Pick yours to see what's on.`;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
    };
  },
  component: EventsRouteComponent,
});

function EventsRouteComponent() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { calendar, directory } = Route.useLoaderData();
  if (pathname !== "/events") return <Outlet />;
  if (!calendar) return <CalendarDirectory calendars={directory} />;
  return <EventsPage calendar={calendar} />;
}

/** The platform's /events: a list of calendars, never events. */
function CalendarDirectory({ calendars }: { calendars: CalendarDirectoryEntry[] }) {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <PlatformHeader intent="attendee" />
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-14">
        <h1 className="text-3xl font-black text-slate-900">Find a community calendar</h1>
        <p className="mt-2 text-slate-600">
          Each community runs its own calendar. Choose one to see its events.
        </p>
        {calendars.length === 0 ? (
          <p className="mt-8 rounded-2xl border border-dashed border-slate-200 p-8 text-center text-slate-600">
            No public calendars yet.
          </p>
        ) : (
          <ul className="mt-8 divide-y divide-slate-200 rounded-2xl border border-slate-200">
            {calendars.map((c) => (
              <li key={c.slug}>
                <Link
                  to="/$slug"
                  params={{ slug: c.slug }}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-4 hover:bg-slate-50"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-slate-900">{c.company_name || c.slug}</span>
                    <span className="block truncate text-sm text-slate-500">{c.custom_domain ?? `/${c.slug}`}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

const VIEWS = ["grid", "month", "week", "day", "list", "photo", "summary", "timeline", "map", "agenda"] as const;
type ViewKey = (typeof VIEWS)[number];
const VIEW_LABELS: Record<ViewKey, string> = {
  grid: "Grid",
  month: "Month",
  week: "Week",
  day: "Day",
  list: "List",
  photo: "Photos",
  summary: "Summary",
  timeline: "Timeline",
  map: "Map",
  agenda: "My agenda",
};

function EventsPage({ calendar }: { calendar: PublicCoordinator }) {
  const calendarName = calendar.company_name || calendar.slug;
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/events" });
  const [signedIn, setSignedIn] = useState(false);
  const { data: events } = useSuspenseQuery(eventsQuery(calendar.coordinator_id));
  const [cursor, setCursor] = useState<Date>(() => new Date());
  const [mapReady, setMapReady] = useState(false);
  useEffect(() => setMapReady(true), []);
  const [holidayTheme] = useHolidayTheme();
  const christmasVariant = useChristmasVariant();
  const theme = holidayTheme ? HOLIDAY_THEMES[holidayTheme] : null;
  // The top bar floats over the hero, so on a dark generic hero (Halloween,
  // Good Friday, New Year's) its text has to go light too. ChristmasHero
  // renders its own look and is left as it was.
  const darkHero = !!theme?.dark && holidayTheme !== "christmas";
  const ghostOnHero = darkHero ? "text-white/90 hover:bg-white/10 hover:text-white" : "";

  const query = search.q ?? "";
  const category = search.category ? search.category : null;
  const range: "all" | "week" | "month" =
    search.range === "week" || search.range === "month" ? search.range : "all";
  const view: ViewKey = (VIEWS as readonly string[]).includes(search.view ?? "")
    ? (search.view as ViewKey)
    : "grid";
  const hasActiveFilters = !!query || !!category || range !== "all" || !!search.lat || !!search.lng;

  const setQuery = (q: string) =>
    navigate({ to: "/events", search: { ...search, q }, replace: true });
  const setCategory = (c: string | null) =>
    navigate({ to: "/events", search: { ...search, category: c ?? "" }, replace: true });
  const setRange = (r: "all" | "week" | "month") =>
    navigate({ to: "/events", search: { ...search, range: r }, replace: true });
  const setView = (v: ViewKey) =>
    navigate({ to: "/events", search: { ...search, view: v }, replace: true });

  const geo: GeoState = {
    near: search.near ?? "",
    lat: search.lat || null,
    lng: search.lng || null,
    radius: [5, 10, 25, 50].includes(search.radius as number) ? (search.radius as number) : 25,
  };
  const setGeo = (next: Partial<GeoState>) =>
    navigate({
      to: "/events",
      search: {
        ...search,
        near: next.near ?? geo.near,
        lat: next.lat !== undefined ? (next.lat ?? undefined) : (geo.lat ?? undefined),
        lng: next.lng !== undefined ? (next.lng ?? undefined) : (geo.lng ?? undefined),
        radius: next.radius ?? geo.radius,
      },
      replace: true,
    });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSignedIn(!!s));
    return () => sub.subscription.unsubscribe();
  }, []);

  // Location default: approximate the visitor's position from their IP (set
  // by the edge network, no consent prompt) when the URL carries no location
  // of its own. If the platform can't provide it, we simply don't filter --
  // never fall back to 0,0, which would filter to the middle of the ocean.
  useEffect(() => {
    if (search.near || search.lat || search.lng) return;
    let cancelled = false;
    geolocateIpServer()
      .then((hit) => {
        if (cancelled || !hit) return;
        setGeo({ near: hit.label, lat: hit.latitude, lng: hit.longitude });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // Mount-only: a fresh load with no location in the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Everything except the geo filter. Grid AND map are "what's still ahead"
  // feeds, so both drop anything already over -- the map previously kept
  // elapsed events, which is why its count disagreed with the grid's. Every
  // calendar-shaped view (month, week, day, list, etc.) keeps already-elapsed
  // events in the period being displayed -- a month view hiding the first
  // half of the month once it's past would be the actual bug.
  const baseFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const now = Date.now();
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    const monthMs = 30 * 24 * 60 * 60 * 1000;
    const upcomingOnly = view === "grid" || view === "map";
    return events.filter((e) => {
      if (upcomingOnly && new Date(e.end_time).getTime() < now) return false;
      if (category && e.category !== category) return false;
      if (q) {
        const hay = `${e.title} ${e.description ?? ""} ${e.location ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (range !== "all" && (view === "grid" || view === "list")) {
        const t = new Date(e.start_time).getTime();
        const limit = range === "week" ? weekMs : monthMs;
        if (t - now > limit) return false;
      }
      return true;
    });
  }, [events, query, category, range, view]);

  const geoActive = geo.lat != null && geo.lng != null;

  // Geo narrowing with two nationwide rules:
  //  1. Events without pinned coordinates are NEVER hidden by a location
  //     filter -- they trail the pinned results flagged "approximate".
  //  2. If the chosen radius finds nothing, widen automatically
  //     (25 -> 50 -> 100 miles -> nationwide) rather than showing a bare
  //     empty calendar in an otherwise populated region.
  const { filtered, effectiveRadius } = useMemo(() => {
    if (!geoActive) return { filtered: baseFiltered, effectiveRadius: null as number | null };
    const lat = geo.lat as number;
    const lng = geo.lng as number;
    const { located: pinned, unlocated: unpinned } = splitByPin(baseFiltered);
    const ladder = [...new Set([geo.radius, 50, 100])].sort((a, b) => a - b);
    let radius: number | null = null;
    let within: CalendarEvent[] = [];
    for (const r of ladder) {
      within = pinned.filter(
        (e) => distanceMiles(lat, lng, e.latitude as number, e.longitude as number) <= r,
      );
      if (within.length > 0) {
        radius = r;
        break;
      }
    }
    // Nationwide fallback: every pinned event, nearest first.
    if (radius === null) {
      within = [...pinned].sort(
        (a, b) =>
          distanceMiles(lat, lng, a.latitude as number, a.longitude as number) -
          distanceMiles(lat, lng, b.latitude as number, b.longitude as number),
      );
    }
    return { filtered: [...within, ...unpinned], effectiveRadius: radius };
  }, [baseFiltered, geoActive, geo.lat, geo.lng, geo.radius]);

  const { located: mappable, unlocated } = useMemo(() => splitByPin(filtered), [filtered]);

  // True when the location search found nothing at the chosen radius and the
  // results come from a wider net (or the whole country) instead.
  const expandedSearch =
    geoActive && (effectiveRadius === null || (effectiveRadius ?? 0) > geo.radius);

  // Shown whenever the current filters turn up nothing, regardless of which
  // view is active -- a calendar view otherwise just renders an empty grid
  // with no next action, which reads as broken rather than "try something
  // else." Ignores every active filter on purpose: these are "here's what's
  // actually happening" picks, not a second attempt at the same search.
  const suggestedEvents = useMemo(() => {
    const now = Date.now();
    return events
      .filter((e) => new Date(e.end_time).getTime() >= now)
      .sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime())
      .slice(0, 3);
  }, [events]);
  const mapCenter: [number, number] =
    geo.lat != null && geo.lng != null
      ? [geo.lat, geo.lng]
      : mappable[0]
        ? [mappable[0].latitude as number, mappable[0].longitude as number]
        : // Never reached with pins on screen: the map frames its own pins,
          // and with none it is replaced by a message.
          [39.5, -98.35];

  const periodTitle = useMemo(() => {
    // Timeline's axis defaults to "current month" (spec 05), same cursor
    // semantics as Month.
    if (view === "month" || view === "timeline")
      return cursor.toLocaleString(undefined, { month: "long", year: "numeric" });
    if (view === "week") {
      const s = startOfWeek(cursor);
      const e = addDays(s, 6);
      return `${s.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${e.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
    }
    if (view === "day")
      return cursor.toLocaleDateString(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      });
    return null;
  }, [view, cursor]);

  function step(delta: number) {
    if (view === "month" || view === "timeline")
      setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1));
    else if (view === "week") setCursor(addDays(cursor, 7 * delta));
    else setCursor(addDays(cursor, delta));
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-white via-amber-50/40 to-white">
      {/* Top bar */}
      <header className="absolute left-0 right-0 top-0 z-10 flex items-center justify-between px-6 py-5">
        <Link
          to="/c/$slug"
          params={{ slug: calendar.slug }}
          className={`flex min-w-0 items-center gap-2 text-lg font-black ${darkHero ? "text-white" : "text-slate-900"}`}
        >
          <PartyPopper className={`h-6 w-6 shrink-0 ${theme?.accentText ?? "text-fuchsia-500"}`} />
          <span className="truncate">{calendarName}</span>
        </Link>
        <div className="flex items-center gap-2">
          {/* "Tour" and the full "Submit an event" label don't fit next to
              the logo at 390px (measured: pushed the header to 441px) --
              Tour drops off first since it's the least essential of the
              three, and "Submit an event" shortens to "Submit". */}
          <Button asChild size="sm" variant="ghost" className={`rounded-full ${ghostOnHero}`}>
            <Link to="/submit-event" search={{ c: calendar.slug }}>
              <span className="sm:hidden">Submit</span>
              <span className="hidden sm:inline">Submit an event</span>
            </Link>
          </Button>
          {signedIn ? (
            <Button asChild size="sm" className="rounded-full">
              <Link to="/dashboard">Dashboard</Link>
            </Button>
          ) : (
            <Button asChild size="sm" variant="outline" className="rounded-full bg-white/80 backdrop-blur">
              <Link to="/auth" search={{ intent: "attendee" }}>Sign in</Link>
            </Button>
          )}
        </div>
      </header>

      {holidayTheme === "christmas" ? (
        <ChristmasHero
          query={query}
          onQuery={setQuery}
          category={category}
          onCategory={setCategory}
          variant={christmasVariant ?? "emerald"}
        />
      ) : (
        <PublicHero
          query={query}
          onQuery={setQuery}
          category={category}
          onCategory={setCategory}
          theme={theme}
        />
      )}

      <main className="mx-auto max-w-7xl px-6 py-14">
        <GeoFilter geo={geo} onChange={setGeo} matchCount={geoActive ? filtered.length : null} effectiveRadius={effectiveRadius} />

        {/* Widened-search notice: the visitor asked for events near a place
            and there were none at that radius, so say what we did instead. */}
        {expandedSearch && filtered.length > 0 && (
          <div className="mb-6 rounded-lg border border-border bg-accent px-4 py-3 text-sm text-accent-foreground">
            Nothing within {geo.radius} miles of <span className="font-semibold">{geo.near}</span> yet —{" "}
            {effectiveRadius === null
              ? "showing the nearest events anywhere in the country, closest first."
              : `we widened the search to ${effectiveRadius} miles.`}{" "}
            Events without a map location are included too, with their location text.
            <div className="mt-3">
              <Button asChild variant="outline" size="sm">
                <Link to="/submit-event" search={{ c: calendar.slug }}>No events near you yet? Submit one</Link>
              </Button>
            </div>
          </div>
        )}

        {/* Widgets */}
        {filtered.length > 0 && (
          // min-w-0 on the children: a CSS grid item's default min-width
          // is "auto", i.e. its content's intrinsic width, not 0 -- so
          // without this, the countdown widget's own unbreakable content
          // was forcing this row past the viewport on mobile at 390px
          // (verified: 535px wide inside a 390px viewport).
          <div className="mb-8 grid items-start gap-4 md:grid-cols-3 [&>*]:min-w-0">
            <EventsCountdownWidget events={filtered} />
            <WeekEventsWidget events={filtered} />
            <FeaturedVenueWidget events={filtered} />
          </div>
        )}

        {/* View switcher */}
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Calendar view" className="flex flex-wrap gap-1 rounded-full bg-slate-100 p-1 text-sm font-semibold">
            {VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                aria-current={view === v ? "true" : undefined}
                onClick={() => setView(v)}
                className={`rounded-full px-4 py-1.5 transition-all ${
                  view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {VIEW_LABELS[v]}
              </button>
            ))}
          </div>
          {periodTitle && (
            <div className="ml-auto flex items-center gap-2">
              <Button variant="outline" size="icon" className="h-8 w-8 rounded-full" onClick={() => step(-1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="min-w-48 text-center text-sm font-bold text-slate-800">{periodTitle}</span>
              <Button variant="outline" size="icon" className="h-8 w-8 rounded-full" onClick={() => step(1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="sm" className="rounded-full" onClick={() => setCursor(new Date())}>
                Today
              </Button>
            </div>
          )}
        </div>

        {/* Date range chips */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">
              {view === "agenda"
                ? "My events"
                : range === "week"
                  ? "This week"
                  : range === "month"
                    ? "Upcoming this month"
                    : "Events in your area"}
            </h2>
            {view !== "agenda" && (
              <p className="text-sm text-slate-500">
                {filtered.length > 0
                  ? `${filtered.length} ${filtered.length === 1 ? "event" : "events"} · Join the community 🎊`
                  : "Nothing matches — yet. See what's coming up below."}
              </p>
            )}
          </div>
          {(view === "grid" || view === "list") && (
          <div className="flex gap-1 rounded-full bg-slate-100 p-1 text-sm font-medium">
            {(["all", "week", "month"] as const).map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                className={`rounded-full px-4 py-1.5 transition-all ${
                  range === r ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {r === "all" ? "All" : r === "week" ? "This week" : "This month"}
              </button>
            ))}
          </div>
          )}
        </div>

        {view !== "agenda" && filtered.length === 0 && (
          <div className="mb-8 rounded-3xl border-2 border-dashed border-slate-200 bg-white/50 p-8 text-center">
            <div className="text-5xl">🔭</div>
            <h3 className="mt-3 text-lg font-bold text-slate-900">
              {geoActive
                ? `No events near ${geo.near} yet — anywhere.`
                : hasActiveFilters
                  ? "Nothing matches — yet."
                  : "A quiet week — for now."}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
              {geoActive
                ? "We looked nationwide and came up empty. Know something happening there? Add it — you'll be the first on the map."
                : hasActiveFilters
                  ? "Try a different search, or see what's actually happening below."
                  : "A slow week is a good week to host something."}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {hasActiveFilters && (
                <Button
                  variant="outline"
                  className="rounded-full"
                  onClick={() =>
                    // Clears EVERYTHING -- search text, category, range and
                    // the location filter -- not just the text filters.
                    navigate({ to: "/events", search: { view, ...(search.c ? { c: search.c } : {}) }, replace: true })
                  }
                >
                  Clear filters
                </Button>
              )}
              <Button asChild className="rounded-full">
                <Link to="/events" search={{ view, ...(search.c ? { c: search.c } : {}) }}>
                  Show all upcoming events
                </Link>
              </Button>
              <Button asChild variant="outline" className="rounded-full">
                <Link to="/submit-event" search={{ c: calendar.slug }}>Submit an event to {calendarName}</Link>
              </Button>
            </div>
            {suggestedEvents.length > 0 && (
              <div className="mx-auto mt-8 grid max-w-3xl gap-4 text-left sm:grid-cols-3">
                {suggestedEvents.map((ev, i) => (
                  <EventCardPublic key={ev.id} event={ev} index={i} />
                ))}
              </div>
            )}
          </div>
        )}

        {view === "agenda" ? (
          <AgendaView signedIn={signedIn} />
        ) : view === "month" ? (
          <MonthView cursor={cursor} events={filtered} />
        ) : view === "week" ? (
          <WeekView cursor={cursor} events={filtered} onCursorChange={setCursor} />
        ) : view === "day" ? (
          <DayView cursor={cursor} events={filtered} />
        ) : view === "list" ? (
          <ListView events={filtered} />
        ) : view === "photo" ? (
          <PhotoView events={filtered} />
        ) : view === "summary" ? (
          <SummaryView events={filtered} />
        ) : view === "timeline" ? (
          <TimelineView cursor={cursor} events={filtered} />
        ) : view === "map" ? (
          <div data-testid="map-view">
            <p data-testid="map-coverage" role="status" className="mb-3 text-sm font-medium text-slate-700">
              {coverageSummary(mappable.length, unlocated.length)}
            </p>
            {mappable.length === 0 ? (
              filtered.length > 0 ? (
                <div
                  data-testid="map-empty"
                  className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-600"
                >
                  <p className="text-lg font-bold text-slate-900">Nothing to show on the map yet</p>
                  <p className="mt-1 text-sm">
                    The events below match your search, but none has a map location.
                  </p>
                </div>
              ) : null
            ) : (
              <div className="h-[70vh] overflow-hidden rounded-3xl border border-slate-200 shadow-sm">
                {mapReady ? (
                  <Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading map…</div>}>
                    <MapCanvas
                      center={mapCenter}
                      radiusMiles={geo.lat != null ? geo.radius : null}
                      fitToEvents={geo.lat == null}
                      events={mappable.map((e) => ({
                        id: e.id,
                        title: e.title,
                        category: e.category ?? "other",
                        location: e.location,
                        start_time: e.start_time,
                        latitude: e.latitude as number,
                        longitude: e.longitude as number,
                      }))}
                    />
                  </Suspense>
                ) : (
                  <div className="p-6 text-sm text-slate-500">Loading map…</div>
                )}
              </div>
            )}
            <UnlocatedEvents events={unlocated} />
          </div>
        ) : filtered.length === 0 ? null : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((ev, i) => (
              <EventCardPublic
                key={ev.id}
                event={ev}
                index={i}
                distance={
                  geoActive && hasPin(ev) && ev.latitude != null && ev.longitude != null
                    ? distanceMiles(geo.lat as number, geo.lng as number, ev.latitude, ev.longitude)
                    : null
                }
                approximate={geoActive && !hasPin(ev)}
              />
            ))}
          </div>
        )}

        {/* CTA banner */}
        {!signedIn && (
          <div className="mt-16 overflow-hidden rounded-3xl bg-gradient-to-r from-fuchsia-500 via-pink-500 to-amber-400 p-10 text-center text-white shadow-xl">
            <CalendarDays className="mx-auto h-10 w-10" />
            <h3 className="mt-4 text-3xl font-black">Ready to RSVP? 🎉</h3>
            <p className="mx-auto mt-2 max-w-md text-white/90">
              Create a free account to RSVP and get updates from coordinators.
            </p>
            <Button asChild size="lg" className="mt-6 rounded-full bg-white text-fuchsia-600 hover:bg-white/90">
              <Link to="/auth" search={{ intent: "attendee" }}>Sign in to RSVP</Link>
            </Button>
          </div>
        )}
      </main>

      <SiteFooter tenant={{ slug: calendar.slug, name: calendarName }} />
    </div>
  );
}