# Archived: former Vercel deployment

> This is historical documentation, not the current deployment procedure.
> EventHub now runs on Lovable/Cloudflare. Do not follow the Vercel cron or
> deployment steps for this project; see `docs/PROGRESS.md` for current status.
> The former configuration is preserved below for reference.

The app is TanStack Start on Nitro. Nitro emits Vercel's Build Output API v3
(`.vercel/output`), so Vercel serves it directly with no adapter.

`vercel.json` pins two things that Vercel would otherwise guess wrong:

- `"framework": null` — `vite` is in the dependency list, so Vercel would
  auto-detect a plain Vite SPA and look for `dist/`. There is a server; that
  detection would ship a broken static build.
- `"installCommand": "npm install"` — the repo carries both `bun.lock` and
  `package-lock.json`, and which one Vercel picks is not something to leave to
  chance.

The build command sets `NITRO_PRESET=vercel` explicitly. Nitro would also detect
Vercel from the `VERCEL` environment variable, but naming the preset means the
build does the same thing whether it runs on Vercel, locally, or in CI.

## This does not affect Lovable

`vite.config.ts` is untouched. The Lovable sandbox forces the Cloudflare preset
regardless of configuration, so Lovable keeps building and deploying as before.
The two targets coexist; `NITRO_PRESET` is what separates them.

## Environment variables

Set these in Vercel under **Settings → Environment Variables**, for Production
and Preview.

### Build time — baked into the browser bundle

| Variable | Notes |
|---|---|
| `VITE_SUPABASE_URL` | `https://fopxmuaogwchohwhrclk.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Publishable/anon key. Public by design. |
| `VITE_SUPABASE_PROJECT_ID` | `fopxmuaogwchohwhrclk`. **Load-bearing since the MCP integration** — `src/lib/mcp/index.ts` builds the OAuth issuer URL from it. A wrong value publishes a working-looking discovery document pointing at a host that does not exist. |

These are compiled into JavaScript the browser downloads. Never put a secret
behind a `VITE_` prefix.

### Runtime — server only

| Variable | Required | Notes |
|---|---|---|
| `SUPABASE_URL` | yes | Same URL as above. |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | **Secret.** Bypasses every RLS policy. Mark it sensitive in Vercel. |
| `SUPABASE_PUBLISHABLE_KEY` | yes | Server-side fallback used by `client.ts`. |
| `PUBLIC_SITE_URL` | yes | Your Vercel URL or custom domain, no trailing slash. |
| `PLATFORM_CONFIG_ENC_KEY` | yes | **Secret. Copy the existing value — do not generate a new one.** See below. |
| `STRIPE_SECRET_KEY` | optional | **Secret.** Only gates Stripe Connect setup; the app runs without it. |
| `CRON_SECRET` | yes, for reminders to actually send | **Secret.** Gates `/api/cron/email-reminders` (spec 07): Vercel automatically sends `Authorization: Bearer $CRON_SECRET` on requests it makes to the `crons` entries in `vercel.json`, and the route checks that header. Without this set, the route 500s on every request rather than silently no-op'ing, so a missing reminder drain is loud, not quiet. **Correction, found the hard way on 2026-09-19:** the schedule was originally `*/15 * * * *` (every 15 minutes) with a note here that Hobby "only runs cron jobs once a day" — that undersold it. A Hobby-plan project doesn't just throttle a too-frequent cron down to daily, it **refuses to build any deployment at all** while `vercel.json` declares one (`cron_jobs_limits_reached`, surfaced by the deployment API, not shown anywhere in the dashboard UI) — this silently blocked every production deployment on this project for five days before the actual error was found. `vercel.json` now schedules it once daily (`0 13 * * *`) so deployments work on Hobby; switch back to `*/15 * * * *` only alongside an upgrade to Pro. |

Only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are in the committed `.env`.
`SUPABASE_SERVICE_ROLE_KEY` comes from the Supabase dashboard under
**Project Settings → API**. `PLATFORM_CONFIG_ENC_KEY` and `STRIPE_SECRET_KEY`
live in the Lovable environment and have to be copied from there.

### Two variables that fail quietly

**`PLATFORM_CONFIG_ENC_KEY` must match the value Lovable already uses.**
`platform-config.server.ts` derives an AES-256-GCM key from it and uses that to
encrypt secrets stored in the `platform_config` table — the email provider API
key among them. Vercel and Lovable point at the same database, so a different
key here does not start fresh; it fails to decrypt rows that are already there,
and admin setup pages break with "Malformed encrypted value" or an
authentication-tag error. Copy the existing value.

**`PUBLIC_SITE_URL` is easy to forget.** Everything absolute is built from it
through `siteOrigin()` in `src/lib/site-url.ts`: the canonical tag on every
`/c/<slug>` page, the links and ad tracking URLs inside an embed fragment, and
invite links in outbound email. Without it the canonical degrades to a relative
URL and the embed falls back to whichever host it was reached on — neither
errors, both are subtly wrong.

### A variable that was silently a single letter

`VITE_SUPABASE_PROJECT_ID` was set to the literal string `Y` in Vercel, almost
certainly a stray keystroke answering a `vercel env add` prompt. Nothing
complained, because until the MCP integration nothing read it.

Then `src/lib/mcp/index.ts` started interpolating it into the OAuth issuer, and
production published this:

```json
{ "authorization_servers": ["https://Y.supabase.co/auth/v1"] }
```

A well-formed discovery document naming a host that does not exist — so `/mcp`
correctly returns 401 and no client can ever get past it. The value is inlined
at build time, so fixing it requires a redeploy, not just an env edit.

Worth checking the others the same way rather than trusting that they are set:

```bash
curl -s https://<host>/.well-known/oauth-protected-resource   # issuer must name the real ref
```

### One variable that fails loudly, in a place nobody looks

**`SUPABASE_SERVICE_ROLE_KEY` must actually be valid, and this has been wrong in
production.** A live test of ad tracking found every write silently dropped;
the Vercel runtime log said `record_ad_event failed Invalid API key`. The key
was set but not accepted, so the client constructed fine and every call failed
at the database.

Nothing on a page breaks when this happens, which is why it went unnoticed:
`recordAdEvent` swallows failures by design so a bad stats write cannot break
an advertiser's placement, and the pixel returns its image either way. The only
symptom is that nothing is ever counted.

The blast radius is every route using `supabaseAdmin`, not just tracking — the
iCal subscription feed at `/api/public/ical/<token>` was returning
`500 Invalid API key` from the same cause, unrelated to and predating the
tracking work.

Anon-key paths keep working throughout, so the site looks healthy. To tell the
two apart:

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://<host>/c/<slug>                     # anon  — 200
curl -s                                   https://<host>/api/public/ical/0123456789abcdef0123456789abcdef
#   "Server error: Invalid API key" means the service-role pair is wrong
```

Fix it by re-copying the `service_role` key from the Supabase dashboard
(Settings → API) for project `fopxmuaogwchohwhrclk`, and check `SUPABASE_URL`
points at that same project. **Paste the value with no surrounding quotes** —
Vite strips quotes from `.env`, Vercel does not, and a quoted value is a
different string.

## Deploying

From the repository root:

```bash
vercel link          # once, to attach the directory to a Vercel project
vercel               # preview deployment
vercel --prod        # production
```

`vercel` builds on Vercel's infrastructure. To build locally and upload the
result instead:

```bash
NITRO_PRESET=vercel npm run build
vercel deploy --prebuilt
```

`.vercel/` is gitignored — it holds both the build output and the local
project link Vercel CLI writes.

## After the first deploy

**Add the new origin to Supabase Auth.** Under **Authentication → URL
Configuration**, add the Vercel domain to Site URL and Redirect URLs. The
`/auth/callback` route will fail on the new domain until you do, so sign-in
breaks even though the rest of the site works.

**Check `PUBLIC_SITE_URL` took effect** by triggering anything that sends a link
and confirming the domain in it.

## Verified

- `NITRO_PRESET=vercel npm run build` produces `.vercel/output` with Build
  Output API v3, `nodejs22.x`, immutable caching on `/assets/*`, filesystem
  handling, and an SSR fallback to `/__server`.
- The generated server bundle imports cleanly under Node with only the Supabase
  variables set.
