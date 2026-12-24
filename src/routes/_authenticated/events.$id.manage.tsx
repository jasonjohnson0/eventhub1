import { getCoordinatorProfile } from "@/lib/onboarding.functions";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  getEvent,
  updateEvent,
  deleteMyEvent,
  updateEventCoverImage,
} from "@/lib/events.functions";
import { recordShare, recordClick, upsertRsvp } from "@/lib/tracking.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { colorForEvent } from "@/lib/event-colors";
import {
  Calendar,
  MapPin,
  Users,
  Share2,
  Eye,
  Facebook,
  Twitter,
  Mail,
  Link2,
  Video,
  Download,
  ExternalLink,
  EyeOff,
} from "lucide-react";
import { CATEGORIES, categoryClasses, categoryLabel, type EventCategory } from "@/lib/categories";
import { deleteSeriesInstance } from "@/lib/series.functions";
import { Repeat, ClipboardCheck, UserCheck, ImageIcon, Pencil, Trash2, Lock, ChevronDown } from "lucide-react";
import { leaveWaitlist } from "@/lib/attendee.functions";
import { useNavigate } from "@tanstack/react-router";
import { InviteAttendeesModal } from "@/components/invite-attendees-modal";
import {
  listEventInvitations,
  sendEventAnnouncement,
  scheduleReminders,
} from "@/lib/communications.functions";
import { Textarea } from "@/components/ui/textarea";
import { generateEventIcal, updateEventFormat } from "@/lib/distribution.functions";
import { Input } from "@/components/ui/input";
import { TicketManager } from "@/components/ticket-manager";
import { PhotoGallery } from "@/components/photo-gallery";
import { EventImage } from "@/components/event-image";
import { SponsorCreativeEditor } from "@/components/sponsor-creative-editor";
import { EmailLogTable } from "@/components/email-log-table";
import { BarChart3, Smartphone } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DEFAULT_TIMEZONE,
  instantToWallTimeInput,
  zonedWallTimeToInstant,
} from "@/lib/timezone";
import { TimezonePicker } from "@/components/timezone-picker";
import { GuestListCard } from "@/components/guest-list";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

type Visibility = "public" | "unlisted" | "private";
const VISIBILITY_UI: Record<Visibility, { label: string; hint: string; icon: React.ReactNode }> = {
  public: { label: "Public", hint: "Listed on your calendar, embed, iCal and search.", icon: <Eye className="mr-1 h-3.5 w-3.5" /> },
  unlisted: { label: "Unlisted", hint: "Hidden from listings; anyone with the link can view.", icon: <EyeOff className="mr-1 h-3.5 w-3.5" /> },
  private: { label: "Private", hint: "Invite-only. Guests must accept an invite to see it.", icon: <Lock className="mr-1 h-3.5 w-3.5" /> },
};

export const Route = createFileRoute("/_authenticated/events/$id/manage")({
  component: EventPage,
  head: () => ({ meta: [{ title: "Event — EventHub" }] }),
});

type Data = Awaited<ReturnType<typeof getEvent>>;

function EventFormatEditor({
  eventId,
  initialFormat,
  initialLink,
  initialProvider,
  onSaved,
}: {
  eventId: string;
  initialFormat: "in_person" | "virtual" | "hybrid";
  initialLink: string | null;
  initialProvider: string;
  onSaved: () => void;
}) {
  const [format, setFormat] = useState<"in_person" | "virtual" | "hybrid">(initialFormat);
  const [link, setLink] = useState(initialLink ?? "");
  const [provider, setProvider] = useState<"zoom" | "google_meet" | "youtube" | "none">(
    (initialProvider as "zoom" | "google_meet" | "youtube" | "none") ?? "none",
  );
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    try {
      await updateEventFormat({
        data: {
          event_id: eventId,
          event_format: format,
          virtual_link: format === "in_person" ? null : link || null,
          livestream_provider: format === "in_person" ? "none" : provider,
        },
      });
      toast.success("Format updated");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed");
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="rounded-md border p-3 space-y-3">
      <div className="text-sm font-medium">Event format</div>
      <div className="flex flex-wrap gap-3 text-sm">
        {(["in_person", "virtual", "hybrid"] as const).map((f) => (
          <label key={f} className="flex items-center gap-1">
            <input
              type="radio"
              name={`fmt-${eventId}`}
              checked={format === f}
              onChange={() => setFormat(f)}
            />
            <span className="capitalize">{f.replace("_", " ")}</span>
          </label>
        ))}
      </div>
      {format !== "in_person" && (
        <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
          <Input
            type="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://zoom.us/j/…"
          />
          <Select value={provider} onValueChange={(v) => setProvider(v as typeof provider)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="zoom">Zoom</SelectItem>
              <SelectItem value="google_meet">Google Meet</SelectItem>
              <SelectItem value="youtube">YouTube</SelectItem>
              <SelectItem value="none">Other</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      <Button size="sm" variant="outline" onClick={save} disabled={saving}>
        {saving ? "Saving…" : "Save format"}
      </Button>
    </div>
  );
}

function HeaderImageEditor({
  eventId,
  initialUrl,
  initialAlt,
  onSaved,
}: {
  eventId: string;
  initialUrl: string | null;
  initialAlt: string | null;
  onSaved: (url: string | null, alt: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(initialUrl ?? "");
  const [alt, setAlt] = useState(initialAlt ?? "");
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const next = url.trim() || null;
      const nextAlt = alt.trim() || null;
      await updateEventCoverImage({
        data: { event_id: eventId, landscape_image_url: next, image_alt_text: nextAlt },
      });
      onSaved(next, nextAlt);
      setEditing(false);
      toast.success(next ? "Header image updated" : "Header image removed");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update header image");
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <Button
        size="sm"
        variant="secondary"
        className="absolute right-3 top-3 gap-1.5 shadow"
        onClick={() => {
          setUrl(initialUrl ?? "");
          setAlt(initialAlt ?? "");
          setEditing(true);
        }}
      >
        <Pencil className="h-3.5 w-3.5" />
        {initialUrl ? "Change header image" : "Add header image"}
      </Button>
    );
  }

  return (
    <div className="absolute inset-x-3 top-3 flex flex-col gap-2 rounded-md border bg-background/95 p-3 shadow-lg">
      <Input
        type="url"
        autoFocus
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://…"
      />
      {url.trim() && (
        <Input
          value={alt}
          onChange={(e) => setAlt(e.target.value)}
          placeholder="Describe the image (for screen readers)"
        />
      )}
      <div className="flex gap-2">
        <Button size="sm" onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={saving}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function EventPage() {
  // Every hook this component uses lives above the two guards below, and has to
  // stay there. They used to sit after them, so the loading render called six
  // hooks and the render after data arrived called twelve -- "Rendered more
  // hooks than during the previous render", every single time, which meant the
  // error boundary and nobody could open this page at all.
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [distanceMi, setDistanceMi] = useState<number | null>(null);
  const [invStats, setInvStats] = useState<{
    total: number;
    opened: number;
    clicked: number;
    responded: number;
  } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [commsBusy, setCommsBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [eTitle, setETitle] = useState("");
  const [eDescription, setEDescription] = useState("");
  const [eLocation, setELocation] = useState("");
  const [eCategory, setECategory] = useState<EventCategory>("other");
  const [eTagsText, setETagsText] = useState("");
  const [eSubArea, setESubArea] = useState("");
  const [eFeatured, setEFeatured] = useState(false);
  const [areaOptions, setAreaOptions] = useState<string[]>([]);
  const [eStart, setEStart] = useState("");
  const [eEnd, setEEnd] = useState("");
  const [eTimezone, setETimezone] = useState(DEFAULT_TIMEZONE);
  const [eSaving, setESaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [visibilityConfirmOpen, setVisibilityConfirmOpen] = useState(false);
  // Which level the open confirm dialog would switch to.
  const [pendingVisibility, setPendingVisibility] = useState<Visibility>("public");
  const [visibilityBusy, setVisibilityBusy] = useState(false);

  useEffect(() => {
    getEvent({ data: { id } })
      .then(setData)
      .catch((e) => {
        const message = e instanceof Error ? e.message : "Failed to load";
        // A stranger who lands here by URL should never see a "management"
        // screen for someone else's event, even a broken-looking one. Send
        // them to the page that actually is theirs to see.
        if (message === "Not authorized to manage this event") {
          navigate({ to: "/events/$id", params: { id } });
          return;
        }
        setErr(message);
      });
    // Fire click tracking once on mount; server dedupes per (event,user,day)
    recordClick({ data: { event_id: id } }).catch(() => undefined);
  }, [id, navigate]);

  // Read through `data` rather than from the destructuring below, which cannot
  // run until the guards have passed. Both are null/false while loading, so the
  // effects simply do nothing on that render instead of being skipped entirely.
  const geo =
    (data as unknown as { geo: { latitude: number; longitude: number } | null } | null)?.geo ??
    null;
  const isCoordinator = data?.isCoordinator ?? false;

  const loadInvStats = useCallback(async () => {
    try {
      const res = await listEventInvitations({ data: { event_id: id } });
      setInvStats(res.stats);
    } catch {
      /* ignore */
    }
  }, [id]);

  useEffect(() => {
    if (!geo || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      const toRad = (d: number) => (d * Math.PI) / 180;
      const R = 3958.8;
      const dLat = toRad(geo.latitude - pos.coords.latitude);
      const dLon = toRad(geo.longitude - pos.coords.longitude);
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(pos.coords.latitude)) *
          Math.cos(toRad(geo.latitude)) *
          Math.sin(dLon / 2) ** 2;
      setDistanceMi(2 * R * Math.asin(Math.sqrt(a)));
    });
  }, [geo]);

  useEffect(() => {
    if (isCoordinator) void loadInvStats();
  }, [isCoordinator, loadInvStats]);

  if (err) return <div className="p-8 text-sm text-red-600">{err}</div>;
  if (!data) return <div className="p-8 text-sm text-muted-foreground">Loading…</div>;

  const { event, details, counts, myRsvp } = data;
  const maxCapacity = (event as unknown as { max_capacity: number | null }).max_capacity;
  const hasWaitlist = (event as unknown as { has_waitlist: boolean }).has_waitlist;
  const eventFormat =
    (event as unknown as { event_format?: "in_person" | "virtual" | "hybrid" | null })
      .event_format ?? "in_person";
  const virtualLink = (event as unknown as { virtual_link?: string | null }).virtual_link ?? null;
  const livestreamProvider =
    (event as unknown as { livestream_provider?: string | null }).livestream_provider ?? "none";
  const eventTimezone =
    (event as unknown as { timezone?: string | null }).timezone || DEFAULT_TIMEZONE;
  const eventVisibility =
    (event as unknown as { visibility?: Visibility | null }).visibility ?? "public";
  const waitlistCount = (counts as unknown as { waitlist?: number }).waitlist ?? 0;
  const myWaitlistPosition = (data as unknown as { myWaitlistPosition: number | null })
    .myWaitlistPosition;
  const atCapacity = maxCapacity != null && counts.going >= maxCapacity;
  const series = (data as unknown as { series: { rrule: string } | null }).series;
  const c = colorForEvent(event.id);
  const cover = details?.landscape_image_url ?? null;
  const coverAlt =
    ((details?.metadata as { image_alt_text?: string } | null)?.image_alt_text as
      | string
      | undefined) ?? null;

  async function handleAnnouncement() {
    if (!announcement.trim()) return;
    setCommsBusy(true);
    try {
      const res = await sendEventAnnouncement({
        data: { event_id: id, message: announcement.trim() },
      });
      toast.success(`Announcement sent to ${res.sent} attendee${res.sent === 1 ? "" : "s"}`);
      setAnnouncement("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setCommsBusy(false);
    }
  }

  async function handleScheduleReminders() {
    setCommsBusy(true);
    try {
      const res = await scheduleReminders({ data: { event_id: id } });
      toast.success(`Scheduled ${res.scheduled} reminder${res.scheduled === 1 ? "" : "s"}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setCommsBusy(false);
    }
  }

  async function handleDownloadIcs() {
    try {
      const { filename, ics } = await generateEventIcal({ data: { event_id: id } });
      const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Download failed");
    }
  }

  async function handleRsvp(status: "going" | "interested" | "declined") {
    if (busy) return;
    setBusy(true);
    const previous = data;
    if (!previous) return;
    const toggling = myRsvp === status;
    setData({ ...previous, myRsvp: toggling ? null : status });
    try {
      const res = await upsertRsvp({ data: { event_id: id, status } });
      setData({ ...previous, myRsvp: res.myRsvp, counts: { ...previous.counts, ...res.counts } });
      if (res.waitlisted && res.waitlistPosition != null) {
        toast.success(`Event is full — you're #${res.waitlistPosition} on the waitlist`);
      }
    } catch (e) {
      setData(previous);
      toast.error(e instanceof Error ? e.message : "RSVP failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleLeaveWaitlist() {
    try {
      await leaveWaitlist({ data: { event_id: id } });
      toast.success("Left waitlist");
      const fresh = await getEvent({ data: { id } });
      setData(fresh);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  async function handleShare(platform: "facebook" | "twitter" | "email" | "link") {
    try {
      const res = await recordShare({ data: { event_id: id, platform } });
      setData((d) => (d ? { ...d, counts: { ...d.counts, shares: res.shares } } : d));
      if (platform === "link") {
        await navigator.clipboard.writeText(window.location.href);
        toast.success("Link copied");
      } else {
        const labels = { facebook: "Facebook", twitter: "Twitter", email: "Email" } as const;
        toast(`Share would open ${labels[platform]} — wiring in Phase 1b`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Share failed");
    }
  }

  function openEdit() {
    setETitle(event.title);
    setEDescription(event.description ?? "");
    setELocation(event.location ?? "");
    setECategory((event.category as EventCategory | null) ?? "other");
    setETagsText((event.tags ?? []).join(", "));
    setESubArea((event as { sub_area?: string | null }).sub_area ?? "");
    setEFeatured((event as { is_featured?: boolean }).is_featured === true);
    // The area list belongs to the calendar; an event's existing area stays
    // selectable even if it has since been removed from that list.
    void getCoordinatorProfile()
      .then((p) => setAreaOptions(p.coordinator_id === event.coordinator_id ? (p.sub_areas ?? []) : []))
      .catch(() => setAreaOptions([]));
    setETimezone(eventTimezone);
    setEStart(instantToWallTimeInput(new Date(event.start_time), eventTimezone));
    setEEnd(instantToWallTimeInput(new Date(event.end_time), eventTimezone));
    setEditOpen(true);
  }

  async function handleSaveEdit() {
    const startComposed = zonedWallTimeToInstant(eStart, eTimezone);
    const endComposed = zonedWallTimeToInstant(eEnd, eTimezone);
    if (startComposed.snapped || endComposed.snapped) {
      toast.warning(
        "That time falls in a daylight-saving gap in the selected zone -- snapped forward an hour.",
      );
    }
    const startIso = startComposed.instant.toISOString();
    const endIso = endComposed.instant.toISOString();
    if (new Date(endIso) <= new Date(startIso)) {
      toast.error("End time must be after the start time");
      return;
    }
    setESaving(true);
    try {
      await updateEvent({
        data: {
          event_id: id,
          title: eTitle,
          description: eDescription || null,
          location: eLocation || null,
          category: eCategory,
          tags: eTagsText
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
          start_time: startIso,
          end_time: endIso,
          timezone: eTimezone,
          is_featured: eFeatured,
          sub_area: eSubArea || null,
        },
      });
      const fresh = await getEvent({ data: { id } });
      setData(fresh);
      setEditOpen(false);
      toast.success("Event updated");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save changes");
    } finally {
      setESaving(false);
    }
  }

  /** Applies the actual visibility change -- called either directly (going
   *  public with no RSVPs, spec 04's "no confirmation beyond a toast" case)
   *  or from the confirm dialog. */
  async function applyVisibilityChange(next: Visibility) {
    setVisibilityBusy(true);
    try {
      await updateEvent({ data: { event_id: id, visibility: next } });
      const fresh = await getEvent({ data: { id } });
      setData(fresh);
      toast.success(`Event is now ${next}`);
      setVisibilityConfirmOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update visibility");
    } finally {
      setVisibilityBusy(false);
    }
  }

  /** Confirm rules (spec 04 F3, extended for private):
   *   - going public with zero RSVPs: same-click flip, just a toast --
   *     nobody to surprise;
   *   - going public with RSVPs, going unlisted, going private: confirm.
   *     Private always confirms because anyone who RSVP'd without an
   *     invite loses access the moment it saves. */
  function requestVisibility(next: Visibility) {
    if (next === eventVisibility) return;
    const rsvpTotal = counts.going + counts.interested;
    if (next === "public" && rsvpTotal === 0) {
      void applyVisibilityChange(next);
      return;
    }
    setPendingVisibility(next);
    setVisibilityConfirmOpen(true);
  }

  async function handleDeleteEvent() {
    setDeleting(true);
    try {
      await deleteMyEvent({ data: { event_id: id } });
      toast.success("Event deleted");
      navigate({ to: "/calendar" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete event");
      setDeleting(false);
    }
  }

  async function handleDeleteSeries(scope: "this" | "future" | "all") {
    if (
      !confirm(
        `Delete ${scope === "this" ? "this occurrence" : scope === "future" ? "this and future occurrences" : "the entire series"}?`,
      )
    )
      return;
    try {
      const res = await deleteSeriesInstance({ data: { event_id: id, scope } });
      toast.success(`Deleted ${res.deleted} event${res.deleted === 1 ? "" : "s"}`);
      navigate({ to: "/calendar" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div
        className="relative h-56 overflow-hidden rounded-lg border"
        style={{ backgroundColor: c.hex }}
      >
        {cover && <EventImage src={cover} alt={coverAlt ?? event.title} className="h-full w-full object-cover" />}
        {!cover && (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-white/70">
            <ImageIcon className="h-5 w-5" /> No header image yet
          </div>
        )}
        {isCoordinator && (
          <HeaderImageEditor
            eventId={id}
            initialUrl={cover}
            initialAlt={coverAlt}
            onSaved={(next, nextAlt) =>
              setData((d) => {
                if (!d) return d;
                const details = d.details
                  ? { ...d.details, landscape_image_url: next, metadata: { image_alt_text: nextAlt } }
                  : {
                      landscape_image_url: next,
                      portrait_image_url: null,
                      metadata: { image_alt_text: nextAlt },
                    };
                return { ...d, details };
              })
            }
          />
        )}
      </div>

      <div className="flex items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold">{event.title}</h1>
          <div className="flex flex-wrap gap-2">
            {event.category && (
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${categoryClasses(event.category)}`}
              >
                {categoryLabel(event.category)}
              </span>
            )}
            <Badge variant="outline" className="gap-1">
              <Calendar className="h-3 w-3" />
              {new Date(event.start_time).toLocaleString([], {
                weekday: "short",
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
                timeZone: eventTimezone,
                timeZoneName: "short",
              })}
            </Badge>
            {event.location && (
              <Link
                to="/map"
                className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs hover:bg-muted"
              >
                <MapPin className="h-3 w-3" />
                {event.location}
              </Link>
            )}
            {distanceMi != null && (
              <Badge variant="outline">{distanceMi.toFixed(1)} miles away</Badge>
            )}
            {maxCapacity != null && (
              <Badge variant={atCapacity ? "destructive" : "outline"} className="gap-1">
                <Users className="h-3 w-3" />
                {counts.going}/{maxCapacity} RSVPs
              </Badge>
            )}
            {eventVisibility === "unlisted" && (
              <Badge variant="secondary" className="gap-1">
                <EyeOff className="h-3 w-3" />
                Unlisted
              </Badge>
            )}
            {eventVisibility === "private" && (
              <Badge variant="secondary" className="gap-1" data-private-badge="">
                <Lock className="h-3 w-3" />
                Private
              </Badge>
            )}
            {waitlistCount > 0 && <Badge variant="secondary">{waitlistCount} on waitlist</Badge>}
            {eventFormat !== "in_person" && (
              <Badge variant="secondary" className="gap-1 capitalize">
                <Video className="h-3 w-3" />
                {eventFormat === "hybrid" ? "Hybrid" : "Virtual"}
              </Badge>
            )}
          </div>
          {event.tags && event.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-1">
              {event.tags.map((t: string) => (
                <Badge key={t} variant="secondary" className="text-[10px]">
                  #{t}
                </Badge>
              ))}
            </div>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          {isCoordinator && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" data-visibility-menu={eventVisibility}>
                  {VISIBILITY_UI[eventVisibility].icon}
                  {VISIBILITY_UI[eventVisibility].label}
                  <ChevronDown className="ml-1 h-3.5 w-3.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                {(["public", "unlisted", "private"] as const)
                  .filter((v) => v !== eventVisibility)
                  .map((v) => (
                    <DropdownMenuItem
                      key={v}
                      onSelect={() => requestVisibility(v)}
                      className="flex-col items-start gap-0.5"
                      data-visibility-option={v}
                    >
                      <span className="flex items-center font-medium">
                        {VISIBILITY_UI[v].icon}Make {v}
                      </span>
                      <span className="text-xs text-muted-foreground">{VISIBILITY_UI[v].hint}</span>
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {isCoordinator && (
            <Button variant="outline" size="sm" onClick={openEdit}>
              <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <Link to="/calendar">Back to calendar</Link>
          </Button>
        </div>
      </div>

      {event.description && (
        <p className="whitespace-pre-line text-sm text-foreground/80">{event.description}</p>
      )}

      {isCoordinator && eventVisibility === "private" && <GuestListCard eventId={id} />}

      <div className="flex flex-wrap gap-2">
        {eventFormat !== "in_person" && virtualLink && (
          <Button asChild size="sm">
            <a href={virtualLink} target="_blank" rel="noopener noreferrer">
              <Video className="mr-1 h-4 w-4" />
              Join{" "}
              {livestreamProvider === "zoom"
                ? "Zoom"
                : livestreamProvider === "google_meet"
                  ? "Google Meet"
                  : livestreamProvider === "youtube"
                    ? "YouTube"
                    : "link"}
              <ExternalLink className="ml-1 h-3 w-3" />
            </a>
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={handleDownloadIcs}>
          <Download className="mr-1 h-4 w-4" />
          Add to Calendar (.ics)
        </Button>
      </div>

      {series && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Repeat className="h-4 w-4" /> Part of a recurring series
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Rule: <code className="rounded bg-muted px-1 text-xs">{series.rrule}</code>
            </p>
            {isCoordinator && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => handleDeleteSeries("this")}>
                  Delete this occurrence
                </Button>
                <Button size="sm" variant="outline" onClick={() => handleDeleteSeries("future")}>
                  Delete this and future
                </Button>
                <Button size="sm" variant="destructive" onClick={() => handleDeleteSeries("all")}>
                  Delete entire series
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <TicketManager eventId={id} isCoordinator={isCoordinator} />
      <PhotoGallery eventId={id} canManage={isCoordinator} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">RSVP</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {myWaitlistPosition != null && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
              You're <strong>#{myWaitlistPosition}</strong> on the waitlist. We'll promote you
              automatically when a spot opens.
              <Button variant="ghost" size="sm" className="ml-2 h-7" onClick={handleLeaveWaitlist}>
                Leave waitlist
              </Button>
            </div>
          )}
          {atCapacity && myRsvp !== "going" && myWaitlistPosition == null && hasWaitlist && (
            <p className="text-sm text-muted-foreground">
              This event is full. Click <strong>Going</strong> to join the waitlist.
            </p>
          )}
          <div className="flex gap-2">
            {(["going", "interested", "declined"] as const).map((s) => (
              <Button
                key={s}
                variant={myRsvp === s ? "default" : "outline"}
                size="sm"
                onClick={() => handleRsvp(s)}
                disabled={busy}
                className="capitalize"
              >
                {s === "going" && atCapacity && myRsvp !== "going" && hasWaitlist
                  ? "Join waitlist"
                  : s}
              </Button>
            ))}
          </div>
          <div className="flex gap-4 text-sm text-muted-foreground">
            <span>{counts.going} going</span>
            <span>{counts.interested} interested</span>
            <span>{counts.declined} declined</span>
            {waitlistCount > 0 && <span>{waitlistCount} waitlisted</span>}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Share</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => handleShare("facebook")}>
              <Facebook className="mr-1 h-4 w-4" /> Facebook
            </Button>
            <Button size="sm" variant="outline" onClick={() => handleShare("twitter")}>
              <Twitter className="mr-1 h-4 w-4" /> Twitter
            </Button>
            <Button size="sm" variant="outline" onClick={() => handleShare("email")}>
              <Mail className="mr-1 h-4 w-4" /> Email
            </Button>
            <Button size="sm" variant="outline" onClick={() => handleShare("link")}>
              <Link2 className="mr-1 h-4 w-4" /> Copy link
            </Button>
          </div>
          <div className="mt-3 flex gap-4 text-sm text-muted-foreground">
            <span className="flex items-center gap-1">
              <Share2 className="h-4 w-4" /> {counts.shares} total shares
            </span>
            <span className="flex items-center gap-1">
              <Users className="h-4 w-4" /> {counts.going + counts.interested} interested attendees
            </span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Sponsored slots</CardTitle>
        </CardHeader>
        <CardContent>
          <SponsorCreativeEditor eventId={id} />
        </CardContent>
      </Card>

      {isCoordinator && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Coordinator insights</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <EventFormatEditor
              eventId={id}
              initialFormat={eventFormat}
              initialLink={virtualLink}
              initialProvider={livestreamProvider}
              onSaved={async () => {
                const fresh = await getEvent({ data: { id } });
                setData(fresh);
              }}
            />
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Eye className="h-4 w-4" />
              This event has been viewed {counts.clicksLast24h} times in the last 24 hours by
              registered users.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline">
                <Link to="/events/$id/checkin" params={{ id }}>
                  <ClipboardCheck className="mr-1 h-4 w-4" /> Check-in page
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link to="/events/$id/checkin-mobile" params={{ id }}>
                  <Smartphone className="mr-1 h-4 w-4" /> Mobile QR check-in
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link to="/events/$id/analytics" params={{ id }}>
                  <BarChart3 className="mr-1 h-4 w-4" /> View analytics
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link to="/settings">
                  <UserCheck className="mr-1 h-4 w-4" /> Capacity settings
                </Link>
              </Button>
              <InviteAttendeesModal eventId={id} onSent={loadInvStats} />
              <Button
                size="sm"
                variant="outline"
                onClick={handleScheduleReminders}
                disabled={commsBusy}
              >
                Schedule reminders
              </Button>
            </div>
            {invStats && invStats.total > 0 && (
              <div className="rounded-md border p-3 text-sm">
                <div className="font-medium">Invitations</div>
                <div className="mt-1 flex flex-wrap gap-3 text-muted-foreground">
                  <span>{invStats.total} sent</span>
                  <span>{invStats.opened} opened</span>
                  <span>{invStats.clicked} clicked</span>
                  <span>{invStats.responded} responded</span>
                </div>
              </div>
            )}
            <div className="space-y-2 pt-2">
              <div className="text-sm font-medium">Broadcast announcement</div>
              <Textarea
                rows={2}
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                placeholder="Message for everyone who RSVP'd going or interested…"
              />
              <Button
                size="sm"
                onClick={handleAnnouncement}
                disabled={commsBusy || !announcement.trim()}
              >
                Send announcement
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {isCoordinator && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Mail className="h-4 w-4" /> Email log
            </CardTitle>
          </CardHeader>
          <CardContent>
            <EmailLogTable eventId={id} />
          </CardContent>
        </Card>
      )}

      {isCoordinator && !series && (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="text-base text-destructive">Danger zone</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-3 text-sm text-muted-foreground">
              Deleting removes this event from the calendar and from everyone's RSVPs. This cannot
              be undone.
            </p>
            <Button variant="destructive" size="sm" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="mr-1 h-4 w-4" /> Delete event
            </Button>
          </CardContent>
        </Card>
      )}

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit event</DialogTitle>
            <DialogDescription>
              Correct a typo or update the details — nothing else changes.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Title</Label>
              <Input value={eTitle} onChange={(e) => setETitle(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Description</Label>
              <Textarea
                rows={3}
                value={eDescription}
                onChange={(e) => setEDescription(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Location</Label>
              <Input value={eLocation} onChange={(e) => setELocation(e.target.value)} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Starts</Label>
                <Input
                  type="datetime-local"
                  value={eStart}
                  onChange={(e) => setEStart(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Ends</Label>
                <Input
                  type="datetime-local"
                  value={eEnd}
                  onChange={(e) => setEEnd(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-timezone">Timezone</Label>
              <TimezonePicker
                id="edit-timezone"
                value={eTimezone}
                onChange={setETimezone}
                at={eStart ? new Date(`${eStart}:00Z`) : undefined}
              />
            </div>
            <div className="space-y-1">
              <Label>Category</Label>
              <Select value={eCategory} onValueChange={(v) => setECategory(v as EventCategory)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {categoryLabel(c)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Tags (comma separated)</Label>
              <Input value={eTagsText} onChange={(e) => setETagsText(e.target.value)} />
            </div>
            {(areaOptions.length > 0 || eSubArea) && (
              <div className="space-y-1">
                <Label htmlFor="edit-sub-area">Area</Label>
                <select
                  id="edit-sub-area"
                  value={eSubArea}
                  onChange={(e) => setESubArea(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">No area</option>
                  {[...new Set([...areaOptions, ...(eSubArea ? [eSubArea] : [])])].map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={eFeatured}
                onChange={(e) => setEFeatured(e.target.checked)}
              />
              Feature this event on my calendar
            </label>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditOpen(false)} disabled={eSaving}>
              Cancel
            </Button>
            <Button onClick={handleSaveEdit} disabled={eSaving || !eTitle.trim()}>
              {eSaving ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this event?</DialogTitle>
            <DialogDescription>
              This removes "{event.title}" from the calendar for everyone. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDeleteEvent} disabled={deleting}>
              {deleting ? "Deleting…" : "Delete event"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={visibilityConfirmOpen} onOpenChange={setVisibilityConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Make this event {pendingVisibility}?</DialogTitle>
            <DialogDescription>
              {pendingVisibility === "unlisted"
                ? "It will disappear from your public calendar, embed, and iCal. Direct links still work. Existing RSVPs keep access."
                : pendingVisibility === "private"
                  ? `Only your team and guests you invite (who accept) will be able to see it. It disappears from your calendar, embed, iCal and search, and direct links stop working for everyone else.${
                      counts.going + counts.interested > 0
                        ? ` ${counts.going + counts.interested} ${counts.going + counts.interested === 1 ? "person has" : "people have"} RSVP'd; anyone without an accepted invite loses access. Invite them from the guest list after saving.`
                        : ""
                    }`
                  : `This event has ${counts.going + counts.interested} RSVP${counts.going + counts.interested === 1 ? "" : "s"} who treated it as ${eventVisibility}. Making it public lists it on your calendar. Continue?`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setVisibilityConfirmOpen(false)}
              disabled={visibilityBusy}
            >
              Cancel
            </Button>
            <Button onClick={() => applyVisibilityChange(pendingVisibility)} disabled={visibilityBusy}>
              {visibilityBusy ? "Saving…" : `Make ${pendingVisibility}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
