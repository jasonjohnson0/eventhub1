import { useId, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Mail } from "lucide-react";
import { subscribeToMarketing } from "@/lib/marketing.functions";

/** The platform newsletter sign-up, shown wherever a coordinator has switched
 *  it on. `source` records where the subscriber came from (e.g.
 *  "calendar:<slug>") so a calendar's own readers can be told apart later. */
export function NewsletterSignup({
  source,
  heading = "Get weekly event roundups",
  blurb = "One email a week with what's coming up. Unsubscribe any time.",
}: {
  source: string;
  heading?: string;
  blurb?: string;
}) {
  const subscribe = useServerFn(subscribeToMarketing);
  const emailId = useId();
  const [email, setEmail] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<null | { alreadyConfirmed: boolean; token: string | null }>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!agreed) {
      setError("Please tick the box to agree to receive these emails.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await subscribe({ data: { email, source: source.slice(0, 60) } });
      setDone({ alreadyConfirmed: res.alreadyConfirmed, token: res.token });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not subscribe. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby={`${emailId}-heading`}
      data-testid="newsletter-signup"
      className="rounded-3xl border border-slate-200 bg-slate-50 p-6 sm:p-8"
    >
      <div className="mx-auto max-w-xl text-center">
        <Mail className="mx-auto h-6 w-6 text-slate-500" aria-hidden />
        <h2 id={`${emailId}-heading`} className="mt-2 text-xl font-black text-slate-900">
          {heading}
        </h2>
        <p className="mt-1 text-sm text-slate-600">{blurb}</p>

        {done ? (
          <p role="status" className="mt-4 text-sm font-medium text-slate-800">
            {done.alreadyConfirmed ? (
              "You're already subscribed."
            ) : done.token ? (
              <>
                Almost done —{" "}
                <Link
                  to="/marketing/confirm"
                  search={{ token: done.token }}
                  className="font-semibold underline"
                >
                  confirm your subscription
                </Link>
                .
              </>
            ) : (
              "Check your email to confirm your subscription."
            )}
          </p>
        ) : (
          <form onSubmit={onSubmit} className="mt-4 space-y-3 text-left">
            <div className="flex flex-col gap-2 sm:flex-row">
              <label htmlFor={emailId} className="sr-only">
                Email address
              </label>
              <input
                id={emailId}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="min-w-0 flex-1 rounded-full border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 outline-hidden focus:border-slate-600"
              />
              <button
                type="submit"
                disabled={busy}
                className="shrink-0 rounded-full bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
              >
                {busy ? "Subscribing…" : "Subscribe"}
              </button>
            </div>
            <label className="flex items-start gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="mt-0.5"
              />
              <span>I agree to receive event emails from EventHawk. I can unsubscribe at any time.</span>
            </label>
            {error && (
              <p role="alert" className="text-xs font-medium text-red-700">
                {error}
              </p>
            )}
          </form>
        )}
      </div>
    </section>
  );
}
