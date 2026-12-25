/** Which calendar, if any, a request's host name belongs to. Pure.
 *
 *  A calendar is reachable three ways, resolved in this order:
 *    1. its own domain            dothantoday.com
 *    2. a platform subdomain      dothantoday.eventhawk.com
 *    3. a path on the platform    eventhawk.com/dothantoday
 *  The platform's own hosts (and its hosting/preview hosts) never belong to
 *  a calendar, whatever a profile claims. */
import { PLATFORM_DOMAIN } from "./brand.ts";
import { isPreviewHost } from "./preview-host.ts";

const HOSTING_SUFFIXES = ["lovable.app", "lovable.dev", "lovableproject.com", "lovableproject-dev.com", "gpt-eng.com", "gptengineer.run"];
/** Subdomain labels the platform keeps for itself. */
const RESERVED_LABELS = new Set(["www", "app", "api", "admin", "mail", "email", "status", "docs", "help", "blog", "cdn", "assets", "static"]);
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

export type HostKind =
  | { kind: "platform" }
  | { kind: "subdomain"; slug: string }
  | { kind: "custom"; host: string };

function bare(host: string | null | undefined): string {
  return (host ?? "").trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

export function stripWww(host: string): string {
  return host.replace(/^www\./, "");
}

export function classifyHost(input: string | null | undefined): HostKind {
  const host = bare(input);
  if (!host || host === "localhost" || host === "[::1]" || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return { kind: "platform" };
  if (HOSTING_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))) return { kind: "platform" };
  if (host === PLATFORM_DOMAIN) return { kind: "platform" };
  if (host.endsWith(`.${PLATFORM_DOMAIN}`)) {
    const label = host.slice(0, -PLATFORM_DOMAIN.length - 1);
    if (RESERVED_LABELS.has(label) || !SLUG_RE.test(label)) return { kind: "platform" };
    return { kind: "subdomain", slug: label };
  }
  return { kind: "custom", host: stripWww(host) };
}

/** Does this request host serve the calendar whose own domain is `customDomain`? */
export function hostIsDomain(host: string | null | undefined, customDomain: string | null | undefined): boolean {
  const d = bare(customDomain);
  return !!d && stripWww(bare(host)) === stripWww(d);
}

/** The origin a calendar's canonical links use: its own domain when it has
 *  one (keeping the exact host the visitor is on), else the platform's. */
export function calendarOrigin(args: {
  customDomain: string | null | undefined;
  host: string | null | undefined;
  platformOrigin: string;
}): string {
  const d = bare(args.customDomain);
  if (!d) return args.platformOrigin;
  return hostIsDomain(args.host, d) ? `https://${bare(args.host)}` : `https://${d}`;
}

/** Where eventhawk.com/<slug> sends a visitor: the calendar's own domain
 *  when one is connected, or null to open the calendar in place. Previews and
 *  local development stay in place so unpublished work can be checked. */
export function slugPathRedirect(args: {
  customDomain: string | null | undefined;
  host: string | null | undefined;
}): string | null {
  const d = bare(args.customDomain);
  if (!d || hostIsDomain(args.host, d)) return null;
  // An unknown host (local development) stays in place too.
  if (!bare(args.host) || isPreviewHost(bare(args.host))) return null;
  if (classifyHost(args.host).kind === "custom") return null;
  return `https://${d}/`;
}
