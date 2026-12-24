import { DEFAULT_TIMEZONE, isValidTimeZone } from "@/lib/timezone";

// biome-ignore lint/suspicious/noExplicitAny: several columns are newer than the generated types
type Sb = any;

export type Workspace = { coordinator_id: string; name: string; timezone: string };

/** The calendar the signed-in user owns, read with their own access. */
export async function ownWorkspace(sb: Sb, userId: string): Promise<Workspace | null> {
  const { data: row } = await sb
    .from("coordinator_profiles")
    .select("coordinator_id, company_name, full_name, timezone, setup_completed_at")
    .eq("coordinator_id", userId)
    .maybeSingle();
  if (!row || !row.setup_completed_at) return null;
  return {
    coordinator_id: row.coordinator_id,
    name: row.company_name || row.full_name || "Your calendar",
    timezone: isValidTimeZone(row.timezone) ? row.timezone : DEFAULT_TIMEZONE,
  };
}
