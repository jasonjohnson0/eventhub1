import { createFileRoute, redirect } from "@tanstack/react-router";
import { getHostCoordinatorSlug } from "@/lib/coordinator.functions";
import { PlatformHeader } from "@/components/platform-header";
import { SiteFooter } from "@/components/site-footer";
import {
  Faq,
  Features,
  FinalCta,
  HowItWorks,
  LiveExampleButton,
  Pricing,
  SampleCalendar,
  StartCalendarButton,
  WhoItsFor,
} from "@/components/marketing-sections";
import { BRAND, EXAMPLE_ADDRESS_COPY } from "@/lib/brand";

const TITLE = `${BRAND} — Your community's events calendar, live in minutes`;
const DESCRIPTION =
  "Create a branded community events calendar in minutes. Accept event submissions, review them, and share one link or connect your own domain. Free to start.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  // A calendar's own domain (or platform subdomain) opens that calendar.
  // Every platform host gets this marketing page, which shows no live events.
  beforeLoad: async () => {
    const slug = await getHostCoordinatorSlug().catch(() => null);
    if (slug) throw redirect({ to: "/c/$slug", params: { slug } });
  },
  component: HomePage,
});

function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <PlatformHeader />
      <main className="flex-1">
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-16 lg:grid-cols-2">
          <div>
            <h1 className="text-4xl font-black leading-tight tracking-tight text-slate-900 sm:text-5xl">
              Your community's events calendar, live in minutes
            </h1>
            <p className="mt-5 max-w-lg text-lg text-slate-600">
              {BRAND} gives your town, organization or venue its own events calendar. Post events, accept
              submissions from your community, and share it at {EXAMPLE_ADDRESS_COPY}.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <StartCalendarButton />
              <LiveExampleButton />
            </div>
            <p className="mt-4 text-sm text-slate-500">Free to start. No credit card required.</p>
          </div>
          <SampleCalendar />
        </section>
        <HowItWorks />
        <Features />
        <WhoItsFor />
        <Pricing />
        <Faq />
        <FinalCta />
      </main>
      <SiteFooter />
    </div>
  );
}
