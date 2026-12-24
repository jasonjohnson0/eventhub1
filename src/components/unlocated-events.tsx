import { Link } from "@tanstack/react-router";
import { MapPinOff } from "lucide-react";
import { fmtEventDate, fmtTime, type CalendarEvent } from "@/queries/events";

/** Events that match the current filters but have no map location. They are
 *  listed, never drawn at a guessed spot. */
export function UnlocatedEvents({ events }: { events: CalendarEvent[] }) {
  if (events.length === 0) return null;
  return (
    <section
      data-testid="unlocated-events"
      aria-labelledby="unlocated-heading"
      className="mt-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <h2 id="unlocated-heading" className="flex items-center gap-2 text-base font-bold text-slate-900">
        <MapPinOff className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        Not on the map ({events.length})
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        These events match your search but don't have a map location yet. Open one for its details.
      </p>
      <ul className="mt-4 divide-y divide-slate-100">
        {events.map((e) => (
          <li key={e.id} data-testid="unlocated-event">
            <Link
              to="/events/$id"
              params={{ id: e.id }}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 py-3 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <span className="min-w-0">
                <span className="block truncate font-semibold text-slate-900">{e.title}</span>
                <span className="block truncate text-sm text-slate-600">
                  {e.location?.trim() || "Location not provided"}
                </span>
              </span>
              <span className="shrink-0 text-right text-sm text-slate-600">
                {fmtEventDate(e.start_time, e.timezone, { month: "short", day: "numeric" })}
                <span className="block text-xs">{fmtTime(e.start_time, e.timezone)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
