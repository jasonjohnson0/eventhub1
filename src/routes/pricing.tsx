import { createFileRoute } from "@tanstack/react-router";
import { PlatformHeader } from "@/components/platform-header";
import { SiteFooter } from "@/components/site-footer";
import { Faq, Pricing } from "@/components/marketing-sections";
import { pageTitle } from "@/lib/brand";

const TITLE = pageTitle("Pricing");
const DESCRIPTION = "Free to start, no credit card required. See what's included and the optional extras.";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PricingPage,
});

function PricingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <PlatformHeader />
      <main className="flex-1">
        <Pricing headingLevel="h1" />
        <Faq />
      </main>
      <SiteFooter />
    </div>
  );
}
