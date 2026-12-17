import "@fontsource/kaushan-script/400.css";
import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Pause, Play, Search } from "lucide-react";
import type { PublicCoordinator } from "@/lib/coordinator.functions";
import { readableTextOn } from "@/lib/contrast";

/**
 * The opt-in "immersive" header for a coordinator's public calendar
 * (coordinator_profiles.page_layout = 'immersive'): a full-width brand-color,
 * photo or video hero, a script accent line over the calendar's name in bold
 * caps, an organic wave into the page, and a solid filter bar carrying search,
 * the area filter and the submit button.
 *
 * Every color comes from the coordinator's own primary/secondary colors, and
 * the text color on each is chosen by contrast (WCAG AA) rather than assumed
 * -- a photo or video is always darkened enough for white text to pass.
 */
export function CalendarImmersiveHero({
  coordinator,
  name,
  query,
  onQuery,
  area,
  onArea,
}: {
  coordinator: PublicCoordinator;
  name: string;
  query: string;
  onQuery: (q: string) => void;
  area: string;
  onArea: (area: string) => void;
}) {
  const brand = coordinator.primary_color || "#f97316";
  const brand2 = coordinator.secondary_color || "#06b6d4";
  const hasVideo = !!coordinator.hero_video_url;
  const hasMedia = hasVideo || !!coordinator.header_image_url;
  const heroText = hasMedia ? "#ffffff" : readableTextOn(brand);
  const barText = readableTextOn(brand2);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);

  const toggleVideo = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
      setPaused(false);
    } else {
      v.pause();
      setPaused(true);
    }
  };

  return (
    <header data-testid="immersive-hero" className="relative">
      <div
        className="relative isolate overflow-hidden"
        style={{ backgroundColor: brand, color: heroText }}
      >
        {coordinator.header_image_url && (
          <div
            className="absolute inset-0 -z-20 bg-cover bg-center"
            style={{ backgroundImage: `url(${coordinator.header_image_url})` }}
            aria-hidden
          />
        )}
        {hasVideo && (
          <video
            ref={videoRef}
            className="absolute inset-0 -z-20 h-full w-full object-cover motion-reduce:hidden"
            src={coordinator.hero_video_url ?? undefined}
            {...(coordinator.header_image_url ? { poster: coordinator.header_image_url } : {})}
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            aria-hidden
          />
        )}
        {/* 60% black keeps white text at 4.5:1 or better over any image. */}
        {hasMedia && <div className="absolute inset-0 -z-10 bg-black/60" aria-hidden />}

        {coordinator.logo_url && (
          <div className="mx-auto flex max-w-6xl items-center px-6 pt-5">
            <img
              src={coordinator.logo_url}
              alt={`${name} logo`}
              className="h-12 w-12 rounded-xl bg-white object-contain p-0.5"
            />
          </div>
        )}

        <div className="mx-auto max-w-4xl px-6 pb-28 pt-12 text-center sm:pb-36 sm:pt-16">
          {coordinator.hero_tagline && (
            <p className="font-script text-3xl leading-tight sm:text-5xl">
              {coordinator.hero_tagline}
            </p>
          )}
          <h1 className="mt-2 text-4xl font-black uppercase tracking-tight text-balance sm:text-6xl">
            {name}
          </h1>
          {coordinator.description && (
            <p className="mx-auto mt-4 max-w-2xl text-base sm:text-lg">{coordinator.description}</p>
          )}
        </div>

        {hasVideo && (
          <button
            type="button"
            onClick={toggleVideo}
            className="absolute right-4 top-4 rounded-full bg-black/60 p-2 text-white hover:bg-black/80 motion-reduce:hidden"
            aria-label={paused ? "Play background video" : "Pause background video"}
          >
            {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
        )}

        {/* Organic divider: two overlapping curves, the lower one the page color. */}
        <svg
          className="absolute inset-x-0 bottom-0 block h-16 w-full sm:h-24"
          viewBox="0 0 1440 120"
          preserveAspectRatio="none"
          aria-hidden
        >
          <path
            d="M0 62c120-34 246-44 372-22 150 26 252 70 420 62 150-7 238-64 396-70 96-4 180 12 252 34v54H0Z"
            fill="#ffffff"
            fillOpacity="0.35"
          />
          <path
            d="M0 84c150-30 300-30 432-6 156 28 276 50 444 30 132-16 228-52 348-52 84 0 156 14 216 30v34H0Z"
            fill="#ffffff"
          />
        </svg>
      </div>

      <div className="relative z-10 mx-auto -mt-10 max-w-5xl px-4 sm:-mt-12 sm:px-6">
        <div
          data-testid="calendar-filter-bar"
          className="flex flex-col gap-3 rounded-2xl p-4 shadow-lg sm:flex-row sm:items-end"
          style={{ backgroundColor: brand2, color: barText }}
        >
          <label className="min-w-0 flex-1 text-xs font-bold uppercase tracking-wider">
            Search
            <span className="relative mt-1 block">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                aria-hidden
              />
              <input
                value={query}
                onChange={(e) => onQuery(e.target.value)}
                placeholder="Search these events"
                aria-label="Search events"
                className="w-full rounded-full border border-transparent bg-white py-2.5 pl-9 pr-4 text-sm font-normal normal-case tracking-normal text-slate-900 outline-hidden placeholder:text-slate-500 focus:border-slate-900"
              />
            </span>
          </label>
          {coordinator.sub_areas.length > 0 && (
            <label className="text-xs font-bold uppercase tracking-wider sm:w-52">
              Area
              <select
                value={area}
                onChange={(e) => onArea(e.target.value)}
                aria-label="Filter by area"
                className="mt-1 block w-full rounded-full border border-transparent bg-white px-4 py-2.5 text-sm font-normal normal-case tracking-normal text-slate-900 outline-hidden focus:border-slate-900"
              >
                <option value="">All areas</option>
                {coordinator.sub_areas.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Link
            to="/submit-event"
            search={{ c: coordinator.slug }}
            className="shrink-0 rounded-full bg-white px-5 py-2.5 text-center text-sm font-bold text-slate-900 shadow-sm hover:bg-slate-100"
          >
            Submit an event
          </Link>
        </div>
      </div>
    </header>
  );
}
