import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { PlatformHeader } from "@/components/platform-header";
import { SiteFooter } from "@/components/site-footer";
import {
  Features,
  FinalCta,
  HowItWorks,
  LiveExampleButton,
  Pricing,
  SampleCalendar,
  StartCalendarButton,
  WhoItsFor,
} from "@/components/marketing-sections";
import { BRAND, EXAMPLE_ADDRESS_COPY, pageTitle } from "@/lib/brand";

const TITLE = pageTitle("For organizers");
const DESCRIPTION =
  "Run a branded events calendar for your community: public submissions you review, categories, search, your own domain, and share or embed links.";

export const Route = createFileRoute("/organizers")({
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
  component: OrganizersPage,
});

function OrganizersPage() {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <PlatformHeader />
      <main className="flex-1">
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-16 lg:grid-cols-2">
          <div>
            <h1 className="text-4xl font-black tracking-tight text-slate-900">Run the calendar for your community</h1>
            <p className="mt-4 max-w-lg text-lg text-slate-600">
              Chambers of commerce, towns, venues and community groups use {BRAND} to run their own branded events
              calendar at {EXAMPLE_ADDRESS_COPY}, without building one from scratch.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <StartCalendarButton />
              <LiveExampleButton />
              <Button asChild size="lg" variant="ghost">
                <Link to="/tour">Take the tour</Link>
              </Button>
            </div>
          </div>
          <SampleCalendar />
        </section>
        <HowItWorks />
        <Features />
        <WhoItsFor />
        <Pricing />
        <FinalCta />
      </main>
      <SiteFooter />
    </div>
  );
}
