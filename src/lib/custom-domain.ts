/** Rules for a calendar's own web address (coordinator_profiles.custom_domain).
 *
 *  The value is typed by a coordinator and later decides where a visitor to
 *  that host lands, so it is normalized to a bare host name and may never be
 *  one of the platform's own hosts -- otherwise any coordinator could point
 *  the platform's home page at their calendar. */

const HOST_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Hosts owned by the platform or its hosting, never claimable by a calendar. */
const RESERVED_SUFFIXES = ["lovable.app", "lovable.dev", "lovableproject.com", "localhost", "eventhawk.com"];

export function stripWww(host: string): string {
  return host.replace(/^www\./, "");
}

/** "https://WWW.Example.com/path" -> "www.example.com"; null when it is not a host name. */
export function normalizeHost(input: string | null | undefined): string | null {
  if (!input) return null;
  let h = input.trim().toLowerCase();
  h = h.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  h = h.split(/[/?#]/)[0] ?? "";
  h = h.replace(/:\d+$/, "").replace(/\.$/, "");
  return HOST_RE.test(h) ? h : null;
}

/** True when `host` is the platform's own address or belongs to its hosting. */
export function isPlatformHost(host: string, platformOrigin: string | null | undefined): boolean {
  const h = stripWww(host.toLowerCase().replace(/:\d+$/, ""));
  if (h === "localhost" || /^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true;
  if (RESERVED_SUFFIXES.some((s) => h === s || h.endsWith(`.${s}`))) return true;
  const platform = normalizeHost(platformOrigin);
  return platform != null && stripWww(platform) === h;
}

/** The value to store for a typed domain: a normalized host, null to clear it.
 *  Throws with a message a coordinator can act on. */
export function parseCustomDomain(
  input: string | null | undefined,
  platformOrigin: string | null | undefined,
): string | null {
  if (input == null || input.trim() === "") return null;
  const host = normalizeHost(input);
  if (!host) throw new Error("Enter a domain like events.example.com");
  if (isPlatformHost(host, platformOrigin)) {
    throw new Error("That address belongs to the platform and can't be used for a calendar");
  }
  return host;
}

/** Cleans a coordinator's area list: trimmed, de-duplicated, capped. */
export function cleanAreaList(input: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    const name = raw.trim().replace(/\s+/g, " ").slice(0, 60);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length === 40) break;
  }
  return out;
}
