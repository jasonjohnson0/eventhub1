import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, MapPinOff, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { getMyMapCoverage, type MapCoverageRow } from "@/lib/map-coverage.functions";
import { geocodeServer, type GeocodeHit } from "@/lib/geocode.functions";
import { updateEventLocation } from "@/lib/search.functions";
import { ISSUE_HINT, ISSUE_LABEL } from "@/lib/map-coverage";

// Scoped to the signed-in account so one coordinator's list never shows for another.
export const mapCoverageQuery = (userId: string) =>
  queryOptions({
    queryKey: ["map-coverage", userId],
    queryFn: () => getMyMapCoverage(),
    staleTime: 0,
    refetchOnMount: "always",
  });

/** Coordinator diagnostics: which of my upcoming events are missing from the
 *  map, and why. Nothing is pinned automatically — a pin is only saved after
 *  the coordinator checks an address and confirms the match. */
export function MapCoveragePanel({ userId }: { userId: string }) {
  const { data, isLoading, isError } = useQuery(mapCoverageQuery(userId));

  if (isLoading) return <p className="p-4 text-sm text-muted-foreground">Checking your events…</p>;
  if (isError || !data)
    return <p className="p-4 text-sm text-muted-foreground">Map coverage could not be loaded.</p>;

  return (
    <section data-testid="map-coverage-panel" aria-labelledby="map-coverage-heading" className="space-y-3 p-4">
      <h2 id="map-coverage-heading" className="text-base font-semibold">
        Your events on the map
      </h2>
      <p data-testid="map-coverage-summary" className="text-sm text-muted-foreground">
        {data.total === 0
          ? "You have no upcoming events."
          : `${data.pinned} of ${data.total} upcoming events have a map pin.`}
        {data.online > 0 ? ` ${data.online} online, no pin needed.` : ""}
      </p>
      {data.missing.length === 0 && data.total > 0 ? (
        <p className="flex items-center gap-2 text-sm">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" /> Nothing to fix.
        </p>
      ) : null}
      {data.missing.length > 0 ? (
        <>
          <p className="flex items-center gap-2 text-sm font-medium">
            <MapPinOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            {data.missing.length} missing from the map and from "near me" results
          </p>
          <ul className="space-y-3">
            {data.missing.map((row) => (
              <CoverageRow key={row.id} row={row} userId={userId} />
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

function CoverageRow({ row, userId }: { row: MapCoverageRow; userId: string }) {
  const lookup = useServerFn(geocodeServer);
  const savePin = useServerFn(updateEventLocation);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [match, setMatch] = useState<GeocodeHit | null>(null);
  const [noMatch, setNoMatch] = useState(false);
  const canCheck = row.issue === "not_pinned" && !!row.location;

  async function check() {
    if (!row.location) return;
    setBusy(true);
    setNoMatch(false);
    try {
      const hit = await lookup({ data: { q: row.location } });
      setMatch(hit);
      setNoMatch(!hit);
    } catch {
      toast.error("The address lookup is unavailable right now. Try again shortly.");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!match || !row.location) return;
    setBusy(true);
    try {
      await savePin({
        data: {
          eventId: row.id,
          locationName: row.location,
          latitude: match.latitude,
          longitude: match.longitude,
        },
      });
      toast.success("Pin saved");
      await queryClient.invalidateQueries({ queryKey: ["map-coverage", userId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the pin");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li data-testid="map-coverage-row" className="rounded-md border p-3 text-sm">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0">
          <Link
            to="/events/$id/manage"
            params={{ id: row.id }}
            className="block truncate font-medium underline-offset-2 hover:underline"
          >
            {row.title}
          </Link>
          <p className="truncate text-muted-foreground">{row.location?.trim() || "No location"}</p>
        </div>
        <Badge variant="outline" className="shrink-0">
          {new Date(row.start_time).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
        </Badge>
      </div>
      <p className="mt-2 font-medium">{ISSUE_LABEL[row.issue]}</p>
      <p className="text-muted-foreground">{ISSUE_HINT[row.issue]}</p>
      {canCheck ? (
        <div className="mt-2 space-y-2">
          {!match ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={check}>
              <Search className="mr-1 h-3 w-3" aria-hidden="true" /> {busy ? "Checking…" : "Check address"}
            </Button>
          ) : (
            <div className="rounded bg-muted p-2" data-testid="map-coverage-match">
              <p className="text-xs text-muted-foreground">Closest match</p>
              <p className="break-words">{match.label}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" disabled={busy} onClick={save}>
                  Save this pin
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setMatch(null)}>
                  Not right
                </Button>
              </div>
            </div>
          )}
          {noMatch ? (
            <p role="status" className="text-muted-foreground">
              No match found. Edit the event's location to a full street address and check again.
            </p>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
