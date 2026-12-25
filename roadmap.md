# Current work — EventHub preview (2026-12-25)

No publishing or shared-database writes. Evidence: docs/PROGRESS.md.

- [x] Public event photos: guarded file access, cover/gallery fallback, cards/details/tenant views.
- [x] Maps: real pins only, visible unlocated listings, coordinator diagnostics; no backfill.
- [x] Tenant browsing/submission/filter/branding tests; area choice and correct approval calendar.
- [x] Bulk import fixtures: validation, draft saving, Skip/Update duplicates, unticking, cap.
- [x] Preview iCal dry run; pending-review delivery exercised only against the stand-in backend.
- [x] Safe SEO/embed/privacy tests and WordPress regression checks.
- [x] Practice review queue for feed checks (browser tab only): pending records, repeat checks, calendar separation, failure and recovery. No path to real delivery.
- [x] Category guard: the ten categories the database cannot store yet are refused on every save path with a reason; no silent re-filing in submissions, approvals or imports. Lists checked against migration text offline.
- [x] Guest submissions: photo guidance instead of a failing upload, text-only sending, typed text kept; signed-in-only upload rule unchanged. Private photo delivery, pending/unauthorized cases and fallback exercised with local fixtures.
- [ ] Enable actual feed-to-review delivery — waits on: isolated preview data, or Jason's permission to write the shared review queue.
- [ ] Apply the category expansion migration, then set CATEGORY_EXPANSION_APPLIED in src/lib/category-support.ts — waits on: permission for a database change.
- [ ] Let guests attach photos — waits on: Jason's access decision for the photo bucket (today signed-in only).
- [ ] Real private-storage photo check — waits on: a real uploaded event photo; none exists and creating one is a shared-storage write.
- [ ] Email confirmation/roundups, reminders, payments and publishing — waits on: sender setup and a go-ahead for outbound/live actions.
- [ ] Jaco Today domain, logo and header media — waits on: Jason's domain and media.
