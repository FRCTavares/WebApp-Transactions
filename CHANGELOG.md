# Changelog

All notable, user-facing changes are documented here.

Deployments are identified by short git commit hashes rather than semantic
version numbers — see the "Build versioning" section in `README.md` for how
that's generated. The current running build's commit is shown in
**Settings → Build** in the app, and in the `version` field of
`GET /api/health`.

## Unreleased

- Update frontend build and test dependencies to patched versions.

- Update React Router and frontend tooling dependencies to patched versions.

- Show new, already imported, and invalid or blocked rows separately in Import preview, with actions for resolving them.
- Clear Activity rows immediately when the import batch changes. Refresh history and open batch details after a rollback attempt.

- Cancel pending Dashboard category requests when you change the selection, switch months, or leave the page.

- Open accounts that need a monthly balance directly from Dashboard Follow-ups.

- Clarify what the personal JSON export contains, how server recovery works, and where to find Categories.

- Show when offline data was last loaded and flag screens that need a connection. Keep open forms and selected files ready to retry when the device reconnects.
- Show unavailable exchange rates on holdings that need a currency conversion.

- Show portfolio valuation coverage, distinguish estimated historical values, and group investment repair actions in Data maintenance.

- Expand compact mobile Activity rows to see details and actions. Show removable filters and restore the active query on navigation.
- Show balance sources and available dates in Wealth. Open the correct account’s snapshot form from Update balance, including same-day edits.

- Carry the Dashboard’s cash-flow colors into the amounts, and use blue to identify the selected month and Owed shortcut.

- Use a flat Dashboard summary surface and align both top cards on desktop.

- Match Dashboard cards to Vault’s other screens and make empty recent-spending states more compact.

- Redesign Dashboard with monthly cash flow, actionable follow-ups, spending shares, three recently recorded expenses, and a six-month cash-flow balance trend.
- Review uncategorised transactions for the selected month directly from Dashboard.

- Keep repeated bank transactions from the same statement and deduplicate them by occurrence on re-import.
- Keep transaction edits when refreshing an expired preview and flag edits that cannot be carried forward.
- Flag unreadable PDF pages and transaction rows with unrecognised columns.

- Refine the Import layout with source cards, a styled file picker, and a clear primary action at each step.

### Owed To Me

- Record repayments directly from a person’s card on mobile. Review the allocation and remaining balance, including expenses outside the visible month filter.


### Import review

- Separate file selection, review, confirmation and history. Review bank transactions alongside Trading 212 investment events with distinct skipped and FX states.
- Rename and categorise new transactions and assign owed shares before saving. Transactions and their shares are saved together and appear in Activity and Owed To Me.
- Preview text-based Revolut and ActivoBank PDF statements alongside their existing CSV and XLSX formats. Review source page references and skipped rows before importing.
- Review committed statements in batch-scoped Activity, categorise rows in bulk and check rollback impact before removing a batch.

### Removed

- All Supabase code: the legacy Supabase sign-in mode (the JWT/JWKS verification, `AUTH_MODE`, `VITE_AUTH_MODE`, the `@supabase/supabase-js` client and the `PyJWT` dependency) and the Supabase account-deletion client. Sign-in is Google Identity Services verified once by the API, which issues its own session token; account deletion removes the person's data. Production now requires `GOOGLE_CLIENT_ID` and a `SESSION_SECRET` of at least 32 characters (already set on the server; the leftover `AUTH_MODE` and `VITE_AUTH_MODE` settings are ignored). The e2e setup mints session tokens instead of Supabase JWTs (not run here).

### Renamed

- The app is now called **Vault** everywhere you see a name: the browser tab and phone home-screen name, the sidebar, the welcome and privacy text, the API title and the sign-up email. Hostnames (`finance.<tailnet>.ts.net`), the compose project and the database keep the name `finance`, so sign-in and installed copies keep working.

### Docs

- The retired Vercel / Cloud Run / Supabase docs are replaced by current ones: `backups.md` (the HomeServer's backups, retention and recovery; replaces `backups-supabase.md`), `deployment.md` (environment reference and a local setup that needs no Google or Supabase account), `release-and-rollback.md` (package, `deploy-finance`, rollback), `auth-options.md` (Google session vs the legacy Supabase mode), `incident-response.md`, `oauth-and-hosting-checklist.md` and `privacy.md`. `production-roadmap.md` is now a short status and decisions page; the README, frontend README and TODO list no longer describe the old hosting.

### Changed (iPhone pass)

- Owed: person cards stack down the page at their natural height instead of a swipe carousel of fixed-height cards (which hid everyone but the first person and left empty space under short lists); long lists show five items and "Show all N", on the phone too.
- Wealth: the chart's date labels were drawn at 19 px (several layered overrides from when the chart was scaled) and ran into each other; they are now small like the amounts.
- Dashboard: the six-month spending labels no longer run together on a phone ("€1.9k" instead of "€1,908.00").
- Categories: the Rename/Disable/Delete icons sit beside the name instead of on a second line.
- Import: the four history counters sit two by two.

### Changed (desktop pages)

- Wealth: the Snapshots list shows the latest 12 with "Show N more" (it used to render every snapshot, a page thousands of pixels tall), can be filtered by account, and has icon Edit/Delete.
- Transactions: the "Month" field under More filters is gone (the header's month switcher does that job); Date from/to remain.
- Categories: icon buttons for Rename, Disable/Enable and Delete, and only inactive categories carry a status label.
- Export / Backup no longer says "production database"; the Privacy page has a "Back to Finance" link.

### Changed (desktop)

- Owed: the duplicate full table under the person cards is gone. Each item's expanded detail in its card now carries everything the table had: status, due date, total, paid, linked transaction, notes and the Edit / Mark paid / Delete actions.
- Import: the duplicate "Refresh history" button in the page header is removed (the history card keeps its own).

### Changed (UI polish)

- Owed: the person cards sit in two balanced columns (each card goes in the shorter one), so a tall card no longer leaves a hole beside the next. On a phone they still swipe as one list in the same order.
- Dashboard "Last 6 months": bars are scaled to about twice a typical month and an unusually big month is cut off with a notch, so one large purchase no longer flattens the others (exact spending is printed under each column).
- Transactions: the row action icons are larger and full contrast, with a red delete.

### Fixed

- **Settings showed "Missing bearer token" and preferences could fail to load** after opening the app: the first data requests left before the Google sign-in attached its session token. The token is now in place before any page loads data.

### Changed (UI)

- The month switcher moved into the page header and only appears on Dashboard and Transactions (the pages that use it). It no longer floats over the page, shows the full "October 2026", and "Today" only appears once you have left the current month.
- Transactions: Edit, Owed and Delete are compact icon buttons; filters apply as you change them (search after a short pause), so Apply is gone and Clear shows only while a filter is set.
- Owed: cards grow to their content instead of scrolling inside themselves; a person with more than five items shows five and "Show all N"; the header shows the total still owed.
- Dashboard: a "Last 6 months" panel (money in against spending, click a month to open it) fills the empty space under the cards.
- Consistent page headers (Settings no longer repeats its title, Import and Export have space under the header); Import's source list shows proper names; Investments shows one realised/unrealised amount instead of "€20.65 / US$0.00"; the Google sign-in button fills its card.

### Removed

- GitHub Actions CI is removed (no hosted workflows remain); run the backend tests, frontend lint/tests/build and e2e locally before merging.
- The Supabase/Cloud Run/Vercel deployment is decommissioned. The scheduled production-backup and keep-warm workflows are deleted (the HomeServer backup job replaces them); merging to `main` no longer deploys anything. The deployment docs are marked as retired history.

### Added

- Self-hosted mode (`AUTH_MODE=google`, off by default): Google sign-in verified once by the API, which then issues its own signed session; an `AUTH_USER_ID_MAP` keeps existing data attached to the right person; account deletion no longer needs Supabase. Includes a backend `Dockerfile`, a Caddy web image and a release packager for the HomeServer. See `docs/self-hosted.md`.

## 2026-09-23 (d75e46f)

### Added

- Real offline support: a service worker caches the app shell and API GET
  responses so the last-loaded data stays visible offline, with a visible
  "You're offline" notice. Writes still fail naturally offline; there is no
  offline write queue/sync. (#25)
- A documented, CI-verified supported browser matrix (Chrome/Edge 111+,
  Firefox 114+, Safari 16.4+), backed by running the e2e suite across
  Chromium, Firefox, and WebKit, desktop and mobile. (#24)
- Build version visibility: the running commit is shown in Settings and in
  `GET /api/health`. (#26)
- Expanded frontend and end-to-end test coverage: 11 unit test files / 31
  tests, plus a Playwright e2e suite with real (locally-minted) Supabase
  session authentication against a live backend. (#32)
- Production monitoring, incident response, and release/rollback
  documentation: `keep-backend-warm.yml`'s existing health/readiness/
  frontend checks are now documented as the primary automated monitoring
  path, and a regression test proves a broken Alembic migration exits
  non-zero so an explicit deployment gate can stop the release.
  `docs/incident-response.md`, `docs/release-and-rollback.md`,
  and `docs/oauth-and-hosting-checklist.md` cover detection, triage,
  documented rollback procedures, and the dashboard-only items (OAuth,
  Supabase capacity, deploy notifications) that need the owner's own
  periodic manual confirmation. (#33)
- Documentation refresh: `frontend/README.md` (previously unedited Vite
  boilerplate), `docs/deployment.md` (now a complete environment variable
  reference plus local/production setup steps), and both `.env.example`
  files were brought up to date; new `docs/auth-options.md` and
  `docs/multi-user-data-model.md` document how auth and per-user ownership
  actually work, including that disabling `VITE_SUPABASE_AUTH_ENABLED`
  only hides the login screen — the backend requires a real Supabase JWT
  regardless. (#34)
- A public, unauthenticated `/privacy` page (`frontend/src/pages/PrivacyPage.tsx`)
  mirroring `docs/privacy.md`, so Google's OAuth consent screen (and anyone
  else) has a real public link instead of one behind the login wall. (#33
  follow-up)
- A CI safeguard (`scripts/check_migration_drift.py`, run as
  `tests/test_migration_drift.py`) that fails the build if an Alembic
  migration adds or renames a column or table with no matching reference in
  the legacy SQLite startup migrations (`app/database_migrations.py`) —
  closing the exact gap that caused two real local-only 500 errors found
  during #32's e2e work.

- Monthly trip-savings allocation and free-spending tracking on the Dashboard. Users can configure a normal monthly travel reserve (default EUR 50.00), override or explicitly set zero for individual months, and return a month to its normal default. Historical allocations remain stable when the default changes; persisted values use explicit user ownership and Decimal precision, are included in export/recovery, and reduce authoritative Available Net without being treated as spending or investment. (#162)

- Refined the Wealth and Investments trend charts with a shorter shared plot, quieter fill and grid, distinct portfolio and allocated-capital markers, and a unified legend/range footer. Removed the duplicate permanent wealth endpoint value while retaining exact values in the header and keyboard/pointer tooltip. (#161)

- Automated production database backups
  (`.github/workflows/backup-database.yml`): daily `pg_dump`, `pg_restore
  --list` validation, SHA-256 checksum, GPG (AES-256) encryption, uploaded
  as a GitHub Actions artifact. Replaces a manual procedure
  (`docs/backups-supabase.md`) that turned out not to be consistently
  run — discovered while walking through
  `docs/oauth-and-hosting-checklist.md` that Supabase's Free plan includes
  no built-in backups at all, so this had been the only backup mechanism
  all along.
- Promoted the "Frontend e2e" CI job to a required check, after confirming
  it has succeeded on every run since being introduced in #32.

### Changed

- Reconciled the operational deployment documentation and production smoke
  tooling with the live Google Cloud Run backend. Schema-changing releases now
  explicitly require rebuilding and successfully executing the
  `f-transactions-migrate` Cloud Run Job before deploying the service; obsolete
  claims that Render still provides an automatic pre-deploy gate were removed
  from the active release procedure. Backend build provenance now uses the
  provider-neutral `APP_GIT_COMMIT` release variable, with
  `RENDER_GIT_COMMIT` retained only as a legacy compatibility fallback.

- Reworked the dashboard to cut duplication and tighten the layout. The
  five metric cards and the "Monthly summary" bar list showed the same four
  figures twice; both are replaced by one **Cash flow** panel whose stacked
  bar shows how the month's income split into spending, investing and what
  was left, with the monthly investment goal and (separately labelled)
  unrealised investment performance folded in. Recent transactions moves up
  beside the spending breakdown as a compact list instead of a sparse
  full-width table. `DashboardPage.tsx` drops from 885 to ~350 lines, split
  into `MonthlyCashflowPanel`, `RecentTransactionsList` and
  `CategoryDetailPanel`.

- Reworked the Wealth and Investments trend charts onto one shared
  `TrendChart` component. It measures its own container and draws at that
  exact pixel width instead of a fixed 900-wide canvas the browser then
  squished, rounds the value axis to "nice" round numbers with headroom so
  the line never touches an edge, and both charts now use the same
  nice-tick scale (the portfolio chart previously labelled arbitrary
  quarter-splits of the range). The two ~300-line near-duplicate chart
  components are gone.

- Split the seven largest source files (all approaching the 900/1,000-line
  soft/hard limits) into focused components, hooks, and pure-helper utils
  modules, with no behavior change: `investment_event_service.py`,
  `ImportPage.tsx`, `WealthPage.tsx`, `OwedPage.tsx`, `InvestmentsPage.tsx`,
  `TransactionsPage.tsx`, and `TransactionCategoriesPanel.tsx`. Also added
  the missing `aria-label` to the mobile (and desktop) "Owed" row action in
  `TransactionTable.tsx`. The associated pull-request history retains
  the full split breakdown.

### Fixed

- The trend-chart y-axis numbers no longer overflow the plot area: axis
  labels are abbreviated (e.g. `€48K`, `€1.2M`), sit in a dedicated left
  gutter, and the chart clips its own overflow. The exact value still shows
  in the tooltip and the header figure.

- Recording an owed repayment now shows the automatic oldest-first settlement
  plan instead of requiring item-by-item selection. Case and whitespace
  variants of the same person's name are consolidated during repayment, and
  future owed entries reuse the existing label.

- Cashflow-rule application now validates an existing transaction category
  against the rule's target cashflow type before updating it. Incompatible
  or cross-user category assignments reject the batch and preserve all
  original transaction values through the existing rollback.

- Transaction edits now revalidate the existing category when the
  transaction direction or cashflow type changes, preventing a partial
  update from leaving a category attached to an incompatible transaction
  group. (#99)

- Trading 212 current-history imports now accept ISO-8601 timestamps with
  explicit timezone offsets, including the broker's `+00:00` UTC format and
  trailing `Z`, instead of classifying every affected row as invalid.

- Corrected the recorded market-data ownership decision
  (`docs/production-roadmap.md`) to match the actual shared/admin-maintained
  implementation, instead of the stale "user-specific" recorded decision
  that never matched the code.

### Security

- Real, unresolved risk identified: Yahoo Finance's Terms of Service
  prohibit automated scraping and commercial use without written
  permission. `yfinance` (this project's market-data source) wraps Yahoo's
  unofficial endpoints. Acceptable at the current personal/small-invited-
  group scale; must be resolved (licensed provider) before any wider public
  release. See `docs/production-roadmap.md` decision 13.

- `.github/workflows/keep-backend-warm.yml` was written to ping every 10
  minutes but GitHub Actions silently throttled it to roughly hourly
  (every run succeeded — it just wasn't running as often as intended).
  Added cron-job.org (free, external) for reliable 10-minute pinging;
  the GitHub Actions workflow now documented for what it actually
  provides, failure-alert monitoring at its real cadence.
- Render's Health Check Path was set to `/api/health` (trivial, no DB
  check) instead of `render.yaml`'s committed `/api/ready` (checks
  database connectivity) — meaning the zero-downtime deploy gate could
  route traffic to an instance that couldn't reach the database. Found
  and fixed while walking through `docs/oauth-and-hosting-checklist.md`.
- Account deletion was silently broken in production: `render.yaml` lists
  `SUPABASE_SERVICE_ROLE_KEY` as required, but it was never actually set on
  Render, so every deletion request failed with a controlled 503. Found
  while walking through `docs/oauth-and-hosting-checklist.md`; fixed by
  adding the key and redeploying.

- A dialog focus-trap bug that stole focus away from whatever the user was
  typing into on every re-render, affecting every dialog in the app.
- Two local-SQLite schema-drift bugs: columns added only via Alembic
  migrations were missing from the separate legacy SQLite startup migration
  path, breaking CSV/XLSX import and export/wealth reads on any local
  database created before those migrations existed.
- A CI-only unhandled rejection caused by a missing unmount cleanup guard in
  `usePresentationPreferences`.
- A duplicate dashboard-checklist file created under two different names
  across two separate pieces of work; consolidated into one.

## How to maintain this file

Add an entry under `## Unreleased` for any user-facing change (feature,
fix, or breaking change) in the same pull request that makes the change.
When cutting a production deployment, rename `## Unreleased` to that
deployment's date and short commit hash, and start a fresh, empty
`## Unreleased` section above it.
