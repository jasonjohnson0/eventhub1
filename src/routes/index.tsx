import { createFileRoute, redirect } from "@tanstack/react-router";
import { getHostCoordinatorSlug } from "@/lib/coordinator.functions";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [
    { title: "EventHub — Community Events" },
    { name: "description", content: "Discover upcoming community events and local calendars on EventHub." },
    { property: "og:title", content: "EventHub — Community Events" },
    { property: "og:description", content: "Find upcoming community events near you." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  // A calendar that has bound its own domain is that domain's home page;
  // every other host keeps the cross-calendar feed.
  beforeLoad: async () => {
    const slug = await getHostCoordinatorSlug().catch(() => null);
    if (slug) throw redirect({ to: "/c/$slug", params: { slug } });
    throw redirect({ to: "/events" });
  },
});
