# Cabin and Turbo Snow in the homelab

Use [the local testing guide](LOCAL_TESTING.md) to run the fork. The original
[cabin notes](../cabin/README.md) describe the upstream Supabase deployment.
The homelab build uses its own database and login. It never needs the upstream
project URL, client key, OAuth credentials or a dump of house records.

## How a booking works

1. The browser opens `/cabin/`. The original calendar, money calculations, house
   forms and theme controls live in [cabin/index.html](../cabin/index.html). Start
   at `start()`, then follow `render()` and the `actions` object.
2. Google login goes through [auth.mjs](auth.mjs) in production. The server checks
   a verified email against an active membership and binds the Google account ID on
   first login. The first start seeds one administrator using `OWNER_EMAIL`.
   Use the House tab to invite members. The demo uses a temporary host instead.
3. Selecting a night and tapping **I’m in** updates the display and calls `save()`.
   The `Live` adapter sends a same-origin JSON command to `/api`. Database errors
   cause the client to reload. An EventSource at `/changes` tells other open pages
   when to fetch fresh rows. There is no shared Supabase session.
4. [database.mjs](database.mjs) runs the original [SQL schema](../cabin/schema.sql)
   on [PGlite](https://pglite.dev/docs/api), embedded PostgreSQL in one Node process.
   It omits the upstream seed, extension setup and realtime publication. Each member
   transaction sets a local identity, switches to the authenticated role and runs
   under the original row policies and triggers. Calendar tokens stay per member.
   The role switch ends with the transaction.
5. A stay is one member and one night. The database stamps the guest price in cents.
   The rate is $60 before weekends and listed holidays, $40 otherwise. Past bookings
   retain their stamped rate. `sharesOf()`, `pot()`, `balances()` and `settle()`
   produce the expense splits and suggested payments in the client.
6. Members can generate and rotate a calendar link. The local `/calendar` endpoint
   and the original Deno function share [the calendar formatter](../cabin/supabase/functions/calendar/format.mts).
   Keeping a link private matters because possession grants access to the feed.

## Where the snow comes from

The upstream [collector workflow](https://github.com/N955PK/livefreeandfly/blob/main/.github/workflows/snow-collect.yml)
runs Python, publishes regional JSON on branches, and maintains extra lift and
avalanche bundles. The original Snow tab opens a second web app with `?host`.

This fork keeps that interface, including the same-origin back button. The
[collector](snow/forecast.py) runs the fork's [forecast pipeline](../snow/tahoe_snow/pipeline.py)
locally. It combines weather models from [Open-Meteo](https://open-meteo.com/)
with mountain elevations, trained corrections, and observations where available.
The forecast page, terrain, models, and region files come from your installation.
A running deployment needs neither the original domain nor its GitHub publishing jobs.

The defaults are `SNOW_REGIONS=tahoe,michigan`. The collector checks every 30 minutes
and uses the model's region interval (8 hours for Tahoe and 12 for Northern Michigan).
It checks the upstream API budget, publishes complete files by atomic rename and
keeps the previous file if a run fails. Individual mountains can be missing.
Check the update time in the app. A cold start or fresh forecast needs internet.
Direct road, resort and avalanche feeds still need their providers. GitHub-only
lift bundles and the preloaded offline avalanche bundle are disabled. Spreadsheet
export may contact jsDelivr and falls back to CSV.

Signed-in members can refresh just the displayed resort from **Mountain**
or every region in `SNOW_REGIONS` from **Summary**. Cabin sends requests over
`$SNOW_WORK/refresh.sock` to the running collector. Both containers need access
to the same socket under the same user ID. The web mount can stay read-only.
The collector runs one job at a time and allows one manual refresh attempt per
resort per clock hour across all members. **Summary** reuses forecasts already
requested that hour. Repeat clicks complete normally and read the saved files
without changing their timestamps. The limit resets at the top of the hour.

The collector checks `budget --by-hand` before reserving each manual build in
`$SNOW_WORK/.cache/manual-<region>.json`. Reservations survive restarts and
count even if a fetch fails. Resorts sharing a weather point can reuse model
inputs fetched this hour. **Mountain** updates one resort and shows its own
update time. Scheduled runs remain independent of the manual limit.

## Maintenance

- Reproduce a bug with fictional data, add a case to [test.mjs](test.mjs) or
  [snow_test.py](snow_test.py), and run the local checks. The Python failure test
  deliberately simulates unavailable forecasts.
- The fork began at `5f160d5799d2533657031858c03ddf8a99b76314`. Review changes
  from the `upstream` remote before bringing them in. Keep the local backend,
  forecast paths, and isolation test intact. Guarded scheduled workflows belong to
  the upstream site. The homelab workflow builds the two GHCR images.
- New databases use the current schema. Existing databases need a reviewed migration
  for schema changes. Never serve the repository root as a website. The web server
  serves a limited set of static file types. Offline house data remains sensitive
  on each browser until sign-out. Server sessions expire after seven days or a restart.
- [Deployment notes](https://github.com/spicyFajitas/cookbooks/tree/main/kubernetes/k3s-homelab/apps/cabin)
  live in the cookbooks repository. Use a single writer, keep both image versions
  aligned and verify a backup before using real records.
