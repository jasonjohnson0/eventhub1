import { CategoryAvailabilityNote, CategorySelectItems } from "@/components/category-select-items";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { toast } from "sonner";
import { CalendarPlus, Loader2, PartyPopper } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SiteFooter } from "@/components/site-footer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { submitEvent } from "@/lib/submissions.functions";
import type { SubmissionCategory } from "@/lib/submissions.shared";
import { getPublicCoordinator, getSiteCoordinator, listLiveCoordinators } from "@/lib/coordinator.functions";
import { SubmissionDate, SubmissionTime } from "@/components/submission-date-time";
import {
  DRAFT_FIELDS,
  MAX_PHOTO_BYTES,
  SUBMISSION_DRAFT_KEY,
  draftHasText,
  parseDraft,
  photoProblem,
  serializeDraft,
  type DraftField,
} from "@/lib/submission-draft";

const searchSchema = z.object({ c: z.string().trim().optional() });

export const Route = createFileRoute("/submit-event")({
  component: SubmitEventPage,
  validateSearch: (s) => searchSchema.parse(s),
  head: () => ({
    meta: [
      { title: "Submit a community event — EventHub" },
      {
        name: "description",
        content: "Share your event with a community calendar. Submit the details and a coordinator will review it.",
      },
      { property: "og:title", content: "Submit a community event — EventHub" },
      {
        property: "og:description",
        content: "Tell us about your event and we'll add it to the community calendar.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

function SubmitEventPage() {
  const { c } = Route.useSearch();
  // Not seeded from `c` directly: an unresolved slug must never look like a
  // locked-in, submittable coordinator just because a query param was
  // present. Previously it was -- getPublicCoordinator() returns null (not
  // an error) for an unknown slug, so `p?.company_name ?? p?.slug ?? c` fell
  // through to the raw, invalid slug text and displayed it as though it were
  // a real, chosen coordinator, with nothing telling the visitor otherwise
  // until the submit itself failed.
  const [coordinatorSlug, setCoordinatorSlug] = useState<string | null>(null);
  const [coordinatorName, setCoordinatorName] = useState<string | null>(null);
  const [coordinatorNotFound, setCoordinatorNotFound] = useState(false);
  // The chosen calendar's own areas; empty when it has not set any up.
  const [areas, setAreas] = useState<string[]>([]);
  const [area, setArea] = useState("");
  const [coordinators, setCoordinators] = useState<{ slug: string; company_name: string | null }[]>([]);
  const [loadingCoordinators, setLoadingCoordinators] = useState(true);

  useEffect(() => {
    if (c) {
      // A slug arrived from a link (e.g. a coordinator's own "Submit an
      // event" button) -- resolve it for display, but the server re-validates
      // it independently rather than trusting this round-trip.
      getPublicCoordinator({ data: { slug: c } })
        .then((p) => {
          if (p) {
            setCoordinatorSlug(p.slug);
            setCoordinatorName(p.company_name ?? p.slug);
            setAreas(p.sub_areas);
          } else {
            setCoordinatorNotFound(true);
          }
        })
        .catch(() => setCoordinatorNotFound(true));
      setLoadingCoordinators(false);
    } else {
      // A white-labeled deployment (DEFAULT_COORDINATOR_SLUG set) belongs to
      // exactly one community: lock the form to it instead of listing every
      // community on the platform to its visitors. Only the multi-community
      // network home (no slug configured) gets the full picker.
      getSiteCoordinator()
        .then(async (site) => {
          if (site) {
            setCoordinatorSlug(site.slug);
            setCoordinatorName(site.company_name ?? site.slug);
            setAreas(site.sub_areas);
          } else {
            setCoordinators(await listLiveCoordinators());
          }
        })
        .finally(() => setLoadingCoordinators(false));
    }
  }, [c]);

  const [form, setForm] = useState({
    submitted_by_email: "",
    contact_name: "",
    title: "",
    description: "",
    location: "",
    category: "other" as SubmissionCategory,
    date: "",
    start: "",
    end: "",
    imageAlt: "",
    hp: "",
  });
  // null until the browser has been asked; photos need a signed-in visitor.
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [draftReady, setDraftReady] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => setSignedIn(!!session));
    return () => sub.subscription.unsubscribe();
  }, []);

  // Bring back what the visitor typed before they left to sign in (this tab only).
  useEffect(() => {
    try {
      const draft = parseDraft(window.sessionStorage.getItem(SUBMISSION_DRAFT_KEY));
      if (draft) {
        setForm((old) => ({ ...old, ...draft.fields, category: draft.fields.category as SubmissionCategory }));
        if (draft.area) setArea(draft.area);
        setRestored(true);
      }
    } catch {
      // Tab storage unavailable: the form simply starts empty.
    }
    setDraftReady(true);
  }, []);

  const upload = async (file: File) => {
    setPhotoError(null);
    // Checked before anything is sent, so a visitor never waits on an upload that cannot succeed.
    if (!signedIn) return setPhotoError(photoProblem("signed_out"));
    if (!file.type.startsWith("image/")) return setPhotoError(photoProblem("not_image"));
    if (file.size > MAX_PHOTO_BYTES) return setPhotoError(photoProblem("too_large"));
    setUploading(true);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
      const path = `submissions/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from("event-photos").upload(path, file);
      if (error) throw error;
      const { data } = supabase.storage.from("event-photos").getPublicUrl(path);
      setImageUrl(data.publicUrl);
      // The stored address only loads once the event is approved, so the
      // preview shows the file the visitor just picked.
      setPreviewUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(file);
      });
      toast.success("Image attached");
    } catch {
      // The reason from storage is not useful to a visitor; what matters is
      // that nothing they typed was lost and they can carry on without it.
      setImageUrl(null);
      setPhotoError(photoProblem("failed"));
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    if (!coordinatorSlug) return toast.error("Choose which community calendar this is for");
    if (!form.date || !form.start) return toast.error("Add a date and start time");
    setBusy(true);
    try {
      await submitEvent({
        data: {
          coordinator_slug: coordinatorSlug,
          submitted_by_email: form.submitted_by_email,
          contact_name: form.contact_name || null,
          title: form.title,
          description: form.description || null,
          location: form.location || null,
          category: form.category,
          start_time: new Date(`${form.date}T${form.start}`).toISOString(),
          // Optional -- the server defaults to start + 2h and flags the
          // description when it has to guess.
          end_time: form.end ? new Date(`${form.date}T${form.end}`).toISOString() : null,
          image_url: imageUrl,
          image_alt: form.imageAlt || null,
          sub_area: area && areas.includes(area) ? area : null,
          hp: form.hp,
        } as never,
      });
      try {
        window.sessionStorage.removeItem(SUBMISSION_DRAFT_KEY);
      } catch {
        // Nothing to clear.
      }
      setSent(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not submit");
    } finally {
      setBusy(false);
    }
  };

  // Keep the typed text in this tab as it changes. Not the photo, not the spam trap.
  useEffect(() => {
    if (!draftReady || sent) return;
    const fields = {} as Record<DraftField, string>;
    for (const f of DRAFT_FIELDS) fields[f] = form[f];
    const draft = { fields, calendar: coordinatorSlug, area };
    try {
      if (draftHasText(draft)) window.sessionStorage.setItem(SUBMISSION_DRAFT_KEY, serializeDraft(draft));
      else window.sessionStorage.removeItem(SUBMISSION_DRAFT_KEY);
    } catch {
      // See above.
    }
  }, [draftReady, sent, form, coordinatorSlug, area]);

  if (sent) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/30 p-6">
        <Card className="w-full max-w-lg text-center">
          <CardContent className="space-y-4 p-10">
            <PartyPopper className="mx-auto h-10 w-10 text-primary" />
            <h1 className="text-2xl font-bold">Thanks — we got it! 🎉</h1>
            <p className="text-muted-foreground">
              A coordinator will review your event and email {form.submitted_by_email} once it's
              approved.
            </p>
            <Button asChild>
              <Link to="/events">Browse the calendar</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted/30 py-10">
      <div className="mx-auto max-w-2xl px-4">
        <div className="mb-6 text-center">
          <CalendarPlus className="mx-auto mb-2 h-10 w-10 text-primary" />
          <h1 className="text-3xl font-bold tracking-tight">Submit a community event</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            No account needed — tell us the details and we'll review it for the calendar.
          </p>
        </div>
        <Card>
          <CardContent className="space-y-4 p-6">
            {/* Honeypot: off-screen, not display:none, so it only catches
                bots that fill every field blindly -- a real visitor never
                sees or tabs into it. */}
            <div className="absolute -left-[9999px] top-auto h-0 w-0 overflow-hidden" aria-hidden="true">
              <Label htmlFor="company">Company</Label>
              <Input
                id="company"
                name="company"
                tabIndex={-1}
                autoComplete="off"
                value={form.hp}
                onChange={(e) => setForm({ ...form, hp: e.target.value })}
              />
            </div>
            {restored ? (
              <p role="status" data-testid="draft-restored" className="rounded-md border bg-muted/40 p-3 text-sm">
                We kept what you typed earlier. Check it over, then send it when you're ready.
              </p>
            ) : null}
            {c && coordinatorNotFound ? (
              <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                That community calendar could not be found. Double-check the link, or ask the
                organizer for a fresh one.
              </p>
            ) : coordinatorName ? (
              <p className="rounded-md border bg-muted/40 p-3 text-sm">
                Submitting to <span className="font-medium">{coordinatorName}</span>'s calendar.
              </p>
            ) : (
              <div className="space-y-1.5">
                <Label>Which community calendar is this for?</Label>
                <Select
                  value={coordinatorSlug ?? ""}
                  onValueChange={(v) => {
                    setCoordinatorSlug(v);
                    // Areas belong to one calendar: clear, then load the new calendar's own.
                    setArea("");
                    setAreas([]);
                    getPublicCoordinator({ data: { slug: v } })
                      .then((p) => setAreas(p?.sub_areas ?? []))
                      .catch(() => setAreas([]));
                  }}
                  disabled={loadingCoordinators}
                >
                  <SelectTrigger>
                    <SelectValue
                      placeholder={loadingCoordinators ? "Loading…" : "Choose a community"}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {coordinators.map((co) => (
                      <SelectItem key={co.slug} value={co.slug}>
                        {co.company_name || co.slug}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!loadingCoordinators && coordinators.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    No community calendars are set up yet.
                  </p>
                )}
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Your name</Label>
                <Input
                  value={form.contact_name}
                  onChange={(e) => setForm({ ...form, contact_name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Your email</Label>
                <Input
                  type="email"
                  required
                  value={form.submitted_by_email}
                  onChange={(e) => setForm({ ...form, submitted_by_email: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Event title</Label>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <SubmissionDate value={form.date} onChange={(date) => setForm({ ...form, date })} />
              <SubmissionTime id="submission-start" label="Start time" value={form.start} onChange={(start) => setForm({ ...form, start })} />
              <SubmissionTime id="submission-end" label="End time (optional)" value={form.end} onChange={(end) => setForm({ ...form, end })} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Location</Label>
                <Input
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="Where's it happening?"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select
                  value={form.category}
                  onValueChange={(v) => setForm({ ...form, category: v as typeof form.category })}
                >
                  <SelectTrigger aria-label="Category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <CategorySelectItems />
                  </SelectContent>
                </Select>
                <CategoryAvailabilityNote />
              </div>
            </div>
            {areas.length > 0 ? (
              <div className="space-y-1.5">
                <Label htmlFor="submission-area">Area (optional)</Label>
                <Select value={area || "none"} onValueChange={(v) => setArea(v === "none" ? "" : v)}>
                  <SelectTrigger id="submission-area" aria-label="Area">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Not sure / not listed</SelectItem>
                    {areas.map((a) => (
                      <SelectItem key={a} value={a}>
                        {a}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea
                rows={5}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="event-image">Event image (optional)</Label>
              {signedIn === false ? (
                <div data-testid="guest-photo-note" className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm">
                  <p>
                    You can send this event without a photo — the calendar's coordinator can add one when they review
                    it. Attaching a photo yourself needs an account.
                  </p>
                  <p>
                    <Link
                      to="/auth"
                      search={{ next: c ? `/submit-event?c=${encodeURIComponent(c)}` : "/submit-event" }}
                      className="font-medium underline underline-offset-2"
                    >
                      Sign in to add a photo
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      What you've typed is kept in this tab and will be here when you come back.
                    </span>
                  </p>
                </div>
              ) : (
                <Input
                  id="event-image"
                  type="file"
                  accept="image/*"
                  disabled={uploading || signedIn === null}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    // Cleared so the same file can be picked again after a failure.
                    e.target.value = "";
                    if (f) void upload(f);
                  }}
                />
              )}
              {photoError ? (
                <p role="alert" data-testid="photo-error" className="text-sm text-destructive">
                  {photoError}
                </p>
              ) : null}
              {imageUrl ? (
                <>
                  {previewUrl ? (
                    <img src={previewUrl} alt="Preview of the image you attached" className="mt-2 h-28 rounded object-cover" />
                  ) : null}
                  <Label htmlFor="imageAlt" className="mt-2 block">
                    Describe the image (for screen readers)
                  </Label>
                  <Input
                    id="imageAlt"
                    placeholder="e.g. A crowd dancing at last year's festival"
                    value={form.imageAlt}
                    onChange={(e) => setForm({ ...form, imageAlt: e.target.value })}
                  />
                </>
              ) : null}
            </div>
            <Button
              className="w-full"
              size="lg"
              onClick={submit}
              disabled={busy || uploading || !coordinatorSlug}
            >
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Submit for review
            </Button>
          </CardContent>
        </Card>
      </div>
      <SiteFooter />
    </div>
  );
}