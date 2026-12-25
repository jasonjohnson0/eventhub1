/** What a visitor has typed into Submit Event, kept in their own browser tab
 *  so that signing in (or an upload that fails) never costs them the form.
 *  Text only: no photo, and never the hidden spam-trap field. Pure. */

export const SUBMISSION_DRAFT_KEY = "eventhub.submit-draft.v1";

export const DRAFT_FIELDS = [
  "submitted_by_email",
  "contact_name",
  "title",
  "description",
  "venue",
  "address",
  "city",
  "zip",
  "category",
  "date",
  "start",
  "end",
] as const;
export type DraftField = (typeof DRAFT_FIELDS)[number];
export type SubmissionDraft = { fields: Record<DraftField, string>; calendar: string | null; area: string };

const LIMITS: Record<DraftField, number> = {
  submitted_by_email: 254,
  contact_name: 120,
  title: 160,
  description: 4000,
  venue: 120,
  address: 160,
  city: 80,
  zip: 10,
  category: 40,
  date: 10,
  start: 5,
  end: 5,
};

export function serializeDraft(draft: SubmissionDraft): string {
  const fields = {} as Record<DraftField, string>;
  for (const f of DRAFT_FIELDS) fields[f] = String(draft.fields[f] ?? "").slice(0, LIMITS[f]);
  return JSON.stringify({ v: 1, fields, calendar: draft.calendar, area: draft.area.slice(0, 60) });
}

/** Null when there is nothing usable (missing, damaged or empty). */
export function parseDraft(raw: string | null | undefined): SubmissionDraft | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const obj = data as { v?: unknown; fields?: unknown; calendar?: unknown; area?: unknown } | null;
  if (!obj || typeof obj !== "object" || obj.v !== 1 || !obj.fields || typeof obj.fields !== "object") return null;
  const src = obj.fields as Record<string, unknown>;
  const fields = {} as Record<DraftField, string>;
  for (const f of DRAFT_FIELDS) {
    const v = src[f];
    fields[f] = typeof v === "string" ? v.slice(0, LIMITS[f]) : "";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.date)) fields.date = "";
  if (!/^\d{2}:\d{2}$/.test(fields.start)) fields.start = "";
  if (!/^\d{2}:\d{2}$/.test(fields.end)) fields.end = "";
  const draft: SubmissionDraft = {
    fields,
    calendar: typeof obj.calendar === "string" && /^[a-z0-9-]{1,40}$/.test(obj.calendar) ? obj.calendar : null,
    area: typeof obj.area === "string" ? obj.area.slice(0, 60) : "",
  };
  return draftHasText(draft) ? draft : null;
}

/** Has the visitor typed anything worth keeping? The default category alone does not count. */
export function draftHasText(draft: SubmissionDraft): boolean {
  return DRAFT_FIELDS.some((f) => f !== "category" && draft.fields[f].trim() !== "");
}

/** A sentence for a photo that could not be attached. Never blames the visitor's text. */
export function photoProblem(reason: "signed_out" | "not_image" | "too_large" | "failed"): string {
  const keep = "Everything you typed is still here, and you can send the event without a photo.";
  if (reason === "signed_out") return `Photos can only be attached while you're signed in, so this one wasn't added. ${keep}`;
  if (reason === "not_image") return `That file isn't a picture, so it wasn't added. ${keep}`;
  if (reason === "too_large") return `That photo is larger than 5 MB, so it wasn't added. ${keep}`;
  return `The photo couldn't be attached this time. ${keep}`;
}

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
