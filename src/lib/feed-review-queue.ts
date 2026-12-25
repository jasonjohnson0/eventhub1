/** Feed ingestion, delivery half — and a practice review queue that lives
 *  only on the coordinator's own device.
 *
 *  Pure: nothing here reads or writes a database, storage or the network.
 *  The practice queue is plain data the caller keeps (the page keeps it in
 *  the browser tab), so pending records, repeat imports, separation between
 *  calendars, failures and recovery can all be exercised offline. There is
 *  no function in this file that can reach a real review queue. */
import { duplicateKey } from "./event-import.ts";
import { MAX_QUEUE_PER_RUN, submissionFromItem, type IngestItem, type IngestPlan, type IngestVerdict } from "./feed-ingest.ts";

export type DeliveryFailure = { key: string; title: string; reason: string };
export type DeliveryOutcome = {
  /** Item keys that were queued. */
  queued: string[];
  /** Item keys that were asked for but are not (or no longer) new. */
  skipped: string[];
  failed: DeliveryFailure[];
};

/** Which of the asked-for items may be sent: only ones the plan still calls
 *  new, each once, capped per run. Everything else is reported as skipped. */
export function chooseForDelivery(plan: IngestPlan, keys: readonly string[]): { fresh: IngestItem[]; skipped: string[] } {
  const wanted = new Set(keys);
  const fresh: IngestItem[] = [];
  const taken = new Set<string>();
  for (const item of plan.items) {
    if (!wanted.has(item.key) || item.verdict !== "new" || !item.start_time) continue;
    if (fresh.length >= MAX_QUEUE_PER_RUN) break;
    fresh.push(item);
    taken.add(item.key);
  }
  return { fresh, skipped: [...wanted].filter((k) => !taken.has(k)) };
}

// ---------------------------------------------------------------------------
// Practice queue
// ---------------------------------------------------------------------------

export type PracticeRecord = {
  id: string;
  /** The calendar the record belongs to. Records never cross calendars. */
  tenant: string;
  /** duplicateKey() of title + start, used to recognise a repeat import. */
  key: string;
  status: "pending";
  title: string;
  start_time: string;
  end_time: string;
  location: string | null;
  category: string;
  label: string;
  queued_at: string;
};

export type PracticeQueue = { version: 1; seq: number; records: PracticeRecord[] };

export const PRACTICE_QUEUE_LIMIT = 500;
export const SIMULATED_FAILURE = "Simulated failure — nothing was saved for this one.";

export function emptyPracticeQueue(): PracticeQueue {
  return { version: 1, seq: 0, records: [] };
}

export function practiceRecordsFor(queue: PracticeQueue, tenant: string): PracticeRecord[] {
  return queue.records.filter((r) => r.tenant === tenant);
}

/** Sends the chosen new items to the practice queue. One failed item never
 *  stops the others, and a failed item leaves no record behind, so trying
 *  again cannot produce a second copy. */
export function practiceSend(
  queue: PracticeQueue,
  input: {
    tenant: string;
    plan: IngestPlan;
    keys: readonly string[];
    label: string;
    now?: Date;
    /** Item keys to fail on purpose, to rehearse recovery. */
    failKeys?: ReadonlySet<string>;
  },
): { queue: PracticeQueue; outcome: DeliveryOutcome } {
  if (!input.tenant) throw new Error("A practice record needs the calendar it belongs to.");
  const { fresh, skipped } = chooseForDelivery(input.plan, input.keys);
  const outcome: DeliveryOutcome = { queued: [], skipped: [...skipped], failed: [] };
  const records = [...queue.records];
  let seq = queue.seq;
  const held = new Set(records.filter((r) => r.tenant === input.tenant).map((r) => r.key));
  const queuedAt = (input.now ?? new Date()).toISOString();
  for (const item of fresh) {
    const key = duplicateKey(item.title, item.start_time!);
    if (held.has(key)) {
      outcome.skipped.push(item.key);
      continue;
    }
    if (input.failKeys?.has(item.key)) {
      outcome.failed.push({ key: item.key, title: item.title, reason: SIMULATED_FAILURE });
      continue;
    }
    if (records.length >= PRACTICE_QUEUE_LIMIT) {
      outcome.failed.push({ key: item.key, title: item.title, reason: "The practice queue is full — clear it and try again." });
      continue;
    }
    // Same shape a real pending entry would have, so the two cannot drift.
    const entry = submissionFromItem(item, input.label);
    seq += 1;
    records.push({
      id: `practice-${seq}`,
      tenant: input.tenant,
      key,
      status: entry.status,
      title: entry.event_data.title,
      start_time: entry.event_data.start_time,
      end_time: entry.event_data.end_time,
      location: entry.event_data.location,
      category: entry.event_data.category,
      label: entry.event_data.source.label,
      queued_at: queuedAt,
    });
    held.add(key);
    outcome.queued.push(item.key);
  }
  return { queue: { version: 1, seq, records }, outcome };
}

export const IN_PRACTICE_NOTE = "Waiting in your practice queue on this device";

/** Re-reads a plan against one calendar's practice records: an item already
 *  practised stops being "new", exactly as it would after a real send. */
export function applyPractice(plan: IngestPlan, queue: PracticeQueue, tenant: string): IngestPlan {
  const held = new Set(practiceRecordsFor(queue, tenant).map((r) => r.key));
  if (held.size === 0) return plan;
  const counts: Record<IngestVerdict, number> = { new: 0, on_calendar: 0, in_review: 0, repeat_in_feed: 0, past: 0, invalid: 0 };
  const items = plan.items.map((item): IngestItem => {
    const hit = item.verdict === "new" && !!item.start_time && held.has(duplicateKey(item.title, item.start_time));
    const next = hit ? { ...item, verdict: "in_review" as const, notes: [...item.notes, IN_PRACTICE_NOTE] } : item;
    counts[next.verdict] += 1;
    return next;
  });
  return { ...plan, items, counts };
}

export function clearPractice(queue: PracticeQueue, tenant: string): PracticeQueue {
  return { ...queue, records: queue.records.filter((r) => r.tenant !== tenant) };
}

const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const isInstant = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(new Date(v).getTime());

/** Reads a saved practice queue back. Anything unreadable is dropped rather
 *  than trusted; `recovered` says so, so the page can tell the coordinator. */
export function parsePracticeQueue(raw: string | null | undefined): { queue: PracticeQueue; recovered: boolean } {
  if (!raw) return { queue: emptyPracticeQueue(), recovered: false };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { queue: emptyPracticeQueue(), recovered: true };
  }
  const obj = data as { version?: unknown; seq?: unknown; records?: unknown } | null;
  if (!obj || typeof obj !== "object" || obj.version !== 1 || !Array.isArray(obj.records)) {
    return { queue: emptyPracticeQueue(), recovered: true };
  }
  const records: PracticeRecord[] = [];
  const seen = new Set<string>();
  let dropped = false;
  for (const r of obj.records as Record<string, unknown>[]) {
    const ok = r && typeof r === "object" && isText(r["id"], 40) && isText(r["tenant"], 80) && isText(r["key"], 400) &&
      r["status"] === "pending" && isText(r["title"], 160) && isInstant(r["start_time"]) && isInstant(r["end_time"]) &&
      isInstant(r["queued_at"]) && typeof r["label"] === "string" && typeof r["category"] === "string" &&
      (r["location"] === null || typeof r["location"] === "string");
    const once = ok ? `${String(r["tenant"])}\u0000${String(r["key"])}` : "";
    if (!ok || seen.has(once) || records.length >= PRACTICE_QUEUE_LIMIT) {
      dropped = true;
      continue;
    }
    seen.add(once);
    records.push({
      id: r["id"] as string, tenant: r["tenant"] as string, key: r["key"] as string, status: "pending",
      title: r["title"] as string, start_time: r["start_time"] as string, end_time: r["end_time"] as string,
      location: (r["location"] as string | null) ?? null, category: r["category"] as string,
      label: (r["label"] as string).slice(0, 80), queued_at: r["queued_at"] as string,
    });
  }
  const seq = typeof obj.seq === "number" && Number.isFinite(obj.seq) ? Math.max(obj.seq, records.length) : records.length;
  return { queue: { version: 1, seq, records }, recovered: dropped };
}
