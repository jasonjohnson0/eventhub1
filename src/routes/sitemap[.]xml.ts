import { createFileRoute } from "@tanstack/react-router";
import { siteOrigin, siteUrl } from "@/lib/site-url";
import { listCalendarDirectory } from "@/lib/coordinator.functions";
import { fetchEvents } from "@/queries/events";

const STATIC_PATHS = ["/", "/organizers", "/pricing", "/tour", "/about", "/privacy", "/terms"];

function urlEntry(loc: string): string {
  return `  <url><loc>${loc}</loc></url>`;
}

// Filename escapes the dot ([.]) -- see robots[.]txt.ts for why.
export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        // Demo and test calendars are left out by the directory itself, and
        // an event is listed only when its calendar is in that directory.
        const calendars = await listCalendarDirectory();
        const originOf = new Map(
          calendars.map((c) => [c.coordinator_id, c.custom_domain ? `https://${c.custom_domain}` : siteOrigin()]),
        );
        const from = new Date().toISOString();
        const perCalendar = await Promise.all(
          calendars.map(async (c) => {
            const origin = originOf.get(c.coordinator_id) ?? "";
            const events = await fetchEvents({ coordinator: c.coordinator_id, excludeDemo: true, from, limit: 200 }).catch(() => []);
            return [
              urlEntry(`${origin}/c/${encodeURIComponent(c.slug)}`),
              ...events.map((e) => urlEntry(`${origin}/events/${e.id}`)),
            ];
          }),
        );

        const urls = [...STATIC_PATHS.map((p) => urlEntry(siteUrl(p))), ...perCalendar.flat()];

        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
        return new Response(xml, {
          headers: {
            "content-type": "application/xml; charset=utf-8",
            "cache-control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
