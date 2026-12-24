/** Is this request being served from a preview (or local development) rather
 *  than the published site? Used to keep unfinished features out of the live
 *  site. It selects behaviour only — it never authorises anyone. */

const SUFFIXES = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"];
const LIVE_SUFFIXES = [".lovableproject.com", ".lovableproject-dev.com"];
const STATIC_PREVIEW = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/;
const DEV_PROJECT = /^project--[0-9a-f-]{36}-dev$/;
const BRANDED_LIVE = /^live--[0-9a-f-]{36}(?:-thr[_-][a-z0-9]+)?$/;

export function isPreviewHost(hostname: string | null | undefined): boolean {
  const host = (hostname ?? "").trim().toLowerCase().replace(/:\d+$/, "");
  if (!host) return false;
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") return true;
  if (LIVE_SUFFIXES.some((s) => host.endsWith(s))) return true;
  const suffix = SUFFIXES.find((s) => host.endsWith(s));
  if (!suffix) return false;
  const labels = host.slice(0, -suffix.length).split(".");
  const first = labels[0] ?? "";
  if (STATIC_PREVIEW.test(first)) return labels.length <= 2;
  if (DEV_PROJECT.test(first)) return labels.length === 1;
  // Branded live previews carry exactly one workspace label after the first.
  if (BRANDED_LIVE.test(first)) return labels.length === 2;
  return false;
}
