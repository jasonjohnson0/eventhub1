import { SelectItem } from "@/components/ui/select";
import { CATEGORIES, categoryLabel } from "@/lib/categories";
import { CATEGORY_EXPANSION_APPLIED, isSavableCategory } from "@/lib/category-support";

/** The category choices for any form that saves an event. Categories the
 *  database cannot store yet stay visible but cannot be picked, so nobody
 *  fills in a form and then has the save refused. */
export function CategorySelectItems() {
  return (
    <>
      {CATEGORIES.map((c) => {
        const ok = isSavableCategory(c);
        return (
          <SelectItem key={c} value={c} disabled={!ok}>
            {categoryLabel(c)}
            {ok ? "" : " — not available yet"}
          </SelectItem>
        );
      })}
    </>
  );
}

export function CategoryAvailabilityNote({ className }: { className?: string }) {
  if (CATEGORY_EXPANSION_APPLIED) return null;
  return (
    <p data-testid="category-availability" className={className ?? "text-xs text-muted-foreground"}>
      Some categories are not available yet and are greyed out. Pick the closest one that is, or Other.
    </p>
  );
}
