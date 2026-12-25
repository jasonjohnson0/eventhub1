import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteFooter } from "@/components/site-footer";
import { PlatformHeader } from "@/components/platform-header";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About — EventHawk" },
      {
        name: "description",
        content: "Who runs EventHawk and how to get in touch.",
      },
    ],
  }),
  component: AboutPage,
});

function AboutPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <PlatformHeader />
      <div className="mx-auto w-full max-w-2xl flex-1 px-6 py-16">
        <h1 className="text-3xl font-bold text-foreground">About EventHawk</h1>
        <p className="mt-4 text-muted-foreground">
          EventHawk is a white-label event calendar platform: a single piece of software that any
          community organizer — a chamber of commerce, a city, a hobby group, a venue — can stand
          up as their own branded event calendar, with RSVPs, paid tickets, sponsorships and
          community event submissions built in.
        </p>
        <p className="mt-4 text-muted-foreground">
          Each calendar running on EventHawk is operated
          independently by its own coordinator — a local organizer who owns the events, the
          branding and the community it serves. EventHawk itself is the underlying platform those
          coordinators run on.
        </p>
        <h2 className="mt-10 text-xl font-semibold text-foreground">Contact</h2>
        <p className="mt-2 text-muted-foreground">
          Questions about the platform:{" "}
          <a href="mailto:jasonjohnson0@gmail.com" className="font-medium text-primary underline">
            jasonjohnson0@gmail.com
          </a>
        </p>
        <p className="mt-8 text-sm text-muted-foreground">
          See also{" "}
          <Link to="/organizers" className="underline hover:text-foreground">
            running your own calendar
          </Link>
          ,{" "}
          <Link to="/privacy" className="underline hover:text-foreground">
            Privacy Policy
          </Link>
          , and{" "}
          <Link to="/terms" className="underline hover:text-foreground">
            Terms of Service
          </Link>
          .
        </p>
      </div>
      <SiteFooter />
    </div>
  );
}
