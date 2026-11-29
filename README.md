# PocketFlow

Personal finance tracking — spending, budgets, accounts and net worth.
Rebuilt from the ground up: **Rust (Axum) + PostgreSQL** behind **Next.js 16 + MUI v9**,
mobile-first and installable as a PWA.

```
pocketflow/
├── api/          Rust: Axum 0.8, sqlx 0.9, PostgreSQL 17
│   ├── migrations/
│   └── src/
├── web/          Next.js 16 (App Router), React 19, MUI v9, TanStack Query
├── ops/          docker compose, edge nginx, backup/restore scripts
└── docs/
```

## Why it was rewritten rather than patched

The previous stack (Express + Firestore + a Vite/React front end) had defects that
were structural rather than incidental:

| Symptom | Root cause |
|---|---|
| Web app rendered nothing in production | `main.tsx` threw `Missing Publishable Key` — no Clerk key was ever set |
| Every API call unauthenticated | Clerk gated the UI while `authService` sent a token from a store `AuthProvider` never populated; `AuthProvider` wasn't even mounted |
| Every controller crashed on `db` | `initializeFirebase()` was commented out in `index.ts` |
| Anyone could read anyone's data in dev | auth middleware silently authenticated as `dev-test-user` when no token was sent |
| Balances drifted | balances were stored and mutated incrementally; changing a transaction's type or account corrupted them |
| Search only found recent items | search was applied *after* pagination, and `total` reported the page size |
| Dashboard 500'd for real users | Firestore `where('__name__','in',ids)` caps at 10 ids; any user with >10 categories broke it |
| A user could hand their schedule to someone else | `updateRecurringTransaction` spread the raw request body into the document, `userId` included |

## How the rewrite prevents them

**Balances cannot drift.** They are not stored. `account_balances` is a SQL view over
the ledger — `opening_balance + Σ(signed effects)`. Editing a transaction's amount,
type, or account recomputes automatically because there is nothing to keep in sync.

**Money is never a float.** `NUMERIC(20,4)` in Postgres, `rust_decimal::Decimal` in
Rust, integer minor-units in the browser. The API always emits fixed 4-decimal strings.

**Isolation is enforced by the database.** Postgres row-level security keys off
`app.user_id`, set per request inside a transaction. A query that forgets its
`WHERE user_id` returns nothing rather than leaking. The API connects as an
unprivileged role — the first attempt was ineffective because the bootstrap role is a
superuser, and superusers bypass RLS unconditionally.

**Transfers are one row.** A transfer references both accounts rather than being two
mirrored rows, so it cannot be double-counted in reports or sign-flipped on delete.
Transfers are excluded from income and spending totals.

## Running locally

```bash
# database
docker run -d --name pf-pg -e POSTGRES_USER=pocketflow \
  -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=pocketflow \
  -p 5434:5432 postgres:17-alpine

# api  → http://localhost:8080
cd api
cat > .env <<EOF
DATABASE_URL=postgres://pocketflow:dev@127.0.0.1:5434/pocketflow
JWT_SECRET=$(openssl rand -hex 32)
PORT=8080
CORS_ORIGINS=http://localhost:3010
EOF
cargo run

# web  → http://localhost:3010
cd ../web
npm install
NEXT_PUBLIC_API_URL=http://localhost:8080/api npm run dev
```

Note: locally the API may connect as the owner. In production `DATABASE_URL` uses
`pocketflow_app` (unprivileged, RLS applies) and `MIGRATION_DATABASE_URL` uses the
owner. See `docs/DEPLOY.md`.

## Tests

```bash
cd api && cargo test                       # 58 unit tests
bash ops/e2e.sh                            # 107 core end-to-end checks
bash ops/e2e-currency-investments.sh       # 33 currency + investment checks
bash ops/e2e-household.sh                  # 41 household privacy checks
node ops/local-mode-checks.mjs             # 21 checks on the on-device maths
cd web && npm test                         # analytics and privacy unit tests (vitest)
```

The household suite is the important one: it asserts that a child cannot see a
parent's spending, that a parent cannot *edit* a child's, and that someone
outside the household is unaffected in either direction.

## Importing from Money Manager

Money Manager (Realbyte) → **More → Backup → Export excel to e-mail**, then upload at
`/import`. CSV, TSV and Excel are all accepted.

The parser is deliberately forgiving, because real exports vary:

- **Format is detected from content, not the filename.** Exports named `.xls` are
  routinely tab-separated text; the delimiter is scored across the first ten lines.
- **Columns are matched by name**, with synonyms (`Period`/`Date`, `Assets`/`Account`,
  `Contents`/`Note`, `Details`/`Description`), so a reordered or localised export works.
- **Date order is inferred from the whole column.** `01/02/2026` is ambiguous; if any
  row has a first component above 12 the file is day-first. Ambiguous files default to
  month-first, matching Realbyte's own documentation.
- **`Transfer-In` rows are dropped**, since they mirror a `Transfer-Out` already present
  — importing both would double the movement.
- **Bad rows are reported, not silently skipped**, and nothing is written until you
  confirm the preview. A committed import can be undone.

## Multi-currency

Each account holds its own currency; one **base currency** (Settings) is what
every total is shown in. Rates are stored against a USD pivot, so a currency
costs one row a day rather than one row per pair, and they refresh hourly from
`open.er-api.com` with `jsdelivr/currency-api` as a fallback — neither needs an
API key.

Conversion uses **the rate on the day of each transaction**, not today's. Last
year's spending therefore stays put when the rupee moves, which is what makes
month-on-month comparisons meaningful. Balances convert at today's rate, since
that is what the money is worth now. If a rate is genuinely unknown the API
returns `null` rather than passing the number through unconverted, and the UI
says which currencies were left out of a total.

## Investments and calculators

Deposits and plans are **projected from their terms** rather than stored as a
running value, so a balance is never stale:

- **FD / lump sum** — `P(1 + r/n)^(nt)`, or simple interest where that applies
- **RD / SIP** — annuity-*due*: the instalment is paid at the start of the
  month and earns that month's growth. Treating it as an ordinary annuity
  understates every projection by one period, which is the usual off-by-one in
  home-grown SIP maths.
- **Growth stops at maturity** — a matured FD does not keep compounding
- **Stocks, funds, gold** have no formula, so they carry a stated current value
  and are flagged as manually valued rather than showing an invented gain
- A contribution stream quotes **no single CAGR**, because it does not have one

Calculators (SIP, FD, RD, loan/EMI, goal) run on the device so sliders are
instant and work offline; the server stays authoritative for anything stored.

## Households

Individual use is the default and is unchanged by this feature. Joining a
household is opt-in.

- **Owner / adult** see everyone's spending. **Child** sees only their own.
- **Nobody can edit anyone else's transactions**, including the owner. Reads
  widen; writes never do.
- Everyone keeps their own accounts, budgets and categories. A combined view
  merges categories by name, so a family sees one "Food & Drink" rather than
  one per person.

Enforcement is in the database, not the handlers. A second setting,
`app.scope`, defaults to `self`; a query only widens when it explicitly asks
for household scope *and* the policies allow it. That default is why individual
behaviour is structurally unchanged rather than merely untouched by hand.

## Cloud and device modes

Cloud is the default. Device mode keeps everything in IndexedDB and sends nothing —
which also means the reports, budgets and balances are computed on-device by the same
rules the server uses. Switching modes offers to copy the data across; cloud→device
replaces the local store (a merge would double anything that already round-tripped),
and device→cloud matches accounts and categories by name so nothing is duplicated.

Importing needs cloud mode: the spreadsheet parser runs on the server.


## Self-hosting

Everything runs from `ops/docker-compose.yml`: PostgreSQL 17, the Rust API, the
Next.js web app and a small nginx edge on one loopback port that you put behind
the reverse proxy of your choice.

```bash
cp ops/.env.example ops/.env        # fill in the passwords and your public URL
cd ops && docker compose up -d --build
docker compose exec api /app/bootstrap-role.sh   # once: sets the app role's password
curl -s http://127.0.0.1:3011/health
```

See `docs/DEPLOY.md` for the full walk-through, the two settings that break a
deployment silently, and how backups work.

## Configuration

| Variable | Where | What it does |
|---|---|---|
| `POSTGRES_PASSWORD`, `APP_DB_PASSWORD` | ops/.env | database owner and app-role passwords |
| `JWT_SECRET` | ops/.env | signs sessions; 32+ random bytes |
| `CORS_ORIGINS` | ops/.env | the public origin(s) of the web app |
| `NEXT_PUBLIC_API_URL` | build arg | keep `/api` so the browser stays same-origin |
| `NEXT_PUBLIC_SITE_URL` | build arg | your public URL, used for canonical links |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | build arg | optional; analytics stay off when unset |
| `NEXT_PUBLIC_POSTHOG_KEY` | build arg | optional PostHog project key; PostHog stays off when unset |
| `NEXT_PUBLIC_POSTHOG_HOST` | build arg | optional PostHog host (default `https://us.i.posthog.com`); picks the `/ingest` proxy target |
| `ALLOW_REGISTRATION` | ops/.env | `false` closes sign-ups on a private instance |
| `ACCESS_TOKEN_TTL_MINUTES`, `REFRESH_TOKEN_TTL_DAYS` | ops/.env | session lifetimes (optional) |

## Analytics

Off by default. Two optional, independent build-time switches:

- **GA4** page views, via `NEXT_PUBLIC_GA_MEASUREMENT_ID`.
- **PostHog**, via `NEXT_PUBLIC_POSTHOG_KEY` (and optionally `NEXT_PUBLIC_POSTHOG_HOST`).
  posthog-js loads on the visitor's first interaction, talks to `/ingest` on your own
  origin (proxied by Next, see `web/next.config.ts`), and records sessions with every input
  masked.

PocketFlow holds people's money data, so none of it may reach analytics:

- The whole signed-in app (the shell root and `<body>` while it is mounted) carries
  `ph-no-capture`, so nothing inside it is recorded or autocaptured. Recordings only show
  public pages: sign-in and sign-up (inputs masked, email and errors blocked) and the
  calculators (results, charts and the slider value bubble blocked).
- Events carry no amounts, names, emails or ids: `signup_started`, `signup_completed`,
  `login_completed`, `calculator_used {calculator}`, `outbound_clicked`,
  `contact_cta_clicked {location}`. Only allow-listed, shape-checked properties are sent
  and query strings are stripped from every URL. Nobody is identified; a signed-in browser
  just gets `signed_in: true`.
- `tests/unit/analytics-privacy.test.ts` fails if the app shell or a calculator result
  loses its `ph-no-capture`.

Visit any page once with `?kaiross_internal=1` to mark your own browser as internal
(recording off), and `?kaiross_internal=0` to undo it.

## Deploy

`.github/workflows/deploy.yml` runs on every push to `main` (and manually): typecheck and
unit tests in `web/`, then the runner joins the Tailscale network, `rsync`s the repo to
`~/pocketflow/` on the server, runs `docker compose up -d --build` in `ops/`, and checks
`/` and `/health` on the public site. `rsync --delete` never touches `backups/`,
`ops/.env` or `ops/.secrets.env`; they live only on the server.

Secrets: `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET`, `SSH_PRIVATE_KEY`, `SERVER_HOST`,
`SERVER_USER`, optionally `SERVER_PORT`, and optionally `NEXT_PUBLIC_POSTHOG_KEY` /
`NEXT_PUBLIC_POSTHOG_HOST` (otherwise set them in the server's `ops/.env`).

## Contributing

Issues and pull requests are welcome. Please read `CONTRIBUTING.md` first; it is
short. Security problems go to the address in `SECURITY.md`, not the tracker.

## License

MIT — see `LICENSE`.
