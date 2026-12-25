import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { duplicateKey } from "@/lib/event-import";
import { MAX_QUEUE_PER_RUN, planIngest, submissionFromItem, type IngestPlan } from "@/lib/feed-ingest";
import { chooseForDelivery } from "@/lib/feed-review-queue";
import { isPreviewHost } from "@/lib/preview-host";
import { ownWorkspace } from "@/lib/workspace.server";

// biome-ignore lint/suspicious/noExplicitAny: several columns are newer than the generated types
type Sb = any;

const MAX_FEED_CHARS = 1_000_000;
const feedSchema = z.string().min(1).max(MAX_FEED_CHARS);

/** Feed ingestion is still being tested: it only answers on a preview or
 *  local address, never on the published site. Decided from the request's
 *  own address, not from anything the caller sends. */
function requirePreview() {
  const host = new URL(getRequest().url).hostname;
  if (!isPreviewHost(host)) {
    throw new Error("Feed import is still being tested and is not available on the live site yet.");
  }
}

/** Visit one page at a time: growing collections never sit in memory here.
 *  Only the compact duplicate keys needed by the plan survive the page. */
async function visitPages<T>(
  run: (from: number, to: number) => Promise<{ data: T[] | null; error: { message: string } | null }>,
  visit: (row: T) => void,
) {
  for (let from = 0; ; ) {
    const { data, error } = await run(from, from + 499);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) return;
    for (const row of data) visit(row);
    from += data.length;
  }
}

/** Everything the plan is compared against, read with the caller's own access.
 *  Limit keys retained to the feed's candidates (at most 500), not the whole
 *  calendar or queue; all pages are still checked. */
async function existing(sb: Sb, coordinatorId: string, wanted: ReadonlySet<string>) {
  const calendarKeys = new Set<string>();
  const reviewKeys = new Set<string>();
  const fromIso = new Date(Date.now() - 24 * 3_600_000).toISOString();
  await visitPages<{ id: string; title: string; start_time: string }>(
    (from, to) => sb.from("events").select("id, title, start_time")
      .eq("coordinator_id", coordinatorId).gte("end_time", fromIso)
      .order("start_time").order("id").range(from, to),
    (e) => {
      const key = duplicateKey(e.title, e.start_time);
      if (wanted.has(key)) calendarKeys.add(key);
    },
  );
  await visitPages<{ id: string; event_data: { title?: string; start_time?: string } | null }>(
    (from, to) => sb.from("event_submissions").select("id, event_data")
      .eq("coordinator_id", coordinatorId).eq("status", "pending")
      .order("submitted_at").order("id").range(from, to),
    (p) => {
      const t = p.event_data?.title;
      const s = p.event_data?.start_time;
      if (t && s && !Number.isNaN(new Date(s).getTime())) {
        const key = duplicateKey(t, s);
        if (wanted.has(key)) reviewKeys.add(key);
      }
    },
  );
  return { calendarKeys, reviewKeys };
}

async function checkedPlan(sb: Sb, coordinatorId: string, ics: string, zone: string) {
  const now = new Date();
  const base = planIngest({ icsText: ics, zone, now });
  const wanted = new Set(base.items.filter((i) => i.start_time).map((i) => duplicateKey(i.title, i.start_time!)));
  const keys = await existing(sb, coordinatorId, wanted);
  return planIngest({ icsText: ics, zone, now, ...keys });
}

/** `calendar_id` lets the page keep practice records apart per calendar. */
export type FeedDryRun = { calendar: string; calendar_id: string; timezone: string; plan: IngestPlan };

/** Dry run: reads a pasted or uploaded calendar feed and reports what would
 *  happen to each event. Writes nothing. */
export const dryRunFeed = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ ics: feedSchema }).parse(d))
  .handler(async ({ data, context }): Promise<FeedDryRun> => {
    requirePreview();
    const sb = context.supabase as Sb;
    const ws = await ownWorkspace(sb, context.userId);
    if (!ws) throw new Error("Finish setting up your calendar before checking a feed.");
    return { calendar: ws.name, calendar_id: ws.coordinator_id, timezone: ws.timezone, plan: await checkedPlan(sb, ws.coordinator_id, data.ics, ws.timezone) };
  });

export type FeedQueueResult = { queued: number; skipped: number; failed: number };

/** Sends the chosen new events to the calendar's own review queue as pending
 *  submissions. The feed is re-read and re-checked here, so only items that
 *  are still new are queued, and nothing is ever published by this step. */
export const queueFeedForReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        ics: feedSchema,
        keys: z.array(z.string().max(200)).min(1).max(MAX_QUEUE_PER_RUN),
        label: z.string().trim().max(80).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<FeedQueueResult> => {
    requirePreview();
    // Preview and published app share a database. This run may not write live
    // data: queue delivery is exercised only against the isolated test backend.
    // The actual preview stays dry-run-only until separate storage is supplied.
    if (!(import.meta.env.DEV && process.env.EVENTHUB_TEST_RUN === "1" &&
      process.env.SUPABASE_URL === "http://127.0.0.1:54199")) {
      throw new Error("Preview is dry-run only: sending is disabled because it shares the live review queue.");
    }
    const sb = context.supabase as Sb;
    const ws = await ownWorkspace(sb, context.userId);
    if (!ws) throw new Error("Finish setting up your calendar before importing a feed.");
    const email = typeof context.claims?.email === "string" ? context.claims.email : null;
    if (!email) throw new Error("Your account has no email address to record as the sender.");

    const plan = await checkedPlan(sb, ws.coordinator_id, data.ics, ws.timezone);
    const { fresh } = chooseForDelivery(plan, data.keys);

    const result: FeedQueueResult = { queued: 0, skipped: data.keys.length - fresh.length, failed: 0 };
    for (const item of fresh) {
      const entry = submissionFromItem(item, data.label);
      const { error } = await sb.from("event_submissions").insert({
        coordinator_id: ws.coordinator_id,
        submitted_by_email: email.toLowerCase(),
        ...entry,
      });
      if (error) result.failed += 1;
      else result.queued += 1;
    }
    return result;
  });
