import { EventImage } from "@/components/event-image";
import { eventImageAlt } from "@/lib/event-image";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { CampaignAds } from "@/components/campaign-ads";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { fallback, zodValidator } from "@tanstack/zod-adapter";
import { CalendarDays, ChevronLeft, ChevronRight, PartyPopper, Star } from "lucide-react";
import { getCalendarAddress, getPublicCoordinator } from "@/lib/coordinator.functions";
import { categoryLabel } from "@/lib/categories";
import { SiteFooter } from "@/components/site-footer";
import { fetchEvents, addDays, startOfWeek } from "@/queries/events";
import { MonthView } from "@/components/CalendarViews/MonthView";
import { DayView } from "@/components/CalendarViews/DayView";
import { ListView } from "@/components/CalendarViews/ListView";
import { AgendaView } from "@/components/CalendarViews/AgendaView";
import { WeekView } from "@/views/WeekView";
import { PhotoView } from "@/views/PhotoView";
import { SummaryView } from "@/views/SummaryView";
import { TimelineView } from "@/views/TimelineView";
import { supabase } from "@/integrations/supabase/client";
import { siteUrl } from "@/lib/site-url";
import { brandWash, findPresetByColor } from "@/lib/organizer-presets";
import { SocialFeed } from "@/components/social-feed";
import { CalendarImmersiveHero } from "@/components/calendar-immersive-hero";
import { NewsletterSignup } from "@/components/newsletter-signup";

/** Every view the platform has, minus the ones that need geo state the embed
 *  does not carry. Adding a view here is all it takes to expose it. */
const VIEWS = ["feed", "month", "week", "day", "list", "agenda", "photo", "summary", "timeline"] as const;
type ViewKey = (typeof VIEWS)[number];
const DEFAULT_VIEW: ViewKey = "month";
const ANCHOR_RE = /^\d{4}-\d{2}-\d{2}$/;
const VIEW_LABELS: Record<ViewKey, string> = {
  feed: "Feed",
  month: "Month",
  week: "Week",
  day: "Day",
  list: "List",
  agenda: "Agenda",
  photo: "Photos",
  summary: "Summary",
  timeline: "Timeline",
};

/** Every param is optional and nothing is defaulted here.
 *
 *  A `.default()` makes the router rewrite /c/acme to /c/acme?view=month&q=&on=
 *  before it will render -- a 307 on the one URL an organizer actually hands
 *  out, and three near-identical URLs for search engines to pick between.
 *  Defaults are resolved in the component instead, so the bare URL stays bare
 *  and only params a visitor really chose ever appear. */
const searchSchema = z.object({
  view: fallback(z.string(), "").optional(),
  q: fallback(z.string(), "").optional(),
  /** Anchor date as YYYY-MM-DD. Real URLs mean crawlers and no-JS visitors can
   *  page through the calendar, which is what makes an embed indexable. */
  on: fallback(z.string(), "").optional(),
  /** One of the coordinator's own areas/neighborhoods. */
  area: fallback(z.string(), "").optional(),
  /** One event category; only categories this calendar uses are offered. */
  category: fallback(z.string(), "").optional(),
  /** Date filter: today, week or month. Anything else means any date. */
  when: fallback(z.string(), "").optional(),
});

const WHEN_OPTIONS = [
  ["", "Any date"],
  ["today", "Today"],
  ["week", "Next 7 days"],
  ["month", "Next 30 days"],
] as const;

type CalendarSearch = z.infer<typeof searchSchema>;

/** Drops anything at its default so generated links carry only what differs
 *  from the bare URL. Without this, one click on "Month" would pin ?q=&on= to
 *  every link the visitor copies from then on. */
function tidy(next: CalendarSearch): CalendarSearch {
  const out: CalendarSearch = {};
  // Junk a visitor arrived with is dropped rather than carried along, so a
  // shared ?view=bogus link heals itself on the first click.
  if (next.view && next.view !== DEFAULT_VIEW && (VIEWS as readonly string[]).includes(next.view))
    out.view = next.view;
  if (next.q) out.q = next.q;
  if (next.on && ANCHOR_RE.test(next.on)) out.on = next.on;
  if (next.area) out.area = next.area;
  if (next.category) out.category = next.category;
  if (next.when && WHEN_OPTIONS.some(([v]) => v === next.when)) out.when = next.when;
  return out;
}

export const Route = createFileRoute("/c/$slug")({
  validateSearch: zodValidator(searchSchema),
  // Same cache window as /api/embed/$slug (the only other place this data
  // is served) -- a public calendar page had no cache-control at all
  // before this, every request re-running the loader from scratch.
  headers: () => ({
    "cache-control": "public, max-age=60, s-maxage=300, stale-while-revalidate=86400",
  }),
  // Both the profile and the events resolve server-side, so the crawler
  // receives a populated calendar rather than an empty shell it would have to
  // execute JavaScript to fill. That is what makes this page indexable, and the
  // embed inherits the same property.
  loader: async ({ params }) => {
    const coordinator = await getPublicCoordinator({ data: { slug: params.slug } });
    if (!coordinator) throw notFound();
    const events = await fetchEvents({
      coordinator: coordinator.coordinator_id,
      excludeDemo: true,
      limit: 400,
    });

    // Only this calendar's own events are ever shown here: no other
    // calendar's events are mixed in, even when this one is empty.
    const address = await getCalendarAddress({ data: { slug: coordinator.slug } }).catch(() => null);
    return {
      coordinator,
      events,
      origin: address?.origin ?? "",
      isDemo: address?.is_demo ?? false,
    };
  },
  head: ({ loaderData }) => {
    const c = loaderData?.coordinator;
    const name = c?.company_name || "Event calendar";
    const description =
      c?.description || `Upcoming events from ${name}. No account needed to browse.`;
    return {
      meta: [
        { title: `${name} — Events` },
        { name: "description", content: description },
        { property: "og:title", content: `${name} — Events` },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
        // Demo and test calendars stay out of search results.
        ...(loaderData?.isDemo ? [{ name: "robots", content: "noindex, nofollow" }] : []),
        ...(c?.logo_url ? [{ property: "og:image", content: c.logo_url }] : []),
        ...(c?.logo_url ? [{ name: "twitter:image", content: c.logo_url }] : []),
      ],
      links: [
        // Every view and every month shows the same calendar in a different
        // shape, so they all credit the one URL an organizer promotes. Without
        // this, ?view=photo and ?on=2027-03-01 compete with /c/slug for the
        // same search results and each gets a fraction of the ranking.
        ...(c?.slug
          ? [{
              rel: "canonical",
              // On the calendar's own domain when it has one.
              href: loaderData?.origin
                ? `${loaderData.origin}/c/${encodeURIComponent(c.slug)}`
                : siteUrl(`/c/${encodeURIComponent(c.slug)}`),
            }]
          : []),
        ...(c?.favicon_url ? [{ rel: "icon", href: c.favicon_url }] : []),
      ],
    };
  },
  notFoundComponent: () => (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
      <PartyPopper className="h-10 w-10 text-fuchsia-400" />
      <h1 className="text-2xl font-black text-slate-900">No calendar here</h1>
      <p className="max-w-md text-slate-500">
        This calendar either does not exist or has not finished being set up.
      </p>
      <Link to="/events" className="mt-2 font-semibold text-fuchsia-700 hover:underline">
        Find a calendar
      </Link>
    </div>
  ),
  component: CoordinatorCalendar,
});

function parseAnchor(on: string): Date {
  if (ANCHOR_RE.test(on)) {
    const d = new Date(`${on}T12:00:00`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

function toAnchor(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function CoordinatorCalendar() {
  const { coordinator, events } = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const [signedIn, setSignedIn] = useState(false);

  const view: ViewKey = (VIEWS as readonly string[]).includes(search.view ?? "")
    ? (search.view as ViewKey)
    : DEFAULT_VIEW;
  const query = search.q ?? "";
  // Only an area the coordinator actually defined filters anything; a stale
  // or mistyped ?area= shows the whole calendar instead of an empty one.
  const area = coordinator.sub_areas.includes(search.area ?? "") ? (search.area ?? "") : "";
  const cursor = useMemo(() => parseAnchor(search.on ?? ""), [search.on]);
  // Only categories this calendar actually has events in.
  const categories = useMemo(
    () => [...new Set(events.map((e) => e.category).filter((c): c is NonNullable<typeof c> => !!c))].sort(),
    [events],
  );
  const category = categories.includes(search.category as never) ? (search.category ?? "") : "";
  const when = WHEN_OPTIONS.some(([v]) => v === search.when) ? (search.when ?? "") : "";
  const hasFilters = !!(search.q || area || category || when);

  /** `replace` for typing, which would otherwise stack a history entry per
   *  keystroke; a real push for anything a visitor would expect Back to undo. */
  const setSearch = (next: CalendarSearch, replace = false) =>
    navigate({ search: tidy({ ...search, ...next }), replace });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSignedIn(!!s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!search.view && window.matchMedia("(max-width: 767px)").matches) {
      setSearch({ view: "feed" }, true);
    }
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = area ? events.filter((e) => e.sub_area === area) : events;
    if (category) list = list.filter((e) => e.category === category);
    if (when) {
      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const days = when === "today" ? 1 : when === "week" ? 7 : 30;
      const end = startOfToday + days * 86_400_000;
      list = list.filter((e) => new Date(e.end_time).getTime() >= now.getTime() && new Date(e.start_time).getTime() < end);
    }
    if (!q) return list;
    return list.filter((e) =>
      `${e.title} ${e.description ?? ""} ${e.location ?? ""}`.toLowerCase().includes(q),
    );
  }, [events, query, area, category, when]);

  /** The coordinator's own highlights -- not sponsor placements -- that have
   *  not ended yet, soonest first. */
  const featured = useMemo(() => {
    const now = Date.now();
    return filtered
      .filter((e) => e.is_featured && new Date(e.end_time).getTime() >= now)
      .slice(0, 3);
  }, [filtered]);

  const periodLabel = useMemo(() => {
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

  const step = (delta: number) => {
    const next =
      view === "month" || view === "timeline"
        ? new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1)
        : view === "week"
          ? addDays(cursor, 7 * delta)
          : addDays(cursor, delta);
    setSearch({ on: toAnchor(next) });
  };

  const brand = coordinator.primary_color || "#f97316";
  const brand2 = coordinator.secondary_color || "#06b6d4";
  const name = coordinator.company_name || coordinator.slug;
  const preset = findPresetByColor(coordinator.primary_color);
  const immersive = coordinator.page_layout === "immersive";

  return (
    <div className="min-h-screen bg-white">
      {coordinator.custom_css ? (
        // Sanitized on write (sanitizeCustomCss) -- safe to inject as-is.
        // Rendered after every other style on the page, including the
        // theme tokens above, so a coordinator's own CSS can override them.
        <style data-testid="coordinator-custom-css">{coordinator.custom_css}</style>
      ) : null}
      {immersive ? (
        <CalendarImmersiveHero
          coordinator={coordinator}
          name={name}
          query={query}
          onQuery={(q) => setSearch({ q }, true)}
          area={area}
          onArea={(a) => setSearch({ area: a })}
        />
      ) : (
      <header
        className="relative overflow-hidden border-b border-slate-200"
        style={{
          background: coordinator.header_image_url ? undefined : brandWash(brand, brand2),
          borderTopColor: brand,
          borderTopWidth: 4,
          borderTopStyle: "solid",
        }}
      >
        {coordinator.header_image_url && (
          <>
            {/* 1920x480 (4:1) recommended -- anything else is cropped to fit,
             *  same as the preview in branding settings. */}
            <div
              className="absolute inset-0 bg-cover bg-center"
              style={{ backgroundImage: `url(${coordinator.header_image_url})` }}
              aria-hidden
            />
            {/* A photo can be anything -- this guarantees the existing dark
             *  text (text-slate-900/500) stays readable regardless of what's
             *  underneath, rather than hoping every upload happens to contrast. */}
            <div className="absolute inset-0 bg-white/70" aria-hidden />
          </>
        )}
        <div className="relative mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-6 py-6">
          {coordinator.logo_url ? (
            <img
              src={coordinator.logo_url}
              alt={`${name} logo`}
              loading="lazy"
              className="h-14 w-14 rounded-2xl border border-slate-200 object-contain"
            />
          ) : (
            <div
              className="flex h-14 w-14 items-center justify-center rounded-2xl text-2xl text-white"
              style={{ backgroundColor: brand }}
            >
              <CalendarDays className="h-7 w-7" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-black text-slate-900">
              {preset && <span className="mr-1.5">{preset.emoji}</span>}
              {name}
            </h1>
            {coordinator.description && (
              <p className="mt-0.5 line-clamp-2 text-sm text-slate-500">
                {coordinator.description}
              </p>
            )}
          </div>
          <Link
            to="/submit-event"
            search={{ c: coordinator.slug }}
            className="shrink-0 rounded-full border border-slate-200 bg-white/80 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-white"
          >
            Submit an event
          </Link>
        </div>
      </header>
      )}

      <main className={`mx-auto max-w-6xl px-6 ${immersive ? "pb-8 pt-10" : "py-8"}`}>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Calendar view" className="flex flex-wrap items-center gap-1 rounded-full bg-slate-100 p-1">
            {VIEWS.map((v) => (
              <Link
                key={v}
                to="/c/$slug"
                params={{ slug: coordinator.slug }}
                search={tidy({ ...search, view: v })}
                role="tab"
                aria-selected={view === v}
                aria-current={view === v ? "true" : undefined}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold transition-colors ${
                  view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {VIEW_LABELS[v]}
              </Link>
            ))}
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {categories.length > 1 && (
              <select
                value={category}
                onChange={(e) => setSearch({ category: e.target.value })}
                aria-label="Filter by category"
                className="rounded-full border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-hidden focus:border-slate-400"
              >
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {categoryLabel(c)}
                  </option>
                ))}
              </select>
            )}
            <select
              value={when}
              onChange={(e) => setSearch({ when: e.target.value })}
              aria-label="Filter by date"
              className="rounded-full border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-hidden focus:border-slate-400"
            >
              {WHEN_OPTIONS.map(([v, label]) => (
                <option key={v || "any"} value={v}>
                  {label}
                </option>
              ))}
            </select>
            {!immersive && (
              <input
                value={query}
                onChange={(e) => setSearch({ q: e.target.value }, true)}
                placeholder="Search these events"
                aria-label="Search events"
                className="min-w-0 flex-1 rounded-full border border-slate-200 px-4 py-2 text-sm outline-hidden focus:border-slate-400 sm:w-auto sm:max-w-xs"
              />
            )}
          </div>
        </div>

        {/* The immersive layout carries this filter in its bar instead. */}
        {!immersive && coordinator.sub_areas.length > 0 && (
          <nav aria-label="Filter by area" className="mb-6 flex flex-wrap items-center gap-2">
            {["", ...coordinator.sub_areas].map((a) => (
              <Link
                key={a || "all"}
                to="/c/$slug"
                params={{ slug: coordinator.slug }}
                search={tidy({ ...search, area: a })}
                aria-current={area === a ? "true" : undefined}
                className={`rounded-full border px-3 py-1 text-sm font-semibold transition-colors ${
                  area === a
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"
                }`}
              >
                {a || "All areas"}
              </Link>
            ))}
          </nav>
        )}

        {featured.length > 0 && (
          <section aria-labelledby="featured-events-heading" className="mb-8">
            <h2
              id="featured-events-heading"
              className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-700"
            >
              <Star className="h-4 w-4" aria-hidden /> Featured
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {featured.map((e) => (
                <Link
                  key={e.id}
                  to="/events/$id"
                  params={{ id: e.id }}
                  data-testid="featured-event"
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:border-slate-400 hover:shadow-sm"
                >
                  <EventImage
                    src={e.image_url}
                    alt={eventImageAlt(e.image_alt, e.title)}
                    className="aspect-video w-full object-cover"
                  />
                  <div className="p-4" style={{ borderTop: `4px solid ${brand}` }}>
                    <p className="text-base font-bold text-slate-900">{e.title}</p>
                    <p className="mt-1 text-sm text-slate-600">
                      {new Date(e.start_time).toLocaleString("en-US", {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                        timeZone: e.timezone,
                      })}
                      {e.sub_area ? ` · ${e.sub_area}` : ""}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {periodLabel && (
          <div className="mb-4 flex items-center gap-3">
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="Previous period"
              className="rounded-full border border-slate-200 p-1.5 hover:bg-slate-50"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-lg font-bold text-slate-900">{periodLabel}</span>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Next period"
              className="rounded-full border border-slate-200 p-1.5 hover:bg-slate-50"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {view === "feed" ? (
          <SocialFeed coordinatorId={coordinator.coordinator_id} slug={coordinator.slug} events={filtered} />
        ) : view === "agenda" ? (
          <AgendaView
            signedIn={signedIn}
            filters={{ coordinator: coordinator.coordinator_id }}
          />
        ) : filtered.length === 0 ? (
          <div data-testid="calendar-empty" className="rounded-3xl border border-dashed border-slate-200 p-12 text-center">
            <p className="text-lg font-bold text-slate-900">
              {hasFilters ? "No events match these filters" : "No upcoming events yet"}
            </p>
            <p className="mt-1 text-sm text-slate-600">
              {hasFilters
                ? `Try a different search, or see everything on ${name}.`
                : `Know of something happening? Send it to ${name} for review.`}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              {hasFilters && (
                <Link
                  to="/c/$slug"
                  params={{ slug: coordinator.slug }}
                  search={tidy({ view: search.view })}
                  className="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Clear filters
                </Link>
              )}
              <Link
                to="/submit-event"
                search={{ c: coordinator.slug }}
                className="rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Submit an event
              </Link>
            </div>
          </div>
        ) : view === "month" ? (
          <MonthView cursor={cursor} events={filtered} />
        ) : view === "week" ? (
          <WeekView cursor={cursor} events={filtered} />
        ) : view === "day" ? (
          <DayView cursor={cursor} events={filtered} />
        ) : view === "list" ? (
          <ListView events={filtered} />
        ) : view === "photo" ? (
          <PhotoView events={filtered} />
        ) : view === "timeline" ? (
          <TimelineView cursor={cursor} events={filtered} />
        ) : (
          <SummaryView events={filtered} />
        )}

        {view !== "feed" ? <CampaignAds coordinatorId={coordinator.coordinator_id} /> : null}
        {coordinator.show_newsletter_signup && (
          <div className="mt-12">
            <NewsletterSignup source={`calendar:${coordinator.slug}`} />
          </div>
        )}
      </main>

      <SiteFooter tenant={{ slug: coordinator.slug, name }} />
    </div>
  );
}
