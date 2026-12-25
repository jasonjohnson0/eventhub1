import { Link } from "@tanstack/react-router";
import { Bird } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/lib/brand";

/** The header for every EventHawk (platform) page. Tenant calendar pages
 *  carry the calendar's own name instead and never render this. */
export function PlatformHeader({ intent = "organizer" }: { intent?: "organizer" | "attendee" }) {
  const signUpSearch =
    intent === "organizer"
      ? { mode: "signup" as const, intent: "organizer" as const, next: "/onboarding" }
      : { mode: "signup" as const, intent: "attendee" as const };
  return (
    <header className="border-b border-slate-100 bg-white">
      <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-6">
          <Link to="/" className="flex shrink-0 items-center gap-2 text-lg font-black text-slate-900">
            <Bird className="h-6 w-6 text-fuchsia-600" aria-hidden />
            {BRAND}
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-5 text-sm font-medium text-slate-600 md:flex">
            <Link to="/organizers" className="hover:text-slate-900">
              For organizers
            </Link>
            <Link to="/pricing" className="hover:text-slate-900">
              Pricing
            </Link>
            <Link to="/tour" className="hover:text-slate-900">
              Tour
            </Link>
          </nav>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button asChild size="sm" variant="ghost">
            <Link to="/auth" search={{ mode: "signin" }}>
              Sign in
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link to="/auth" search={signUpSearch}>
              Sign up
            </Link>
          </Button>
        </div>
      </div>
    </header>
  );
}
