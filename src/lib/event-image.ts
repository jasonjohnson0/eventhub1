/** Event images: one place that decides what address a visitor's browser
 *  should load for an event's cover or gallery photo.
 *
 *  Uploaded photos live in the private `event-photos` bucket, but the app has
 *  always stored their *public-style* address, which a private bucket refuses
 *  to serve. Rather than opening the bucket, uploaded photos are served
 *  through `/api/public/event-photo/<path>`, which only answers for photos
 *  attached to an approved, non-private event. Pure and dependency-free so
 *  the unit tests can import it. */

const BUCKET = "event-photos";
const STORAGE_RE = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/event-photos\/([^?#]+)/;
const SAFE_PATH = /^[A-Za-z0-9._\-/]+$/;
const IMAGE_EXT = /\.(?:jpe?g|png|webp|gif|avif)$/i;

export const EVENT_PHOTO_ROUTE = "/api/public/event-photo/";

/** The object path inside the event-photos bucket, or null when `url` is not
 *  one of our uploaded photos (or the path is not one we would ever create). */
export function eventPhotoPath(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = STORAGE_RE.exec(url);
  if (!match?.[1]) return null;
  let path: string;
  try {
    path = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return isSafePhotoPath(path) ? path : null;
}

export function isSafePhotoPath(path: string): boolean {
  if (!path || path.length > 300) return false;
  if (!SAFE_PATH.test(path) || !IMAGE_EXT.test(path)) return false;
  return !path.split("/").some((part) => part === "" || part === "." || part === "..");
}

/** What to put in `<img src>`. Uploaded photos go through the app's own
 *  photo address; any other https image passes through; everything else
 *  (http, data:, javascript:, junk) becomes null so the fallback shows.
 *  `origin` makes the result absolute, for share cards and third-party embeds. */
export function resolveEventImage(url: string | null | undefined, origin = ""): string | null {
  const raw = (url ?? "").trim();
  if (!raw) return null;
  if (raw.startsWith(EVENT_PHOTO_ROUTE)) return `${origin}${raw}`;
  if (STORAGE_RE.test(raw) && raw.includes(`/${BUCKET}/`)) {
    const path = eventPhotoPath(raw);
    return path ? `${origin}${EVENT_PHOTO_ROUTE}${path}` : null;
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** Alt text for an event image: the coordinator's own description when they
 *  wrote one, otherwise the event title. Never empty for a content image. */
export function eventImageAlt(alt: string | null | undefined, title: string): string {
  const own = (alt ?? "").trim();
  return own || title;
}
