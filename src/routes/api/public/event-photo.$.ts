import { createFileRoute } from "@tanstack/react-router";
import { isSafePhotoPath } from "@/lib/event-image";

/** Serves an uploaded event photo to visitors without opening the private
 *  `event-photos` bucket.
 *
 *  A photo is only served when it is attached (as the cover, or in the
 *  gallery) to an event that is approved and not private. Photos on pending
 *  submissions, drafts, removed events and private events answer 404 exactly
 *  like a photo that does not exist. The reply is a short-lived redirect to a
 *  signed address, so the file itself is never proxied through the app. */
export const Route = createFileRoute("/api/public/event-photo/$")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const notFound = () =>
          new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
        const path = String(params._splat ?? "");
        if (!isSafePhotoPath(path)) return notFound();

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // biome-ignore lint/suspicious/noExplicitAny: narrow reads, generated types add nothing here
        const db = supabaseAdmin as any;
        // `_` is a single-character wildcard in LIKE, so matches are re-checked below.
        const pattern = `%/event-photos/${path}`;
        const storage = (process.env.SUPABASE_URL ?? "").replace(/\/+$/, "");
        const owns = (url: unknown) => typeof url === "string" &&
          ["public", "sign", "authenticated"].some((mode) =>
            (url.split("?")[0] ?? "") === `${storage}/storage/v1/object/${mode}/event-photos/${path}`,
          );

        const [land, port, gallery] = await Promise.all([
          db.from("event_details").select("event_id, landscape_image_url").like("landscape_image_url", pattern).limit(20),
          db.from("event_details").select("event_id, portrait_image_url").like("portrait_image_url", pattern).limit(20),
          db.from("event_photos").select("event_id, photo_url").like("photo_url", pattern).limit(20),
        ]);
        const ids = new Set<string>();
        for (const r of (land.data ?? []) as { event_id: string; landscape_image_url: string }[])
          if (owns(r.landscape_image_url)) ids.add(r.event_id);
        for (const r of (port.data ?? []) as { event_id: string; portrait_image_url: string }[])
          if (owns(r.portrait_image_url)) ids.add(r.event_id);
        for (const r of (gallery.data ?? []) as { event_id: string; photo_url: string }[])
          if (owns(r.photo_url)) ids.add(r.event_id);
        if (ids.size === 0) return notFound();

        const { data: events } = await db
          .from("events")
          .select("id, status, visibility")
          .in("id", [...ids]);
        const visible = ((events ?? []) as { status: string; visibility: string | null }[]).some(
          (e) => e.status === "approved" && (e.visibility ?? "public") !== "private",
        );
        if (!visible) return notFound();

        const { data: signed, error } = await supabaseAdmin.storage
          .from("event-photos")
          .createSignedUrl(path, 3600);
        if (error || !signed?.signedUrl) return notFound();

        return new Response(null, {
          status: 302,
          headers: {
            Location: signed.signedUrl,
            // Shorter than the signed address lives, so a cached redirect never points at an expired one.
            "Cache-Control": "public, max-age=1800",
          },
        });
      },
    },
  },
});
