import { Link } from "@tanstack/react-router";
import { BRAND, CONTACT_EMAIL } from "@/lib/brand";

/** The one footer for every public page.
 *
 *  With `tenant`, it is a calendar's own footer: links stay on that calendar
 *  and the platform appears only as a small "Powered by" credit. Without it,
 *  it is the platform's footer. */
export function SiteFooter({ tenant }: { tenant?: { slug: string; name: string } }) {
  if (tenant) {
    return (
      <footer className="border-t border-slate-100 py-8 text-center text-xs text-slate-500">
        <nav aria-label="Footer" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          <Link to="/c/$slug" params={{ slug: tenant.slug }} className="underline hover:text-slate-700">
            {tenant.name}
          </Link>
          <Link to="/submit-event" search={{ c: tenant.slug }} className="underline hover:text-slate-700">
            Submit an event
          </Link>
          <Link to="/privacy" className="underline hover:text-slate-700">
            Privacy
          </Link>
          <Link to="/terms" className="underline hover:text-slate-700">
            Terms
          </Link>
        </nav>
        <p className="mt-3" data-testid="powered-by">
          Powered by{" "}
          <Link to="/organizers" className="underline hover:text-slate-700">
            {BRAND}
          </Link>
        </p>
      </footer>
    );
  }
  return (
    <footer className="border-t border-slate-100 py-8 text-center text-xs text-slate-500">
      <nav aria-label="Footer" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
        <Link to="/organizers" className="underline hover:text-slate-700">
          For organizers
        </Link>
        <Link to="/pricing" className="underline hover:text-slate-700">
          Pricing
        </Link>
        <Link to="/about" className="underline hover:text-slate-700">
          About
        </Link>
        <a href={`mailto:${CONTACT_EMAIL}`} className="underline hover:text-slate-700">
          Contact
        </a>
        <Link to="/terms" className="underline hover:text-slate-700">
          Terms
        </Link>
        <Link to="/privacy" className="underline hover:text-slate-700">
          Privacy
        </Link>
        <Link to="/auth" search={{ mode: "signin" }} className="underline hover:text-slate-700">
          Sign in
        </Link>
      </nav>
      <p className="mt-3">© {BRAND}</p>
    </footer>
  );
}
