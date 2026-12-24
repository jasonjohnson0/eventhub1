/** Calendar-feed ingestion, planning half: turn an iCal feed into a list of
 *  candidate events and say what would happen to each. Pure — it reads
 *  nothing and writes nothing, so a dry run is exactly this function.
 *
 *  Nothing a feed contains is ever published directly: the only thing a
 *  "new" item can become is a pending entry in the calendar's review queue. */
import { duplicateKey, rowsFromIcs, type ImportRow } from "./event-import.ts";

export type IngestVerdict =
  | "new" // would be sent to the review queue
  | "on_calendar" // same title + start already on the calendar
  | "in_review" // same title + start already waiting in the review queue
  | "repeat_in_feed" // the feed lists it more than once
  | "past" // already over
  | "invalid"; // cannot be read (no title, no start, bad dates)

export type IngestItem = {
  key: string;
  source: string;
  title: string;
  description: string | null;
  location: string | null;
  start_time: string | null;
  end_time: string | null;
  category: string;
  verdict: IngestVerdict;
  /** Plain-language reasons, shown to the coordinator. */
  notes: string[];
};

export type IngestPlan = {
  items: IngestItem[];
  counts: Record<IngestVerdict, number>;
  feed: { eventsInFile: number; recurringSeries: number; cancelledSkipped: number; truncated: boolean };
};

export const INGEST_VERDICT_LABEL: Record<IngestVerdict, string> = {
  new: "New",
  on_calendar: "Already on your calendar",
  in_review: "Already waiting for review",
  repeat_in_feed: "Listed twice in the feed",
  past: "Already over",
  invalid: "Can't be read",
};

/** The most a single run may send to the review queue. */
export const MAX_QUEUE_PER_RUN = 100;

function verdictFor(
  row: ImportRow,
  now: Date,
  seen: Set<string>,
  calendarKeys: ReadonlySet<string>,
  reviewKeys: ReadonlySet<string>,
): IngestVerdict {
  if (row.errors.length > 0 || !row.title.trim() || !row.start_time || !row.end_time) return "invalid";
  if (new Date(row.end_time).getTime() < now.getTime()) return "past";
  const key = duplicateKey(row.title, row.start_time);
  if (seen.has(key)) return "repeat_in_feed";
  seen.add(key);
  if (calendarKeys.has(key)) return "on_calendar";
  if (reviewKeys.has(key)) return "in_review";
  return "new";
}

export function planIngest(input: {
  icsText: string;
  zone: string;
  now?: Date;
  /** duplicateKey() of events already on the calendar. */
  calendarKeys?: ReadonlySet<string>;
  /** duplicateKey() of submissions still pending review. */
  reviewKeys?: ReadonlySet<string>;
}): IngestPlan {
  const now = input.now ?? new Date();
  const parsed = rowsFromIcs(input.icsText, input.zone, now);
  const seen = new Set<string>();
  const counts: Record<IngestVerdict, number> = {
    new: 0,
    on_calendar: 0,
    in_review: 0,
    repeat_in_feed: 0,
    past: 0,
    invalid: 0,
  };
  const items = parsed.rows.map((row): IngestItem => {
    const verdict = verdictFor(row, now, seen, input.calendarKeys ?? new Set(), input.reviewKeys ?? new Set());
    counts[verdict] += 1;
    return {
      key: row.key,
      source: row.source,
      title: row.title,
      description: row.description,
      location: row.location,
      start_time: row.start_time,
      end_time: row.end_time,
      category: row.category,
      verdict,
      notes: verdict === "invalid" ? row.errors : row.warnings,
    };
  });
  return {
    items,
    counts,
    feed: {
      eventsInFile: parsed.eventsInFile,
      recurringSeries: parsed.recurringSeries,
      cancelledSkipped: parsed.cancelledSkipped,
      truncated: parsed.truncated,
    },
  };
}

/** The review-queue entry for one new feed item. Always pending. */
export function submissionFromItem(item: IngestItem, feedLabel: string) {
  if (item.verdict !== "new" || !item.start_time || !item.end_time) {
    throw new Error("Only new feed items can be sent for review.");
  }
  const label = feedLabel.trim().slice(0, 80) || "a calendar feed";
  return {
    status: "pending" as const,
    event_data: {
      title: item.title.slice(0, 160),
      description: item.description ? item.description.slice(0, 4000) : null,
      location: item.location ? item.location.slice(0, 300) : null,
      category: item.category,
      start_time: item.start_time,
      end_time: item.end_time,
      image_url: null,
      image_alt: null,
      contact_name: `Feed: ${label}`,
      source: { kind: "ical" as const, label },
    },
  };
}

export function planSummary(plan: IngestPlan): string {
  const c = plan.counts;
  const parts = [`${c.new} new`];
  if (c.on_calendar) parts.push(`${c.on_calendar} already on your calendar`);
  if (c.in_review) parts.push(`${c.in_review} already waiting for review`);
  if (c.repeat_in_feed) parts.push(`${c.repeat_in_feed} listed twice`);
  if (c.past) parts.push(`${c.past} already over`);
  if (c.invalid) parts.push(`${c.invalid} unreadable`);
  return parts.join(", ");
}
