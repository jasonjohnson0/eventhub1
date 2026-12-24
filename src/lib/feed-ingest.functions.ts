import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { duplicateKey } from "@/lib/event-import";
import { MAX_QUEUE_PER_RUN, planIngest, submissionFromItem, type IngestPlan } from "@/lib/feed-ingest";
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

async function pageAll<T>(run: (from: number, to: number) => Promise<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await run(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

/** Everything the plan is compared against, read with the caller's own access. */
async function existing(sb: Sb, coordinatorId: string) {
  const fromIso = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const events = await pageAll<{ id: string; title: string; start_time: string }>((from, to) =>
    sb
      .from("events")
      .select("id, title, start_time")
      .eq("coordinator_id", coordinatorId)
      .gte("end_time", fromIso)
      .order("start_time")
      .order("id")
      .range(from, to),
  );
  const pending = await pageAll<{ id: string; event_data: { title?: string; start_time?: string } | null }>((from, to) =>
    sb
      .from("event_submissions")
      .select("id, event_data")
      .eq("coordinator_id", coordinatorId)
      .eq("status", "pending")
      .order("submitted_at")
      .order("id")
      .range(from, to),
  );
  const calendarKeys = new Set(events.map((e) => duplicateKey(e.title, e.start_time)));
  const reviewKeys = new Set<string>();
  for (const p of pending) {
    const t = p.event_data?.title;
    const s = p.event_data?.start_time;
    if (t && s && !Number.isNaN(new Date(s).getTime())) reviewKeys.add(duplicateKey(t, s));
  }
  return { calendarKeys, reviewKeys };
}

export type FeedDryRun = { calendar: string; timezone: string; plan: IngestPlan };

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
    const keys = await existing(sb, ws.coordinator_id);
    return { calendar: ws.name, timezone: ws.timezone, plan: planIngest({ icsText: data.ics, zone: ws.timezone, ...keys }) };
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
    const sb = context.supabase as Sb;
    const ws = await ownWorkspace(sb, context.userId);
    if (!ws) throw new Error("Finish setting up your calendar before importing a feed.");
    const email = typeof context.claims?.email === "string" ? context.claims.email : null;
    if (!email) throw new Error("Your account has no email address to record as the sender.");

    const keys = await existing(sb, ws.coordinator_id);
    const plan = planIngest({ icsText: data.ics, zone: ws.timezone, ...keys });
    const wanted = new Set(data.keys);
    const chosen = plan.items.filter((i) => wanted.has(i.key));
    const fresh = chosen.filter((i) => i.verdict === "new").slice(0, MAX_QUEUE_PER_RUN);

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
