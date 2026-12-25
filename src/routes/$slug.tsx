import { createFileRoute, Link, notFound, redirect } from "@tanstack/react-router";
import { getCalendarAddress } from "@/lib/coordinator.functions";
import { pageTitle } from "@/lib/brand";

/** eventhawk.com/<slug>: opens that calendar. When the calendar has its own
 *  domain connected, visitors are sent there instead. */
export const Route = createFileRoute("/$slug")({
  head: () => ({ meta: [{ title: pageTitle("Calendar not found") }, { name: "robots", content: "noindex" }] }),
  loader: async ({ params }) => {
    const slug = params.slug.toLowerCase();
    if (!/^[a-z0-9-]{1,40}$/.test(slug)) throw notFound();
    const address = await getCalendarAddress({ data: { slug } });
    if (!address) throw notFound();
    if (address.redirect) throw redirect({ href: address.redirect, statusCode: 301 });
    throw redirect({ to: "/c/$slug", params: { slug: address.slug }, statusCode: 301 });
  },
  notFoundComponent: () => (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-2xl font-black text-slate-900">Page not found</h1>
      <p className="max-w-md text-slate-600">There is no page or calendar at this address.</p>
      <Link to="/" className="font-semibold text-fuchsia-700 underline">
        Go to the home page
      </Link>
    </div>
  ),
  errorComponent: () => (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-2xl font-black text-slate-900">This page didn't load</h1>
      <Link to="/" className="font-semibold text-fuchsia-700 underline">
        Go to the home page
      </Link>
    </div>
  ),
});
