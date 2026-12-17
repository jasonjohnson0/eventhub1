<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep the public social feed client-paginated in batches of 20, while the static third-party embed uses URL pagination because it must remain script-free and host-scroll-safe.
- Feed advertising must use the existing campaign selection RPC and tracking endpoints; impression deduplication is per advertiser per feed load.
- Dashboard secondary panels share user-scoped query options and are prefetched without blocking navigation; revalidate on return so cached private data cannot cross accounts or stay stale.
- Route transitions show an immediate pending state rather than retaining the previous page; keep Query in control of preload freshness.
- Mock-browser tests use isolated environment/dependency caches and a fixed loopback CSP exception only in local development test mode; production security policy remains unchanged.
- Public submission dates and times retain native inputs plus accessible in-page mouse pickers, avoiding reliance on browser-owned popups.
- Tenant-specific looks are opt-in fields on the coordinator profile read through the public profile RPC, never branches on a slug, so other calendars render unchanged unless they opt in.
- A calendar's own domain resolves by request host at `/` only, and platform hosts are never claimable or resolvable, so a profile value cannot redirect the platform's home page.
