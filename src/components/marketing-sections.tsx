import { Link } from "@tanstack/react-router";
import { CalendarDays, Check, MapPin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BRAND, EXAMPLE_ADDRESS_COPY, EXAMPLE_CALENDAR_LABEL, EXAMPLE_CALENDAR_SLUG, PLATFORM_DOMAIN } from "@/lib/brand";

/** Where "Start your calendar" goes everywhere: the sign-up form, with
 *  "Run a calendar" chosen and onboarding as the destination. */
export const START_CALENDAR_SEARCH = { mode: "signup", intent: "organizer", next: "/onboarding" } as const;

export function StartCalendarButton({ size = "lg", className }: { size?: "lg" | "default"; className?: string }) {
  return (
    <Button asChild size={size} {...(className ? { className } : {})}>
      <Link to="/auth" search={START_CALENDAR_SEARCH}>
        Start your calendar
      </Link>
    </Button>
  );
}

export function LiveExampleButton() {
  return (
    <Button asChild size="lg" variant="outline">
      <Link to="/$slug" params={{ slug: EXAMPLE_CALENDAR_SLUG }}>
        See a live example
      </Link>
    </Button>
  );
}

/** Made-up events for the product picture. None of these exist anywhere. */
const SAMPLE_EVENTS = [
  { day: "SAT", date: "14", title: "Maple Street Farmers Market", where: "Town Square", tag: "Community" },
  { day: "SUN", date: "15", title: "Riverbend 5K Fun Run", where: "Riverbend Park", tag: "Sports" },
  { day: "TUE", date: "17", title: "Library Story Hour", where: "Elmwood Library", tag: "Family" },
  { day: "FRI", date: "20", title: "Summer Concert on the Green", where: "Founders Green", tag: "Music" },
];

/** A drawn picture of a calendar page. Sample data only, labelled as such. */
export function SampleCalendar() {
  return (
    <figure
      aria-label="Sample calendar page with made-up events"
      data-testid="sample-calendar"
      className="relative mx-auto w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-xl"
    >
      <span className="absolute -top-3 right-4 rounded-full bg-amber-400 px-3 py-1 text-xs font-bold uppercase tracking-wider text-slate-900">
        Sample
      </span>
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2 text-xs text-slate-500">
        <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
        <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
        <span className="ml-2 truncate rounded-full bg-slate-100 px-3 py-1">yourtown.{PLATFORM_DOMAIN}</span>
      </div>
      <div className="rounded-none bg-linear-to-r from-teal-600 to-emerald-500 px-5 py-5 text-white">
        <p className="text-xs font-semibold uppercase tracking-widest text-white/80">Sample calendar</p>
        <p className="text-xl font-black">Yourtown Events</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 px-5 pt-4 text-xs text-slate-500">
        <span className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-slate-200 px-3 py-1.5">
          <Search className="h-3.5 w-3.5 shrink-0" aria-hidden /> Search events
        </span>
        <span className="rounded-full border border-slate-200 px-3 py-1.5">All categories</span>
        <span className="rounded-full border border-slate-200 px-3 py-1.5">This month</span>
      </div>
      <ul className="space-y-2 p-5">
        {SAMPLE_EVENTS.map((e) => (
          <li key={e.title} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-slate-100 p-3">
            <div className="w-11 rounded-lg bg-slate-100 py-1 text-center">
              <p className="text-[10px] font-bold text-slate-500">{e.day}</p>
              <p className="text-base font-black text-slate-900">{e.date}</p>
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">{e.title}</p>
              <p className="flex items-center gap-1 truncate text-xs text-slate-500">
                <MapPin className="h-3 w-3 shrink-0" aria-hidden /> {e.where}
              </p>
            </div>
            <span className="rounded-full bg-fuchsia-50 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-700">Sample</span>
          </li>
        ))}
      </ul>
      <figcaption className="border-t border-slate-100 px-5 py-3 text-center text-xs text-slate-500">
        Sample data for illustration. These events are not real.
      </figcaption>
    </figure>
  );
}

const STEPS = [
  { title: "Create your calendar", body: "Sign up, name your calendar and pick your colors. It takes a few minutes." },
  { title: "Add events or accept submissions", body: "Post events yourself, or let your community send them in. You approve what goes live." },
  { title: "Share your link or connect your domain", body: `Your calendar lives at ${EXAMPLE_ADDRESS_COPY}.` },
];

export function HowItWorks() {
  return (
    <section aria-labelledby="how-heading" className="mx-auto max-w-5xl px-6 py-16">
      <h2 id="how-heading" className="text-center text-3xl font-black text-slate-900">
        How it works
      </h2>
      <ol className="mt-10 grid gap-6 md:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="rounded-2xl border border-slate-200 p-6">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">{i + 1}</span>
            <h3 className="mt-4 font-bold text-slate-900">{s.title}</h3>
            <p className="mt-2 text-sm text-slate-600">{s.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const FEATURES = [
  ["Public submissions with admin review", "Anyone can suggest an event. Nothing appears until you approve it."],
  ["Categories", "Sort events by type so visitors find what they care about."],
  ["Search and filters", "Visitors search and filter by category and date, on your calendar only."],
  ["Custom domain", `Use ${EXAMPLE_ADDRESS_COPY}.`],
  ["Share and embed links", "Share one link, or place the calendar inside your existing website."],
  ["Your branding", "Your name, logo and colors on every page. We stay in the footer."],
] as const;

export function Features() {
  return (
    <section aria-labelledby="features-heading" className="bg-slate-50 px-6 py-16">
      <div className="mx-auto max-w-5xl">
        <h2 id="features-heading" className="text-center text-3xl font-black text-slate-900">
          Features
        </h2>
        <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([title, body]) => (
            <li key={title} className="rounded-2xl border border-slate-200 bg-white p-5">
              <CalendarDays className="h-5 w-5 text-fuchsia-600" aria-hidden />
              <h3 className="mt-3 font-bold text-slate-900">{title}</h3>
              <p className="mt-1 text-sm text-slate-600">{body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const AUDIENCES = ["Towns", "Chambers of commerce", "Downtown associations", "Venues", "Churches", "Leagues", "Local media"];

export function WhoItsFor() {
  return (
    <section aria-labelledby="who-heading" className="mx-auto max-w-5xl px-6 py-16 text-center">
      <h2 id="who-heading" className="text-3xl font-black text-slate-900">
        Who it's for
      </h2>
      <p className="mx-auto mt-3 max-w-2xl text-slate-600">
        Anyone who keeps a community informed about what's happening.
      </p>
      <ul className="mt-8 flex flex-wrap justify-center gap-3">
        {AUDIENCES.map((a) => (
          <li key={a} className="rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700">
            {a}
          </li>
        ))}
      </ul>
    </section>
  );
}

const FREE_INCLUDES = [
  "Your own public calendar page",
  "Unlimited events and community submissions",
  "Categories, search and filters",
  "Share and embed links",
];

export function Pricing({ headingLevel = "h2" }: { headingLevel?: "h1" | "h2" }) {
  const H = headingLevel;
  return (
    <section aria-labelledby="pricing-heading" className="bg-slate-50 px-6 py-16">
      <div className="mx-auto max-w-3xl text-center">
        <H id="pricing-heading" className="text-3xl font-black text-slate-900">
          Pricing
        </H>
        <p className="mt-3 text-lg font-semibold text-slate-900">Free to start. No credit card required.</p>
        <div className="mt-8 grid gap-5 text-left sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h3 className="font-bold text-slate-900">Free</h3>
            <p className="mt-1 text-3xl font-black text-slate-900">$0</p>
            <ul className="mt-4 space-y-2 text-sm text-slate-600">
              {FREE_INCLUDES.map((f) => (
                <li key={f} className="flex gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden /> {f}
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h3 className="font-bold text-slate-900">Optional extras</h3>
            <ul className="mt-4 space-y-3 text-sm text-slate-600">
              <li className="flex gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                <span>
                  <strong className="text-slate-900">Annual plan, $100 per year.</strong> Removes platform ads from your calendar.
                </span>
              </li>
              <li className="flex gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                <span>
                  <strong className="text-slate-900">Paid tickets.</strong> {BRAND} takes no cut; you pay only your payment
                  processor's own fee on tickets you sell.
                </span>
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-8">
          <StartCalendarButton />
        </div>
      </div>
    </section>
  );
}

const FAQS = [
  ["Do I need a credit card to start?", "No. Creating a calendar and publishing events is free, and no card is asked for."],
  ["Can people send me their events?", "Yes. Your calendar has a Submit an event form. Each submission waits for your review and only appears once you approve it."],
  ["Can I use my own web address?", `Yes. Your calendar gets an address like ${EXAMPLE_ADDRESS_COPY.replace(" or your own domain", "")}, and you can connect a domain you own.`],
  ["Will my calendar show other communities' events?", "No. Your calendar shows only your own approved events."],
  ["Can I put the calendar on my existing website?", "Yes. You get a share link and an embed code that works on most websites, including WordPress."],
  ["Is there an example I can look at?", `Yes. ${EXAMPLE_CALENDAR_LABEL} is a community calendar running on ${BRAND}.`],
] as const;

export function Faq() {
  return (
    <section aria-labelledby="faq-heading" className="mx-auto max-w-3xl px-6 py-16">
      <h2 id="faq-heading" className="text-center text-3xl font-black text-slate-900">
        Questions
      </h2>
      <div className="mt-8 divide-y divide-slate-200 rounded-2xl border border-slate-200">
        {FAQS.map(([q, a]) => (
          <details key={q} className="group px-5 py-4">
            <summary className="cursor-pointer list-none font-semibold text-slate-900">{q}</summary>
            <p className="mt-2 text-sm text-slate-600">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function FinalCta() {
  return (
    <section className="px-6 pb-20">
      <div className="mx-auto max-w-4xl rounded-3xl bg-slate-900 px-6 py-12 text-center text-white">
        <h2 className="text-3xl font-black">Give your community one place to look</h2>
        <p className="mx-auto mt-3 max-w-xl text-white/80">Free to start. No credit card required.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg" className="bg-white text-slate-900 hover:bg-white/90">
            <Link to="/auth" search={START_CALENDAR_SEARCH}>
              Start your calendar
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white">
            <Link to="/$slug" params={{ slug: EXAMPLE_CALENDAR_SLUG }}>
              See a live example
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
