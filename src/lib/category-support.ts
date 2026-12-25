/** Which categories the database can actually store right now.
 *
 *  The category column is a fixed list in the database. It was created with
 *  seven values (migration 20260706034150); migration
 *  20261010000000_expand_event_categories adds ten more, and that migration
 *  has not been applied to the shared database. Until it is, saving one of
 *  the ten newer categories fails. So every save path checks here first and
 *  says so plainly, instead of failing late or quietly filing the event
 *  under "Other".
 *
 *  tests/unit/category-support.mjs reads both migration files and fails if
 *  these lists stop matching them.
 *
 *  When the expansion migration has been applied, set
 *  CATEGORY_EXPANSION_APPLIED to true: every category becomes available and
 *  nothing else needs to change. */
import { CATEGORIES, categoryLabel, type EventCategory } from "./categories.ts";

export const CATEGORY_EXPANSION_APPLIED = false;

export const BASE_CATEGORIES = [
  "sports",
  "networking",
  "education",
  "social",
  "fundraiser",
  "workshop",
  "other",
] as const satisfies readonly EventCategory[];

export const EXPANSION_CATEGORIES = [
  "music",
  "family",
  "arts",
  "theater",
  "comedy",
  "food_drink",
  "community",
  "expo",
  "books",
  "free",
] as const satisfies readonly EventCategory[];

export function savableCategories(applied: boolean = CATEGORY_EXPANSION_APPLIED): readonly EventCategory[] {
  return applied ? CATEGORIES : BASE_CATEGORIES;
}

export function isSavableCategory(c: unknown, applied: boolean = CATEGORY_EXPANSION_APPLIED): c is EventCategory {
  return typeof c === "string" && (savableCategories(applied) as readonly string[]).includes(c);
}

export function savableCategoryList(applied: boolean = CATEGORY_EXPANSION_APPLIED): string {
  return savableCategories(applied).map(categoryLabel).join(", ");
}

/** Null when the category can be saved; otherwise a sentence for the person
 *  looking at it. Never suggests a replacement — choosing one is their call. */
export function categoryProblem(c: unknown, applied: boolean = CATEGORY_EXPANSION_APPLIED): string | null {
  if (isSavableCategory(c, applied)) return null;
  const name = typeof c === "string" && c.trim() ? c.trim() : "";
  if (name && (CATEGORIES as readonly string[]).includes(name)) {
    return `The category “${categoryLabel(name)}” can't be saved yet. Choose one of: ${savableCategoryList(applied)}.`;
  }
  return `${name ? `“${name}”` : "This"} is not a category this calendar knows. Choose one of: ${savableCategoryList(applied)}.`;
}

/** For server-side validators: a refinement plus its message. */
export const savableCategoryRule = {
  check: (c: unknown) => isSavableCategory(c),
  message: (c: unknown) => categoryProblem(c) ?? "Unsupported category.",
};

/** Was this error the database refusing a category value? Used so a refusal
 *  that slips past the check above is still explained, not shown raw. */
export function isCategoryRefusal(message: string | null | undefined): boolean {
  return /invalid input value for enum (?:public\.)?"?event_category"?/i.test(message ?? "");
}

// --- reading the migrations (used by the offline check) ---------------------

/** Values in `CREATE TYPE <type> AS ENUM (...)`. */
export function enumValuesCreated(sql: string, type: string): string[] {
  const m = new RegExp(`CREATE\\s+TYPE\\s+(?:public\\.)?${type}\\s+AS\\s+ENUM\\s*\\(([^)]*)\\)`, "i").exec(sql);
  return m ? [...(m[1] ?? "").matchAll(/'([^']+)'/g)].map((x) => x[1] ?? "") : [];
}

/** Values in `ALTER TYPE <type> ADD VALUE [IF NOT EXISTS] '...'`, ignoring comments. */
export function enumValuesAdded(sql: string, type: string): string[] {
  const code = sql.replace(/--.*$/gm, "");
  const re = new RegExp(`ALTER\\s+TYPE\\s+(?:public\\.)?${type}\\s+ADD\\s+VALUE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?'([^']+)'`, "gi");
  return [...code.matchAll(re)].map((x) => x[1] ?? "");
}
