import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { FileUp, FlaskConical, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { dryRunFeed, queueFeedForReview, type FeedDryRun, type FeedQueueResult } from "@/lib/feed-ingest.functions";
import { INGEST_VERDICT_LABEL, MAX_QUEUE_PER_RUN, planSummary, type IngestItem } from "@/lib/feed-ingest";
import {
  applyPractice,
  clearPractice,
  emptyPracticeQueue,
  parsePracticeQueue,
  practiceRecordsFor,
  practiceSend,
  type DeliveryOutcome,
  type PracticeQueue,
} from "@/lib/feed-review-queue";
import { fmtEventDate, fmtTime } from "@/lib/event-dates";

export const Route = createFileRoute("/_authenticated/coordinator/ingest")({
  head: () => ({
    meta: [
      { title: "Check a calendar feed — EventHawk" },
      {
        name: "description",
        content: "Dry-run a calendar feed: see which events are new and which are already on your calendar or waiting for review.",
      },
      { property: "og:title", content: "Check a calendar feed — EventHawk" },
      { property: "og:description", content: "Dry-run an iCal feed for your own calendar without publishing any events." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: IngestPage,
});

const MAX_FILE_BYTES = 1_000_000;
/** Where the practice queue is kept: this browser tab only. */
const PRACTICE_KEY = "eventhub.feed-practice.v1";

function IngestPage() {
  // Queue writes are only enabled by the isolated test runner. The real preview
  // shares live data and therefore always stays dry-run-only.
  const [isolated, setIsolated] = useState(false);
  useEffect(() => setIsolated(import.meta.env.DEV && import.meta.env.VITE_SUPABASE_URL === "http://127.0.0.1:54199"), []);
  const runDry = useServerFn(dryRunFeed);
  const runQueue = useServerFn(queueFeedForReview);
  const [ics, setIcs] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<FeedDryRun | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [queued, setQueued] = useState<FeedQueueResult | null>(null);

  // Practice queue: kept in this browser tab, never sent to the server.
  const [practice, setPractice] = useState<PracticeQueue>(emptyPracticeQueue);
  const [practiceReset, setPracticeReset] = useState(false);
  const [practised, setPractised] = useState<DeliveryOutcome | null>(null);
  const [failFirst, setFailFirst] = useState(false);
  useEffect(() => {
    try {
      const read = parsePracticeQueue(window.sessionStorage.getItem(PRACTICE_KEY));
      setPractice(read.queue);
      setPracticeReset(read.recovered);
    } catch {
      // Tab storage unavailable: the practice queue simply lasts until reload.
    }
  }, []);
  function keepPractice(next: PracticeQueue) {
    setPractice(next);
    try {
      window.sessionStorage.setItem(PRACTICE_KEY, JSON.stringify(next));
    } catch {
      // See above.
    }
  }

  // What the coordinator sees: the server's dry run, re-read against their
  // own practice records so a repeat check recognises what was practised.
  const plan = useMemo(
    () => (result ? applyPractice(result.plan, practice, result.calendar_id) : null),
    [result, practice],
  );
  const fresh = useMemo(() => plan?.items.filter((i) => i.verdict === "new") ?? [], [plan]);
  const held = useMemo(() => (result ? practiceRecordsFor(practice, result.calendar_id) : []), [result, practice]);

  function practise() {
    if (!result || !plan || picked.size === 0) return;
    const firstPicked = plan.items.find((i) => i.verdict === "new" && picked.has(i.key));
    const out = practiceSend(practice, {
      tenant: result.calendar_id,
      plan,
      keys: [...picked],
      label,
      ...(failFirst && firstPicked ? { failKeys: new Set([firstPicked.key]) } : {}),
    });
    keepPractice(out.queue);
    setPractised(out.outcome);
    setPracticeReset(false);
    // What failed stays ticked, so trying again is one click.
    setPicked(new Set(out.outcome.failed.map((f) => f.key)));
    setFailFirst(false);
  }

  async function check() {
    if (!ics.trim()) return toast.error("Paste a calendar feed or choose an .ics file first.");
    setBusy(true);
    setQueued(null);
    setPractised(null);
    try {
      const out = await runDry({ data: { ics } });
      setResult(out);
      const shown = applyPractice(out.plan, practice, out.calendar_id);
      setPicked(new Set(shown.items.filter((i) => i.verdict === "new").slice(0, MAX_QUEUE_PER_RUN).map((i) => i.key)));
    } catch (e) {
      setResult(null);
      toast.error(e instanceof Error ? e.message : "That feed could not be read.");
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (picked.size === 0) return;
    setBusy(true);
    try {
      const out = await runQueue({ data: { ics, keys: [...picked], label } });
      setQueued(out);
      // Re-check so the list shows the sent events as waiting for review.
      const again = await runDry({ data: { ics } });
      setResult(again);
      setPicked(new Set());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send those events for review.");
    } finally {
      setBusy(false);
    }
  }

  function toggle(key: string, on: boolean) {
    setPicked((old) => {
      const next = new Set(old);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Check a calendar feed</h1>
          <Badge variant="outline" className="gap-1">
            <FlaskConical className="h-3 w-3" aria-hidden="true" /> Being tested
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          Paste or upload another calendar's feed to see which of its events are new to you. Checking changes
          nothing. New events you choose go to your{" "}
          <Link to="/submissions" className="underline underline-offset-2">
            review queue
          </Link>{" "}
          as pending — nothing is published until you approve it there. Feeds are not checked automatically.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">The feed</CardTitle>
          <CardDescription>An .ics file, or its text. Up to 1 MB.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              id="feed-file"
              type="file"
              accept=".ics,text/calendar"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (f.size > MAX_FILE_BYTES) return toast.error("That file is larger than 1 MB.");
                setIcs(await f.text());
                setResult(null);
                if (!label) setLabel(f.name.replace(/\.ics$/i, ""));
              }}
            />
            <Button asChild variant="outline">
              <label htmlFor="feed-file" className="cursor-pointer">
                <FileUp className="mr-2 h-4 w-4" aria-hidden="true" /> Choose .ics file
              </label>
            </Button>
            <div className="min-w-0 flex-1 space-y-1">
              <Label htmlFor="feed-label" className="text-xs">
                Where it's from (shown to the reviewer)
              </Label>
              <Input
                id="feed-label"
                value={label}
                maxLength={80}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Chamber of Commerce calendar"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="feed-text" className="text-xs">
              Feed text
            </Label>
            <Textarea
              id="feed-text"
              rows={6}
              value={ics}
              onChange={(e) => {
                setIcs(e.target.value);
                setResult(null);
              }}
              placeholder="BEGIN:VCALENDAR…"
              className="font-mono text-xs"
            />
          </div>
          <Button onClick={check} disabled={busy || !ics.trim()}>
            {busy && !result ? "Checking…" : "Check feed (changes nothing)"}
          </Button>
        </CardContent>
      </Card>

      {queued ? (
        <p role="status" data-testid="ingest-queued" className="rounded-md border bg-muted/40 p-3 text-sm">
          {queued.queued} sent to your review queue as pending.
          {queued.skipped > 0 ? ` ${queued.skipped} skipped because they were no longer new.` : ""}
          {queued.failed > 0 ? ` ${queued.failed} could not be sent.` : ""}
        </p>
      ) : null}

      {practiceReset ? (
        <p role="status" data-testid="practice-reset" className="rounded-md border bg-muted/40 p-3 text-sm">
          Your saved practice queue could not be read in full, so the unreadable part was discarded. Nothing real was
          affected — practice records only ever exist in this browser tab.
        </p>
      ) : null}

      {result && plan ? (
        <Card data-testid="ingest-plan">
          <CardHeader>
            <CardTitle className="text-base">Dry run for {result.calendar}</CardTitle>
            <CardDescription data-testid="ingest-summary">
              {planSummary(plan)}. Times read in {result.timezone}.
              {plan.feed.cancelledSkipped > 0 ? ` ${plan.feed.cancelledSkipped} cancelled in the feed and left out.` : ""}
              {plan.feed.truncated ? " The feed was longer than one check allows; the rest was left out." : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="divide-y rounded-md border">
              {plan.items.map((item) => (
                <PlanRow key={item.key} item={item} checked={picked.has(item.key)} onToggle={toggle} zone={result.timezone} />
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={practise} disabled={busy || picked.size === 0} variant="secondary">
                <FlaskConical className="mr-2 h-4 w-4" aria-hidden="true" />
                Practise sending {picked.size}
              </Button>
              <div className="flex items-center gap-2 text-sm">
                <Checkbox id="practice-fail" checked={failFirst} onCheckedChange={(v) => setFailFirst(v === true)} />
                <Label htmlFor="practice-fail" className="font-normal">
                  Make the first one fail, to practise recovering
                </Label>
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              Practice keeps the chosen events in this browser tab only, so you can see how pending entries, repeat
              checks and failures behave. Nothing is sent anywhere and your real review queue is not touched.
            </p>
            <div className="flex flex-wrap items-center gap-3 border-t pt-4">
              <Button onClick={send} disabled={!isolated || busy || picked.size === 0}>
                <Send className="mr-2 h-4 w-4" aria-hidden="true" />
                Send {picked.size} to review queue
              </Button>
              {!isolated ? <p role="status" className="text-sm text-muted-foreground">
                Sending is disabled here: preview shares the live review queue. Checking never changes data.
              </p> : null}
              <p className="text-sm text-muted-foreground">
                {fresh.length === 0
                  ? "Nothing new in this feed."
                  : `Up to ${MAX_QUEUE_PER_RUN} per run. Each one waits for your approval.`}
              </p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {practised ? (
        <div role="status" data-testid="practice-outcome" className="space-y-1 rounded-md border bg-muted/40 p-3 text-sm">
          <p>
            Practice run: {practised.queued.length} added to your practice queue as pending.
            {practised.skipped.length > 0 ? ` ${practised.skipped.length} skipped because they were not new.` : ""}
            {practised.failed.length > 0 ? ` ${practised.failed.length} failed.` : ""}
          </p>
          {practised.failed.map((f) => (
            <p key={f.key} className="text-destructive">
              {f.title}: {f.reason} It is still marked New and still ticked — choose “Practise sending” to try again.
            </p>
          ))}
        </div>
      ) : null}

      {result && held.length > 0 ? (
        <Card data-testid="practice-queue">
          <CardHeader>
            <CardTitle className="text-base">Practice queue for {result.calendar}</CardTitle>
            <CardDescription>
              {held.length} pending, in this browser tab only. Not your real review queue: nobody else can see these,
              nothing is published, and they are gone when you close the tab.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <ul className="divide-y rounded-md border">
              {held.map((r) => (
                <li
                  key={r.id}
                  data-testid="practice-row"
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 p-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{r.title}</p>
                    <p className="truncate text-muted-foreground">
                      {fmtEventDate(r.start_time, result.timezone, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
                      {" · "}
                      {fmtTime(r.start_time, result.timezone)}
                      {r.label ? ` · from ${r.label}` : ""}
                    </p>
                  </div>
                  <Badge variant="outline" className="shrink-0">
                    Pending (practice)
                  </Badge>
                </li>
              ))}
            </ul>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                keepPractice(clearPractice(practice, result.calendar_id));
                setPractised(null);
              }}
            >
              <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" /> Clear practice queue
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function PlanRow({
  item,
  checked,
  onToggle,
  zone,
}: {
  item: IngestItem;
  checked: boolean;
  onToggle: (key: string, on: boolean) => void;
  zone: string;
}) {
  const isNew = item.verdict === "new";
  return (
    <li
      data-testid="ingest-row"
      data-verdict={item.verdict}
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 p-3 text-sm"
    >
      <Checkbox
        checked={checked}
        disabled={!isNew}
        onCheckedChange={(v) => onToggle(item.key, v === true)}
        aria-label={`Send ${item.title || item.source} for review`}
        className="mt-0.5"
      />
      <div className="min-w-0">
        <p className="truncate font-medium">{item.title || "(no title)"}</p>
        <p className="truncate text-muted-foreground">
          {item.start_time
            ? `${fmtEventDate(item.start_time, zone, { weekday: "short", month: "short", day: "numeric", year: "numeric" })} · ${fmtTime(item.start_time, zone)}`
            : "No date"}
          {item.location ? ` · ${item.location}` : ""}
        </p>
        {item.notes.length > 0 ? <p className="text-xs text-muted-foreground">{item.notes.join(" · ")}</p> : null}
      </div>
      <Badge variant={isNew ? "default" : "outline"} className="shrink-0">
        {INGEST_VERDICT_LABEL[item.verdict]}
      </Badge>
    </li>
  );
}
