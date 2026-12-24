# Current work — EventHub preview (2026-12-24)

No publishing or shared-database writes. Evidence: docs/PROGRESS.md.

- [x] Public event photos: guarded file access, cover/gallery fallback, cards/details/tenant views.
- [x] Maps: real pins only, visible unlocated listings, coordinator diagnostics; no backfill.
- [x] Tenant browsing/submission/filter/branding tests; area choice and correct approval calendar.
- [x] Bulk import fixtures: validation, draft saving, Skip/Update duplicates, unticking, cap.
- [x] Preview iCal dry run; complete pending-review delivery exercised only in isolated fixtures.
- [x] Safe SEO/embed/privacy tests and WordPress regression checks.
- [ ] Enable actual feed-to-review delivery — blocked: preview shares production data; needs isolated storage or explicit shared-queue write permission.
- [ ] Apply category enum expansion — blocked: database writes forbidden in this run (17 UI choices, seven database values).
- [ ] Anonymous submission photo upload — blocked: existing bucket accepts signed-in users only; needs access-control decision.
- [ ] Real private-storage photo test — blocked: no stored event-photo files; cannot create one in shared storage.
- [ ] Email confirmation/roundups, reminders, payments and publishing — blocked by this run's no-outbound/no-live-actions scope.
- [ ] Jaco Today domain, logo and header media — waits on Jason's domain/media; no domain assignment in this run.
