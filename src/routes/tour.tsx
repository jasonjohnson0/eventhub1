import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { SiteFooter } from "@/components/site-footer";
import { PlatformHeader } from "@/components/platform-header";
import { SampleCalendar, START_CALENDAR_SEARCH } from "@/components/marketing-sections";
import { EXAMPLE_CALENDAR_LABEL, EXAMPLE_CALENDAR_SLUG } from "@/lib/brand";
import { Check, X, ArrowRight } from "lucide-react";

export const Route = createFileRoute("/tour")({
  head: () => ({
    meta: [
      { title: "Product tour — EventHawk" },
      {
        name: "description",
        content:
          "See EventHawk in action: a white-label community event calendar with paid tickets, sponsorships and zero platform fees. We never take a cut of your revenue.",
      },
      { property: "og:type", content: "website" },
      { property: "og:title", content: "EventHawk — No platform fee on your event revenue" },
      {
        property: "og:description",
        content:
          "A multi-tenant community calendar with ticketing, sponsorships, submissions and check-in. No Eventbrite fees.",
      },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: TourPage,
});

const FEATURES = [
  ["🎟️", "Paid ticketing", "Your own Stripe keys. Money lands in your account, not ours."],
  ["💸", "Sponsorship revenue", "Sell ad slots and event sponsorships directly on your calendar."],
  ["🏢", "Multi-tenant", "One deployment, unlimited coordinators, each with their own slug and branding."],
  ["📮", "Email delivery", "SendGrid, Postmark or Mailgun — invites, reminders and announcements."],
  ["📍", "Venues & maps", "Saved venues, geocoding and a radius search across your region."],
  ["📱", "QR check-in", "Scan tickets at the door from any phone. Waitlists auto-promote."],
];

function TourPage() {

  return (
    <div className="min-h-screen bg-white">
      <PlatformHeader />

      {/* Hero */}
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-6 pb-16 pt-8 md:grid-cols-2">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-fuchsia-100 px-4 py-1.5 text-xs font-bold uppercase tracking-widest text-fuchsia-700">
            Multi-tenant · White-label
          </div>
          <h1 className="mt-5 text-5xl font-black leading-tight tracking-tight text-slate-900">
            Keep your{" "}
            <span className="bg-gradient-to-r from-violet-600 via-fuchsia-600 to-pink-500 bg-clip-text text-transparent">
              event revenue
            </span>
            . We don't take a cut.
          </h1>
          <p className="mt-5 max-w-md text-lg text-slate-600">
            EventHawk is a white-label community event calendar you own outright. Sell tickets and sponsorships with
            your own Stripe account — no per-ticket cut, no Eventbrite fees, no platform tax. You still pay Stripe's
            own processing cost, same as anywhere else.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg" className="rounded-full">
              <Link to="/$slug" params={{ slug: EXAMPLE_CALENDAR_SLUG }}>
                See a live example <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="rounded-full">
              <Link to="/auth" search={START_CALENDAR_SEARCH}>Start your calendar</Link>
            </Button>
          </div>
        </div>
        <SampleCalendar />
      </section>

      {/* Fee comparison */}
      <section className="bg-slate-50 py-16">
        <div className="mx-auto max-w-4xl px-6">
          <h2 className="text-center text-3xl font-black text-slate-900">The math on a $25 ticket</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            <div className="rounded-3xl border border-slate-200 bg-white p-8">
              <h3 className="flex items-center gap-2 text-lg font-bold text-slate-500">
                <X className="h-5 w-5" /> Big ticketing platforms
              </h3>
              <p className="mt-4 text-4xl font-black text-slate-400">
                $21.62 <span className="text-base font-semibold">to you</span>
              </p>
              <ul className="mt-4 space-y-2 text-sm text-slate-500">
                <li>~3.7% + $1.79 service fee per ticket</li>
                <li>Their branding on your event</li>
                <li>Your attendee list lives on their servers</li>
              </ul>
            </div>
            <div className="rounded-3xl border-2 border-fuchsia-300 bg-white p-8 shadow-lg">
              <h3 className="flex items-center gap-2 text-lg font-bold text-fuchsia-600">
                <Check className="h-5 w-5" /> EventHawk
              </h3>
              <p className="mt-4 text-4xl font-black text-slate-900">
                $24.28 <span className="text-base font-semibold">to you</span>
              </p>
              <ul className="mt-4 space-y-2 text-sm text-slate-600">
                <li>Only your own Stripe processing cost</li>
                <li>Your brand, your domain, your calendar</li>
                <li>You own the database and the attendee list</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="bg-gradient-to-b from-white to-amber-50/50 py-20">
        <div className="mx-auto max-w-6xl px-6">
          <h2 className="text-center text-3xl font-black text-slate-900">Everything included</h2>
          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(([icon, title, blurb]) => (
              <div key={title} className="rounded-3xl border border-slate-200 bg-white p-6">
                <div className="text-3xl">{icon}</div>
                <h3 className="mt-3 font-bold text-slate-900">{title}</h3>
                <p className="mt-1 text-sm text-slate-500">{blurb}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Live example: a link only. No live listings or figures on sales pages. */}
      <section className="mx-auto max-w-5xl px-6 py-20">
        <div className="overflow-hidden rounded-3xl bg-slate-900 p-10 text-white">
          <h2 className="text-3xl font-black">See a calendar running on EventHawk</h2>
          <p className="mt-3 max-w-2xl text-white/80">
            {EXAMPLE_CALENDAR_LABEL} is a community calendar with a public submission queue, running on its own domain.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg" className="rounded-full bg-white text-slate-900 hover:bg-white/90">
              <Link to="/$slug" params={{ slug: EXAMPLE_CALENDAR_SLUG }}>See a live example</Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="rounded-full border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white">
              <Link to="/auth" search={START_CALENDAR_SEARCH}>Start your calendar</Link>
            </Button>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
