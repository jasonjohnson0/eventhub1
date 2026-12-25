import { createServerFn } from "@tanstack/react-start";
import { categoryProblem, isCategoryRefusal } from "@/lib/category-support";
import { getRequest } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { checkAnonRateLimit, clientAddress } from "@/lib/anon-rate-limit.server";
import type { SubmissionStatus } from "@/lib/submissions.shared";
import {
  listSchema,
  notifySubmitter,
  reviewSchema,
  submitSchema,
} from "@/lib/submissions.server";

/** Our own storage bucket's public-URL prefix -- the only shape a
 *  legitimate upload from the submission form's own upload() call can
 *  produce. image_url is user-controlled input reaching a public page as a
 *  live <img src>; rejecting anything outside this prefix is what "server-
 *  side image validation" means here, since the upload itself goes
 *  straight from the browser to Supabase Storage and never passes through
 *  this server function. */
function isOwnStorageUrl(url: string): boolean {
  const base = process.env.SUPABASE_URL;
  if (!base) return false;
  return url.startsWith(`${base}/storage/v1/object/public/event-photos/`);
}

export type EventSubmission = {
  id: string;
  coordinator_id: string | null;
  submitted_by_email: string;
  event_data: {
    title: string;
    description?: string | null;
    location?: string | null;
    category?: string | null;
    start_time: string;
    end_time: string;
    image_url?: string | null;
    image_alt?: string | null;
    contact_name?: string | null;
    sub_area?: string | null;
  };
  status: SubmissionStatus;
  submitted_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  notes: string | null;
  created_event_id: string | null;
  /** Short-lived address for the reviewer to preview an uploaded image
   *  before the event is public. Only set by listSubmissions. */
  image_preview_url?: string | null;
};

/** Signs uploaded submission images for the reviewer. Called only with rows
 *  the caller's own access rules already returned, so it widens nothing. */
async function withImagePreviews(rows: EventSubmission[]): Promise<EventSubmission[]> {
  const { eventPhotoPath } = await import("@/lib/event-image");
  const paths = new Map<string, string>();
  for (const r of rows) {
    const path = eventPhotoPath(r.event_data?.image_url);
    if (path) paths.set(r.id, path);
  }
  if (paths.size === 0) return rows;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.storage
    .from("event-photos")
    .createSignedUrls([...new Set(paths.values())], 3600);
  const signed = new Map<string, string>();
  for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  return rows.map((r) => ({
    ...r,
    image_preview_url: signed.get(paths.get(r.id) ?? "") ?? null,
  }));
}

/** Public — anyone can propose an event; lands in the coordinator queue. */
export const submitEvent = createServerFn({ method: "POST" })
  .inputValidator((d) => submitSchema.parse(d))
  .handler(async ({ data }) => {
    // Honeypot tripped -- report success without doing anything, so a bot
    // filling every field blind has no way to tell it was ever caught.
    if (data.hp) {
      return { ok: true };
    }

    const ip = clientAddress(getRequest().headers);
    const rate = await checkAnonRateLimit(`submit_event:ip:${ip}`, 5, 60 * 60 * 1000);
    if (!rate.allowed) {
      throw new Error("Too many submissions from this network recently. Please try again later.");
    }

    if (data.image_url && !isOwnStorageUrl(data.image_url)) {
      throw new Error("Invalid image.");
    }

    // Organizers often don't know an exact end time, and requiring one
    // blocked submission outright over it. Default: start + 2h, flagged
    // in the description so a reviewer (and later, attendees) know it's
    // a guess rather than a real published end time.
    const endTimeEstimated = !data.end_time;
    const endTime = data.end_time ?? new Date(new Date(data.start_time).getTime() + 2 * 60 * 60 * 1000).toISOString();
    if (new Date(endTime) <= new Date(data.start_time)) {
      throw new Error("End time must be after the start time");
    }
    const description = endTimeEstimated
      ? `${data.description ?? ""}${data.description ? "\n\n" : ""}(End time is estimated.)`.trim()
      : data.description ?? null;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // biome-ignore lint/suspicious/noExplicitAny: types regenerate post-migration
    const sb = supabaseAdmin as any;
    // The coordinator this submission is actually for -- previously this
    // routed every submission platform-wide to whichever coordinator owned
    // the oldest event on the entire platform, so a real, successful insert
    // would still never appear in the queue of the coordinator whose site the
    // visitor was actually using. There is no honest default here: an
    // unresolvable slug is a hard error, not a silent fallback to someone
    // else's calendar.
    const { data: coordinator } = await sb
      .from("coordinator_profiles")
      .select("coordinator_id, sub_areas")
      .eq("slug", data.coordinator_slug)
      .not("setup_completed_at", "is", null)
      .maybeSingle();
    if (!coordinator) {
      throw new Error("That community calendar could not be found.");
    }
    // The area must be one from this calendar's own list; a value from
    // another calendar (or typed by hand) is dropped rather than stored.
    const ownAreas: string[] = Array.isArray(coordinator.sub_areas) ? coordinator.sub_areas : [];
    const wanted = (data.sub_area ?? "").trim().toLowerCase();
    const subArea = wanted ? (ownAreas.find((a) => a.toLowerCase() === wanted) ?? null) : null;
    const { error } = await sb.from("event_submissions").insert({
      coordinator_id: coordinator.coordinator_id,
      submitted_by_email: data.submitted_by_email.toLowerCase(),
      status: "pending",
      event_data: {
        title: data.title,
        description,
        location: data.location ?? null,
        ...(data.venue_name || data.address || data.city || data.zip
          ? {
              location_parts: {
                venue: data.venue_name ?? null,
                address: data.address ?? null,
                city: data.city ?? null,
                zip: data.zip ?? null,
              },
            }
          : {}),
        category: data.category,
        start_time: data.start_time,
        end_time: endTime,
        image_url: data.image_url ?? null,
        image_alt: data.image_alt ?? null,
        contact_name: data.contact_name ?? null,
        ...(subArea ? { sub_area: subArea } : {}),
      },
    });
    if (error) throw new Error(error.message);

    // Spec 08: this claimed to already email the coordinator on submit
    // (per the spec's own "verified current state") -- it did not, there
    // was no coordinator-facing notification of any kind here before this.
    // Fire-and-forget; never blocks the submitter's success response.
    const { notifyCoordinator } = await import("@/lib/chat-notify.server");
    const { siteOrigin } = await import("@/lib/site-url");
    void notifyCoordinator(
      coordinator.coordinator_id,
      "submission_received",
      `New event submission: "${data.title}" from ${data.submitted_by_email}. Review: ${siteOrigin() || "https://eventhawk.com"}/submissions`,
    );

    return { ok: true };
  });

export const listSubmissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => listSchema.parse(d))
  .handler(async ({ data, context }): Promise<EventSubmission[]> => {
    // biome-ignore lint/suspicious/noExplicitAny: types regenerate post-migration
    const sb = context.supabase as any;
    let q = sb.from("event_submissions").select("*").order("submitted_at", { ascending: false });
    if (data.status !== "all") q = q.eq("status", data.status);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return withImagePreviews((rows ?? []) as EventSubmission[]);
  });

export const listPendingSubmissions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<EventSubmission[]> => {
    // biome-ignore lint/suspicious/noExplicitAny: types regenerate post-migration
    const sb = context.supabase as any;
    const { data, error } = await sb
      .from("event_submissions")
      .select("*")
      .eq("status", "pending")
      .order("submitted_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as EventSubmission[];
  });

export const approveSubmission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => reviewSchema.parse(d))
  .handler(async ({ data, context }) => {
    // biome-ignore lint/suspicious/noExplicitAny: types regenerate post-migration
    const sb = context.supabase as any;
    const { data: sub, error } = await sb
      .from("event_submissions")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!sub) throw new Error("Submission not found");
    if (sub.status !== "pending") throw new Error("Already reviewed");

    const ed = sub.event_data as EventSubmission["event_data"];
    // A submission is free-form data, so its category may be one the events
    // table cannot store. It is never re-filed for the reviewer: they choose,
    // or the approval stops here with the reason, before anything is written.
    const category = data.category ?? ed.category ?? "other";
    const problem = categoryProblem(category);
    if (problem) throw new Error(`${problem} Pick a category on the submission, then approve it.`);
    const { data: created, error: evErr } = await sb
      .from("events")
      .insert({
        // The calendar the visitor submitted to. This used to be the reviewer's
        // own account, so a staff member or admin approving for another
        // calendar published the event on the wrong one.
        coordinator_id: sub.coordinator_id ?? context.userId,
        title: ed.title,
        description: ed.description ?? null,
        location: ed.location ?? null,
        start_time: ed.start_time,
        end_time: ed.end_time,
        category,
        status: "approved",
        ...(ed.sub_area ? { sub_area: ed.sub_area } : {}),
      })
      .select("id, title")
      .single();
    if (evErr) {
      throw new Error(isCategoryRefusal(evErr.message)
        ? "The calendar would not accept this submission's category. Pick a different category, then approve it."
        : evErr.message);
    }

    // A submitted event's image previously had nowhere to land: events has
    // no image column of its own (it lives in event_details), and nothing
    // here ever created that row, so an approved event's uploaded photo
    // silently vanished on approval. Carrying it over now, alt text
    // included.
    if (ed.image_url) {
      await sb.from("event_details").upsert(
        {
          event_id: created.id,
          landscape_image_url: ed.image_url,
          metadata: ed.image_alt ? { image_alt_text: ed.image_alt } : {},
        },
        { onConflict: "event_id" },
      );
    }

    // Geocode the venue text at approval time so the event is pinnable on the
    // map and countable in radius searches. Best-effort: a failed lookup must
    // never block an approval -- the event simply stays unpinned (and the
    // public calendar still shows unpinned events under a location filter,
    // flagged approximate, so nothing silently vanishes).
    if (ed.location) {
      try {
        const { geocodeAddressServer } = await import("@/lib/geocode.functions");
        const hit = await geocodeAddressServer(ed.location);
        if (hit) {
          await sb.from("event_locations").upsert(
            {
              event_id: created.id,
              location_name: ed.location,
              latitude: hit.latitude,
              longitude: hit.longitude,
            },
            { onConflict: "event_id" },
          );
        }
      } catch {
        /* geocoding is best-effort */
      }
    }

    const { error: updErr } = await sb
      .from("event_submissions")
      .update({
        status: "approved",
        reviewed_by: context.userId,
        reviewed_at: new Date().toISOString(),
        notes: data.notes ?? null,
        created_event_id: created.id,
      })
      .eq("id", data.id);
    if (updErr) throw new Error(updErr.message);

    await notifySubmitter(
      sub.submitted_by_email,
      `Your event was approved: ${ed.title}`,
      `Good news — "${ed.title}" is now published on the community calendar.${data.notes ? `\n\nNote from the organizer team:\n${data.notes}` : ""}`,
    );
    return { ok: true, event_id: created.id as string };
  });

export const rejectSubmission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => reviewSchema.parse(d))
  .handler(async ({ data, context }) => {
    // biome-ignore lint/suspicious/noExplicitAny: types regenerate post-migration
    const sb = context.supabase as any;
    const { data: sub } = await sb
      .from("event_submissions")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (!sub) throw new Error("Submission not found");
    const { error } = await sb
      .from("event_submissions")
      .update({
        status: "rejected",
        reviewed_by: context.userId,
        reviewed_at: new Date().toISOString(),
        notes: data.notes ?? null,
      })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    const ed = sub.event_data as EventSubmission["event_data"];
    await notifySubmitter(
      sub.submitted_by_email,
      `Update on your submission: ${ed.title}`,
      `Thanks for submitting "${ed.title}". We aren't able to publish it right now.${data.notes ? `\n\nReason:\n${data.notes}` : ""}`,
    );
    return { ok: true };
  });