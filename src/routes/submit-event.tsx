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
import { getHostCoordinatorSlug, getPublicCoordinator, getSiteCoordinator, listLiveCoordinators } from "@/lib/coordinator.functions";
import { composeLocation, validateSubmission, type SubmissionErrorKey, type SubmissionErrors } from "@/lib/submission-form";
import { PlatformHeader } from "@/components/platform-header";
import { pageTitle } from "@/lib/brand";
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
      { title: pageTitle("Submit an event") },
      {
        name: "description",
        content: "Send your event to a community calendar. The calendar's admin reviews it before it appears.",
      },
      { property: "og:title", content: pageTitle("Submit an event") },
      {
        property: "og:description",
        content: "Send your event to a community calendar for review.",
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
      // On a calendar's own address the form belongs to that calendar.
      getHostCoordinatorSlug()
        .catch(() => null)
        .then((hostSlug) => (hostSlug ? getPublicCoordinator({ data: { slug: hostSlug } }) : getSiteCoordinator()))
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
    venue: "",
    address: "",
    city: "",
    zip: "",
    // Deliberately empty: the visitor is asked to choose, never filed under Other for them.
    category: "" as SubmissionCategory | "",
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
  const [errors, setErrors] = useState<SubmissionErrors>({});
  const clearError = (key: SubmissionErrorKey) =>
    setErrors((old) => {
      if (!old[key]) return old;
      const rest = { ...old };
      delete rest[key];
      return rest;
    });
  /** Updates one box and clears its message as the visitor fixes it. */
  const setField = (key: keyof typeof form, value: string) => {
    setForm((old) => ({ ...old, [key]: value }));
    clearError(key as SubmissionErrorKey);
  };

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
        setForm((old) => ({ ...old, ...draft.fields, category: draft.fields.category as SubmissionCategory | "" }));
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
    const found = validateSubmission(form, !!coordinatorSlug);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      // Every problem is shown under its own box; move to the first one.
      document.getElementById(`field-${first}`)?.scrollIntoView({ block: "center" });
      return;
    }
    if (!coordinatorSlug) return;
    setBusy(true);
    try {
      await submitEvent({
        data: {
          coordinator_slug: coordinatorSlug,
          submitted_by_email: form.submitted_by_email,
          contact_name: form.contact_name || null,
          title: form.title,
          description: form.description || null,
          location: composeLocation(form) || null,
          venue_name: form.venue || null,
          address: form.address || null,
          city: form.city || null,
          zip: form.zip || null,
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

  const calendarLabel = coordinatorName ?? "the calendar you choose";

  if (sent) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/30 p-6">
        <Card className="w-full max-w-lg text-center">
          <CardContent className="space-y-4 p-10">
            <PartyPopper className="mx-auto h-10 w-10 text-primary" />
            <h1 className="text-2xl font-bold">Sent to {calendarLabel} for review</h1>
            <p className="text-muted-foreground">
              Your event is not on the calendar yet. An admin of {calendarLabel} will review it, and it appears
              once they approve it. They'll use {form.submitted_by_email} if they have a question.
            </p>
            {coordinatorSlug ? (
              <Button asChild>
                <Link to="/c/$slug" params={{ slug: coordinatorSlug }}>
                  Back to {calendarLabel}
                </Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      </div>
    );
  }

  const star = (
    <span aria-hidden className="text-destructive">
      {" "}
      *
    </span>
  );
  const optional = <span className="font-normal text-muted-foreground"> (optional)</span>;
  const fieldError = (key: SubmissionErrorKey) =>
    errors[key] ? (
      <p id={`field-${key}-error`} role="alert" className="text-sm text-destructive">
        {errors[key]}
      </p>
    ) : null;
  const invalid = (key: SubmissionErrorKey) => ({
    "aria-invalid": !!errors[key],
    ...(errors[key] ? { "aria-describedby": `field-${key}-error` } : {}),
  });

  return (
    <div className="min-h-screen bg-muted/30">
      {/* A calendar's own form carries that calendar's name, not the platform's. */}
      {coordinatorName || c ? null : <PlatformHeader intent="attendee" />}
      <div className="mx-auto max-w-2xl px-4 py-10">
        <div className="mb-6 text-center">
          <CalendarPlus className="mx-auto mb-2 h-10 w-10 text-primary" />
          <h1 className="text-3xl font-bold tracking-tight">
            {coordinatorName ? `Submit an event to ${coordinatorName}` : "Submit an event to a community calendar"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">No account needed.</p>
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
              <div data-testid="submission-target" className="rounded-md border bg-muted/40 p-3 text-sm">
                <p>
                  This sends your event to <span className="font-semibold">{coordinatorName}</span>'s calendar.
                </p>
                <p className="mt-1 text-muted-foreground">
                  An admin of {coordinatorName} reviews every submission, so it won't appear right away. This form
                  does not create a calendar or an account for you.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5" id="field-calendar">
                <Label>
                  Which community calendar is this for?
                  {star}
                </Label>
                <Select
                  value={coordinatorSlug ?? ""}
                  onValueChange={(v) => {
                    setCoordinatorSlug(v);
                    clearError("calendar");
                    // Areas belong to one calendar: clear, then load the new calendar's own.
                    setArea("");
                    setAreas([]);
                    getPublicCoordinator({ data: { slug: v } })
                      .then((p) => setAreas(p?.sub_areas ?? []))
                      .catch(() => setAreas([]));
                  }}
                  disabled={loadingCoordinators}
                >
                  <SelectTrigger aria-label="Community calendar" {...invalid("calendar")}>
                    <SelectValue placeholder={loadingCoordinators ? "Loading…" : "Choose a calendar"} />
                  </SelectTrigger>
                  <SelectContent>
                    {coordinators.map((co) => (
                      <SelectItem key={co.slug} value={co.slug}>
                        {co.company_name || co.slug}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldError("calendar")}
                <p className="text-xs text-muted-foreground" data-testid="submission-review-note">
                  Your event goes to the calendar you choose. Its admin reviews every submission before it appears.
                  This form does not create a calendar or an account for you.
                </p>
                {!loadingCoordinators && coordinators.length === 0 && (
                  <p className="text-xs text-muted-foreground">No community calendars are set up yet.</p>
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Fields marked <span className="text-destructive">*</span> are required.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="field-contact_name">Your name{optional}</Label>
                <Input
                  id="field-contact_name"
                  autoComplete="name"
                  value={form.contact_name}
                  onChange={(e) => setField("contact_name", e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="field-submitted_by_email">
                  Your email
                  {star}
                </Label>
                <Input
                  id="field-submitted_by_email"
                  type="email"
                  autoComplete="email"
                  aria-required="true"
                  {...invalid("submitted_by_email")}
                  value={form.submitted_by_email}
                  onChange={(e) => setField("submitted_by_email", e.target.value)}
                />
                {fieldError("submitted_by_email")}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="field-title">
                Event title
                {star}
              </Label>
              <Input
                id="field-title"
                aria-required="true"
                {...invalid("title")}
                value={form.title}
                onChange={(e) => setField("title", e.target.value)}
              />
              {fieldError("title")}
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div id="field-date">
                <SubmissionDate value={form.date} onChange={(date) => setField("date", date)} error={errors.date} />
              </div>
              <div id="field-start">
                <SubmissionTime id="submission-start" label="Start time" required value={form.start} onChange={(start) => setField("start", start)} error={errors.start} />
              </div>
              <div id="field-end">
                <SubmissionTime id="submission-end" label="End time (optional)" value={form.end} onChange={(end) => setField("end", end)} error={errors.end} />
              </div>
            </div>
            <fieldset className="space-y-4 rounded-md border p-4">
              <legend className="px-1 text-sm font-medium">Where is it?</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="field-venue">
                    Venue or place name
                    {star}
                  </Label>
                  <Input
                    id="field-venue"
                    aria-required="true"
                    placeholder="e.g. Citizens Lodge Park"
                    {...invalid("venue")}
                    value={form.venue}
                    onChange={(e) => setField("venue", e.target.value)}
                  />
                  {fieldError("venue")}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="field-address">Street address{optional}</Label>
                  <Input
                    id="field-address"
                    autoComplete="street-address"
                    value={form.address}
                    onChange={(e) => setField("address", e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="field-city">
                    City or town
                    {star}
                  </Label>
                  <Input
                    id="field-city"
                    autoComplete="address-level2"
                    aria-required="true"
                    {...invalid("city")}
                    value={form.city}
                    onChange={(e) => setField("city", e.target.value)}
                  />
                  {fieldError("city")}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="field-zip">ZIP code{optional}</Label>
                  <Input
                    id="field-zip"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    {...invalid("zip")}
                    value={form.zip}
                    onChange={(e) => setField("zip", e.target.value)}
                  />
                  {fieldError("zip")}
                </div>
              </div>
            </fieldset>
            <div className="space-y-1.5" id="field-category">
              <Label>
                Category
                {star}
              </Label>
              <Select value={form.category} onValueChange={(v) => setField("category", v)}>
                <SelectTrigger aria-label="Category" {...invalid("category")}>
                  <SelectValue placeholder="Choose a category" />
                </SelectTrigger>
                <SelectContent>
                  <CategorySelectItems />
                </SelectContent>
              </Select>
              {fieldError("category")}
              <CategoryAvailabilityNote />
            </div>
            {areas.length > 0 ? (
              <div className="space-y-1.5">
                <Label htmlFor="submission-area">Area{optional}</Label>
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
              <Label htmlFor="field-description">Description{optional}</Label>
              <Textarea
                id="field-description"
                rows={5}
                value={form.description}
                onChange={(e) => setField("description", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="event-image">Event image{optional}</Label>
              {signedIn === false ? (
                <div data-testid="guest-photo-note" className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm">
                  <p>
                    You can send this event without a photo — the calendar's admin can add one when they review
                    it. Attaching a photo yourself needs a free account; that keeps spam and unwanted images out of
                    the photo library.
                  </p>
                  <p>
                    <Link
                      to="/auth"
                      search={{
                        intent: "attendee",
                        next: c ? `/submit-event?c=${encodeURIComponent(c)}` : "/submit-event",
                      }}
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
                    Describe the image (for screen readers){optional}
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
            {Object.keys(errors).length > 0 ? (
              <p role="alert" data-testid="form-errors" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                {Object.keys(errors).length === 1
                  ? "One box above needs attention before this can be sent."
                  : `${Object.keys(errors).length} boxes above need attention before this can be sent.`}
              </p>
            ) : null}
            <Button className="w-full" size="lg" onClick={submit} disabled={busy || uploading}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Submit for review
            </Button>
          </CardContent>
        </Card>
      </div>
      <SiteFooter {...(coordinatorSlug && coordinatorName ? { tenant: { slug: coordinatorSlug, name: coordinatorName } } : {})} />
    </div>
  );
}
